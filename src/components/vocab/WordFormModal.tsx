import { useRef, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { X } from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import type { WordItem } from '../../types/vocab';
import { SPRING_MODAL } from '../../lib/motion';
import { useGlassReady } from '../../hooks/useGlassReady';
import { useIsMobile } from '../../hooks/useIsMobile';
import { useBackInterceptor } from '../../hooks/useBackInterceptor';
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
  const isMobile = useIsMobile();
  const useWebGLModal = glass && !isMobile;
  const mobileGlass = glass && isMobile;

  const [word, setWord] = useState(initial?.word || '');
  const [phonetic, setPhonetic] = useState(initial?.phonetic || '');
  const [pos, setPos] = useState(initial?.pos || '');
  const [meaning, setMeaning] = useState(initial?.meaning || '');
  const [example, setExample] = useState(initial?.example || '');
  const [exampleCn, setExampleCn] = useState(initial?.exampleCn || '');
  const [mnemonic, setMnemonic] = useState(initial?.mnemonic || '');
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const glassReady = useGlassReady(dialogRef, 180, undefined, useWebGLModal);

  useBackInterceptor(true, onClose);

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

  const fieldClass = useWebGLModal
    ? 'w-full rounded-xl border border-black/10 dark:border-white/15 bg-white/55 dark:bg-black/25 px-3 py-2 text-[14px] outline-none focus:border-[var(--accent)]'
    : mobileGlass
    ? 'w-full rounded-xl border border-black/10 dark:border-white/14 bg-black/[0.03] dark:bg-white/[0.05] px-3 py-2 text-[16px] sm:text-[14px] outline-none focus:border-[var(--accent)]'
    : 'w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-[16px] sm:text-[14px] outline-none focus:border-[var(--accent)]';

  const formInner = (
    <>
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-[16px] font-semibold">
          {initial ? '编辑单词' : '新增单词'}
        </h3>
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
            onClick={onClose}
            aria-label="关闭"
            className={
              mobileGlass
                ? 'flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.05] text-[var(--text-secondary)] active:scale-90 transition-transform dark:bg-white/[0.08] cursor-pointer'
                : 'rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer'
            }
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
          {useWebGLModal ? (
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
                className={`px-4 py-2 text-[13.5px] font-medium active:scale-95 transition-[background-color,transform] cursor-pointer ${
                  mobileGlass
                    ? 'rounded-full border border-black/10 bg-black/[0.04] text-[var(--text-secondary)] dark:border-white/14 dark:bg-white/[0.08]'
                    : 'rounded-xl border border-[var(--border-strong)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving}
                className={`px-4 py-2 text-[13.5px] font-medium text-white hover:opacity-92 active:scale-95 disabled:opacity-50 transition-[opacity,transform] cursor-pointer ${
                  mobileGlass
                    ? 'rounded-full bg-blue-600 shadow-[0_4px_12px_rgba(37,99,235,0.28)]'
                    : 'rounded-xl bg-[var(--accent)]'
                }`}
              >
                {saving ? '保存中...' : '保存'}
              </button>
            </>
          )}
        </div>
      </form>
    </>
  );

  if (!useWebGLModal) {
    return (
      <motion.div
        data-glass-skip=""
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.14 }}
        onClick={onClose}
        className={`fixed inset-0 z-[60] flex items-center justify-center p-4 ${
          isMobile ? 'bg-black/45' : 'bg-black/35 backdrop-blur-[2px]'
        }`}
      >
        <motion.div
          role="dialog"
          aria-modal="true"
          initial={{ opacity: 0, scale: 0.98, y: 14 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, y: 10 }}
          transition={isMobile ? { duration: 0.17, ease: [0.22, 1, 0.36, 1] } : SPRING_MODAL}
          onClick={(e) => e.stopPropagation()}
          className={`max-h-[88dvh] w-full max-w-md overflow-y-auto overscroll-contain p-5 sm:p-6 will-change-transform ${
            mobileGlass
              ? 'rounded-[24px] border border-black/10 bg-[#fbfcfe] shadow-[0_18px_48px_rgba(15,23,42,0.22)] dark:border-white/14 dark:bg-[#151a24] dark:shadow-[0_18px_52px_rgba(0,0,0,0.58)]'
              : 'rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl'
          }`}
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
