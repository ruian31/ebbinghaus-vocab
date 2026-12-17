import { useRef, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { X } from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import type { WordItem } from '../../types/vocab';
import { SPRING_MODAL } from '../../lib/motion';
import { useGlassReady } from '../../hooks/useGlassReady';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';

interface WordFormModalProps {
  initial?: WordItem | null;
  onClose: () => void;
  onSubmit: (data: {
    word: string;
    phonetic: string;
    pos: string;
    meaning: string;
    example: string;
    exampleCn: string;
    mnemonic: string;
  }) => Promise<void>;
}

export function WordFormModal({ initial, onClose, onSubmit }: WordFormModalProps) {
  const glass = useLiquidGlassEnabled();
  const [word, setWord] = useState(initial?.word || '');
  const [phonetic, setPhonetic] = useState(initial?.phonetic || '');
  const [pos, setPos] = useState(initial?.pos || '');
  const [meaning, setMeaning] = useState(initial?.meaning || '');
  const [example, setExample] = useState(initial?.example || '');
  const [exampleCn, setExampleCn] = useState(initial?.exampleCn || '');
  const [mnemonic, setMnemonic] = useState(initial?.mnemonic || '');
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const glassReady = useGlassReady(dialogRef);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!word.trim() || !meaning.trim()) return;
    setSaving(true);
    try {
      await onSubmit({
        word: word.trim(),
        phonetic: phonetic.trim(),
        pos: pos.trim(),
        meaning: meaning.trim(),
        example: example.trim(),
        exampleCn: exampleCn.trim(),
        mnemonic: mnemonic.trim(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const fieldClass = glass
    ? 'w-full rounded-xl border border-black/10 dark:border-white/15 bg-white/55 dark:bg-black/25 px-3 py-2 outline-none focus:border-[var(--accent)]'
    : 'w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 outline-none focus:border-[var(--accent)]';

  const formInner = (
    <>
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-[16px] font-semibold">
          {initial ? '编辑单词' : '新增单词'}
        </h3>
        {glass ? (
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
            onClick={onClose}
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5 text-[14px]">
        <div className="grid grid-cols-3 gap-3">
          <label className="col-span-2 block">
            <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">英文单词 *</span>
            <input
              required
              value={word}
              onChange={(e) => setWord(e.target.value)}
              placeholder="例如 persistent"
              className={fieldClass}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">词性</span>
            <input
              value={pos}
              onChange={(e) => setPos(e.target.value)}
              placeholder="adj."
              className={fieldClass}
            />
          </label>
        </div>

        <label className="block">
          <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">音标</span>
          <input
            value={phonetic}
            onChange={(e) => setPhonetic(e.target.value)}
            placeholder="/pəˈsɪstənt/"
            className={fieldClass}
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">中文释义 *</span>
          <input
            required
            value={meaning}
            onChange={(e) => setMeaning(e.target.value)}
            placeholder="坚持不懈的，执着的"
            className={fieldClass}
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">助记（词根拆分 / 联想记忆）</span>
          <input
            value={mnemonic}
            onChange={(e) => setMnemonic(e.target.value)}
            placeholder="例如 per（始终）+ sist（站立）→ 坚持不懈的"
            className={fieldClass}
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">英文例句</span>
          <input
            value={example}
            onChange={(e) => setExample(e.target.value)}
            placeholder="He was persistent in his questioning."
            className={fieldClass}
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">例句翻译</span>
          <input
            value={exampleCn}
            onChange={(e) => setExampleCn(e.target.value)}
            placeholder="他坚持不懈地追问。"
            className={fieldClass}
          />
        </label>

        <div className="flex justify-end gap-2.5 pt-2">
          {glass ? (
            <>
              <GlassButton size="md" material="clear" onClick={onClose}>
                取消
              </GlassButton>
              <GlassButton
                size="md"
                material="tinted"
                type="submit"
                disabled={saving}
                className="bg-blue-600 text-white"
              >
                {saving ? '保存中...' : '保存'}
              </GlassButton>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-[var(--border-strong)] px-4 py-2 text-[13.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                取消
              </button>
              <motion.button
                type="submit"
                whileTap={{ scale: 0.96 }}
                disabled={saving}
                className="rounded-xl bg-[var(--accent)] px-4 py-2 text-[13.5px] font-medium text-white hover:opacity-92 disabled:opacity-50 cursor-pointer"
              >
                {saving ? '保存中...' : '保存'}
              </motion.button>
            </>
          )}
        </div>
      </form>
    </>
  );

  if (!glass) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        onClick={onClose}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-[2px] p-4"
      >
        <motion.div
          role="dialog"
          aria-modal="true"
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={SPRING_MODAL}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-xl"
        >
          {formInner}
        </motion.div>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        aria-hidden
        data-glass-skip=""
        className="pointer-events-none fixed inset-0 bg-black/38 backdrop-blur-[2px]"
      />
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        initial={{ opacity: 0 }}
        animate={glassReady ? { opacity: 1 } : { opacity: 0 }}
        exit={{ opacity: 0, scale: 0.97 }}
        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-md"
      >
        <GlassCard tint={0.78} blur={12} className="w-full rounded-[28px] p-6">
          {formInner}
        </GlassCard>
      </motion.div>
    </motion.div>
  );
}
