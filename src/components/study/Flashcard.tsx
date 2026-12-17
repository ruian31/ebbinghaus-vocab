import { forwardRef, type CSSProperties, type HTMLAttributes } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Volume2 } from 'lucide-react';
import type { AccentType, ShortcutMap, WordItem } from '../../types/vocab';
import { DEFAULT_SHORTCUTS, formatKeyCode } from '../../lib/shortcuts';
import { getRetryProgress } from '../../lib/ebbinghaus';
import { MnemonicBox } from './MnemonicBox';

export type CardTone = 'error' | 'warn' | 'info' | 'success';

export interface FlashcardStamp {
  text: string;
  tone: CardTone;
  align: 'left' | 'right';
  opacity: number;
}

export interface FlashcardProps
  extends Omit<HTMLAttributes<HTMLDivElement>, 'style' | 'className'> {
  word: WordItem;
  completedCount: number;
  totalCount: number;
  revealed: boolean;
  accent: AccentType;
  shortcuts: ShortcutMap;
  interactive?: boolean;
  dimBody?: boolean;
  stamp?: FlashcardStamp | null;
  className?: string;
  style?: CSSProperties;
  onReveal?: () => void;
  onSpeak?: () => void;
  onToggleAccent?: () => void;
  onSelectMnemonicIndex?: (wordId: string, nextIndex: number) => Promise<void>;
  onAppendMnemonic?: (wordId: string, text: string) => Promise<void>;
  onEditMnemonicAt?: (wordId: string, index: number, text: string) => Promise<void>;
}

const STAMP_TONE_CLASS: Record<CardTone, string> = {
  error:
    'border-rose-500/55 bg-rose-50/92 text-rose-600 dark:border-rose-400/55 dark:bg-rose-950/88 dark:text-rose-300',
  warn:
    'border-amber-500/55 bg-amber-50/92 text-amber-700 dark:border-amber-400/55 dark:bg-amber-950/88 dark:text-amber-300',
  info:
    'border-blue-500/55 bg-blue-50/92 text-blue-600 dark:border-blue-400/55 dark:bg-blue-950/88 dark:text-blue-300',
  success:
    'border-emerald-500/55 bg-emerald-50/92 text-emerald-600 dark:border-emerald-400/55 dark:bg-emerald-950/88 dark:text-emerald-300',
};

const NOOP_ASYNC = async () => {};

export const Flashcard = forwardRef<HTMLDivElement, FlashcardProps>(function Flashcard(
  {
    word,
    completedCount,
    totalCount,
    revealed,
    accent,
    shortcuts,
    interactive = true,
    dimBody = false,
    stamp = null,
    className = '',
    style,
    onReveal,
    onSpeak,
    onToggleAccent,
    onSelectMnemonicIndex,
    onAppendMnemonic,
    onEditMnemonicAt,
    ...rest
  },
  ref
) {
  const safeShortcuts = shortcuts ?? DEFAULT_SHORTCUTS;
  const revealKey = formatKeyCode(safeShortcuts.reveal);
  const speakKey = formatKeyCode(safeShortcuts.speak);

  const retryProgress = getRetryProgress(word);
  const stageBadge = word.inSessionRetry
    ? '本轮巩固'
    : word.stage === 0
    ? '新词学习'
    : `第 ${word.stage} 阶段`;

  const displayProgress = `${Math.min(completedCount + 1, Math.max(1, totalCount))} / ${Math.max(1, totalCount)}`;

  return (
    <div
      ref={ref}
      style={style}
      aria-hidden={!interactive || undefined}
      className={`relative flex h-[388px] md:h-[420px] w-full flex-col overflow-hidden rounded-[20px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-6 md:px-9 md:py-8 shadow-[var(--card-shadow)] will-change-transform select-none ${
        interactive ? (revealed ? 'cursor-grab' : 'cursor-pointer') : 'pointer-events-none'
      } ${className}`}
      {...rest}
    >
      {/* Dynamic Corner Action Stamp (shown on drag / button hover / exit flight) */}
      {stamp && stamp.opacity > 0.01 && (
        <div
          data-role="stamp"
          style={{
            opacity: stamp.opacity,
            transform: `rotate(${stamp.align === 'left' ? -4 : 4}deg)`,
          }}
          className={`pointer-events-none absolute top-4 ${
            stamp.align === 'left' ? 'left-5 md:left-7' : 'right-5 md:right-7'
          } z-30 rounded-lg border-[1.5px] px-2.5 py-1 text-[12px] font-bold tracking-wide shadow-xs backdrop-blur-xs transition-opacity duration-75 ${
            STAMP_TONE_CLASS[stamp.tone]
          }`}
        >
          {stamp.text}
        </div>
      )}

      {/* Card Top Meta */}
      <div className="mb-3 flex items-center justify-between text-[12.5px] text-[var(--text-muted)]">
        <span>
          {stageBadge} · {displayProgress}
        </span>
        {word.inSessionRetry && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-amber-600 dark:text-amber-400">
            {retryProgress.target > 1 ? (
              <>
                <span className="inline-flex items-center gap-1">
                  {Array.from({ length: retryProgress.target }, (_, idx) => (
                    <span
                      key={idx}
                      className={`h-1.5 w-1.5 rounded-full ${
                        idx < retryProgress.done
                          ? 'bg-emerald-500 dark:bg-emerald-400'
                          : 'bg-amber-500/35 dark:bg-amber-400/35'
                      }`}
                    />
                  ))}
                </span>
                <span>
                  巩固 {retryProgress.done}/{retryProgress.target}
                </span>
              </>
            ) : (
              '短期重现'
            )}
          </span>
        )}
      </div>

      {/* Main Word */}
      <h1 className="text-[31px] md:text-[36px] font-bold tracking-[-0.025em] leading-[1.15] text-[var(--text-primary)] break-words">
        {word.word}
      </h1>

      {/* Phonetic + POS + US/UK Audio Pill */}
      <div className="mt-2.5 flex flex-wrap items-center gap-2.5 text-[14px] text-[var(--text-secondary)]">
        {word.phonetic && <span className="font-mono text-[13.5px]">{word.phonetic}</span>}
        {word.phonetic && word.pos && <span className="text-[var(--text-muted)]">·</span>}
        {word.pos && <span>[{word.pos}]</span>}

        <div className="inline-flex h-6 items-center overflow-hidden rounded-md border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[12px] leading-none">
          <motion.button
            type="button"
            tabIndex={interactive ? 0 : -1}
            whileTap={interactive ? { scale: 0.93 } : undefined}
            onClick={(e) => {
              e.stopPropagation();
              onToggleAccent?.();
            }}
            title="点击切换美音/英音"
            className="inline-flex h-full items-center px-2 font-medium leading-none text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            {accent === 'en-US' ? '美/英' : '英/美'}
          </motion.button>
          <span className="h-3.5 w-[1px] bg-[var(--border-strong)]" />
          <motion.button
            type="button"
            tabIndex={interactive ? 0 : -1}
            whileTap={interactive ? { scale: 0.88 } : undefined}
            onClick={(e) => {
              e.stopPropagation();
              onSpeak?.();
            }}
            aria-label="朗读单词"
            title={`朗读发音 (${speakKey})`}
            className="inline-flex h-full items-center justify-center px-2 text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors cursor-pointer"
          >
            <Volume2 className="h-3.5 w-3.5" />
          </motion.button>
        </div>
      </div>

      {/* Hairline Divider */}
      <div className="my-5 h-[1px] w-full shrink-0 bg-[var(--border-subtle)]" />

      {/* Meaning, Example & Multi-Mnemonic Selector (Fixed-Height Region -> Zero RatingBar Jump) */}
      <div
        className={`flex flex-1 min-h-0 flex-col justify-center overflow-y-auto pr-0.5 transition-opacity duration-200 ${
          dimBody ? 'opacity-25' : 'opacity-100'
        }`}
      >
        <AnimatePresence mode="wait" initial={false}>
          {revealed ? (
            <motion.div
              key="revealed"
              initial={interactive ? { opacity: 0, y: 5 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -3 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className="my-auto space-y-3"
            >
              <p className="text-[16px] md:text-[17px] font-medium leading-relaxed text-[var(--text-primary)] line-clamp-2">
                {word.meaning}
              </p>

              {word.example && (
                <div className="space-y-0.5">
                  <p className="text-[13.5px] md:text-[14px] italic leading-relaxed text-[var(--text-secondary)] line-clamp-2">
                    {word.example}
                  </p>
                  {word.exampleCn && (
                    <p className="text-[12.5px] md:text-[13px] text-[var(--text-muted)] line-clamp-1">
                      （{word.exampleCn}）
                    </p>
                  )}
                </div>
              )}

              {interactive ? (
                <MnemonicBox
                  word={word}
                  onSelectIndex={onSelectMnemonicIndex ?? NOOP_ASYNC}
                  onAppendMnemonic={onAppendMnemonic ?? NOOP_ASYNC}
                  onEditMnemonicAt={onEditMnemonicAt ?? NOOP_ASYNC}
                />
              ) : null}
            </motion.div>
          ) : (
            <motion.div
              key="hidden"
              initial={interactive ? { opacity: 0 } : false}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.12 }}
              className="flex h-full min-h-[140px] flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)]/60 py-4 text-center"
            >
              <span className="text-[14px] font-medium text-[var(--text-secondary)]">
                点击或按 {revealKey} 翻开
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
});
