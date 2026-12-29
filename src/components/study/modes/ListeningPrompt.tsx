import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Eye, EyeOff, Headphones, Volume2 } from 'lucide-react';
import type { AccentType, WordItem } from '../../../types/vocab';
import { getListeningMaskSegments } from '../../../lib/learning/spelling';
import { useLiquidGlassEnabled } from '../../../lib/ui/liquidGlassMode';
import { SpeakingWaveIcon } from '../../ui/SpeakingWaveIcon';

interface ListeningPromptProps {
  word: WordItem;
  accent: AccentType;
  isSpeakingWord: boolean;
  interactive: boolean;
  revealKey: string;
  speakKey: string;
  isMobile: boolean;
  onSpeak?: () => void;
  onToggleAccent?: () => void;
}

export function ListeningPrompt({
  word,
  accent,
  isSpeakingWord,
  interactive,
  revealKey,
  speakKey,
  isMobile,
  onSpeak,
  onToggleAccent,
}: ListeningPromptProps) {
  const glass = useLiquidGlassEnabled();
  const [showPhonetic, setShowPhonetic] = useState(false);

  const maskInfo = useMemo(() => getListeningMaskSegments(word.word), [word.word]);

  return (
    <div className="flex flex-1 min-h-0 flex-col items-center justify-center gap-3.5 md:gap-4 py-2 text-center">
      {/* Tactile Listening Orb */}
      <div className="relative flex items-center justify-center">
        {interactive && isSpeakingWord && (
          <>
            <motion.span
              aria-hidden="true"
              initial={{ scale: 0.92, opacity: 0.55 }}
              animate={{ scale: 1.55, opacity: 0 }}
              transition={{ duration: 1.15, repeat: Infinity, ease: 'easeOut' }}
              className="pointer-events-none absolute h-16 w-16 md:h-20 md:w-20 rounded-full border border-[var(--accent)]/55"
            />
            <motion.span
              aria-hidden="true"
              initial={{ scale: 0.92, opacity: 0.4 }}
              animate={{ scale: 1.32, opacity: 0 }}
              transition={{ duration: 1.15, delay: 0.32, repeat: Infinity, ease: 'easeOut' }}
              className="pointer-events-none absolute h-16 w-16 md:h-20 md:w-20 rounded-full bg-[var(--accent)]/14"
            />
          </>
        )}

        <motion.button
          type="button"
          data-no-drag="true"
          disabled={!interactive}
          whileTap={interactive ? { scale: 0.93 } : undefined}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onSpeak?.();
          }}
          aria-label={isSpeakingWord ? '正在朗读单词' : '点击重播单词发音'}
          title={interactive ? `点击重播发音 (${speakKey})` : undefined}
          className={`relative z-10 flex h-16 w-16 md:h-20 md:w-20 items-center justify-center rounded-full border transition-all cursor-pointer select-none ${
            isSpeakingWord
              ? 'border-[var(--accent)]/60 bg-[var(--accent)] text-white shadow-[0_8px_24px_rgba(37,99,235,0.34)]'
              : glass
              ? 'border-black/10 dark:border-white/18 bg-white/85 dark:bg-white/12 text-[var(--accent)] shadow-[inset_0_1px_0_rgba(255,255,255,0.75),0_8px_22px_rgba(15,23,42,0.08)] hover:border-[var(--accent)]/45 hover:bg-[var(--accent)]/10 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_8px_22px_rgba(0,0,0,0.32)]'
              : 'border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--accent)] hover:border-[var(--accent)] hover:bg-[var(--accent)]/10'
          }`}
        >
          {isSpeakingWord ? (
            <SpeakingWaveIcon className="h-7 w-7 md:h-8 md:w-8 text-white" />
          ) : interactive ? (
            <Volume2 className="h-7 w-7 md:h-8 md:w-8" />
          ) : (
            <Headphones className="h-7 w-7 md:h-8 md:w-8 opacity-70" />
          )}
        </motion.button>
      </div>

      {/* Masked letter silhouette */}
      <div className="flex flex-col items-center gap-1.5">
        <div
          aria-hidden="true"
          className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 px-2"
        >
          {maskInfo.segments.map((len, segIdx) => {
            const dotCount = Math.min(len, 14);
            return (
              <span key={segIdx} className="inline-flex items-center gap-1">
                {Array.from({ length: dotCount }, (_, dotIdx) => (
                  <span
                    key={dotIdx}
                    className="h-1.5 w-1.5 rounded-full bg-[var(--text-muted)]/45"
                  />
                ))}
                {len > 14 && (
                  <span className="text-[11px] font-mono text-[var(--text-muted)]">+{len - 14}</span>
                )}
              </span>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 text-[12px] text-[var(--text-muted)]">
          <span className="tabular-nums">
            {maskInfo.totalLetters} 个字母{word.pos ? ` · [${word.pos}]` : ''}
          </span>

          {interactive && (
            <>
              <span className="opacity-45">·</span>
              <button
                type="button"
                data-no-drag="true"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleAccent?.();
                }}
                className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-black/[0.03] dark:bg-white/[0.06] px-2 py-0.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)]/45 hover:text-[var(--accent)] transition-colors cursor-pointer"
                title="点击切换美音/英音并重播"
              >
                {accent === 'en-US' ? '美音' : '英音'}
              </button>

              {word.phonetic && (
                <button
                  type="button"
                  data-no-drag="true"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowPhonetic((prev) => !prev);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-black/[0.03] dark:bg-white/[0.06] px-2 py-0.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)]/45 hover:text-[var(--accent)] transition-colors cursor-pointer"
                >
                  {showPhonetic ? (
                    <>
                      <EyeOff className="h-3 w-3" />
                      <span>隐藏音标</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3 w-3" />
                      <span>音标提示</span>
                    </>
                  )}
                </button>
              )}
            </>
          )}
        </div>

        {interactive && showPhonetic && word.phonetic && (
          <motion.span
            initial={{ opacity: 0, y: -3 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-0.5 rounded-lg bg-black/[0.04] dark:bg-white/[0.07] px-2.5 py-0.5 font-mono text-[13px] text-[var(--text-secondary)]"
          >
            {word.phonetic}
          </motion.span>
        )}
      </div>

      {/* Bottom Hint */}
      {interactive && (
        <p className="text-[12px] md:text-[13px] text-[var(--text-muted)] opacity-75">
          {isMobile
            ? '听发音回忆拼写与释义，轻点屏幕揭晓'
            : `按 ${speakKey} 重播发音 · 点击或按 ${revealKey} 揭晓单词与释义`}
        </p>
      )}
    </div>
  );
}
