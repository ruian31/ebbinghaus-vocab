import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, HelpCircle, Volume2, X } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import type { AccentType } from '../../types/vocab';
import {
  type AbilityEstimate,
  type PlacementAnswerOutcome,
  type PlacementOptionItem,
  type PlacementQuestion,
  type PlacementReadiness,
} from '../../lib/placement/placement';
import { speakWord } from '../../lib/platform/speech';
import { triggerHapticSelection } from '../../lib/platform/native';

interface PlacementQuizStepProps {
  glass: boolean;
  isMobile: boolean;
  useWebGLModal: boolean;
  question: PlacementQuestion;
  answeredCount: number;
  estimate: AbilityEstimate;
  readiness: PlacementReadiness;
  accent: AccentType;
  autoSpeak: boolean;
  hasSavedResult: boolean;
  shortcutsPaused?: boolean;
  onAnswer: (outcome: PlacementAnswerOutcome) => void;
  onRequestFinishEarly: () => void;
  onViewSavedResult: () => void;
  onClose: () => void;
}

const CORRECT_DELAY_MS = 400;
const WRONG_DELAY_MS = 820;

export function PlacementQuizStep({
  glass,
  isMobile,
  useWebGLModal,
  question,
  answeredCount,
  estimate,
  readiness,
  accent,
  autoSpeak,
  hasSavedResult,
  shortcutsPaused = false,
  onAnswer,
  onRequestFinishEarly,
  onViewSavedResult,
  onClose,
}: PlacementQuizStepProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<PlacementAnswerOutcome | null>(null);
  const advanceTimerRef = useRef<number | null>(null);
  const committedRef = useRef(false);
  const pendingOutcomeRef = useRef<PlacementAnswerOutcome | null>(null);

  const clearAdvanceTimer = useCallback(() => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearAdvanceTimer();
    committedRef.current = false;
    pendingOutcomeRef.current = null;
    setSelectedId(null);
    setOutcome(null);

    if (autoSpeak) {
      speakWord(question.word, accent);
    }

    return clearAdvanceTimer;
  }, [question.index, question.word, accent, autoSpeak, clearAdvanceTimer]);

  const flushPendingAnswer = useCallback(() => {
    if (committedRef.current || !pendingOutcomeRef.current) return;
    committedRef.current = true;
    clearAdvanceTimer();
    const nextOutcome = pendingOutcomeRef.current;
    pendingOutcomeRef.current = null;
    onAnswer(nextOutcome);
  }, [clearAdvanceTimer, onAnswer]);

  const submitChoice = useCallback(
    (choice: PlacementOptionItem | 'unknown') => {
      if (pendingOutcomeRef.current || committedRef.current) return;
      triggerHapticSelection();

      let nextOutcome: PlacementAnswerOutcome;
      if (choice === 'unknown') {
        nextOutcome = 'unknown';
        setSelectedId('__unknown__');
      } else {
        nextOutcome = choice.isCorrect ? 'correct' : 'wrong';
        setSelectedId(choice.id);
      }
      setOutcome(nextOutcome);
      pendingOutcomeRef.current = nextOutcome;

      const delay = nextOutcome === 'correct' ? CORRECT_DELAY_MS : WRONG_DELAY_MS;
      advanceTimerRef.current = window.setTimeout(() => {
        flushPendingAnswer();
      }, delay);
    },
    [flushPendingAnswer]
  );

  // 桌面快捷键：1-4 选答案、Space/0 点「不认识」、R 重播发音；反馈期按 Space/Enter 立即切题
  useEffect(() => {
    if (shortcutsPaused) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.code === 'KeyR') {
        e.preventDefault();
        speakWord(question.word, accent);
        return;
      }

      if (pendingOutcomeRef.current) {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          flushPendingAnswer();
        }
        return;
      }

      const digitMap: Record<string, number> = {
        Digit1: 0,
        Numpad1: 0,
        Digit2: 1,
        Numpad2: 1,
        Digit3: 2,
        Numpad3: 2,
        Digit4: 3,
        Numpad4: 3,
      };
      if (e.code in digitMap) {
        const opt = question.options[digitMap[e.code]];
        if (opt) {
          e.preventDefault();
          submitChoice(opt);
        }
        return;
      }

      if (e.code === 'Space' || e.code === 'Digit0' || e.code === 'Numpad0') {
        e.preventDefault();
        submitChoice('unknown');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [question, accent, shortcutsPaused, submitChoice, flushPendingAnswer]);

  const progressPercent = Math.min(98, Math.max(4, estimate.confidencePercent));
  const isLocked = outcome !== null;

  const centerStageLabel =
    question.phase === 'backtracking'
      ? '基础校验'
      : question.isLookAheadProbe
      ? '探针'
      : question.bandLabel;

  return (
    <div
      onClick={() => {
        if (isLocked) flushPendingAnswer();
      }}
      className="flex h-full flex-col overflow-hidden"
    >
      {/* Top 3px Hairline Progress Bar */}
      <div className="h-[3px] w-full shrink-0 overflow-hidden bg-black/[0.06] dark:bg-white/[0.08]">
        <motion.div
          className="h-full bg-[var(--accent)]"
          initial={false}
          animate={{ width: `${progressPercent}%` }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>

      {/* Unified Single Minimal Top Navigation */}
      <div
        className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 pt-3 pb-1 sm:px-5 sm:pt-3.5"
        style={isMobile ? { paddingTop: 'max(0.75rem, env(safe-area-inset-top))' } : undefined}
      >
        {/* Left: Quiet link to previous report if user is retaking on question 1..3 */}
        <div className="flex items-center justify-start">
          {hasSavedResult && answeredCount === 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onViewSavedResult();
              }}
              className="rounded-full px-2 py-1 text-[12px] font-medium text-[var(--text-muted)] hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.08] transition cursor-pointer"
            >
              上次报告
            </button>
          )}
        </div>

        {/* Center: Clean question count + stage */}
        <div className="flex min-w-0 items-center justify-center gap-2 text-[12.5px]">
          <span className="font-semibold tabular-nums text-[var(--text-primary)]">
            {answeredCount + 1} 题
          </span>
          <span className="opacity-30">·</span>
          <span
            className={`truncate ${
              question.phase === 'backtracking'
                ? 'font-medium text-amber-600 dark:text-amber-400'
                : 'text-[var(--text-muted)]'
            }`}
          >
            {centerStageLabel}
          </span>
        </div>

        {/* Right: Quiet secondary "提前结算" (only after rigorous readiness) + Close */}
        <div className="flex items-center justify-end gap-1.5">
          {readiness.canFinishEarly && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRequestFinishEarly();
              }}
              className={`inline-flex h-7.5 items-center rounded-full border px-2.5 text-[11.5px] font-medium active:scale-95 transition cursor-pointer ${
                glass
                  ? 'border-black/10 bg-black/[0.03] text-[var(--text-secondary)] hover:bg-black/[0.07] hover:text-[var(--text-primary)] dark:border-white/14 dark:bg-white/[0.05] dark:hover:bg-white/[0.1]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
              }`}
            >
              提前结算
            </button>
          )}
          {useWebGLModal ? (
            <GlassButton
              size="sm"
              material="clear"
              icon={<X />}
              onClick={onClose}
              aria-label="关闭"
              className="w-8 !px-0"
            />
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              aria-label="关闭"
              className={`flex h-8 w-8 items-center justify-center rounded-full active:scale-90 transition-[background-color,color,transform] cursor-pointer ${
                glass
                  ? 'text-[var(--text-secondary)] hover:bg-black/[0.06] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.1]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
              }`}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Main Centered Word & 2×2 Options Stage */}
      <div className="flex flex-1 flex-col justify-center overflow-y-auto px-5 sm:px-8">
        <AnimatePresence mode="wait">
          <motion.div
            key={`${question.index}-${question.word}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="w-full"
          >
            {/* Spacious Word Centerpiece */}
            <div className="py-5 sm:py-8 text-center">
              <h2 className="text-[34px] sm:text-[44px] font-bold leading-[1.08] tracking-[-0.03em] text-[var(--text-primary)] select-text">
                {question.word}
              </h2>

              <div className="mt-3 flex justify-center">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    speakWord(question.word, accent);
                  }}
                  title="播放发音 (R)"
                  aria-label="播放发音"
                  className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[12.5px] text-[var(--text-secondary)] active:scale-95 transition-[background-color,color,transform] cursor-pointer ${
                    glass
                      ? 'bg-black/[0.045] hover:bg-black/[0.08] dark:bg-white/[0.08] dark:hover:bg-white/[0.13]'
                      : 'bg-[var(--bg-subtle)]/80 hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  {question.phonetic && (
                    <span className="font-mono text-[12.5px]">{question.phonetic}</span>
                  )}
                  {question.phonetic && question.pos && <span className="opacity-35">·</span>}
                  {question.pos && <span className="font-medium">{question.pos}</span>}
                  <Volume2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                </button>
              </div>
            </div>

            {/* 2×2 Tactile Options Grid */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3">
              {question.options.map((opt, idx) => {
                const isSelected = selectedId === opt.id;
                const showCorrect = isLocked && opt.isCorrect;
                const showWrong = isLocked && isSelected && !opt.isCorrect;

                let stateClass: string;
                if (showCorrect) {
                  stateClass =
                    'border-emerald-500/75 bg-emerald-500/[0.12] text-emerald-700 dark:border-emerald-400/75 dark:bg-emerald-500/[0.18] dark:text-emerald-200';
                } else if (showWrong) {
                  stateClass =
                    'border-rose-500/75 bg-rose-500/[0.11] text-rose-700 dark:border-rose-400/75 dark:bg-rose-500/[0.18] dark:text-rose-200';
                } else if (isLocked) {
                  stateClass = glass
                    ? 'border-black/6 bg-white/30 text-[var(--text-muted)] opacity-45 dark:border-white/8 dark:bg-white/[0.025]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/35 text-[var(--text-muted)] opacity-45';
                } else {
                  stateClass = glass
                    ? 'border-black/8 bg-white/62 text-[var(--text-primary)] hover:border-blue-500/50 hover:bg-white/92 dark:border-white/12 dark:bg-white/[0.055] dark:hover:border-blue-400/50 dark:hover:bg-white/[0.11]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 text-[var(--text-primary)] hover:border-[var(--accent)]/60 hover:bg-[var(--bg-canvas)]';
                }

                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isLocked}
                    onClick={(e) => {
                      e.stopPropagation();
                      submitChoice(opt);
                    }}
                    className={`flex min-h-[54px] sm:min-h-[62px] w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left active:scale-[0.975] transition-[background-color,border-color,color,opacity,transform] ${
                      isLocked ? 'cursor-default' : 'cursor-pointer'
                    } ${stateClass}`}
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold tabular-nums ${
                        showCorrect
                          ? 'bg-emerald-500 text-white'
                          : showWrong
                          ? 'bg-rose-500 text-white'
                          : glass
                          ? 'bg-black/[0.06] text-[var(--text-secondary)] dark:bg-white/[0.11]'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {showCorrect ? (
                        <Check className="h-3.5 w-3.5" strokeWidth={2.8} />
                      ) : showWrong ? (
                        <X className="h-3.5 w-3.5" strokeWidth={2.8} />
                      ) : (
                        idx + 1
                      )}
                    </span>
                    <span className="text-[14.5px] font-medium leading-snug">
                      {opt.meaning}
                    </span>
                  </button>
                );
              })}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Prominent Yet Balanced "Don't Know / Skip" Action Pill */}
      <div
        className="flex shrink-0 flex-col items-center gap-2 px-5 pt-3 pb-5 sm:px-8"
        style={isMobile ? { paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' } : undefined}
      >
        <button
          type="button"
          disabled={isLocked}
          onClick={(e) => {
            e.stopPropagation();
            submitChoice('unknown');
          }}
          className={`inline-flex h-10 min-w-[180px] items-center justify-center gap-2 rounded-full border px-5 text-[13px] font-medium active:scale-[0.97] transition-[background-color,border-color,color,opacity,transform] ${
            selectedId === '__unknown__'
              ? 'border-amber-500/55 bg-amber-500/14 text-amber-700 dark:text-amber-300'
              : isLocked
              ? 'border-transparent bg-transparent text-[var(--text-muted)] opacity-40 cursor-default'
              : glass
              ? 'border-black/12 bg-black/[0.045] text-[var(--text-primary)]/85 hover:border-black/22 hover:bg-black/[0.08] dark:border-white/15 dark:bg-white/[0.07] dark:hover:border-white/25 dark:hover:bg-white/[0.12] cursor-pointer'
              : 'border-[var(--border-strong)] bg-[var(--bg-subtle)]/80 text-[var(--text-primary)]/85 hover:border-[var(--accent)]/45 hover:bg-[var(--bg-subtle)] cursor-pointer'
          }`}
        >
          <HelpCircle className="h-4 w-4 shrink-0 opacity-75" />
          <span>不认识，跳过</span>
          <span className="hidden sm:inline-flex rounded-md bg-black/[0.07] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-muted)] dark:bg-white/[0.12]">
            Space
          </span>
        </button>

        <div className="min-h-[16px] text-center text-[11px] text-[var(--text-muted)]">
          {outcome === 'wrong' || outcome === 'unknown' ? '轻点任意处立即下一题' : ''}
        </div>
      </div>
    </div>
  );
}
