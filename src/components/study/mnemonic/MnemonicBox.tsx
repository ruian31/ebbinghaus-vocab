import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence } from 'motion/react';
import { ChevronRight, Lightbulb } from 'lucide-react';
import type { AiMnemonicConfig, AiMnemonicStyle, WordItem } from '../../../types/vocab';
import { DEFAULT_AI_CONFIG } from '../../../lib/ai';
import { getActiveMnemonicIndex, getWordMnemonics } from '../../../lib/learning/mnemonics';
import { MnemonicPickerModal } from './MnemonicPickerModal';

interface MnemonicBoxProps {
  word: WordItem;
  aiConfig?: AiMnemonicConfig;
  onSelectIndex: (wordId: string, nextIndex: number) => Promise<void>;
  onAppendMnemonic: (wordId: string, text: string) => Promise<void>;
  onAppendMnemonics?: (wordId: string, texts: string[]) => Promise<void>;
  onEditMnemonicAt: (wordId: string, index: number, text: string) => Promise<void>;
  onUpdateAiStyles?: (styles: AiMnemonicStyle[]) => Promise<void>;
  onOpenAiSettings?: () => void;
}

export function MnemonicBox({
  word,
  aiConfig = DEFAULT_AI_CONFIG,
  onSelectIndex,
  onAppendMnemonic,
  onAppendMnemonics,
  onEditMnemonicAt,
  onUpdateAiStyles,
  onOpenAiSettings,
}: MnemonicBoxProps) {
  const list = getWordMnemonics(word);
  const activeIdx = getActiveMnemonicIndex(word);
  const currentText = list[activeIdx] || '';

  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [word.id]);

  return (
    <div className="pt-0.5" onClick={(e) => e.stopPropagation()}>
      {list.length > 0 ? (
        <button
          type="button"
          data-drag-passthrough="true"
          onClick={() => setOpen(true)}
          title="点击切换、编辑或 AI 生成助记"
          aria-label={
            list.length > 1
              ? `助记（第 ${activeIdx + 1}/${list.length} 条），点击切换或 AI 生成`
              : '助记，点击编辑或 AI 生成'
          }
          className="group flex w-full items-start gap-2 rounded-xl bg-amber-500/[0.06] hover:bg-amber-500/[0.10] active:bg-amber-500/[0.13] dark:bg-amber-400/[0.07] dark:hover:bg-amber-400/[0.11] dark:active:bg-amber-400/[0.14] px-3 py-2 text-left transition-colors cursor-pointer"
        >
          <span className="inline-flex h-[20px] md:h-[21px] shrink-0 items-center">
            <Lightbulb className="h-3.5 w-3.5 text-amber-500" />
          </span>
          <span className="min-w-0 flex-1 text-[12.5px] leading-[20px] md:text-[13px] md:leading-[21px] text-[var(--text-secondary)] break-words">
            {currentText}
          </span>
          <span className="inline-flex h-[20px] md:h-[21px] shrink-0 items-center gap-0.5 text-[11px] font-medium leading-none tabular-nums text-amber-700/80 group-hover:text-amber-700 dark:text-amber-300/80 dark:group-hover:text-amber-300 transition-colors">
            <span className="text-trim">
              {list.length > 1 ? `${activeIdx + 1}/${list.length}` : '编辑'}
            </span>
            <ChevronRight className="h-3 w-3 shrink-0" />
          </span>
        </button>
      ) : (
        <button
          type="button"
          data-drag-passthrough="true"
          onClick={() => setOpen(true)}
          title="添加自定义助记或使用 AI 生成"
          className="group flex w-full items-center justify-between gap-2 rounded-xl bg-black/[0.03] hover:bg-black/[0.055] active:bg-black/[0.08] dark:bg-white/[0.04] dark:hover:bg-white/[0.075] dark:active:bg-white/[0.10] px-3 py-2 text-left transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-muted)] group-hover:text-[var(--text-secondary)] transition-colors">
            <Lightbulb className="h-3.5 w-3.5 shrink-0 text-amber-500/85" />
            <span className="text-trim">添加助记 / AI 生成</span>
          </span>
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] opacity-70 group-hover:opacity-100 transition-opacity" />
        </button>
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
                onAppendMnemonics={onAppendMnemonics}
                onEditMnemonicAt={onEditMnemonicAt}
                onUpdateAiStyles={onUpdateAiStyles}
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
