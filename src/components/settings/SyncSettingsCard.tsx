import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Cloud, Copy, Download, RefreshCw, Upload } from 'lucide-react';
import type { SyncProvider, UserSettings } from '../../types/vocab';
import type { SyncStatus } from '../../hooks/useSync';
import { SUPABASE_SETUP_SQL } from '../../lib/sync';
import { SPRING_SNAPPY } from '../../lib/motion';
import { SecretInput } from '../ui/Controls';

interface SyncSettingsCardProps {
  settings: UserSettings;
  syncStatus: SyncStatus;
  errorMessage: string | null;
  onUpdate: (partial: Partial<UserSettings>) => Promise<UserSettings>;
  onTriggerSync: () => Promise<boolean>;
  onExportJson: () => Promise<void>;
  onImportJson: (file: File) => Promise<void>;
}

export function SyncSettingsCard({
  settings,
  syncStatus,
  errorMessage,
  onUpdate,
  onTriggerSync,
  onExportJson,
  onImportJson,
}: SyncSettingsCardProps) {
  const [copiedSql, setCopiedSql] = useState(false);

  const handleCopySql = async () => {
    await navigator.clipboard.writeText(SUPABASE_SETUP_SQL);
    setCopiedSql(true);
    window.setTimeout(() => setCopiedSql(false), 1800);
  };

  const providers: Array<{ id: SyncProvider; label: string; hint: string }> = [
    { id: 'supabase', label: 'Supabase（推荐）', hint: '免费 500MB，7天无请求休眠可一键唤醒' },
    { id: 'gist', label: 'GitHub Gist', hint: '免费且永不休眠，仅需 gist 权限 Token' },
    { id: 'none', label: '仅本地离线', hint: '数据仅存于本机 IndexedDB' },
  ];

  return (
    <section className="rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 md:p-6 shadow-[var(--card-shadow)] space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-[15.5px] font-semibold">
            <Cloud className="h-4 w-4 text-[var(--accent)]" />
            多端云同步（手机 ↔ 电脑）
          </h3>
          <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
            采用本地优先 + 单词级时间戳合并，两端同时背词不会互相覆盖进度
          </p>
        </div>

        {settings.syncProvider !== 'none' && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            disabled={syncStatus === 'syncing'}
            onClick={() => void onTriggerSync()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-[13px] font-medium text-white hover:opacity-92 disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
            {syncStatus === 'syncing' ? '同步中...' : '立即同步'}
          </motion.button>
        )}
      </div>

      {/* Provider Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {providers.map((p) => {
          const active = settings.syncProvider === p.id;
          return (
            <motion.button
              key={p.id}
              type="button"
              whileTap={{ scale: 0.98 }}
              onClick={() => void onUpdate({ syncProvider: p.id })}
              className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                active
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="text-[13.5px] font-medium text-[var(--text-primary)]">{p.label}</div>
              <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">{p.hint}</div>
            </motion.button>
          );
        })}
      </div>

      {/* Animated Provider Config Panel */}
      <AnimatePresence mode="wait" initial={false}>
        {settings.syncProvider === 'supabase' && (
          <motion.div
            key="supabase-form"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={SPRING_SNAPPY}
            className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-4 text-[13.5px]"
          >
            <label className="block">
              <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">Project URL</span>
              <input
                value={settings.supabaseUrl}
                onChange={(e) => void onUpdate({ supabaseUrl: e.target.value })}
                placeholder="https://xxxx.supabase.co"
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 outline-none focus:border-[var(--accent)]"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">
                Publishable / Anon Key
              </span>
              <SecretInput
                value={settings.supabaseAnonKey}
                onChange={(val) => void onUpdate({ supabaseAnonKey: val })}
                placeholder="sb_publishable_... 或 eyJhbGciOiJIUzI1NiIs..."
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">数据表名</span>
                <input
                  value={settings.supabaseTable}
                  onChange={(e) => void onUpdate({ supabaseTable: e.target.value })}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 outline-none focus:border-[var(--accent)]"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">
                  同步标识 ID（手机电脑填同一个）
                </span>
                <input
                  value={settings.supabaseProfileId}
                  onChange={(e) => void onUpdate({ supabaseProfileId: e.target.value })}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 outline-none focus:border-[var(--accent)]"
                />
              </label>
            </div>
            <div className="flex items-center justify-between pt-1">
              <span className="text-[12px] text-[var(--text-muted)]">
                首次使用需在 Supabase SQL Editor 运行建表语句
              </span>
              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                onClick={() => void handleCopySql()}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {copiedSql ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedSql ? '已复制 SQL' : '复制建表 SQL'}
              </motion.button>
            </div>
          </motion.div>
        )}

        {settings.syncProvider === 'gist' && (
          <motion.div
            key="gist-form"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={SPRING_SNAPPY}
            className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-4 text-[13.5px]"
          >
            <label className="block">
              <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">
                GitHub Personal Access Token（需勾选 gist 权限）
              </span>
              <SecretInput
                value={settings.gistToken}
                onChange={(val) => void onUpdate({ gistToken: val })}
                placeholder="ghp_xxxxxxxxxxxx"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">
                Gist ID（首次同步留空将自动创建私有 Gist，另一台设备填同一个 ID）
              </span>
              <input
                value={settings.gistId}
                onChange={(e) => void onUpdate({ gistId: e.target.value })}
                placeholder="留空自动生成"
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 outline-none focus:border-[var(--accent)]"
              />
            </label>
          </motion.div>
        )}
      </AnimatePresence>

      {errorMessage && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] text-rose-600 dark:text-rose-400">
          {errorMessage}
        </div>
      )}

      {settings.lastSyncedAt && (
        <p className="text-[12px] text-[var(--text-muted)]">
          上次成功同步：{new Date(settings.lastSyncedAt).toLocaleString('zh-CN')}
        </p>
      )}

      {/* Local JSON Backup */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
        <span className="text-[12.5px] text-[var(--text-secondary)]">
          本地全量备份（随时导出/恢复 JSON）
        </span>
        <div className="flex items-center gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => void onExportJson()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            导出 JSON
          </motion.button>
          <motion.label
            whileTap={{ scale: 0.96 }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            恢复 JSON
            <input
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onImportJson(f);
                e.target.value = '';
              }}
            />
          </motion.label>
        </div>
      </div>
    </section>
  );
}
