import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, Lightbulb, Loader2, Sparkles } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import type { AiMnemonicConfig, WordItem } from '../../types/vocab';
import { DEFAULT_AI_CONFIG } from '../../lib/aiMnemonic';
import { getActiveMnemonicIndex, getWordMnemonics } from '../../lib/mnemonics';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import { useAiMnemonicGenerator } from '../../hooks/useAiMnemonicGenerator';
import { MnemonicPickerModal } from './MnemonicPickerModal';

interface MnemonicBoxProps {
  word: WordItem;
  aiConfig?: AiMnemonicConfig;
  onSelectIndex: (wordId: string, nextIndex: number) => Promise<void>;
  onAppendMnemonic: (wordId: string, text: string) => Promise<void>;
  onAppendMnemonics?: (wordId: string, texts: string[]) => Promise<void>;
  onEditMnemonicAt: (wordId: string, index: number, text: string) => Promise<void>;
  onOpenAiSettings?: () => void;
}

export function MnemonicBox({
  word,
  aiConfig = DEFAULT_AI_CONFIG,
  onSelectIndex,
  onAppendMnemonic,
  onAppendMnemonics,
  onEditMnemonicAt,
  onOpenAiSettings,
}: MnemonicBoxProps) {
  const glass = useLiquidGlassEnabled();
  const list = getWordMnemonics(word);
  const activeIdx = getActiveMnemonicIndex(word);
  const currentText = list[activeIdx] || '';

  const [open, setOpen] = useState(false);

  const appendBatch = async (wordId: string, texts: string[]) => {
    if (onAppendMnemonics) {
      await onAppendMnemonics(wordId, texts);
      return;
    }
    for (let i = texts.length - 1; i >= 0; i--) {
      await onAppendMnemonic(wordId, texts[i]);
    }
  };

  const ai = useAiMnemonicGenerator({
    aiConfig,
    wordId: word.id,
    onAppendMnemonics: appendBatch,
  });

  useEffect(() => {
    setOpen(false);
  }, [word.id]);

  const handleQuickGenerate = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (ai.generating) return;
    void ai.generate(word);
  };

  return (
    <div className="pt-0.5 space-y-1.5" onClick={(e) => e.stopPropagation()}>
      {list.length > 0 ? (
        <div
          role="button"
          tabIndex={0}
          data-drag-passthrough="true"
          onClick={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setOpen(true);
            }
          }}
          className={
            glass
              ? 'group w-full rounded-2xl border border-amber-500/28 bg-amber-500/[0.08] hover:bg-amber-500/[0.13] dark:bg-amber-400/[0.09] dark:hover:bg-amber-400/[0.14] backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] px-3.5 py-2.5 text-left transition-colors cursor-pointer'
              : 'group w-full rounded-xl border border-amber-500/22 bg-amber-500/[0.06] hover:bg-amber-500/[0.10] dark:bg-amber-400/[0.07] dark:hover:bg-amber-400/[0.11] px-3.5 py-2.5 text-left transition-colors cursor-pointer'
          }
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="inline-flex h-5 items-center gap-1.5 text-[12px] font-medium text-amber-700 dark:text-amber-300">
              <Lightbulb className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              <span className="text-trim">助记</span>
            </span>

            <div className="flex items-center gap-1.5">
              {ai.ready && (
                <button
                  type="button"
                  data-no-drag="true"
                  disabled={ai.generating}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={handleQuickGenerate}
                  title="AI 一键生成新助记"
                  aria-label="AI 一键生成新助记"
                  className={
                    glass
                      ? 'inline-flex h-6 items-center gap-1 rounded-full border border-blue-500/30 bg-blue-500/14 px-2 text-[11px] font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-500/22 disabled:opacity-60 transition-colors cursor-pointer'
                      : 'inline-flex h-6 items-center gap-1 rounded-md border border-[var(--accent)]/25 bg-[var(--accent-soft)] px-2 text-[11px] font-medium text-[var(--accent)] hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer'
                  }
                >
                  {ai.generating ? (
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                  ) : (
                    <Sparkles className="h-3 w-3 shrink-0" />
                  )}
                  <span className="text-trim">{ai.generating ? '生成中' : 'AI 生成'}</span>
                </button>
              )}

              <span
                className={
                  glass
                    ? 'inline-flex h-6 items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/15 px-2.5 text-[11px] font-medium text-amber-700 dark:text-amber-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] group-hover:bg-amber-500/22 transition-colors'
                    : 'inline-flex h-6 items-center gap-1 rounded-md bg-amber-500/12 px-2 text-[11px] font-medium text-amber-700 dark:text-amber-300 group-hover:bg-amber-500/20 transition-colors'
                }
              >
                <span className="text-trim">
                  {list.length > 1 ? `切换助记 · ${activeIdx + 1}/${list.length}` : '编辑 / 添加'}
                </span>
                <ChevronDown className="h-3 w-3 shrink-0" />
              </span>
            </div>
          </div>
          <p className="text-[12.5px] leading-relaxed text-[var(--text-secondary)] break-words line-clamp-2">
            {currentText}
          </p>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {glass ? (
            <>
              <GlassButton
                size="sm"
                material="clear"
                data-drag-passthrough="true"
                icon={<Lightbulb className="text-amber-500" />}
                iconPosition="start"
                onClick={() => setOpen(true)}
              >
                添加我的助记
              </GlassButton>
              {ai.ready && (
                <GlassButton
                  size="sm"
                  material="tinted"
                  data-no-drag="true"
                  disabled={ai.generating}
                  icon={
                    ai.generating ? (
                      <Loader2 className="animate-spin" />
                    ) : (
                      <Sparkles />
                    )
                  }
                  iconPosition="start"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={handleQuickGenerate}
                  className="bg-blue-600 text-white"
                >
                  {ai.generating ? '生成中...' : 'AI 生成助记'}
                </GlassButton>
              )}
            </>
          ) : (
            <>
              <motion.button
                type="button"
                data-drag-passthrough="true"
                whileTap={{ scale: 0.97 }}
                onClick={() => setOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-dashed border-[var(--border-strong)] px-3 text-[12px] leading-none text-[var(--text-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
              >
                <Lightbulb className="h-3.5 w-3.5 shrink-0" />
                <span className="text-trim">添加我的助记</span>
              </motion.button>
              {ai.ready && (
                <motion.button
                  type="button"
                  data-no-drag="true"
                  whileTap={{ scale: 0.97 }}
                  disabled={ai.generating}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={handleQuickGenerate}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-3 text-[12px] font-medium leading-none text-[var(--accent)] hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer"
                >
                  {ai.generating ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="text-trim">{ai.generating ? '生成中...' : 'AI 生成助记'}</span>
                </motion.button>
              )}
            </>
          )}
        </div>
      )}

      {!glass && ai.error && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/25 bg-rose-500/[0.07] px-2.5 py-1.5 text-[11.5px] text-rose-600 dark:text-rose-400">
          <span className="truncate">{ai.error}</span>
          <button
            type="button"
            onClick={ai.clearError}
            className="shrink-0 text-[11px] underline cursor-pointer"
          >
            关闭
          </button>
        </div>
      )}

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <MnemonicPickerModal
                word={word}
                aiConfig={aiConfig}
                onSelectIndex={onSelectIndex}
                onAppendMnemonic={onAppendMnemonic}
                onAppendMnemonics={appendBatch}
                onEditMnemonicAt={onEditMnemonicAt}
                onOpenAiSettings={() => {
                  setOpen(false);
                  onOpenAiSettings?.();
                }}
                onClose={() => setOpen(false)}
              />
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}
