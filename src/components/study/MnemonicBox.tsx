import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, Lightbulb } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import type { WordItem } from '../../types/vocab';
import { getActiveMnemonicIndex, getWordMnemonics } from '../../lib/mnemonics';
import { MnemonicPickerModal } from './MnemonicPickerModal';

interface MnemonicBoxProps {
  word: WordItem;
  onSelectIndex: (wordId: string, nextIndex: number) => Promise<void>;
  onAppendMnemonic: (wordId: string, text: string) => Promise<void>;
  onEditMnemonicAt: (wordId: string, index: number, text: string) => Promise<void>;
}

export function MnemonicBox({
  word,
  onSelectIndex,
  onAppendMnemonic,
  onEditMnemonicAt,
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
        <motion.button
          type="button"
          whileTap={{ scale: 0.99 }}
          onClick={() => setOpen(true)}
          className="group w-full rounded-2xl border border-amber-500/28 bg-amber-500/[0.08] hover:bg-amber-500/[0.13] dark:bg-amber-400/[0.09] dark:hover:bg-amber-400/[0.14] backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] px-3.5 py-2.5 text-left transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="inline-flex h-5 items-center gap-1.5 text-[12px] font-medium text-amber-700 dark:text-amber-300">
              <Lightbulb className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              <span className="text-trim">助记</span>
            </span>
            <span className="inline-flex h-6 items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/15 px-2.5 text-[11px] font-medium text-amber-700 dark:text-amber-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] group-hover:bg-amber-500/22 transition-colors">
              <span className="text-trim">
                {list.length > 1 ? `切换助记 · ${activeIdx + 1}/${list.length}` : '编辑 / 添加'}
              </span>
              <ChevronDown className="h-3 w-3 shrink-0" />
            </span>
          </div>
          <p className="text-[12.5px] leading-relaxed text-[var(--text-secondary)] break-words line-clamp-2">
            {currentText}
          </p>
        </motion.button>
      ) : (
        <GlassButton
          size="sm"
          material="clear"
          icon={<Lightbulb className="text-amber-500" />}
          iconPosition="start"
          onClick={() => setOpen(true)}
        >
          添加我的助记
        </GlassButton>
      )}

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <MnemonicPickerModal
                word={word}
                onSelectIndex={onSelectIndex}
                onAppendMnemonic={onAppendMnemonic}
                onEditMnemonicAt={onEditMnemonicAt}
                onClose={() => setOpen(false)}
              />
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}
