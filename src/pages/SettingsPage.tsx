import { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Cloud, Code2, Download, HardDrive, Keyboard, RotateCcw, Sliders, Upload } from 'lucide-react';
import { GlassButton, GlassSlideToConfirm, GlassTabs } from '@/components/liquid-glass';
import { toast } from '@/components/liquid-glass/glass-toast';
import type { SettingsSection, SyncPayload, UserSettings } from '../types/vocab';
import type { SyncStatus } from '../hooks/useSync';
import type { SupabaseAuthState } from '../hooks/useSupabaseAuth';
import { db, replaceAllData, resetLearningProgress } from '../lib/db';
import { mergeSyncData } from '../lib/sync';
import { SyncSettingsCard } from '../components/settings/SyncSettingsCard';
import { DeveloperSyncCard } from '../components/settings/DeveloperSyncCard';
import { PlanSettingsCard } from '../components/settings/PlanSettingsCard';
import { ShortcutSettingsCard } from '../components/settings/ShortcutSettingsCard';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';

export type { SettingsSection };

interface SettingsPageProps {
  settings: UserSettings;
  auth: SupabaseAuthState;
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  syncStatus: SyncStatus;
  syncError: string | null;
  onUpdateSettings: (partial: Partial<UserSettings>) => Promise<UserSettings>;
  onTriggerSync: () => Promise<boolean>;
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
  onRefreshQueue,
}: SettingsPageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showDevConfirm, setShowDevConfirm] = useState(false);
  const [prevSection, setPrevSection] = useState<SettingsSection>(section);
  const [slideDir, setSlideDir] = useState<1 | -1>(1);

  if (prevSection !== section) {
    setSlideDir(SECTION_INDEX[section] >= SECTION_INDEX[prevSection] ? 1 : -1);
    setPrevSection(section);
  }

  const handleSelectSection = (next: SettingsSection) => {
    onSectionChange(next);
  };

  const flashNotice = (msg: string) => {
    toast.success(msg);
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

  const handleConfirmReset = async () => {
    const resetAt = await resetLearningProgress();
    await onUpdateSettings({ progressResetAt: resetAt });
    onRefreshQueue();
    toast.success('已重置全部学习进度');
  };

  return (
    <div className="mx-auto w-full max-w-3xl overflow-x-clip px-4 py-5 md:px-8 md:py-7 space-y-5">
      {/* Header + 3-Section Liquid Glass Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-tight">设置</h2>
        </div>

        <GlassTabs
          aria-label="设置分类"
          size="md"
          value={section}
          onValueChange={handleSelectSection}
          options={SECTION_TABS.map(({ id, label, icon: Icon }) => ({
            value: id,
            label,
            icon: <Icon />,
          }))}
          className="self-start"
        />
      </div>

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

            <section className="rounded-[22px] border border-black/8 dark:border-white/12 bg-white/62 dark:bg-[#141822]/70 backdrop-blur-xl p-5 md:p-6 shadow-[var(--card-shadow)] space-y-4">
              <h3 className="flex items-center gap-2 text-[15px] font-semibold text-[var(--text-primary)]">
                <HardDrive className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                <span className="text-trim">本地数据管理</span>
              </h3>

              {/* Backup / Restore Row */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h4 className="text-[14px] font-medium text-[var(--text-primary)]">
                  本地备份
                </h4>
                <div className="flex items-center gap-2.5">
                  <GlassButton
                    size="sm"
                    material="clear"
                    icon={<Download />}
                    iconPosition="start"
                    onClick={() => void handleExportJson()}
                  >
                    导出 JSON
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    material="clear"
                    icon={<Upload />}
                    iconPosition="start"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    恢复 JSON
                  </GlassButton>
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
              </div>

              {/* Reset Progress Row with Liquid Glass Slide-to-Confirm */}
              <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
                <div>
                  <h4 className="text-[14px] font-medium text-[var(--text-primary)]">
                    重置全部学习进度
                  </h4>
                  <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                    清空复习记录，保留词库（向右滑动玻璃滑块以确认）
                  </p>
                </div>
                <GlassSlideToConfirm
                  size="sm"
                  icon={<RotateCcw />}
                  fillClassName="bg-rose-500 text-white"
                  pendingLabel="重置中"
                  successLabel="已重置"
                  resetAfter={2200}
                  onConfirm={handleConfirmReset}
                  className="max-w-sm"
                >
                  滑动重置全部学习进度
                </GlassSlideToConfirm>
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
                <GlassButton
                  size="sm"
                  material="clear"
                  icon={<Code2 />}
                  iconPosition="start"
                  onClick={() => setShowDevConfirm(true)}
                >
                  开发者模式
                </GlassButton>
              </div>
            )}
          </>
        )}
      </motion.div>

      {showDevConfirm && (
        <ConfirmDialog
          title="开启开发者模式？"
          description="用于自建 Supabase、切换 GitHub Gist 或复制建表 SQL。"
          confirmLabel="确认开启"
          onCancel={() => setShowDevConfirm(false)}
          onConfirm={async () => {
            setShowDevConfirm(false);
            await onUpdateSettings({ developerMode: true });
            flashNotice('已开启开发者模式');
          }}
        />
      )}
    </div>
  );
}
