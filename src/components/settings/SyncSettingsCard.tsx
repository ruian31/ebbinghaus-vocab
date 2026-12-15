import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  ChevronDown,
  Cloud,
  Copy,
  Download,
  KeyRound,
  RefreshCw,
  Server,
  Sparkles,
  Upload,
  UserCheck,
} from 'lucide-react';
import type { SupabaseAuthMode, SyncProvider, UserSettings } from '../../types/vocab';
import type { SyncStatus } from '../../hooks/useSync';
import type { SupabaseAuthState } from '../../hooks/useSupabaseAuth';
import {
  generateSyncPassphrase,
  MIN_SYNC_KEY_LENGTH,
  SUPABASE_SETUP_SQL,
} from '../../lib/sync';
import { SPRING_SNAPPY } from '../../lib/motion';
import { SecretInput } from '../ui/Controls';
import { AccountAuthPanel } from './AccountAuthPanel';

interface SyncSettingsCardProps {
  settings: UserSettings;
  auth: SupabaseAuthState;
  syncStatus: SyncStatus;
  errorMessage: string | null;
  onUpdate: (partial: Partial<UserSettings>) => Promise<UserSettings>;
  onTriggerSync: () => Promise<boolean>;
  onExportJson: () => Promise<void>;
  onImportJson: (file: File) => Promise<void>;
}

export function SyncSettingsCard({
  settings,
  auth,
  syncStatus,
  errorMessage,
  onUpdate,
  onTriggerSync,
  onExportJson,
  onImportJson,
}: SyncSettingsCardProps) {
  const hasServerConfig = Boolean(
    settings.supabaseUrl.trim() && settings.supabaseAnonKey.trim()
  );
  const [showAdvancedServer, setShowAdvancedServer] = useState(!hasServerConfig);
  const [copiedSql, setCopiedSql] = useState(false);
  const [copiedPassphrase, setCopiedPassphrase] = useState(false);

  const authMode: SupabaseAuthMode = settings.supabaseAuthMode || 'account';

  const handleCopySql = async () => {
    await navigator.clipboard.writeText(SUPABASE_SETUP_SQL);
    setCopiedSql(true);
    window.setTimeout(() => setCopiedSql(false), 1800);
  };

  const handleCopyPassphrase = async () => {
    const val = settings.supabaseProfileId.trim();
    if (!val) return;
    await navigator.clipboard.writeText(val);
    setCopiedPassphrase(true);
    window.setTimeout(() => setCopiedPassphrase(false), 1800);
  };

  const handleGeneratePassphrase = () => {
    void onUpdate({ supabaseProfileId: generateSyncPassphrase() });
  };

  const providers: Array<{ id: SyncProvider; label: string; hint: string }> = [
    { id: 'supabase', label: 'Supabase（推荐）', hint: '支持用户名登录或口令同步，免费 500MB' },
    { id: 'gist', label: 'GitHub Gist', hint: '免费且永不休眠，仅需 gist 权限 Token' },
    { id: 'none', label: '仅本地离线', hint: '数据仅存于本机 IndexedDB' },
  ];

  const canTriggerSync =
    settings.syncProvider === 'gist'
      ? Boolean(settings.gistToken.trim())
      : settings.syncProvider === 'supabase'
      ? hasServerConfig &&
        (authMode === 'account'
          ? Boolean(auth.user)
          : settings.supabaseProfileId.trim().length >= MIN_SYNC_KEY_LENGTH)
      : false;

  return (
    <section className="rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 md:p-6 shadow-[var(--card-shadow)] space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-[15.5px] font-semibold">
            <Cloud className="h-4 w-4 text-[var(--accent)]" />
            多端云同步（手机 ↔ 电脑）
          </h3>
          <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
            本地优先 + 单词级时间戳双向合并，背词停顿 4 秒或切后台自动同步
          </p>
        </div>

        {settings.syncProvider !== 'none' && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            disabled={syncStatus === 'syncing' || !canTriggerSync}
            onClick={() => void onTriggerSync()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-[13px] font-medium text-white hover:opacity-92 disabled:opacity-50 cursor-pointer"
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
            className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-4 text-[13.5px]"
          >
            {/* Auth Mode Switcher: Username Login vs Passphrase */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 select-none">
                {(
                  [
                    { id: 'account', label: '用户名登录（推荐）', icon: UserCheck },
                    { id: 'passphrase', label: '专属口令（免注册）', icon: KeyRound },
                  ] as const
                ).map(({ id, label, icon: Icon }) => {
                  const active = authMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => void onUpdate({ supabaseAuthMode: id })}
                      className={`relative inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'text-[var(--accent)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="supabase-auth-mode-pill"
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

              {hasServerConfig && (
                <span className="inline-flex items-center gap-1 text-[11.5px] text-emerald-600 dark:text-emerald-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  云端服务已连接
                </span>
              )}
            </div>

            {/* Active Mode Panel */}
            {authMode === 'account' ? (
              <AccountAuthPanel auth={auth} hasServerConfig={hasServerConfig} />
            ) : (
              <div className="block">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] text-[var(--text-secondary)]">
                    专属同步口令（至少 {MIN_SYNC_KEY_LENGTH} 位，手机电脑填同一个）
                  </span>
                  <div className="flex items-center gap-1.5">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      onClick={handleGeneratePassphrase}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Sparkles className="h-3 w-3 text-[var(--accent)]" />
                      随机生成
                    </motion.button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      disabled={!settings.supabaseProfileId.trim()}
                      onClick={() => void handleCopyPassphrase()}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                    >
                      {copiedPassphrase ? (
                        <Check className="h-3 w-3 text-emerald-500" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedPassphrase ? '已复制' : '复制口令'}
                    </motion.button>
                  </div>
                </div>
                <SecretInput
                  value={settings.supabaseProfileId}
                  onChange={(val) => void onUpdate({ supabaseProfileId: val })}
                  placeholder="例如：ev-xxxx-xxxx-xxxx-xxxx（仅存在本机，服务端哈希校验）"
                />
                <p className="mt-1.5 text-[11.5px] text-[var(--text-muted)]">
                  服务端采用防枚举哈希口令模式：无法列出任何人的同步 ID，仅持有完整口令才能读写对应进度。
                </p>
              </div>
            )}

            {/* Collapsible Advanced Server Config (URL / Key / Setup SQL) */}
            <div className="border-t border-[var(--border-subtle)] pt-3">
              <button
                type="button"
                onClick={() => setShowAdvancedServer((v) => !v)}
                className="flex w-full items-center justify-between text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-secondary)] transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Server className="h-3.5 w-3.5" />
                  高级服务器配置（Project URL / Publishable Key）
                  {hasServerConfig && (
                    <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)]">
                      已预填
                    </span>
                  )}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-200 ${
                    showAdvancedServer ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <AnimatePresence initial={false}>
                {showAdvancedServer && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="overflow-hidden"
                  >
                    <div className="mt-3 space-y-3">
                      <label className="block">
                        <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">
                          Project URL
                        </span>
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
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <span className="text-[11.5px] text-[var(--text-muted)]">
                          如需自建 Supabase 数据库，可复制初始化 SQL 到 SQL Editor 运行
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
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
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
