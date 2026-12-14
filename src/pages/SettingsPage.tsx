import { useState } from 'react';
import { AnimatePresence } from 'motion/react';
import type { SyncPayload, UserSettings } from '../types/vocab';
import type { SyncStatus } from '../hooks/useSync';
import { db, replaceAllData, resetLearningProgress } from '../lib/db';
import { mergeSyncData } from '../lib/sync';
import { SyncSettingsCard } from '../components/settings/SyncSettingsCard';
import { PlanSettingsCard } from '../components/settings/PlanSettingsCard';
import { ShortcutSettingsCard } from '../components/settings/ShortcutSettingsCard';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';

interface SettingsPageProps {
  settings: UserSettings;
  syncStatus: SyncStatus;
  syncError: string | null;
  onUpdateSettings: (partial: Partial<UserSettings>) => Promise<UserSettings>;
  onTriggerSync: () => Promise<boolean>;
  onPostponeOverdue: () => Promise<number>;
  onRefreshQueue: () => void;
}

export function SettingsPage({
  settings,
  syncStatus,
  syncError,
  onUpdateSettings,
  onTriggerSync,
  onPostponeOverdue,
  onRefreshQueue,
}: SettingsPageProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 2600);
  };

  const handleExportJson = async () => {
    const [words, reviewLogs] = await Promise.all([
      db.words.toArray(),
      db.reviewLogs.toArray(),
    ]);
    const payload: SyncPayload = {
      version: 1,
      exportedAt: Date.now(),
      words,
      reviewLogs,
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
    flashNotice('已导出完整本地 JSON 备份');
  };

  const handleImportJson = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as SyncPayload;
      if (!Array.isArray(parsed.words)) {
        throw new Error('备份文件格式无效');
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
      onRefreshQueue();
      flashNotice(`已按时间戳合并导入 ${merged.words.length} 个单词`);
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : '导入失败');
    }
  };

  const handlePostpone = async () => {
    const moved = await onPostponeOverdue();
    flashNotice(
      moved > 0 ? `已将 ${moved} 个超限积压词顺延至未来几天` : '目前没有超出每日上限的积压词'
    );
  };

  const handleConfirmReset = async () => {
    setShowResetConfirm(false);
    await resetLearningProgress();
    onRefreshQueue();
    flashNotice('已重置全部学习进度');
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-5 md:px-8 md:py-7 space-y-5">
      <div>
        <h2 className="text-[20px] font-semibold tracking-tight">同步与设置</h2>
        <p className="text-[12.5px] text-[var(--text-muted)]">
          配置跨端同步、自定义艾宾浩斯间隔节点与防雪崩上限
        </p>
      </div>

      {notice && (
        <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-4 py-2.5 text-[13px] font-medium text-[var(--accent)]">
          {notice}
        </div>
      )}

      <SyncSettingsCard
        settings={settings}
        syncStatus={syncStatus}
        errorMessage={syncError}
        onUpdate={onUpdateSettings}
        onTriggerSync={onTriggerSync}
        onExportJson={handleExportJson}
        onImportJson={handleImportJson}
      />

      <PlanSettingsCard
        settings={settings}
        onUpdate={onUpdateSettings}
        onPostponeOverdue={handlePostpone}
        onResetProgress={() => setShowResetConfirm(true)}
      />

      <ShortcutSettingsCard
        shortcuts={settings.shortcuts}
        onChange={async (shortcuts) => {
          await onUpdateSettings({ shortcuts });
        }}
      />

      <AnimatePresence>
        {showResetConfirm && (
          <ConfirmDialog
            title="重置全部学习进度？"
            description="该操作会清空所有打卡与复习记录，并将词库内全部单词恢复为“未学习”状态，不会删除你导入的单词。"
            confirmLabel="确认重置"
            danger
            onCancel={() => setShowResetConfirm(false)}
            onConfirm={() => void handleConfirmReset()}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
