import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  CloudOff,
  Copy,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { SupabaseAuthMode, UserSettings } from '../../types/vocab';
import type { SyncStatus } from '../../hooks/useSync';
import type { SupabaseAuthState } from '../../hooks/useSupabaseAuth';
import { DEFAULT_SETTINGS, HAS_ENV_SUPABASE } from '../../lib/ebbinghaus';
import { generateSyncPassphrase, MIN_SYNC_KEY_LENGTH } from '../../lib/sync';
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

const SLIDE_TRANSITION = {
  duration: 0.2,
  ease: [0.22, 1, 0.36, 1] as const,
};

export function SyncSettingsCard({
  settings,
  auth,
  syncStatus,
  errorMessage,
  onUpdate,
  onTriggerSync,
}: SyncSettingsCardProps) {
  const [copiedPassphrase, setCopiedPassphrase] = useState(false);
  const [slideDir, setSlideDir] = useState<1 | -1>(1);

  const hasServerConfig = Boolean(
    settings.supabaseUrl.trim() && settings.supabaseAnonKey.trim()
  );
  const authMode: SupabaseAuthMode = settings.supabaseAuthMode || 'account';
  const passphraseReady = settings.supabaseProfileId.trim().length >= MIN_SYNC_KEY_LENGTH;
  const gistReady = Boolean(settings.gistToken.trim());

  const handleSwitchAuthMode = (nextMode: SupabaseAuthMode) => {
    setSlideDir(nextMode === 'passphrase' ? 1 : -1);
    void onUpdate({ supabaseAuthMode: nextMode });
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

  const handleRestoreDefaultCloud = () => {
    setSlideDir(-1);
    void onUpdate(
      HAS_ENV_SUPABASE
        ? {
            syncProvider: 'supabase',
            supabaseUrl: DEFAULT_SETTINGS.supabaseUrl,
            supabaseAnonKey: DEFAULT_SETTINGS.supabaseAnonKey,
          }
        : { syncProvider: 'supabase' }
    );
  };

  const activeViewKey =
    settings.syncProvider === 'none'
      ? 'offline-mode'
      : settings.syncProvider === 'gist'
      ? 'gist-mode'
      : !hasServerConfig
      ? 'missing-server-config'
      : authMode === 'passphrase'
      ? 'supabase-passphrase'
      : 'supabase-account';

  return (
    <section className="rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 md:p-6 shadow-[var(--card-shadow)] space-y-5">
      {/*
        Single-Cell CSS Grid + Locked Desktop Min-Height:
        切换「用户名登录 ↔ 口令同步」时进出视图在同一格内平滑横移交错，高度 0 跳动
      */}
      <div className="grid overflow-x-clip sm:min-h-[192px]">
        <AnimatePresence initial={false} custom={slideDir}>
          {activeViewKey === 'offline-mode' && (
            <motion.div
              key="offline-mode"
              initial={{ opacity: 0, x: slideDir * 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: slideDir * -20 }}
              transition={SLIDE_TRANSITION}
              className="col-start-1 row-start-1 flex flex-col justify-center"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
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
                  onClick={handleRestoreDefaultCloud}
                  className="inline-flex items-center rounded-xl bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:opacity-92 cursor-pointer"
                >
                  <span className="text-trim">开启云同步</span>
                </motion.button>
              </div>
            </motion.div>
          )}

          {activeViewKey === 'missing-server-config' && (
            <motion.div
              key="missing-server-config"
              initial={{ opacity: 0, x: slideDir * 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: slideDir * -20 }}
              transition={SLIDE_TRANSITION}
              className="col-start-1 row-start-1 flex flex-col justify-center"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-[15.5px] font-semibold text-[var(--text-primary)]">
                    云端服务器配置未就绪
                  </h3>
                  <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                    {HAS_ENV_SUPABASE
                      ? '检测到服务器地址为空，点击右侧按钮可一键恢复默认云端配置'
                      : '请开启下方「开发者模式」填写自定义 Supabase 服务器信息'}
                  </p>
                </div>
                {HAS_ENV_SUPABASE && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={handleRestoreDefaultCloud}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:opacity-92 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                    <span className="text-trim">恢复默认云端配置</span>
                  </motion.button>
                )}
              </div>
            </motion.div>
          )}

          {activeViewKey === 'supabase-account' && (
            <motion.div
              key="supabase-account"
              initial={{ opacity: 0, x: slideDir * 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: slideDir * -20 }}
              transition={SLIDE_TRANSITION}
              className="col-start-1 row-start-1 flex flex-col"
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

          {activeViewKey === 'supabase-passphrase' && (
            <motion.div
              key="supabase-passphrase"
              initial={{ opacity: 0, x: slideDir * 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: slideDir * -20 }}
              transition={SLIDE_TRANSITION}
              className="col-start-1 row-start-1 flex flex-col justify-between gap-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
                    专属口令同步（免注册）
                  </h3>
                  <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
                    手机和电脑填入同一个 ≥ {MIN_SYNC_KEY_LENGTH} 位的专属口令即可双向自动同步
                  </p>
                </div>

                {passphraseReady && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    disabled={syncStatus === 'syncing'}
                    onClick={() => void onTriggerSync()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:opacity-92 disabled:opacity-55 cursor-pointer"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 shrink-0 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
                    />
                    <span className="text-trim">{syncStatus === 'syncing' ? '同步中...' : '立即同步'}</span>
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
                      <Sparkles className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                      <span className="text-trim">随机生成</span>
                    </motion.button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      disabled={!settings.supabaseProfileId.trim()}
                      onClick={() => void handleCopyPassphrase()}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                    >
                      {copiedPassphrase ? (
                        <Check className="h-3 w-3 shrink-0 text-emerald-500" />
                      ) : (
                        <Copy className="h-3 w-3 shrink-0" />
                      )}
                      <span className="text-trim">{copiedPassphrase ? '已复制' : '复制口令'}</span>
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

              <p className="text-[12px] text-[var(--text-muted)]">
                {passphraseReady && settings.lastSyncedAt
                  ? `上次成功同步：${new Date(settings.lastSyncedAt).toLocaleString('zh-CN')}`
                  : '服务端采用防枚举哈希校验，仅持有完整口令才能读写对应进度'}
              </p>
            </motion.div>
          )}

          {activeViewKey === 'gist-mode' && (
            <motion.div
              key="gist-mode"
              initial={{ opacity: 0, x: slideDir * 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: slideDir * -20 }}
              transition={SLIDE_TRANSITION}
              className="col-start-1 row-start-1 flex flex-col justify-between gap-4"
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
                      className={`h-3.5 w-3.5 shrink-0 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
                    />
                    <span className="text-trim">{syncStatus === 'syncing' ? '同步中...' : '立即同步'}</span>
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

              <p className="text-[12px] text-[var(--text-muted)]">
                {gistReady && settings.lastSyncedAt
                  ? `上次成功同步：${new Date(settings.lastSyncedAt).toLocaleString('zh-CN')}`
                  : '首次同步将自动创建一个私有 Gist，另一设备填入同一 Gist ID 即可互通'}
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {errorMessage && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] text-rose-600 dark:text-rose-400">
          {errorMessage}
        </div>
      )}

      {/* Quiet Mode Switch Link (Zero developer jargon!) */}
      {(settings.syncProvider === 'supabase' && hasServerConfig) ||
      settings.syncProvider === 'gist' ? (
        <div className="border-t border-[var(--border-subtle)] pt-3.5 flex items-center text-[12px] text-[var(--text-muted)]">
          {settings.syncProvider === 'supabase' && authMode === 'account' && !auth.user && (
            <button
              type="button"
              onClick={() => handleSwitchAuthMode('passphrase')}
              className="inline-flex items-center gap-1.5 py-0.5 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <KeyRound className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">不想注册？改用专属口令同步</span>
            </button>
          )}
          {settings.syncProvider === 'supabase' && authMode === 'account' && auth.user && (
            <button
              type="button"
              onClick={() => handleSwitchAuthMode('passphrase')}
              className="inline-flex items-center gap-1.5 py-0.5 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <KeyRound className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">切换到口令同步模式（不退出当前登录）</span>
            </button>
          )}
          {settings.syncProvider === 'supabase' && authMode === 'passphrase' && (
            <button
              type="button"
              onClick={() => handleSwitchAuthMode('account')}
              className="inline-flex items-center gap-1.5 py-0.5 text-[var(--accent)] hover:underline cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">返回用户名登录（推荐）</span>
            </button>
          )}
          {settings.syncProvider === 'gist' && (
            <button
              type="button"
              onClick={handleRestoreDefaultCloud}
              className="inline-flex items-center gap-1.5 py-0.5 text-[var(--accent)] hover:underline cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">切回默认云端同步</span>
            </button>
          )}
        </div>
      ) : null}
    </section>
  );
}
