import { useState } from 'react';
import { motion } from 'motion/react';
import { Check, Lightbulb, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { WordItem } from '../../types/vocab';
import { getActiveMnemonicIndex, getWordMnemonics } from '../../lib/mnemonics';
import { SPRING_MODAL } from '../../lib/motion';

interface MnemonicPickerModalProps {
  word: WordItem;
  onSelectIndex: (wordId: string, index: number) => Promise<void>;
  onAppendMnemonic: (wordId: string, text: string) => Promise<void>;
  onEditMnemonicAt: (wordId: string, index: number, text: string) => Promise<void>;
  onClose: () => void;
}

export function MnemonicPickerModal({
  word,
  onSelectIndex,
  onAppendMnemonic,
  onEditMnemonicAt,
  onClose,
}: MnemonicPickerModalProps) {
  const list = getWordMnemonics(word);
  const activeIdx = getActiveMnemonicIndex(word);

  const [newText, setNewText] = useState('');
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState('');

  const handleChoose = async (idx: number) => {
    await onSelectIndex(word.id, idx);
    onClose();
  };

  const handleAdd = async () => {
    if (!newText.trim()) return;
    await onAppendMnemonic(word.id, newText);
    setNewText('');
    onClose();
  };

  const handleSaveEdit = async (idx: number) => {
    await onEditMnemonicAt(word.id, idx, editDraft);
    setEditingIdx(null);
    setEditDraft('');
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px] sm:p-4"
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        initial={{ opacity: 0, y: 24, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 18, scale: 0.98 }}
        transition={SPRING_MODAL}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[82vh] w-full sm:max-w-lg flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-[15.5px] font-semibold text-[var(--text-primary)]">
              <Lightbulb className="h-4 w-4 shrink-0 text-amber-500" />
              <span className="text-trim truncate py-[3px]">{word.word} · 选择助记</span>
            </h3>
            <p className="mt-1 text-[12px] text-[var(--text-muted)]">
              点击任意一条即可设为该词的首选助记，共 {list.length} 条可选
            </p>
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={onClose}
            aria-label="关闭"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </motion.button>
        </div>

        {/* Candidate List */}
        <div className="scroll-stable flex-1 space-y-2.5 overflow-y-auto p-4 sm:p-5">
          {list.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-[var(--text-muted)]">
              暂无内置助记，在下方写一条属于你的记忆方法吧
            </div>
          ) : (
            list.map((item, idx) => {
              const isSelected = idx === activeIdx;
              const isEditing = editingIdx === idx;

              if (isEditing) {
                return (
                  <div
                    key={`edit-${idx}`}
                    className="rounded-xl border border-[var(--accent)] bg-[var(--bg-canvas)] p-3 space-y-2.5"
                  >
                    <textarea
                      autoFocus
                      rows={2}
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleSaveEdit(idx);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setEditingIdx(null);
                        }
                      }}
                      className="w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-[var(--text-primary)] outline-none"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingIdx(null)}
                        className="inline-flex h-7 items-center rounded-lg border border-[var(--border-strong)] px-3 text-[12px] leading-none text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(idx)}
                        className="inline-flex h-7 items-center rounded-lg bg-[var(--accent)] px-3 text-[12px] font-medium leading-none text-white hover:opacity-92 cursor-pointer"
                      >
                        保存修改
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <motion.div
                  key={`${idx}-${item}`}
                  whileTap={{ scale: 0.99 }}
                  onClick={() => void handleChoose(idx)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void handleChoose(idx);
                    }
                  }}
                  className={`group flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-amber-500/45 bg-amber-500/[0.09] dark:bg-amber-400/[0.10]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 hover:border-[var(--border-strong)] hover:bg-[var(--bg-canvas)]'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-medium leading-none tabular-nums ${
                        isSelected
                          ? 'border-amber-500 bg-amber-500 text-white'
                          : 'border-[var(--border-strong)] text-[var(--text-muted)]'
                      }`}
                    >
                      {isSelected ? (
                        <Check className="h-3 w-3" strokeWidth={2.5} />
                      ) : (
                        <span className="text-trim">{idx + 1}</span>
                      )}
                    </span>
                    <p className="text-[13.5px] leading-[1.55] text-[var(--text-primary)] break-words">
                      {item}
                    </p>
                  </div>

                  <div
                    className="flex shrink-0 items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setEditingIdx(idx);
                        setEditDraft(item);
                      }}
                      title="编辑此条助记"
                      aria-label="编辑此条助记"
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onEditMnemonicAt(word.id, idx, '')}
                      title="删除此条助记"
                      aria-label="删除此条助记"
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-rose-500/12 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </motion.div>
              );
            })
          )}
        </div>

        {/* Bottom Append Custom Mnemonic Bar */}
        <div className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-4 safe-bottom">
          <div className="flex items-center gap-2">
            <input
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleAdd();
                }
              }}
              placeholder="新增一条自己的词根、谐音或画面联想助记..."
              className="h-9 min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-[13px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)] transition-colors"
            />
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              disabled={!newText.trim()}
              onClick={() => void handleAdd()}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-xl bg-[var(--accent)] px-3.5 text-[13px] font-medium leading-none text-white hover:opacity-92 disabled:opacity-45 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">添加</span>
            </motion.button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
