import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Copy, KeyRound, Sparkles, X } from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import { generateSyncPassphrase, MIN_SYNC_KEY_LENGTH } from '../../lib/storage/sync';
import { refreshNestedGlass } from '../../lib/ui/motion';
import { useAnchoredModal } from '../../hooks/ui/useAnchoredModal';
import { useGlassReady } from '../../hooks/ui/useGlassReady';
import { useIsMobile } from '../../hooks/ui/useIsMobile';
import { useBackInterceptor } from '../../hooks/ui/useBackInterceptor';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { SecretInput } from '../ui/Controls';
import { ModalBackdrop } from '../ui/ModalBackdrop';

interface PassphraseSyncModalProps {
  initialValue: string;
  isActive: boolean;
  onClose: () => void;
  onSaveAndEnable: (passphrase: string) => Promise<void>;
}

export function PassphraseSyncModal({
  initialValue,
  isActive,
  onClose,
  onSaveAndEnable,
}: PassphraseSyncModalProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const useWebGLModal = glass && !isMobile;
  const mobileGlass = glass && isMobile;
  const [draft, setDraft] = useState(initialValue);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const glassReady = useGlassReady(dialogRef, 180, undefined, useWebGLModal);
  useAnchoredModal({
    dialogRef,
    ready: useWebGLModal ? glassReady : true,
    fallbackY: useWebGLModal ? 0 : 16,
    onEntered: () => {
      if (useWebGLModal) refreshNestedGlass(dialogRef.current);
    },
  });

  useBackInterceptor(true, onClose);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const trimmed = draft.trim();
  const isValid = trimmed.length >= MIN_SYNC_KEY_LENGTH;

  const handleGenerate = () => {
    setDraft(generateSyncPassphrase());
    setError(null);
  };

  const handleCopy = async () => {
    if (!trimmed) return;
    await navigator.clipboard.writeText(trimmed);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleSubmit = async () => {
    if (!isValid) {
      setError(`口令长度至少需要 ${MIN_SYNC_KEY_LENGTH} 位`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSaveAndEnable(trimmed);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  if (!useWebGLModal) {
    return (
      <div
        data-glass-skip=""
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
      >
        <ModalBackdrop onClick={onClose} />
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
          className={`relative z-10 w-full max-w-md p-5 space-y-4 will-change-transform ${
            mobileGlass
              ? 'rounded-[24px] border border-black/10 bg-[#fbfcfe] shadow-[0_18px_48px_rgba(15,23,42,0.22)] dark:border-white/14 dark:bg-[#151a24] dark:shadow-[0_18px_52px_rgba(0,0,0,0.58)]'
              : 'rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <KeyRound className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-[15.5px] font-semibold text-[var(--text-primary)]">
                  专属口令同步
                </h3>
                <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                  多设备输入同一口令（≥ {MIN_SYNC_KEY_LENGTH} 位）即可同步
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[var(--text-secondary)]">同步口令</span>
              <div className="flex items-center gap-1.5">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={handleGenerate}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Sparkles className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                  <span className="text-trim">随机生成</span>
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  disabled={!trimmed}
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                >
                  {copied ? (
                    <Check className="h-3 w-3 shrink-0 text-emerald-500" />
                  ) : (
                    <Copy className="h-3 w-3 shrink-0" />
                  )}
                  <span className="text-trim">{copied ? '已复制' : '复制'}</span>
                </motion.button>
              </div>
            </div>

            <SecretInput
              value={draft}
              onChange={(val) => {
                setDraft(val);
                if (error) setError(null);
              }}
              placeholder="输入 ≥ 12 位口令，或点上方随机生成"
              className="rounded-xl bg-[var(--bg-canvas)]/70 py-2.5 focus:bg-[var(--bg-surface)]"
            />

            {error && <p className="mt-1.5 text-[12px] text-rose-500">{error}</p>}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <span className="text-trim">取消</span>
            </button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              disabled={!isValid || saving}
              onClick={() => void handleSubmit()}
              className="inline-flex items-center rounded-xl bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:opacity-92 disabled:opacity-45 cursor-pointer"
            >
              <span className="text-trim">
                {saving ? '保存中...' : isActive ? '保存并同步' : '启用口令同步'}
              </span>
            </motion.button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <ModalBackdrop onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-md will-change-transform"
      >
        <GlassCard tint={0.78} blur={12} className="w-full rounded-[28px] p-5">
          <div data-glass-skip="" className="space-y-4">
            <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <KeyRound className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-[15.5px] font-semibold text-[var(--text-primary)]">
                  专属口令同步
                </h3>
                <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                  多设备输入同一口令（≥ {MIN_SYNC_KEY_LENGTH} 位）即可同步
                </p>
              </div>
            </div>

            <GlassButton
              size="sm"
              material="clear"
              icon={<X />}
              onClick={onClose}
              aria-label="关闭"
              className="w-8 !px-0"
            />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[var(--text-secondary)]">同步口令</span>
              <div className="flex items-center gap-2">
                <GlassButton
                  size="sm"
                  material="clear"
                  icon={<Sparkles className="text-[var(--accent)]" />}
                  iconPosition="start"
                  onClick={handleGenerate}
                >
                  随机生成
                </GlassButton>
                <GlassButton
                  size="sm"
                  material="clear"
                  disabled={!trimmed}
                  icon={copied ? <Check className="text-emerald-500" /> : <Copy />}
                  iconPosition="start"
                  onClick={() => void handleCopy()}
                >
                  {copied ? '已复制' : '复制'}
                </GlassButton>
              </div>
            </div>

            <SecretInput
              value={draft}
              onChange={(val) => {
                setDraft(val);
                if (error) setError(null);
              }}
              placeholder="输入 ≥ 12 位口令，或点上方随机生成"
              className="rounded-xl bg-white/55 dark:bg-black/25 py-2.5"
            />

            {error && <p className="mt-1.5 text-[12px] text-rose-500">{error}</p>}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <GlassButton size="md" material="clear" onClick={onClose}>
              取消
            </GlassButton>
            <GlassButton
              size="md"
              material="tinted"
              disabled={!isValid || saving}
              onClick={() => void handleSubmit()}
              className="bg-blue-600 text-white"
            >
              {saving ? '保存中...' : isActive ? '保存并同步' : '启用口令同步'}
            </GlassButton>
          </div>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
