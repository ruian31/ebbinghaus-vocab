import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { motion } from 'motion/react';
import { Eye, Lightbulb, Pause, Sparkles, Volume2, VolumeX, Zap } from 'lucide-react';
import type { WordItem } from '../../../types/vocab';
import {
  buildSpellingEvaluation,
  extractEditableLetters,
  matchNextSpellingChar,
  recommendSpellingRating,
  shouldAutoAdvanceSpelling,
  type SpellingResultSummary,
} from '../../../lib/learning/spelling';
import {
  isSpellAutoAdvanceEnabled,
  isTypingSoundEnabled,
  playTypingCompleteSound,
  playTypingErrorSound,
  playTypingHintSound,
  playTypingKeySound,
  setSpellAutoAdvanceEnabled,
  setTypingSoundEnabled,
  subscribeSpellAutoAdvance,
  subscribeTypingSound,
} from '../../../lib/platform/sound';
import { triggerHapticImpact, triggerHapticNotification } from '../../../lib/platform/native';
import { useLiquidGlassEnabled } from '../../../lib/ui/liquidGlassMode';
import { useIsMobile } from '../../../hooks/ui/useIsMobile';

export interface SpellInputBridge {
  focused: boolean;
  focus: () => void;
  blur: () => void;
  registerCharHandler: (handler: ((ch: string) => void) | null) => void;
}

const AUTO_ADVANCE_DELAY_MS = 960;

interface SpellingPracticeProps {
  word: WordItem;
  interactive: boolean;
  spellInputBridge?: SpellInputBridge;
  onComplete: (summary: SpellingResultSummary) => void;
  onAutoAdvance: (summary: SpellingResultSummary) => void;
  onSkipReveal: (summary: SpellingResultSummary) => void;
  onSpeak?: () => void;
}

export function SpellingPractice({
  word,
  interactive,
  spellInputBridge,
  onComplete,
  onAutoAdvance,
  onSkipReveal,
  onSpeak,
}: SpellingPracticeProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const soundEnabled = useSyncExternalStore(
    subscribeTypingSound,
    isTypingSoundEnabled,
    () => true
  );
  const autoAdvanceEnabled = useSyncExternalStore(
    subscribeSpellAutoAdvance,
    isSpellAutoAdvanceEnabled,
    () => true
  );

  const [completedCount, setCompletedCount] = useState(0);
  const [hintedIndices, setHintedIndices] = useState<Set<number>>(() => new Set());
  const [mistakeCount, setMistakeCount] = useState(0);
  const [wrongFlash, setWrongFlash] = useState<{
    editableIndex: number;
    char: string;
    nonce: number;
  } | null>(null);
  const [justFinished, setJustFinished] = useState(false);
  const [autoAdvancePending, setAutoAdvancePending] = useState<SpellingResultSummary | null>(null);

  const wrongTimerRef = useRef<number | null>(null);
  const finishTimerRef = useRef<number | null>(null);
  const completedRef = useRef(0);
  const hintedRef = useRef<Set<number>>(new Set());
  const mistakesRef = useRef(0);
  const finishedRef = useRef(false);
  const wrongNonceRef = useRef(0);
  const autoAdvanceEnabledRef = useRef(autoAdvanceEnabled);
  autoAdvanceEnabledRef.current = autoAdvanceEnabled;
  const spellInputBridgeRef = useRef(spellInputBridge);
  spellInputBridgeRef.current = spellInputBridge;

  const editableLetters = useMemo(() => extractEditableLetters(word.word), [word.word]);
  const editableTotal = editableLetters.length;
  const focused = spellInputBridge?.focused ?? false;

  const clearTimers = useCallback(() => {
    if (wrongTimerRef.current !== null) {
      window.clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = null;
    }
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
  }, []);

  // Reset state cleanly whenever the word changes
  useEffect(() => {
    clearTimers();
    completedRef.current = 0;
    hintedRef.current = new Set();
    mistakesRef.current = 0;
    finishedRef.current = false;
    setCompletedCount(0);
    setHintedIndices(new Set());
    setMistakeCount(0);
    setWrongFlash(null);
    setJustFinished(false);
    setAutoAdvancePending(null);
  }, [word.id, word.reviewCount, clearTimers]);

  useEffect(() => clearTimers, [clearTimers]);

  // Desktop: auto-focus persistent input on new word so typing starts immediately without fighting Escape blur
  useEffect(() => {
    if (!interactive || isMobile) return;
    const id = window.requestAnimationFrame(() => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      spellInputBridgeRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(id);
  }, [interactive, isMobile, word.id, word.reviewCount]);

  const pauseAutoAdvanceAndReveal = useCallback(
    (summary: SpellingResultSummary) => {
      if (finishTimerRef.current !== null) {
        window.clearTimeout(finishTimerRef.current);
        finishTimerRef.current = null;
      }
      setAutoAdvancePending(null);
      if (isMobile) {
        spellInputBridge?.blur();
      }
      onComplete(summary);
    },
    [isMobile, spellInputBridge, onComplete]
  );

  const buildSummary = useCallback(
    (skipped: boolean): SpellingResultSummary => {
      const mistakes = mistakesRef.current;
      const hints = hintedRef.current.size;
      const perfect = !skipped && mistakes === 0 && hints === 0;
      return {
        wordId: word.id,
        editableCount: editableTotal,
        mistakes,
        hints,
        perfect,
        skipped,
        recommendedRating: recommendSpellingRating({
          editableCount: editableTotal,
          mistakes,
          hints,
          skipped,
        }),
      };
    },
    [word.id, editableTotal]
  );

  const finishWord = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setJustFinished(true);
    playTypingCompleteSound();
    triggerHapticNotification('success');
    onSpeak?.();

    const summary = buildSummary(false);

    // 一次拼对且开启「连拼」：卡片内展示极简绿光倒计时后自动按「记得」飞出进入下一词；
    // 全程不卸载也不 blur 持久化隐藏输入框，手机端软键盘保持不收起，无缝连续拼写下一词！
    if (shouldAutoAdvanceSpelling(summary, autoAdvanceEnabledRef.current)) {
      setAutoAdvancePending(summary);
      finishTimerRef.current = window.setTimeout(() => {
        finishTimerRef.current = null;
        setAutoAdvancePending(null);
        onAutoAdvance(summary);
      }, AUTO_ADVANCE_DELAY_MS);
      return;
    }

    // 有拼错 / 用了提示 / 关闭了连拼：停住并揭晓完整释义、例句与助记，同时给出智能推荐评分按钮
    finishTimerRef.current = window.setTimeout(() => {
      finishTimerRef.current = null;
      if (isMobile) {
        spellInputBridge?.blur();
      }
      onComplete(summary);
    }, 260);
  }, [buildSummary, isMobile, spellInputBridge, onAutoAdvance, onComplete, onSpeak]);

  const handleSkipAnswer = useCallback(() => {
    if (!interactive) return;
    if (autoAdvancePending) {
      pauseAutoAdvanceAndReveal(autoAdvancePending);
      return;
    }
    if (finishedRef.current) return;
    clearTimers();
    finishedRef.current = true;
    if (isMobile) {
      spellInputBridge?.blur();
    }
    onSkipReveal(buildSummary(true));
  }, [
    interactive,
    autoAdvancePending,
    pauseAutoAdvanceAndReveal,
    clearTimers,
    isMobile,
    spellInputBridge,
    onSkipReveal,
    buildSummary,
  ]);

  const processChar = useCallback(
    (rawChar: string) => {
      if (!interactive || finishedRef.current || editableTotal === 0) return;
      const curIdx = completedRef.current;
      const match = matchNextSpellingChar(word.word, curIdx, rawChar);
      if (match === 'ignore') return;

      if (match === 'correct') {
        if (wrongTimerRef.current !== null) {
          window.clearTimeout(wrongTimerRef.current);
          wrongTimerRef.current = null;
        }
        setWrongFlash(null);
        const nextCount = curIdx + 1;
        completedRef.current = nextCount;
        setCompletedCount(nextCount);
        playTypingKeySound(curIdx);
        triggerHapticImpact('light');

        if (nextCount >= editableTotal) {
          finishWord();
        }
      } else {
        mistakesRef.current += 1;
        setMistakeCount(mistakesRef.current);
        wrongNonceRef.current += 1;
        setWrongFlash({
          editableIndex: curIdx,
          char: rawChar.toLowerCase(),
          nonce: wrongNonceRef.current,
        });
        playTypingErrorSound();
        triggerHapticImpact('medium');

        if (wrongTimerRef.current !== null) {
          window.clearTimeout(wrongTimerRef.current);
        }
        wrongTimerRef.current = window.setTimeout(() => {
          wrongTimerRef.current = null;
          setWrongFlash(null);
        }, 360);
      }
    },
    [interactive, editableTotal, word.word, finishWord]
  );

  // Register active character handler onto StudyPage's persistent hidden input
  useEffect(() => {
    if (!interactive || !spellInputBridge) return;
    spellInputBridge.registerCharHandler(processChar);
    return () => {
      spellInputBridge.registerCharHandler(null);
    };
  }, [interactive, spellInputBridge, processChar]);

  const handleHintNext = useCallback(() => {
    if (!interactive || finishedRef.current || editableTotal === 0) return;
    const curIdx = completedRef.current;
    if (curIdx >= editableTotal) return;

    if (wrongTimerRef.current !== null) {
      window.clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = null;
    }
    setWrongFlash(null);

    const nextHinted = new Set(hintedRef.current);
    nextHinted.add(curIdx);
    hintedRef.current = nextHinted;
    setHintedIndices(nextHinted);

    const nextCount = curIdx + 1;
    completedRef.current = nextCount;
    setCompletedCount(nextCount);
    playTypingHintSound();
    triggerHapticImpact('light');

    if (nextCount >= editableTotal) {
      finishWord();
    }
  }, [interactive, editableTotal, finishWord]);

  const handleBackspace = useCallback(() => {
    if (!interactive || finishedRef.current) return;
    if (wrongFlash) {
      setWrongFlash(null);
      return;
    }
    const curIdx = completedRef.current;
    if (curIdx <= 0) return;
    const prevIdx = curIdx - 1;
    completedRef.current = prevIdx;
    setCompletedCount(prevIdx);
    if (hintedRef.current.has(prevIdx)) {
      const nextHinted = new Set(hintedRef.current);
      nextHinted.delete(prevIdx);
      hintedRef.current = nextHinted;
      setHintedIndices(nextHinted);
    }
  }, [interactive, wrongFlash]);

  // Global keyboard handler so desktop typing works effortlessly even before focusing input
  useEffect(() => {
    if (!interactive) return;

    const handleWindowKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;

      const target = e.target as HTMLElement | null;
      const isSpellingInput = target?.dataset?.spellingInput === 'true';

      // Respect other inputs/textareas (e.g. search or mnemonic editor if open)
      if (
        target &&
        !isSpellingInput &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      // During brief auto-advance countdown, Space pauses to inspect full example/mnemonic
      if (autoAdvancePending) {
        if (e.code === 'Space' && !e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          pauseAutoAdvanceAndReveal(autoAdvancePending);
        }
        return;
      }

      if (finishedRef.current) return;
      if (e.metaKey || e.ctrlKey) return;

      // Alt+S replays word audio while spelling
      if (e.altKey) {
        if (e.code === 'KeyS') {
          e.preventDefault();
          onSpeak?.();
        }
        return;
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        handleHintNext();
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        handleSkipAnswer();
        return;
      }

      if (e.key === 'Escape') {
        spellInputBridge?.blur();
        return;
      }

      if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
        return;
      }

      // If focus is inside StudyPage's persistent input, let its onChange handle characters (prevents double-fire & supports mobile IME)
      if (isSpellingInput) return;

      if (e.key.length === 1 && /^[a-zA-Z]$/.test(e.key)) {
        e.preventDefault();
        processChar(e.key);
        spellInputBridge?.focus();
      }
    };

    window.addEventListener('keydown', handleWindowKeyDown);
    return () => window.removeEventListener('keydown', handleWindowKeyDown);
  }, [
    interactive,
    autoAdvancePending,
    pauseAutoAdvanceAndReveal,
    handleHintNext,
    handleSkipAnswer,
    handleBackspace,
    processChar,
    spellInputBridge,
    onSpeak,
  ]);

  const evaluation = useMemo(
    () =>
      buildSpellingEvaluation(
        word.word,
        completedCount,
        hintedIndices,
        wrongFlash ? { editableIndex: wrongFlash.editableIndex, char: wrongFlash.char } : null
      ),
    [word.word, completedCount, hintedIndices, wrongFlash]
  );

  // Responsive slot sizing so 8-10 letter words fit cleanly on one row on mobile
  const slotSizeClass =
    editableTotal <= 7
      ? 'h-9 min-w-[28px] px-1 text-[20px] md:h-11 md:min-w-[34px] md:text-[24px]'
      : editableTotal <= 10
      ? 'h-8.5 min-w-[24px] px-0.5 text-[18px] md:h-11 md:min-w-[32px] md:text-[23px]'
      : editableTotal <= 14
      ? 'h-8 min-w-[20px] px-0.5 text-[16px] md:h-10 md:min-w-[28px] md:text-[20px]'
      : 'h-7 min-w-[17px] px-0.5 text-[14px] md:h-8.5 md:min-w-[22px] md:text-[17px]';

  const focusInput = () => {
    if (!interactive) return;
    spellInputBridge?.focus();
  };

  return (
    <div
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (!autoAdvancePending) {
          focusInput();
        }
      }}
      className="flex flex-1 min-h-0 flex-col justify-between gap-2.5 py-0.5 cursor-text"
    >
      {/* Per-letter Highlight Slot Grid */}
      <div
        className={`relative flex flex-1 min-h-[82px] md:min-h-[112px] flex-col items-center justify-center overflow-hidden rounded-2xl border px-2 md:px-3 py-3 transition-colors ${
          justFinished
            ? 'border-emerald-500/55 bg-emerald-500/[0.09] dark:border-emerald-400/55 dark:bg-emerald-500/[0.13]'
            : focused && interactive
            ? glass
              ? 'border-[var(--accent)]/35 bg-white/45 dark:bg-white/[0.04]'
              : 'border-[var(--accent)]/40 bg-[var(--bg-canvas)]/70'
            : 'border-dashed border-[var(--border-strong)] bg-black/[0.02] dark:bg-white/[0.025]'
        }`}
      >
        {/* Subtle auto-advance countdown progress hairline at top of slot box */}
        {interactive && autoAdvancePending && (
          <motion.span
            aria-hidden="true"
            initial={{ scaleX: 1 }}
            animate={{ scaleX: 0 }}
            transition={{ duration: AUTO_ADVANCE_DELAY_MS / 1000, ease: 'linear' }}
            style={{ transformOrigin: 'left center' }}
            className="pointer-events-none absolute inset-x-0 top-0 h-[2.5px] bg-emerald-500/80 dark:bg-emerald-400/85"
          />
        )}

        <div className="flex flex-wrap items-center justify-center gap-1 md:gap-1.5">
          {evaluation.slots.map((slot) => {
            if (slot.kind === 'separator') {
              if (slot.char === ' ') {
                return <span key={slot.charIndex} className="w-2.5 md:w-3.5" aria-hidden="true" />;
              }
              return (
                <span
                  key={slot.charIndex}
                  className="px-0.5 font-mono text-[16px] md:text-[20px] font-semibold text-[var(--text-muted)]"
                >
                  {slot.char}
                </span>
              );
            }

            const isCorrect = slot.state === 'correct';
            const isHinted = slot.state === 'hinted';
            const isWrong = slot.state === 'wrong';
            const isCursor = slot.state === 'cursor' && interactive;

            const tileStyleClass = isCorrect
              ? 'border-emerald-500/55 bg-emerald-500/12 text-emerald-600 shadow-[0_2px_10px_rgba(16,185,129,0.16)] dark:border-emerald-400/55 dark:bg-emerald-500/18 dark:text-emerald-300'
              : isHinted
              ? 'border-amber-500/55 bg-amber-500/12 text-amber-600 dark:border-amber-400/55 dark:bg-amber-500/18 dark:text-amber-300'
              : isWrong
              ? 'border-rose-500/75 bg-rose-500/15 text-rose-600 shadow-[0_0_14px_rgba(244,63,94,0.28)] dark:border-rose-400/80 dark:bg-rose-500/22 dark:text-rose-300'
              : isCursor
              ? 'border-[var(--accent)] bg-[var(--accent)]/[0.08] text-[var(--text-primary)] shadow-[0_0_0_2.5px_rgba(37,99,235,0.15)] dark:shadow-[0_0_0_2.5px_rgba(96,165,250,0.22)]'
              : 'border-black/10 bg-white/55 text-transparent dark:border-white/14 dark:bg-white/[0.04]';

            return (
              <motion.span
                key={`${slot.charIndex}-${isWrong ? wrongFlash?.nonce ?? 0 : slot.state}`}
                initial={
                  isCorrect || isHinted
                    ? { scale: 0.82, y: 2 }
                    : isWrong
                    ? { x: 0 }
                    : false
                }
                animate={
                  isCorrect || isHinted
                    ? { scale: 1, y: 0 }
                    : isWrong
                    ? { x: [0, -5, 5, -3, 3, 0] }
                    : { scale: 1, x: 0 }
                }
                transition={
                  isWrong
                    ? { duration: 0.28, ease: 'easeOut' }
                    : { type: 'spring', stiffness: 620, damping: 28, mass: 0.5 }
                }
                className={`relative inline-flex items-center justify-center rounded-[10px] border font-mono font-bold leading-none transition-colors ${slotSizeClass} ${tileStyleClass}`}
              >
                <span className="leading-none">{slot.displayChar ?? '\u00A0'}</span>
                {isCursor && (
                  <motion.span
                    aria-hidden="true"
                    animate={{ opacity: [0.95, 0.25, 0.95] }}
                    transition={{ duration: 1, repeat: Infinity, ease: 'easeInOut' }}
                    className="pointer-events-none absolute bottom-1.5 h-[2.5px] w-3.5 rounded-full bg-[var(--accent)]"
                  />
                )}
              </motion.span>
            );
          })}
        </div>

        {/* Status caption inside slot box */}
        {interactive && (
          <div className="mt-2.5 flex items-center gap-2 text-[11.5px] text-[var(--text-muted)]">
            {autoAdvancePending ? (
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                <Sparkles className="h-3.5 w-3.5" />
                <span>一次拼对 · 自动记为「记得」进入下一词</span>
              </span>
            ) : justFinished ? (
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                <Sparkles className="h-3.5 w-3.5" />
                <span>{mistakeCount === 0 && hintedIndices.size === 0 ? '一次拼对！' : '拼写完成'}</span>
              </span>
            ) : isMobile && !focused ? (
              <span className="text-[var(--accent)] font-medium">轻点此处唤起键盘开始拼写</span>
            ) : (
              <span>
                直接键入字母 · <span className="tabular-nums">{evaluation.completedCount}/{evaluation.editableCount}</span>
                {mistakeCount > 0 && (
                  <span className="ml-1.5 text-rose-500 dark:text-rose-400 tabular-nums">
                    · 错 {mistakeCount}
                  </span>
                )}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Micro Action Toolbar: during auto-advance shows Pause-to-view-example; otherwise Hint / Answer / Auto-Advance / Sound */}
      {interactive && (
        <div className="flex items-center justify-between gap-1.5 text-[11.5px] md:text-[12px]">
          {autoAdvancePending ? (
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-[11.5px] text-[var(--text-muted)]">
                {isMobile ? '保持键盘连续拼写中…' : '按 Space 可暂停查看例句与助记'}
              </span>
              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                onClick={(e) => {
                  e.stopPropagation();
                  pauseAutoAdvanceAndReveal(autoAdvancePending);
                }}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2.5 font-medium text-emerald-600 dark:text-emerald-300 cursor-pointer"
              >
                <Pause className="h-3 w-3" />
                <span>看例句</span>
              </motion.button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-1.5">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  disabled={justFinished}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleHintNext();
                    focusInput();
                  }}
                  title="填入下一个字母提示 (Tab)"
                  className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 font-medium transition-colors cursor-pointer disabled:opacity-45 ${
                    glass
                      ? 'border-black/8 bg-white/65 text-[var(--text-secondary)] hover:border-amber-500/45 hover:bg-amber-500/10 hover:text-amber-600 dark:border-white/14 dark:bg-white/[0.08] dark:hover:text-amber-300'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-amber-500/45 hover:text-amber-600'
                  }`}
                >
                  <Lightbulb className="h-3.5 w-3.5 text-amber-500" />
                  <span>{isMobile ? '提示' : '提示一字母'}</span>
                  <span className="hidden md:inline-flex rounded bg-black/6 dark:bg-white/10 px-1 font-mono text-[10px] text-[var(--text-muted)]">
                    Tab
                  </span>
                </motion.button>

                {isMobile && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.95 }}
                    disabled={justFinished}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSkipAnswer();
                    }}
                    title="跳过拼写并查看完整答案"
                    className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 font-medium transition-colors cursor-pointer disabled:opacity-45 ${
                      glass
                        ? 'border-black/8 bg-white/65 text-[var(--text-secondary)] active:bg-black/5 dark:border-white/14 dark:bg-white/[0.08] dark:active:bg-white/15'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5 opacity-80" />
                    <span>看答案</span>
                  </motion.button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSpellAutoAdvanceEnabled(!autoAdvanceEnabled);
                    focusInput();
                  }}
                  title={
                    autoAdvanceEnabled
                      ? '已开启连拼：一次拼对自动记为「记得」并无缝进入下一词'
                      : '已关闭连拼：拼完后停留查看例句并确认评分'
                  }
                  aria-pressed={autoAdvanceEnabled}
                  className={`inline-flex h-7 items-center gap-1 rounded-full border px-2 font-medium transition-colors cursor-pointer ${
                    autoAdvanceEnabled
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                      : 'border-[var(--border-subtle)] bg-black/[0.03] dark:bg-white/[0.05] text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                  }`}
                >
                  <Zap className="h-3 w-3" />
                  <span>连拼</span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    const next = !soundEnabled;
                    setTypingSoundEnabled(next);
                    if (next) {
                      playTypingKeySound(2);
                    }
                    focusInput();
                  }}
                  title={soundEnabled ? '关闭拼写按键音' : '开启拼写按键音'}
                  aria-pressed={soundEnabled}
                  className={`inline-flex h-7 items-center gap-1 rounded-full border px-2 font-medium transition-colors cursor-pointer ${
                    soundEnabled
                      ? 'border-[var(--accent)]/35 bg-[var(--accent)]/10 text-[var(--accent)]'
                      : 'border-[var(--border-subtle)] bg-black/[0.03] dark:bg-white/[0.05] text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                  }`}
                >
                  {soundEnabled ? (
                    <Volume2 className="h-3.5 w-3.5" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" />
                  )}
                  <span className="hidden sm:inline">按键音</span>
                </motion.button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
