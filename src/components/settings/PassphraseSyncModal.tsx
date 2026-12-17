import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Copy, KeyRound, Sparkles, X } from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import { generateSyncPassphrase, MIN_SYNC_KEY_LENGTH } from '../../lib/sync';
import { useGlassReady } from '../../hooks/useGlassReady';
import { SecretInput } from '../ui/Controls';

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
  const [draft, setDraft] = useState(initialValue);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const glassReady = useGlassReady(dialogRef);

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

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        aria-hidden
        data-glass-skip=""
        className="pointer-events-none fixed inset-0 bg-black/40 backdrop-blur-[2px]"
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
        <GlassCard tint={0.78} blur={12} className="w-full rounded-[28px] p-5 space-y-4">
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

            {error && (
              <p className="mt-1.5 text-[12px] text-rose-500">{error}</p>
            )}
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
        </GlassCard>
      </motion.div>
    </motion.div>
  );
}
