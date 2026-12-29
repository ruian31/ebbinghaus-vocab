import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, Check, Download, X } from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import type { UserSettings } from '../../types/vocab';
import type { SupabaseAuthState } from '../../hooks/account/useSupabaseAuth';
import {
  resolveResetGuardPolicy,
  verifyResetConfirmPhrase,
  verifyResetPassphrase,
} from '../../lib/storage/resetGuard';
import { refreshNestedGlass } from '../../lib/ui/motion';
import { useAnchoredModal } from '../../hooks/ui/useAnchoredModal';
import { useGlassReady } from '../../hooks/ui/useGlassReady';
import { useIsMobile } from '../../hooks/ui/useIsMobile';
import { useBackInterceptor } from '../../hooks/ui/useBackInterceptor';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { SecretInput } from '../ui/Controls';
import { ModalBackdrop } from '../ui/ModalBackdrop';

interface ResetProgressModalProps {
  settings: UserSettings;
  auth: SupabaseAuthState;
  onCancel: () => void;
  onExportBackup: () => Promise<void>;
  onConfirmReset: () => Promise<void>;
}

const MODAL_INPUT_OPTICS = {
  shadow: 0.45,
  shadowSoftness: 1,
  shadowOffset: 0.7,
} as const;

export function ResetProgressModal({
  settings,
  auth,
  onCancel,
  onExportBackup,
  onConfirmReset,
}: ResetProgressModalProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const useWebGLModal = glass && !isMobile;
  const mobileGlass = glass && isMobile;

  const policy = useMemo(
    () =>
      resolveResetGuardPolicy(settings, {
        userId: auth.user?.id,
        email: auth.user?.email,
        displayName: auth.displayName,
      }),
    [settings, auth.user?.id, auth.user?.email, auth.displayName]
  );

  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [backupExported, setBackupExported] = useState(false);
  const [isOffline, setIsOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  );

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

  const safeCancel = () => {
    if (!submitting) onCancel();
  };

  useBackInterceptor(true, safeCancel);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel, submitting]);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const offlineBlocked = policy.mode === 'account_password' && isOffline && !auth.hasVaultKey;

  const canSubmit = useMemo(() => {
    if (submitting || offlineBlocked) return false;
    if (policy.mode === 'account_password') return input.length > 0;
    if (policy.mode === 'passphrase') return input.trim().length > 0;
    return verifyResetConfirmPhrase(input, policy.requiredPhrase);
  }, [submitting, offlineBlocked, policy.mode, policy.requiredPhrase, input]);

  const handleExport = async () => {
    if (exportingBackup || submitting) return;
    setExportingBackup(true);
    try {
      await onExportBackup();
      setBackupExported(true);
    } finally {
      setExportingBackup(false);
    }
  };

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (submitting) return;

    if (offlineBlocked) {
      setError('当前离线且未缓存校验凭据，请联网后再试');
      return;
    }

    if (policy.mode === 'account_password') {
      if (!input) {
        setError('请输入登录密码');
        return;
      }
      setSubmitting(true);
      setError(null);
      try {
        await auth.verifyPassword(input);
        await onConfirmReset();
      } catch (err) {
        setError(err instanceof Error ? err.message : '密码校验失败，请重试');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (policy.mode === 'passphrase') {
      if (!verifyResetPassphrase(input, settings.supabaseProfileId)) {
        setError('同步口令不匹配');
        return;
      }
      setSubmitting(true);
      setError(null);
      try {
        await onConfirmReset();
      } catch (err) {
        setError(err instanceof Error ? err.message : '重置失败，请重试');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!verifyResetConfirmPhrase(input, policy.requiredPhrase)) {
      setError(`请输入「${policy.requiredPhrase}」`);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onConfirmReset();
    } catch (err) {
      setError(err instanceof Error ? err.message : '重置失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  const submitLabel = submitting
    ? policy.mode === 'account_password'
      ? '验证中...'
      : '重置中...'
    : '确认重置';

  const renderInput = () => {
    const inputClass = useWebGLModal
      ? 'rounded-xl bg-white/55 dark:bg-black/25 py-2.5'
      : 'rounded-xl bg-[var(--bg-canvas)]/70 py-2.5 focus:bg-[var(--bg-surface)]';

    if (policy.mode === 'account_password') {
      return (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[12px]">
            <span className="font-medium text-[var(--text-secondary)]">登录密码</span>
            <span className="truncate text-[var(--text-muted)]">{policy.accountDisplayName}</span>
          </div>
          <SecretInput
            value={input}
            onChange={(val) => {
              setInput(val);
              if (error) setError(null);
            }}
            placeholder="输入当前账号密码"
            autoComplete="current-password"
            autoFocus={!isMobile}
            disabled={submitting || offlineBlocked}
            className={inputClass}
          />
          {isOffline && (
            <p className="text-[11.5px] text-amber-600 dark:text-amber-400">
              {auth.hasVaultKey ? '当前离线，将通过本机凭据校验密码' : '当前离线，请联网后验证密码'}
            </p>
          )}
        </div>
      );
    }

    if (policy.mode === 'passphrase') {
      return (
        <div className="space-y-1.5">
          <span className="block text-[12px] font-medium text-[var(--text-secondary)]">
            同步口令
          </span>
          <SecretInput
            value={input}
            onChange={(val) => {
              setInput(val);
              if (error) setError(null);
            }}
            placeholder="输入当前同步口令"
            autoComplete="off"
            autoFocus={!isMobile}
            disabled={submitting}
            className={inputClass}
          />
        </div>
      );
    }

    return (
      <div className="space-y-1.5">
        <span className="block text-[12px] font-medium text-[var(--text-secondary)]">
          输入{' '}
          <span className="rounded bg-rose-500/12 px-1.5 py-0.5 font-semibold text-rose-600 dark:text-rose-400 select-all">
            {policy.requiredPhrase}
          </span>{' '}
          以确认
        </span>
        {glass ? (
          <GlassInput
            size="md"
            value={input}
            onValueChange={(val) => {
              setInput(val);
              if (error) setError(null);
            }}
            placeholder={policy.requiredPhrase}
            autoComplete="off"
            autoFocus={!isMobile}
            disabled={submitting}
            clearable={false}
            optics={MODAL_INPUT_OPTICS}
            className={
              useWebGLModal
                ? 'w-full rounded-xl bg-white/55 dark:bg-black/25'
                : 'w-full rounded-xl'
            }
          />
        ) : (
          <input
            type="text"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              if (error) setError(null);
            }}
            placeholder={policy.requiredPhrase}
            autoComplete="off"
            autoFocus={!isMobile}
            disabled={submitting}
            className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)]/70 px-3 py-2.5 text-[13.5px] text-[var(--text-primary)] outline-none focus:border-rose-500 focus:bg-[var(--bg-surface)] disabled:opacity-60 transition-colors"
          />
        )}
      </div>
    );
  };

  const renderFormContent = () => (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-rose-500/12 text-rose-500">
            <AlertTriangle className="h-4 w-4" />
          </span>
          <h3 className="text-[15.5px] font-semibold text-[var(--text-primary)]">
            重置全部学习进度
          </h3>
        </div>

        {useWebGLModal ? (
          <GlassButton
            size="sm"
            material="clear"
            icon={<X />}
            disabled={submitting}
            onClick={safeCancel}
            aria-label="关闭"
            className="w-8 !px-0"
          />
        ) : (
          <button
            type="button"
            disabled={submitting}
            onClick={safeCancel}
            aria-label="关闭"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
        将清空所有复习记录（保留词库）
        {policy.willSyncAcrossDevices && (
          <span className="font-medium text-rose-600 dark:text-rose-400">
            ，并同步清空其他设备
          </span>
        )}
        ，无法撤销。
      </p>

      <div>
        {renderInput()}
        {error && <p className="mt-1.5 text-[12px] text-rose-500">{error}</p>}
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          disabled={exportingBackup || submitting}
          onClick={() => void handleExport()}
          className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-45 transition-colors cursor-pointer"
        >
          {backupExported ? (
            <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          ) : (
            <Download className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>{exportingBackup ? '导出中...' : backupExported ? '已备份' : '先导出备份'}</span>
        </button>

        <div className="flex items-center gap-2">
          {useWebGLModal ? (
            <>
              <GlassButton size="md" material="clear" disabled={submitting} onClick={safeCancel}>
                取消
              </GlassButton>
              <GlassButton
                type="submit"
                size="md"
                material="tinted"
                disabled={!canSubmit}
                className="bg-rose-600 text-white"
              >
                {submitLabel}
              </GlassButton>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={safeCancel}
                className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-45 transition-colors cursor-pointer"
              >
                <span className="text-trim">取消</span>
              </button>
              <motion.button
                type="submit"
                whileTap={{ scale: 0.96 }}
                disabled={!canSubmit}
                className="inline-flex items-center rounded-xl bg-rose-600 px-4 py-2 text-[13px] font-medium text-white hover:opacity-92 disabled:opacity-40 cursor-pointer"
              >
                <span className="text-trim">{submitLabel}</span>
              </motion.button>
            </>
          )}
        </div>
      </div>
    </form>
  );

  if (!useWebGLModal) {
    return (
      <div
        data-glass-skip=""
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
      >
        <ModalBackdrop onClick={safeCancel} />
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
          className={`relative z-10 w-full max-w-sm p-5 will-change-transform ${
            mobileGlass
              ? 'rounded-[24px] border border-black/10 bg-[#fbfcfe] shadow-[0_18px_48px_rgba(15,23,42,0.22)] dark:border-white/14 dark:bg-[#151a24] dark:shadow-[0_18px_52px_rgba(0,0,0,0.58)]'
              : 'rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl'
          }`}
        >
          {renderFormContent()}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <ModalBackdrop onClick={safeCancel} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-sm will-change-transform"
      >
        <GlassCard tint={0.78} blur={12} className="w-full rounded-[28px] p-5">
          <div data-glass-skip="">{renderFormContent()}</div>
        </GlassCard>
      </div>
    </div>
  );
}
