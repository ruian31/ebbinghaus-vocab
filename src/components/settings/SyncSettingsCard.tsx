import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  CloudOff,
  Copy,
  KeyRound,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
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
}

export function SyncSettingsCard({
  settings,
  auth,
  syncStatus,
  errorMessage,
  onUpdate,
  onTriggerSync,
}: SyncSettingsCardProps) {
  const hasServerConfig = Boolean(
    settings.supabaseUrl.trim() && settings.supabaseAnonKey.trim()
  );
  const [showAdvanced, setShowAdvanced] = useState(
    settings.syncProvider === 'supabase' && !hasServerConfig
  );
  const [copiedSql, setCopiedSql] = useState(false);
  const [copiedPassphrase, setCopiedPassphrase] = useState(false);

  const authMode: SupabaseAuthMode = settings.supabaseAuthMode || 'account';
  const passphraseReady = settings.supabaseProfileId.trim().length >= MIN_SYNC_KEY_LENGTH;
  const gistReady = Boolean(settings.gistToken.trim());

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

  const providers: Array<{ id: SyncProvider; label: string }> = [
    { id: 'supabase', label: '云端同步（Supabase）' },
    { id: 'gist', label: 'GitHub Gist' },
    { id: 'none', label: '仅本地离线' },
  ];

  return (
    <section className="rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 md:p-6 shadow-[var(--card-shadow)] space-y-5">
      {/* Main Cloud Sync Area — Clean, Flat, Zero-Nesting */}
      <AnimatePresence mode="wait" initial={false}>
        {settings.syncProvider === 'none' && (
          <motion.div
            key="offline-mode"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={SPRING_SNAPPY}
            className="flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                <CloudOff className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-[15.5px] font-semibold text-[var(--text-primary)]">
                  当前为纯本地离线模式
                </h3>
                <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                  所有词库与学习进度仅保存在当前浏览器，随时可重新开启云端同步
                </p>
              </div>
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => void onUpdate({ syncProvider: 'supabase' })}
              className="rounded-xl bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:opacity-92 cursor-pointer"
            >
              开启云同步
            </motion.button>
          </motion.div>
        )}

        {settings.syncProvider === 'supabase' && authMode === 'account' && (
          <motion.div
            key="supabase-account"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={SPRING_SNAPPY}
          >
            <AccountAuthPanel
              auth={auth}
              hasServerConfig={hasServerConfig}
              syncStatus={syncStatus}
              lastSyncedAt={settings.lastSyncedAt}
              onTriggerSync={onTriggerSync}
            />
          </motion.div>
        )}

        {settings.syncProvider === 'supabase' && authMode === 'passphrase' && (
          <motion.div
            key="supabase-passphrase"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={SPRING_SNAPPY}
            className="space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
                  专属口令同步（免注册）
                </h3>
                <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
                  手机和电脑填入同一个 ≥ {MIN_SYNC_KEY_LENGTH} 位的专属口令即可双向自动同步，服务端哈希防枚举
                </p>
              </div>

              {passphraseReady && hasServerConfig && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  disabled={syncStatus === 'syncing'}
                  onClick={() => void onTriggerSync()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:opacity-92 disabled:opacity-55 cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
                  />
                  {syncStatus === 'syncing' ? '同步中...' : '立即同步'}
                </motion.button>
              )}
            </div>

            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  专属同步口令
                </span>
                <div className="flex items-center gap-1.5">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.95 }}
                    onClick={handleGeneratePassphrase}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3 text-[var(--accent)]" />
                    随机生成
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.95 }}
                    disabled={!settings.supabaseProfileId.trim()}
                    onClick={() => void handleCopyPassphrase()}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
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
                placeholder="输入一句自己记得住的 ≥ 12 位暗语，或点上方随机生成"
                className="rounded-xl bg-[var(--bg-canvas)]/70 py-2.5 focus:bg-[var(--bg-surface)]"
              />
            </div>

            {passphraseReady && settings.lastSyncedAt && (
              <p className="text-[12px] text-[var(--text-muted)]">
                上次成功同步：{new Date(settings.lastSyncedAt).toLocaleString('zh-CN')}
              </p>
            )}
          </motion.div>
        )}

        {settings.syncProvider === 'gist' && (
          <motion.div
            key="gist-mode"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={SPRING_SNAPPY}
            className="space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
                  GitHub Gist 同步
                </h3>
                <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
                  免费且永不休眠，使用个人私有 Gist 存储学习进度
                </p>
              </div>
              {gistReady && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  disabled={syncStatus === 'syncing'}
                  onClick={() => void onTriggerSync()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:opacity-92 disabled:opacity-55 cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
                  />
                  {syncStatus === 'syncing' ? '同步中...' : '立即同步'}
                </motion.button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                  GitHub Token（需勾选 gist 权限）
                </span>
                <SecretInput
                  value={settings.gistToken}
                  onChange={(val) => void onUpdate({ gistToken: val })}
                  placeholder="ghp_xxxxxxxxxxxx"
                  className="rounded-xl bg-[var(--bg-canvas)]/70 py-2.5 focus:bg-[var(--bg-surface)]"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                  Gist ID（首次留空自动创建）
                </span>
                <input
                  value={settings.gistId}
                  onChange={(e) => void onUpdate({ gistId: e.target.value })}
                  placeholder="留空自动生成，另一设备填同一 ID"
                  className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-[13.5px] outline-none transition-colors focus:border-[var(--accent)] focus:bg-[var(--bg-surface)]"
                />
              </label>
            </div>

            {gistReady && settings.lastSyncedAt && (
              <p className="text-[12px] text-[var(--text-muted)]">
                上次成功同步：{new Date(settings.lastSyncedAt).toLocaleString('zh-CN')}
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {errorMessage && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] text-rose-600 dark:text-rose-400">
          {errorMessage}
        </div>
      )}

      {/* Quiet Single-Line Footer: Alternative Mode Link + Advanced Backend Disclosure */}
      <div className="border-t border-[var(--border-subtle)] pt-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-muted)]">
          <div className="flex items-center">
            {settings.syncProvider === 'supabase' && authMode === 'account' && !auth.user && (
              <button
                type="button"
                onClick={() => void onUpdate({ supabaseAuthMode: 'passphrase' })}
                className="inline-flex items-center gap-1.5 py-0.5 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0" />
                <span className="text-trim">不想注册？改用专属口令同步</span>
              </button>
            )}
            {settings.syncProvider === 'supabase' && authMode === 'account' && auth.user && (
              <button
                type="button"
                onClick={() => void onUpdate({ supabaseAuthMode: 'passphrase' })}
                className="inline-flex items-center gap-1.5 py-0.5 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0" />
                <span className="text-trim">切换到口令同步模式</span>
              </button>
            )}
            {settings.syncProvider === 'supabase' && authMode === 'passphrase' && (
              <button
                type="button"
                onClick={() => void onUpdate({ supabaseAuthMode: 'account' })}
                className="inline-flex items-center gap-1.5 py-0.5 text-[var(--accent)] hover:underline cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                <span className="text-trim">返回用户名登录（推荐）</span>
              </button>
            )}
            {settings.syncProvider === 'gist' && (
              <button
                type="button"
                onClick={() => void onUpdate({ syncProvider: 'supabase' })}
                className="inline-flex items-center gap-1.5 py-0.5 text-[var(--accent)] hover:underline cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                <span className="text-trim">切回默认云端同步</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="inline-flex items-center gap-1.5 py-0.5 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
            <span className="text-trim">自定义同步后端（高级）</span>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
                showAdvanced ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>

        {/* Collapsible Developer / Power-User Backend Config */}
        <AnimatePresence initial={false}>
          {showAdvanced && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="mt-4 space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-4 text-[13px]">
                <div>
                  <span className="mb-2 block text-[12px] font-medium text-[var(--text-secondary)]">
                    同步方式
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {providers.map((p) => {
                      const active = settings.syncProvider === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => void onUpdate({ syncProvider: p.id })}
                          className={`rounded-lg border px-3 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {settings.syncProvider === 'supabase' && (
                  <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block">
                        <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">
                          Project URL
                        </span>
                        <input
                          value={settings.supabaseUrl}
                          onChange={(e) => void onUpdate({ supabaseUrl: e.target.value })}
                          placeholder="https://xxxx.supabase.co"
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[13px] outline-none focus:border-[var(--accent)]"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">
                          Publishable / Anon Key
                        </span>
                        <SecretInput
                          value={settings.supabaseAnonKey}
                          onChange={(val) => void onUpdate({ supabaseAnonKey: val })}
                          placeholder="sb_publishable_... 或 eyJ..."
                        />
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11.5px] text-[var(--text-muted)]">
                        已默认预填你的 Supabase 配置；如需自建新库，可复制 SQL 初始化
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
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}
