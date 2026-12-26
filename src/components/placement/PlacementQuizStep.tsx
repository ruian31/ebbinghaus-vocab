import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, CheckCircle2, HelpCircle, Volume2, X } from 'lucide-react';
import type { AccentType } from '../../types/vocab';
import {
  type AbilityEstimate,
  type PlacementAnswerOutcome,
  type PlacementOptionItem,
  type PlacementQuestion,
  type PlacementReadiness,
} from '../../lib/placement';
import { speakWord } from '../../lib/speech';
import { triggerHapticSelection } from '../../lib/native';

interface PlacementQuizStepProps {
  glass: boolean;
  question: PlacementQuestion;
  answeredCount: number;
  estimate: AbilityEstimate;
  readiness: PlacementReadiness;
  accent: AccentType;
  autoSpeak: boolean;
  onAnswer: (outcome: PlacementAnswerOutcome) => void;
  onFinishEarly: () => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const CORRECT_DELAY_MS = 400;
const WRONG_DELAY_MS = 820;

export function PlacementQuizStep({
  glass,
  question,
  answeredCount,
  estimate,
  readiness,
  accent,
  autoSpeak,
  onAnswer,
  onFinishEarly,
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

  // 切题时复位状态并按偏好发音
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

  // 桌面快捷键：1-4 选答案、Space/0 选「不认识」、R 重播发音；反馈期按 Space/Enter 立即跳下一题
  useEffect(() => {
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
  }, [question, accent, submitChoice, flushPendingAnswer]);

  const progressPercent = Math.min(98, Math.max(4, estimate.confidencePercent));

  const isLocked = outcome !== null;

  const phaseBadge =
    question.phase === 'backtracking'
      ? '回退校验'
      : question.phase === 'accelerating'
      ? '加速探测'
      : question.isLookAheadProbe
      ? '前置探针'
      : question.bandLabel;

  return (
    <div
      onClick={() => {
        if (isLocked) flushPendingAnswer();
      }}
      className="flex h-full flex-col justify-between overflow-y-auto px-4 py-4 sm:px-6 sm:py-5"
    >
      {/* Top Progress Strip */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 text-[12px]">
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 font-semibold tabular-nums text-[var(--text-primary)]">
              第 {answeredCount + 1} 题
            </span>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                question.phase === 'backtracking'
                  ? 'bg-amber-500/14 text-amber-700 dark:text-amber-300'
                  : question.isLookAheadProbe
                  ? 'bg-blue-500/12 text-blue-600 dark:text-blue-300'
                  : glass
                  ? 'bg-black/[0.06] text-[var(--text-secondary)] dark:bg-white/[0.1]'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              {phaseBadge}
            </span>
          </div>

          {readiness.canFinishEarly ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFinishEarly();
              }}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-emerald-600 px-2.5 text-[11.5px] font-semibold text-white hover:bg-emerald-500 active:scale-95 transition cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>查看结果</span>
            </button>
          ) : (
            <span className="shrink-0 tabular-nums text-[11.5px] text-[var(--text-muted)]">
              精度 {estimate.confidencePercent}%
            </span>
          )}
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.1]">
          <motion.div
            className={`h-full rounded-full ${
              readiness.canFinishEarly ? 'bg-emerald-500' : 'bg-[var(--accent)]'
            }`}
            initial={false}
            animate={{ width: `${progressPercent}%` }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>

        <p className="truncate text-[11px] text-[var(--text-muted)]">{readiness.statusHint}</p>
      </div>

      {/* Main Question Stage */}
      <div className="my-auto py-4 sm:py-5">
        <AnimatePresence mode="wait">
          <motion.div
            key={`${question.index}-${question.word}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-5"
          >
            {/* Word Header */}
            <div className="flex flex-col items-center text-center">
              <h2 className="text-[30px] sm:text-[36px] font-bold tracking-tight text-[var(--text-primary)] select-text">
                {question.word}
              </h2>

              <div className="mt-2 flex items-center justify-center gap-2">
                {question.phonetic && (
                  <span className="font-mono text-[13.5px] text-[var(--text-muted)]">
                    {question.phonetic}
                  </span>
                )}
                {question.pos && (
                  <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                    {question.pos}
                  </span>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    speakWord(question.word, accent);
                  }}
                  title="播放发音 (R)"
                  aria-label="播放发音"
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-full active:scale-90 transition-[background-color,color,transform] cursor-pointer ${
                    glass
                      ? 'bg-black/[0.06] text-[var(--text-secondary)] hover:bg-[var(--accent)]/15 hover:text-[var(--accent)] dark:bg-white/[0.1]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent)]'
                  }`}
                >
                  <Volume2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* 4 Multiple Choice Options */}
            <div className="grid grid-cols-1 gap-2.5">
              {question.options.map((opt, idx) => {
                const isSelected = selectedId === opt.id;
                const showCorrect = isLocked && opt.isCorrect;
                const showWrong = isLocked && isSelected && !opt.isCorrect;

                let stateClass: string;
                if (showCorrect) {
                  stateClass =
                    'border-emerald-500/70 bg-emerald-500/[0.13] text-emerald-700 dark:border-emerald-400/70 dark:bg-emerald-500/[0.18] dark:text-emerald-200';
                } else if (showWrong) {
                  stateClass =
                    'border-rose-500/70 bg-rose-500/[0.12] text-rose-700 dark:border-rose-400/70 dark:bg-rose-500/[0.18] dark:text-rose-200';
                } else if (isLocked) {
                  stateClass = glass
                    ? 'border-black/6 bg-white/35 text-[var(--text-muted)] opacity-60 dark:border-white/8 dark:bg-white/[0.03]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/40 text-[var(--text-muted)] opacity-60';
                } else {
                  stateClass = glass
                    ? 'border-black/8 bg-white/65 text-[var(--text-primary)] hover:border-blue-500/45 hover:bg-white/90 dark:border-white/12 dark:bg-white/[0.06] dark:hover:border-blue-400/45 dark:hover:bg-white/[0.11]'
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
                    className={`flex min-h-[50px] w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left active:scale-[0.985] transition-[background-color,border-color,color,opacity,transform] ${
                      isLocked ? 'cursor-default' : 'cursor-pointer'
                    } ${stateClass}`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-lg text-[12px] font-semibold ${
                          showCorrect
                            ? 'bg-emerald-500 text-white'
                            : showWrong
                            ? 'bg-rose-500 text-white'
                            : glass
                            ? 'bg-black/[0.06] text-[var(--text-secondary)] dark:bg-white/[0.1]'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {showCorrect ? (
                          <Check className="h-3.5 w-3.5" strokeWidth={2.8} />
                        ) : showWrong ? (
                          <X className="h-3.5 w-3.5" strokeWidth={2.8} />
                        ) : (
                          OPTION_LETTERS[idx]
                        )}
                      </span>
                      <span className="text-[14.5px] font-medium leading-snug">
                        {opt.meaning}
                      </span>
                    </div>

                    <span className="hidden sm:inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded bg-black/[0.05] px-1 font-mono text-[10.5px] text-[var(--text-muted)] dark:bg-white/[0.08]">
                      {idx + 1}
                    </span>
                  </button>
                );
              })}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Bottom Explicit "I don't know" Action */}
      <div className="pt-1 space-y-2">
        <button
          type="button"
          disabled={isLocked}
          onClick={(e) => {
            e.stopPropagation();
            submitChoice('unknown');
          }}
          className={`flex h-11 w-full items-center justify-center gap-2 rounded-2xl border text-[13.5px] font-medium active:scale-[0.99] transition-[background-color,border-color,color,opacity,transform] ${
            selectedId === '__unknown__'
              ? 'border-amber-500/50 bg-amber-500/12 text-amber-700 dark:text-amber-300'
              : isLocked
              ? 'border-transparent bg-transparent text-[var(--text-muted)] opacity-50 cursor-default'
              : glass
              ? 'border-black/8 bg-black/[0.035] text-[var(--text-secondary)] hover:bg-black/[0.065] hover:text-[var(--text-primary)] dark:border-white/10 dark:bg-white/[0.05] dark:hover:bg-white/[0.09] cursor-pointer'
              : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer'
          }`}
        >
          <HelpCircle className="h-4 w-4 shrink-0" />
          <span>不认识，跳过这题</span>
          <span className="hidden sm:inline-flex rounded bg-black/[0.06] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-muted)] dark:bg-white/[0.1]">
            Space
          </span>
        </button>

        <p className="text-center text-[11.5px] text-[var(--text-muted)] min-h-[16px]">
          {outcome === 'wrong' || outcome === 'unknown'
            ? '已标出正确释义，轻点任意处可立即进入下一题'
            : '如实点击「不认识」比盲猜更能测出准确水平'}
        </p>
      </div>
    </div>
  );
}
