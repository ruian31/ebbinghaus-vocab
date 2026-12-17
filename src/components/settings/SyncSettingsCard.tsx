import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  KeyRound,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import type { SupabaseAuthMode, UserSettings } from '../../types/vocab';
import type { SyncStatus } from '../../hooks/useSync';
import type { SupabaseAuthState } from '../../hooks/useSupabaseAuth';
import { DEFAULT_SETTINGS, HAS_ENV_SUPABASE } from '../../lib/ebbinghaus';
import { MIN_SYNC_KEY_LENGTH } from '../../lib/sync';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import { SecretInput, Switch } from '../ui/Controls';
import { AccountAuthPanel } from './AccountAuthPanel';
import { PassphraseSyncModal } from './PassphraseSyncModal';

interface SyncSettingsCardProps {
  settings: UserSettings;
  auth: SupabaseAuthState;
  syncStatus: SyncStatus;
  errorMessage: string | null;
  onUpdate: (partial: Partial<UserSettings>) => Promise<UserSettings>;
  onTriggerSync: () => Promise<boolean>;
}

function formatSyncTime(ts: number): string {
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return '刚刚同步';
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const today = new Date();
  if (
    d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate()
  ) {
    return `今日 ${hh}:${mm}`;
  }
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

export function SyncSettingsCard({
  settings,
  auth,
  syncStatus,
  errorMessage,
  onUpdate,
  onTriggerSync,
}: SyncSettingsCardProps) {
  const glass = useLiquidGlassEnabled();
  const [showPassphraseModal, setShowPassphraseModal] = useState(false);

  const cloudEnabled = settings.syncProvider !== 'none';
  const hasServerConfig = Boolean(
    settings.supabaseUrl.trim() && settings.supabaseAnonKey.trim()
  );
  const authMode: SupabaseAuthMode = settings.supabaseAuthMode || 'account';
  const passphraseReady = settings.supabaseProfileId.trim().length >= MIN_SYNC_KEY_LENGTH;
  const gistReady = Boolean(settings.gistToken.trim());

  const handleToggleCloudSync = (enabled: boolean) => {
    if (!enabled) {
      void onUpdate({ syncProvider: 'none' });
      return;
    }
    void onUpdate(
      HAS_ENV_SUPABASE && !hasServerConfig
        ? {
            syncProvider: 'supabase',
            supabaseUrl: DEFAULT_SETTINGS.supabaseUrl,
            supabaseAnonKey: DEFAULT_SETTINGS.supabaseAnonKey,
          }
        : { syncProvider: 'supabase' }
    );
  };

  const handleSavePassphrase = async (passphrase: string) => {
    await onUpdate({
      syncProvider: 'supabase',
      supabaseAuthMode: 'passphrase',
      supabaseProfileId: passphrase,
    });
  };

  const handleRestoreDefaultCloud = () => {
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

  const passphraseStatusText = !passphraseReady
    ? '尚未设置口令'
    : syncStatus === 'syncing'
    ? '正在同步...'
    : syncStatus === 'error'
    ? '同步异常，请重试'
    : settings.lastSyncedAt
    ? `上次同步：${formatSyncTime(settings.lastSyncedAt)}`
    : '已就绪';

  const headerSubtitle = !cloudEnabled
    ? '本地使用中 · 数据仅保存在当前设备'
    : settings.syncProvider === 'gist'
    ? 'GitHub Gist 多端同步'
    : '多端自动同步学习进度';

  return (
    <>
      <section
        className={
          glass
            ? 'rounded-[22px] border border-black/8 dark:border-white/12 bg-white/62 dark:bg-[#141822]/70 backdrop-blur-xl px-5 md:px-6 shadow-[var(--card-shadow)]'
            : 'rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 md:px-6 shadow-[var(--card-shadow)]'
        }
      >
        {/* Top iCloud-Style Master Toggle Row: OFF = 本地使用, ON = 云端同步 */}
        <div className="flex items-center justify-between gap-4 py-4 md:py-5">
          <div className="min-w-0">
            <h3 className="text-[15.5px] font-semibold tracking-tight text-[var(--text-primary)]">
              云端同步
            </h3>
            <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">{headerSubtitle}</p>
          </div>
          <Switch checked={cloudEnabled} onChange={handleToggleCloudSync} />
        </div>

        {/* Smooth Expandable Cloud Sync Body (Hidden completely in Local-Only mode) */}
        <AnimatePresence initial={false}>
          {cloudEnabled && (
            <motion.div
              key="cloud-sync-body"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div
                className={`border-t pt-4 pb-4 space-y-4 ${
                  glass ? 'border-black/8 dark:border-white/10' : 'border-[var(--border-subtle)]'
                }`}
              >
                {settings.syncProvider === 'supabase' && !hasServerConfig && (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-[12.5px] text-[var(--text-muted)]">
                      {HAS_ENV_SUPABASE
                        ? '检测到服务器地址为空，点击右侧按钮一键恢复默认配置'
                        : '请开启下方「开发者模式」填写服务器信息'}
                    </p>
                    {HAS_ENV_SUPABASE &&
                      (glass ? (
                        <GlassButton
                          size="sm"
                          material="tinted"
                          icon={<RotateCcw />}
                          iconPosition="start"
                          onClick={handleRestoreDefaultCloud}
                          className="bg-blue-600 text-white"
                        >
                          恢复默认配置
                        </GlassButton>
                      ) : (
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.96 }}
                          onClick={handleRestoreDefaultCloud}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:opacity-92 cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                          <span className="text-trim">恢复默认配置</span>
                        </motion.button>
                      ))}
                  </div>
                )}

                {settings.syncProvider === 'supabase' && hasServerConfig && authMode === 'account' && (
                  <AccountAuthPanel
                    auth={auth}
                    hasServerConfig={hasServerConfig}
                    syncStatus={syncStatus}
                    lastSyncedAt={settings.lastSyncedAt}
                    onTriggerSync={onTriggerSync}
                  />
                )}

                {settings.syncProvider === 'supabase' && hasServerConfig && authMode === 'passphrase' && (
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                        <KeyRound className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
                            专属口令同步
                          </span>
                          {passphraseReady && (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                              <span className="text-trim">自动同步</span>
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
                          {passphraseStatusText}
                        </p>
                      </div>
                    </div>

                    {glass ? (
                      <div className="flex items-center gap-2.5">
                        {passphraseReady && (
                          <GlassButton
                            size="sm"
                            material="tinted"
                            disabled={syncStatus === 'syncing'}
                            icon={
                              <RefreshCw
                                className={syncStatus === 'syncing' ? 'animate-spin' : ''}
                              />
                            }
                            iconPosition="start"
                            onClick={() => void onTriggerSync()}
                            className="bg-blue-600 text-white"
                          >
                            {syncStatus === 'syncing' ? '同步中...' : '立即同步'}
                          </GlassButton>
                        )}
                        <GlassButton
                          size="sm"
                          material="clear"
                          icon={<KeyRound />}
                          iconPosition="start"
                          onClick={() => setShowPassphraseModal(true)}
                        >
                          {passphraseReady ? '管理口令' : '设置口令'}
                        </GlassButton>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        {passphraseReady && (
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.96 }}
                            disabled={syncStatus === 'syncing'}
                            onClick={() => void onTriggerSync()}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-[13px] font-medium text-white hover:opacity-92 disabled:opacity-55 cursor-pointer"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 shrink-0 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
                            />
                            <span className="text-trim">
                              {syncStatus === 'syncing' ? '同步中...' : '立即同步'}
                            </span>
                          </motion.button>
                        )}
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.96 }}
                          onClick={() => setShowPassphraseModal(true)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          <KeyRound className="h-3.5 w-3.5 shrink-0" />
                          <span className="text-trim">{passphraseReady ? '管理口令' : '设置口令'}</span>
                        </motion.button>
                      </div>
                    )}
                  </div>
                )}

                {settings.syncProvider === 'gist' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <label className="block">
                        <span className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                          GitHub Token（gist 权限）
                        </span>
                        <SecretInput
                          value={settings.gistToken}
                          onChange={(val) => void onUpdate({ gistToken: val })}
                          placeholder="ghp_xxxxxxxxxxxx"
                          className={glass ? '' : 'rounded-xl bg-[var(--bg-canvas)]/70 py-2.5 focus:bg-[var(--bg-surface)]'}
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                          Gist ID（首次留空自动创建）
                        </span>
                        {glass ? (
                          <GlassInput
                            size="md"
                            value={settings.gistId}
                            onValueChange={(val) => void onUpdate({ gistId: val })}
                            clearLabel="清空 Gist ID"
                            placeholder="留空自动生成"
                            className="w-full"
                          />
                        ) : (
                          <input
                            value={settings.gistId}
                            onChange={(e) => void onUpdate({ gistId: e.target.value })}
                            placeholder="留空自动生成"
                            className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-[13.5px] outline-none transition-colors focus:border-[var(--accent)] focus:bg-[var(--bg-surface)]"
                          />
                        )}
                      </label>
                    </div>
                    {gistReady && (
                      <div className="flex justify-end">
                        {glass ? (
                          <GlassButton
                            size="sm"
                            material="tinted"
                            disabled={syncStatus === 'syncing'}
                            icon={
                              <RefreshCw
                                className={syncStatus === 'syncing' ? 'animate-spin' : ''}
                              />
                            }
                            iconPosition="start"
                            onClick={() => void onTriggerSync()}
                            className="bg-blue-600 text-white"
                          >
                            {syncStatus === 'syncing' ? '同步中...' : '立即同步'}
                          </GlassButton>
                        ) : (
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.96 }}
                            disabled={syncStatus === 'syncing'}
                            onClick={() => void onTriggerSync()}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:opacity-92 disabled:opacity-55 cursor-pointer"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 shrink-0 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
                            />
                            <span className="text-trim">
                              {syncStatus === 'syncing' ? '同步中...' : '立即同步'}
                            </span>
                          </motion.button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {errorMessage && (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] text-rose-600 dark:text-rose-400">
                    {errorMessage}
                  </div>
                )}

                {/* Quiet Mode Switch Link (Login vs Passphrase Modal) */}
                {(settings.syncProvider === 'supabase' && hasServerConfig) ||
                settings.syncProvider === 'gist' ? (
                  <div className="border-t border-[var(--border-subtle)] pt-4 flex items-center text-[12px] text-[var(--text-muted)]">
                    {settings.syncProvider === 'supabase' && authMode === 'account' && (
                      <button
                        type="button"
                        onClick={() => setShowPassphraseModal(true)}
                        className="inline-flex items-center gap-1.5 py-0.5 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        <KeyRound className="h-3.5 w-3.5 shrink-0" />
                        <span className="text-trim">使用口令同步</span>
                      </button>
                    )}
                    {settings.syncProvider === 'supabase' && authMode === 'passphrase' && (
                      <button
                        type="button"
                        onClick={() => void onUpdate({ supabaseAuthMode: 'account' })}
                        className="inline-flex items-center gap-1.5 py-0.5 text-[var(--accent)] hover:underline cursor-pointer"
                      >
                        <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                        <span className="text-trim">返回用户名登录</span>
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
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      <AnimatePresence>
        {showPassphraseModal && (
          <PassphraseSyncModal
            initialValue={settings.supabaseProfileId}
            isActive={authMode === 'passphrase'}
            onClose={() => setShowPassphraseModal(false)}
            onSaveAndEnable={handleSavePassphrase}
          />
        )}
      </AnimatePresence>
    </>
  );
}
