import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Cloud, Code2, Download, HardDrive, Keyboard, RotateCcw, Sliders, Upload } from 'lucide-react';
import type { SyncPayload, UserSettings } from '../types/vocab';
import type { SyncStatus } from '../hooks/useSync';
import type { SupabaseAuthState } from '../hooks/useSupabaseAuth';
import { db, replaceAllData, resetLearningProgress } from '../lib/db';
import { mergeSyncData } from '../lib/sync';
import { SPRING_SNAPPY } from '../lib/motion';
import { SyncSettingsCard } from '../components/settings/SyncSettingsCard';
import { DeveloperSyncCard } from '../components/settings/DeveloperSyncCard';
import { PlanSettingsCard } from '../components/settings/PlanSettingsCard';
import { ShortcutSettingsCard } from '../components/settings/ShortcutSettingsCard';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';

export type SettingsSection = 'plan' | 'shortcuts' | 'sync';

interface SettingsPageProps {
  settings: UserSettings;
  auth: SupabaseAuthState;
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  syncStatus: SyncStatus;
  syncError: string | null;
  onUpdateSettings: (partial: Partial<UserSettings>) => Promise<UserSettings>;
  onTriggerSync: () => Promise<boolean>;
  onPostponeOverdue: () => Promise<number>;
  onRefreshQueue: () => void;
}

const SECTION_TABS: Array<{
  id: SettingsSection;
  label: string;
  icon: typeof Sliders;
}> = [
  { id: 'plan', label: '学习与外观', icon: Sliders },
  { id: 'shortcuts', label: '快捷键', icon: Keyboard },
  { id: 'sync', label: '同步与数据', icon: Cloud },
];

const SECTION_INDEX: Record<SettingsSection, number> = {
  plan: 0,
  shortcuts: 1,
  sync: 2,
};

export function SettingsPage({
  settings,
  auth,
  section,
  onSectionChange,
  syncStatus,
  syncError,
  onUpdateSettings,
  onTriggerSync,
  onPostponeOverdue,
  onRefreshQueue,
}: SettingsPageProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [showDevConfirm, setShowDevConfirm] = useState(false);
  const prevIndexRef = useRef(SECTION_INDEX[section]);
  const [slideDir, setSlideDir] = useState<1 | -1>(1);

  const handleSelectSection = (next: SettingsSection) => {
    const nextIdx = SECTION_INDEX[next];
    setSlideDir(nextIdx >= prevIndexRef.current ? 1 : -1);
    prevIndexRef.current = nextIdx;
    onSectionChange(next);
  };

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
    if (resetting) return;
    setShowResetConfirm(false);
    setResetting(true);
    try {
      const resetAt = await resetLearningProgress();
      await onUpdateSettings({ progressResetAt: resetAt });
      onRefreshQueue();
      flashNotice('已重置全部学习进度');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl overflow-x-clip px-4 py-5 md:px-8 md:py-7 space-y-5">
      {/* Header + 3-Section Segmented Control */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-tight">设置</h2>
        </div>

        <div className="inline-flex self-start rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-2xs select-none">
          {SECTION_TABS.map(({ id, label, icon: Icon }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleSelectSection(id)}
                className={`relative inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="settings-section-pill"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 rounded-lg bg-[var(--accent-soft)]"
                  />
                )}
                <Icon className="relative z-10 h-3.5 w-3.5 shrink-0" />
                <span className="relative z-10 text-trim">{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <AnimatePresence>
        {notice && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={SPRING_SNAPPY}
            className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-4 py-2.5 text-[13px] font-medium text-[var(--accent)]"
          >
            {notice}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Directional Slide Content (Instant, Zero-Wait, Spatially Consistent) */}
      <motion.div
        key={section}
        initial={{ opacity: 0, x: slideDir * 18 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ type: 'spring', bounce: 0, duration: 0.24 }}
        className="space-y-4"
      >
        {section === 'plan' && (
          <PlanSettingsCard
            settings={settings}
            onUpdate={onUpdateSettings}
            onPostponeOverdue={handlePostpone}
          />
        )}

        {section === 'shortcuts' && (
          <ShortcutSettingsCard
            shortcuts={settings.shortcuts}
            onChange={async (shortcuts) => {
              await onUpdateSettings({ shortcuts });
            }}
          />
        )}

        {section === 'sync' && (
          <>
            <SyncSettingsCard
              settings={settings}
              auth={auth}
              syncStatus={syncStatus}
              errorMessage={syncError}
              onUpdate={onUpdateSettings}
              onTriggerSync={onTriggerSync}
            />

            <section className="rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 md:p-6 shadow-[var(--card-shadow)] space-y-4">
              <h3 className="flex items-center gap-2 text-[15px] font-semibold text-[var(--text-primary)]">
                <HardDrive className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                <span className="text-trim">本地数据管理</span>
              </h3>

              {/* Backup / Restore Row */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-[14px] font-medium text-[var(--text-primary)]">
                    本地备份
                  </h4>
                  <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                    导出或恢复本地备份文件
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => void handleExportJson()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 shrink-0" />
                    <span className="text-trim">导出 JSON</span>
                  </motion.button>
                  <motion.label
                    whileTap={{ scale: 0.96 }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5 shrink-0" />
                    <span className="text-trim">恢复 JSON</span>
                    <input
                      type="file"
                      accept=".json"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleImportJson(f);
                        e.target.value = '';
                      }}
                    />
                  </motion.label>
                </div>
              </div>

              {/* Reset Progress Row */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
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
            </section>

            {/* Developer Mode Separation: hidden behind explicit opt-in confirmation */}
            {settings.developerMode ? (
              <DeveloperSyncCard
                settings={settings}
                onUpdate={onUpdateSettings}
                onNotice={flashNotice}
              />
            ) : (
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setShowDevConfirm(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11.5px] text-[var(--text-muted)]/75 hover:text-[var(--text-secondary)] transition-colors cursor-pointer"
                >
                  <Code2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="text-trim">开发者模式</span>
                </button>
              </div>
            )}
          </>
        )}
      </motion.div>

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
        {showDevConfirm && (
          <ConfirmDialog
            title="开启开发者模式？"
            description="开发者模式仅用于自建 Supabase 服务器、切换 GitHub Gist 或复制建表 SQL。普通用户无需开启，以免误改配置导致同步中断（即使改乱也可随时一键恢复默认服务器）。"
            confirmLabel="我是开发者，确认开启"
            onCancel={() => setShowDevConfirm(false)}
            onConfirm={async () => {
              setShowDevConfirm(false);
              await onUpdateSettings({ developerMode: true });
              flashNotice('已开启开发者模式');
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
