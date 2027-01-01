import { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronDown, Code2, Download, HardDrive, RotateCcw, SlidersHorizontal, Upload, X } from 'lucide-react';
import { GlassButton, GlassSlideToConfirm } from '@/components/liquid-glass';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { CollapsibleSection } from '@/components/ui/Controls';
import { toast } from '@/components/ui/Toast';
import type { SupabaseAuthState } from '@/hooks/account/useSupabaseAuth';
import { DEFAULT_SETTINGS, HAS_ENV_SUPABASE } from '@/lib/learning/ebbinghaus';
import {
  db,
  loadWordRootAnalyses,
  replaceAllData,
  resetLearningProgress,
  saveWordRootAnalyses,
} from '@/lib/storage/db';
import { mergeSyncData } from '@/lib/storage/sync';
import { useLiquidGlassEnabled } from '@/lib/ui/liquidGlassMode';
import type { SyncPayload, UserSettings } from '@/types/vocab';
import { ResetProgressModal } from '../ResetProgressModal';

interface LocalDataSettingsProps {
  settings: UserSettings;
  auth: SupabaseAuthState;
  onUpdateSettings: (partial: Partial<UserSettings>) => Promise<UserSettings>;
  onRefreshQueue: () => void;
}

export function LocalDataSettings({ settings, auth, onUpdateSettings, onRefreshQueue }: LocalDataSettingsProps) {
  const glass = useLiquidGlassEnabled();
  const [advanced, setAdvanced] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const resetSlideDeferredRef = useRef<{
    resolve: () => void;
    reject: (reason?: unknown) => void;
  } | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [showDevConfirm, setShowDevConfirm] = useState(false);

  const handleExportJson = async () => {
    const [words, reviewLogs, wordRootAnalyses] = await Promise.all([
      db.words.toArray(),
      db.reviewLogs.toArray(),
      loadWordRootAnalyses(),
    ]);
    const payload: SyncPayload = {
      version: 1,
      exportedAt: Date.now(),
      words,
      reviewLogs,
      ...(Object.keys(wordRootAnalyses).length > 0 ? { wordRootAnalyses } : {}),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ebbinghaus-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('已导出备份文件');
  };

  const handleImportJson = async (file: File) => {
    try {
      let parsed: SyncPayload;
      try {
        parsed = JSON.parse(await file.text()) as SyncPayload;
      } catch {
        throw new Error('无法识别该文件，请选择之前导出的备份文件');
      }
      if (!parsed || !Array.isArray(parsed.words)) {
        throw new Error('无法识别该文件，请选择之前导出的备份文件');
      }
      const [localWords, localLogs] = await Promise.all([
        db.words.toArray(),
        db.reviewLogs.toArray(),
      ]);
      const merged = mergeSyncData(
        { words: localWords, reviewLogs: localLogs },
        { words: parsed.words, reviewLogs: parsed.reviewLogs || [] }
      );
      await replaceAllData(merged.words, merged.reviewLogs);
      if (parsed.wordRootAnalyses && Object.keys(parsed.wordRootAnalyses).length > 0) {
        await saveWordRootAnalyses(parsed.wordRootAnalyses);
      }
      onRefreshQueue();
      toast.success(`已恢复备份，当前共 ${merged.words.length} 个单词`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '恢复失败，请稍后重试');
    }
  };

  const handleSlideToReset = () =>
    new Promise<void>((resolve, reject) => {
      resetSlideDeferredRef.current = { resolve, reject };
      setShowResetConfirm(true);
    });

  const handleCancelReset = () => {
    setShowResetConfirm(false);
    const pending = resetSlideDeferredRef.current;
    resetSlideDeferredRef.current = null;
    pending?.reject(new Error('cancelled'));
  };

  const handleConfirmReset = async () => {
    if (resetting) return;
    setResetting(true);
    try {
      const resetAt = await resetLearningProgress();
      await onUpdateSettings({ progressResetAt: resetAt });
      onRefreshQueue();
      setShowResetConfirm(false);
      const pending = resetSlideDeferredRef.current;
      resetSlideDeferredRef.current = null;
      pending?.resolve();
      toast.success('已重置全部学习进度');
    } finally {
      setResetting(false);
    }
  };

  const toggleDeveloperMode = async () => {
    if (!settings.developerMode) {
      setShowDevConfirm(true);
      return;
    }
    const restoreDefault = HAS_ENV_SUPABASE && settings.syncProvider === 'supabase'
      && (!settings.supabaseUrl.trim() || !settings.supabaseAnonKey.trim());
    await onUpdateSettings({
      developerMode: false,
      ...(restoreDefault && {
        supabaseUrl: DEFAULT_SETTINGS.supabaseUrl,
        supabaseAnonKey: DEFAULT_SETTINGS.supabaseAnonKey,
        supabaseAuthMode: 'account' as const,
      }),
    });
    toast.success('已关闭开发者模式');
  };

  const DevIcon = settings.developerMode ? X : Code2;
  const devLabel = settings.developerMode ? '关闭开发者模式' : '开发者模式';

  return (
    <>
      <section className="list-surface settings-list space-y-4 py-5 md:py-6">
        <h3 className="flex items-center gap-2 text-[15px] font-semibold">
          <HardDrive className="size-4 text-[var(--accent)]" />
          本地数据
        </h3>
        {/* Backup / Restore Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-[14px] font-medium text-[var(--text-primary)]">
              备份与恢复
            </h4>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              将词库与学习进度保存为文件，或从备份文件恢复
            </p>
          </div>
          {glass ? (
            <div className="flex items-center gap-2.5">
              <GlassButton
                size="sm"
                material="clear"
                icon={<Download />}
                iconPosition="start"
                onClick={() => void handleExportJson()}
              >
                导出备份
              </GlassButton>
              <GlassButton
                size="sm"
                material="clear"
                icon={<Upload />}
                iconPosition="start"
                onClick={() => fileInputRef.current?.click()}
              >
                恢复备份
              </GlassButton>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => void handleExportJson()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span className="text-trim">导出备份</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5 shrink-0" />
                <span className="text-trim">恢复备份</span>
              </motion.button>
            </div>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportJson(f);
              e.target.value = '';
            }}
          />
        </div>

      </section>
      <section className="list-surface settings-list">
        <button
          type="button"
          aria-expanded={advanced}
          onClick={() => setAdvanced((value) => !value)}
          className="settings-row"
        >
          <span className="settings-label">
            <SlidersHorizontal className="size-5 text-[var(--text-secondary)]" />
            高级选项
          </span>
          <span className="settings-summary">
            {settings.developerMode && '开发者模式已开启'}
            <ChevronDown className={`size-4 transition-transform ${advanced ? 'rotate-180' : ''}`} />
          </span>
        </button>
        <CollapsibleSection open={advanced}>
          <div className="space-y-4 pb-5">
            {/* Reset Progress Row */}
            {glass ? (
              <div className="space-y-3 list-divider pt-4">
                <div>
                  <h4 className="text-[14px] font-medium text-[var(--text-primary)]">
                    重置全部学习进度
                  </h4>
                  <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                    清空复习记录，保留词库（滑动后需验证身份）
                  </p>
                </div>
                <GlassSlideToConfirm
                  size="sm"
                  icon={<RotateCcw />}
                  fillClassName="bg-rose-500 text-white"
                  pendingLabel="等待验证"
                  successLabel="已重置"
                  resetAfter={2200}
                  onConfirm={handleSlideToReset}
                  className="max-w-sm"
                >
                  滑动重置全部学习进度
                </GlassSlideToConfirm>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 list-divider pt-4">
                <div>
                  <h4 className="text-[14px] font-medium text-[var(--text-primary)]">
                    重置全部学习进度
                  </h4>
                  <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                    清空复习记录，保留词库
                  </p>
                </div>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  disabled={resetting}
                  onClick={() => setShowResetConfirm(true)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-[12.5px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/16 disabled:opacity-50 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                  <span className="text-trim">{resetting ? '重置中...' : '重置进度'}</span>
                </motion.button>
              </div>
            )}
            <div className="list-divider pt-4">
              {glass ? (
                <GlassButton
                  size="sm"
                  material="clear"
                  icon={<DevIcon />}
                  iconPosition="start"
                  onClick={toggleDeveloperMode}
                >
                  {devLabel}
                </GlassButton>
              ) : (
                <button
                  type="button"
                  onClick={toggleDeveloperMode}
                  className="inline-flex cursor-pointer items-center gap-2 py-1 text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <DevIcon className="size-4" />
                  {devLabel}
                </button>
              )}
            </div>
          </div>
        </CollapsibleSection>
      </section>
      {showResetConfirm && (
        <ResetProgressModal
          settings={settings}
          auth={auth}
          onCancel={handleCancelReset}
          onExportBackup={handleExportJson}
          onConfirmReset={handleConfirmReset}
        />
      )}
      <ConfirmDialog
        open={showDevConfirm}
        title="开启开发者模式？"
        description="开启后可在「云端同步」卡片切换同步后端或配置自建 Supabase。"
        confirmLabel="确认开启"
        onCancel={() => setShowDevConfirm(false)}
        onConfirm={async () => {
          setShowDevConfirm(false);
          await onUpdateSettings({ developerMode: true });
          toast.success('已开启开发者模式，可在上方「云端同步」切换后端');
        }}
      />
    </>
  );
}
