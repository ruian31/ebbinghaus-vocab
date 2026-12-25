import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { motion } from 'motion/react';
import { Lightbulb, Sparkles, Volume2, VolumeX } from 'lucide-react';
import type { WordItem } from '../../types/vocab';
import {
  buildSpellingEvaluation,
  extractEditableLetters,
  matchNextSpellingChar,
  type SpellingResultSummary,
} from '../../lib/spelling';
import {
  isTypingSoundEnabled,
  playTypingCompleteSound,
  playTypingErrorSound,
  playTypingHintSound,
  playTypingKeySound,
  setTypingSoundEnabled,
  subscribeTypingSound,
} from '../../lib/sound';
import { triggerHapticImpact, triggerHapticNotification } from '../../lib/native';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import { useIsMobile } from '../../hooks/useIsMobile';

interface SpellingPracticeProps {
  word: WordItem;
  interactive: boolean;
  onComplete: (summary: SpellingResultSummary) => void;
  onRevealAnswer: () => void;
  onSpeak?: () => void;
}

export function SpellingPractice({
  word,
  interactive,
  onComplete,
  onRevealAnswer,
  onSpeak,
}: SpellingPracticeProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const soundEnabled = useSyncExternalStore(
    subscribeTypingSound,
    isTypingSoundEnabled,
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
  const [focused, setFocused] = useState(false);
  const [justFinished, setJustFinished] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const wrongTimerRef = useRef<number | null>(null);
  const finishTimerRef = useRef<number | null>(null);
  const completedRef = useRef(0);
  const hintedRef = useRef<Set<number>>(new Set());
  const mistakesRef = useRef(0);
  const finishedRef = useRef(false);
  const wrongNonceRef = useRef(0);

  const editableLetters = useMemo(() => extractEditableLetters(word.word), [word.word]);
  const editableTotal = editableLetters.length;

  // Reset state cleanly whenever the word changes
  useEffect(() => {
    completedRef.current = 0;
    hintedRef.current = new Set();
    mistakesRef.current = 0;
    finishedRef.current = false;
    setCompletedCount(0);
    setHintedIndices(new Set());
    setMistakeCount(0);
    setWrongFlash(null);
    setJustFinished(false);
    if (wrongTimerRef.current !== null) {
      window.clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = null;
    }
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  }, [word.id, word.reviewCount]);

  useEffect(() => {
    return () => {
      if (wrongTimerRef.current !== null) {
        window.clearTimeout(wrongTimerRef.current);
      }
      if (finishTimerRef.current !== null) {
        window.clearTimeout(finishTimerRef.current);
      }
    };
  }, []);

  // Desktop: auto-focus hidden input so typing starts immediately with zero clicks
  useEffect(() => {
    if (!interactive || isMobile) return;
    const id = window.requestAnimationFrame(() => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      inputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(id);
  }, [interactive, isMobile, word.id, word.reviewCount]);

  const finishWord = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setJustFinished(true);
    playTypingCompleteSound();
    triggerHapticNotification('success');
    onSpeak?.();

    const summary: SpellingResultSummary = {
      wordId: word.id,
      mistakes: mistakesRef.current,
      hints: hintedRef.current.size,
      perfect: mistakesRef.current === 0 && hintedRef.current.size === 0,
      skipped: false,
    };

    finishTimerRef.current = window.setTimeout(() => {
      finishTimerRef.current = null;
      onComplete(summary);
    }, 260);
  }, [word.id, onComplete, onSpeak]);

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
      if (e.isComposing || finishedRef.current) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;

      const target = e.target as HTMLElement | null;
      const isOwnInput = target === inputRef.current;

      // Respect other inputs/textareas (e.g. search or mnemonic editor if open)
      if (
        target &&
        !isOwnInput &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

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
        onRevealAnswer();
        return;
      }

      if (e.key === 'Escape') {
        inputRef.current?.blur();
        return;
      }

      if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
        return;
      }

      // If focus is inside our hidden input, let onChange handle characters (prevents double-processing & supports mobile IME/Gboard)
      if (isOwnInput) return;

      if (e.key.length === 1 && /^[a-zA-Z]$/.test(e.key)) {
        e.preventDefault();
        processChar(e.key);
        inputRef.current?.focus({ preventScroll: true });
      }
    };

    window.addEventListener('keydown', handleWindowKeyDown);
    return () => window.removeEventListener('keydown', handleWindowKeyDown);
  }, [interactive, handleHintNext, handleBackspace, processChar, onRevealAnswer, onSpeak]);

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

  // Responsive slot sizing so short words look bold & crisp while 18-letter words fit cleanly
  const slotSizeClass =
    editableTotal <= 9
      ? 'h-9 min-w-[27px] px-1 text-[20px] md:h-11 md:min-w-[34px] md:text-[24px]'
      : editableTotal <= 14
      ? 'h-8 min-w-[22px] px-0.5 text-[17px] md:h-10 md:min-w-[28px] md:text-[20px]'
      : 'h-7 min-w-[18px] px-0.5 text-[14px] md:h-8.5 md:min-w-[22px] md:text-[17px]';

  const focusInput = () => {
    if (!interactive) return;
    inputRef.current?.focus({ preventScroll: true });
  };

  return (
    <div
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        focusInput();
      }}
      className="flex flex-1 min-h-0 flex-col justify-between gap-2.5 py-0.5 cursor-text"
    >
      {/* Hidden native input for seamless desktop + mobile soft keyboard input */}
      {interactive && (
        <input
          ref={inputRef}
          type="text"
          inputMode="text"
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          aria-label={`拼写单词：${word.meaning}`}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => {
            const val = e.target.value;
            e.target.value = '';
            if (!val) return;
            for (const ch of val) {
              if (finishedRef.current) break;
              processChar(ch);
            }
          }}
          className="sr-only"
        />
      )}

      {/* Per-letter Highlight Slot Grid */}
      <div
        className={`relative flex flex-1 min-h-[82px] md:min-h-[112px] flex-col items-center justify-center rounded-2xl border px-3 py-3 transition-colors ${
          justFinished
            ? 'border-emerald-500/50 bg-emerald-500/[0.08] dark:border-emerald-400/50 dark:bg-emerald-500/[0.12]'
            : focused && interactive
            ? glass
              ? 'border-[var(--accent)]/35 bg-white/45 dark:bg-white/[0.04]'
              : 'border-[var(--accent)]/40 bg-[var(--bg-canvas)]/70'
            : 'border-dashed border-[var(--border-strong)] bg-black/[0.02] dark:bg-white/[0.025]'
        }`}
      >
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
            {justFinished ? (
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

      {/* Micro Action Toolbar: Hint + Sound Toggle */}
      {interactive && (
        <div className="flex items-center justify-between gap-2 text-[11.5px] md:text-[12px]">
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
              className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 font-medium transition-colors cursor-pointer disabled:opacity-45 ${
                glass
                  ? 'border-black/8 bg-white/65 text-[var(--text-secondary)] hover:border-amber-500/45 hover:bg-amber-500/10 hover:text-amber-600 dark:border-white/14 dark:bg-white/[0.08] dark:hover:text-amber-300'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-amber-500/45 hover:text-amber-600'
              }`}
            >
              <Lightbulb className="h-3.5 w-3.5 text-amber-500" />
              <span>提示一字母</span>
              <span className="hidden md:inline-flex rounded bg-black/6 dark:bg-white/10 px-1 font-mono text-[10px] text-[var(--text-muted)]">
                Tab
              </span>
            </motion.button>
          </div>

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
            className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 font-medium transition-colors cursor-pointer ${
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
            <span>按键音</span>
          </motion.button>
        </div>
      )}
    </div>
  );
}
