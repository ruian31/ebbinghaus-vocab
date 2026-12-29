import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  GitBranch,
  KeyRound,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import type { SupabaseAuthMode, UserSettings } from '../../types/vocab';
import type { SyncStatus } from '../../hooks/account/useSync';
import type { SupabaseAuthState } from '../../hooks/account/useSupabaseAuth';
import { DEFAULT_SETTINGS, HAS_ENV_SUPABASE } from '../../lib/learning/ebbinghaus';
import {
  getSupabaseHost,
  isCustomSupabaseConfig,
} from '../../lib/storage/supabaseClient';
import { MIN_SYNC_KEY_LENGTH } from '../../lib/storage/sync';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { CollapsibleSection, Switch } from '../ui/Controls';
import { AccountAuthPanel } from './AccountAuthPanel';
import { PassphraseSyncModal } from './PassphraseSyncModal';
import { SyncServiceModal } from './SyncServiceModal';

interface SyncSettingsCardProps {
  settings: UserSettings;
  auth: SupabaseAuthState;
  syncStatus: SyncStatus;
  errorMessage: string | null;
  onUpdate: (partial: Partial<UserSettings>) => Promise<UserSettings>;
  onTriggerSync: () => Promise<boolean>;
  onNotice: (message: string) => void;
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
  onNotice,
}: SyncSettingsCardProps) {
  const glass = useLiquidGlassEnabled();
  const [showPassphraseModal, setShowPassphraseModal] = useState(false);
  const [showServiceModal, setShowServiceModal] = useState(false);

  const devMode = Boolean(settings.developerMode);
  const cloudEnabled = settings.syncProvider !== 'none';
  const hasServerConfig = Boolean(
    settings.supabaseUrl.trim() && settings.supabaseAnonKey.trim()
  );
  const usingCustomSupabase =
    settings.syncProvider === 'supabase' &&
    isCustomSupabaseConfig(
      settings.supabaseUrl,
      settings.supabaseAnonKey,
      DEFAULT_SETTINGS.supabaseUrl,
      DEFAULT_SETTINGS.supabaseAnonKey,
      HAS_ENV_SUPABASE
    );
  const supabaseHost = getSupabaseHost(settings.supabaseUrl);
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

  const handleRestoreDefaultCloud = async () => {
    await onUpdate(
      HAS_ENV_SUPABASE
        ? {
            syncProvider: 'supabase',
            supabaseUrl: DEFAULT_SETTINGS.supabaseUrl,
            supabaseAnonKey: DEFAULT_SETTINGS.supabaseAnonKey,
            supabaseAuthMode: 'account',
          }
        : { syncProvider: 'supabase' }
    );
    onNotice('已切回默认云端同步');
  };

  const statusText = (ready: boolean, emptyLabel: string) =>
    !ready
      ? emptyLabel
      : syncStatus === 'syncing'
      ? '正在同步...'
      : syncStatus === 'error'
      ? '同步异常，请重试'
      : settings.lastSyncedAt
      ? `上次同步：${formatSyncTime(settings.lastSyncedAt)}`
      : '已就绪';

  const headerSubtitle = !cloudEnabled
    ? '已关闭 · 仅保存在当前设备'
    : settings.syncProvider === 'gist'
    ? 'GitHub Gist 多端同步'
    : usingCustomSupabase
    ? '已连接自建 Supabase'
    : '多端自动同步学习进度';

  const serviceSummaryLabel = !cloudEnabled
    ? '已关闭（本地离线）'
    : settings.syncProvider === 'gist'
    ? 'GitHub Gist'
    : usingCustomSupabase
    ? `自建 · ${supabaseHost || 'Supabase'}`
    : '官方云端';

  const dividerClass = glass
    ? 'border-black/8 dark:border-white/10'
    : 'border-[var(--border-subtle)]';

  return (
    <>
      <section
        className={
          glass
            ? 'rounded-[22px] border border-black/8 dark:border-white/14 bg-white/[0.92] md:bg-white/62 dark:bg-[#161b26]/[0.94] md:dark:bg-[#141822]/70 md:backdrop-blur-xl px-5 md:px-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.75),var(--card-shadow)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),var(--card-shadow)]'
            : 'rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 md:px-6 shadow-[var(--card-shadow)]'
        }
      >
        {/* Top Master Toggle Row: OFF = 本地离线, ON = 云端同步 */}
        <div className="flex items-center justify-between gap-4 py-4 md:py-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[15.5px] font-semibold tracking-tight text-[var(--text-primary)]">
                云端同步
              </h3>
              {cloudEnabled && usingCustomSupabase && supabaseHost && (
                <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                  <span className="truncate font-mono">自建 · {supabaseHost}</span>
                </span>
              )}
              {cloudEnabled && settings.syncProvider === 'gist' && (
                <span className="inline-flex items-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  GitHub Gist
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">{headerSubtitle}</p>
          </div>
          <Switch checked={cloudEnabled} onChange={handleToggleCloudSync} />
        </div>

        {/* Daily Sync Body (Always compact — zero server setup clutter) */}
        <CollapsibleSection open={cloudEnabled} className="-mx-5 md:-mx-6">
          <div className="px-5 md:px-6">
            <div className={`border-t pt-4 pb-4 space-y-4 ${dividerClass}`}>
              {settings.syncProvider === 'supabase' && !hasServerConfig && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[12.5px] text-[var(--text-muted)]">
                    {HAS_ENV_SUPABASE
                      ? '尚未配置服务器地址，可恢复默认或点击下方配置自建'
                      : '请点击下方「切换 / 配置」填写服务器信息'}
                  </p>
                  {HAS_ENV_SUPABASE &&
                    (glass ? (
                      <GlassButton
                        size="sm"
                        material="tinted"
                        icon={<RotateCcw />}
                        iconPosition="start"
                        onClick={() => void handleRestoreDefaultCloud()}
                        className="bg-blue-600 text-white"
                      >
                        恢复默认
                      </GlassButton>
                    ) : (
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        onClick={() => void handleRestoreDefaultCloud()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:opacity-92 cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                        <span className="text-trim">恢复默认</span>
                      </motion.button>
                    ))}
                </div>
              )}

              {settings.syncProvider === 'supabase' && hasServerConfig && authMode === 'account' && (
                <AccountAuthPanel
                  auth={auth}
                  hasServerConfig={hasServerConfig}
                  customServerHost={usingCustomSupabase ? supabaseHost : null}
                  syncStatus={syncStatus}
                  lastSyncedAt={settings.lastSyncedAt}
                  onTriggerSync={onTriggerSync}
                />
              )}

              {settings.syncProvider === 'supabase' &&
                hasServerConfig &&
                authMode === 'passphrase' && (
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                        <KeyRound className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
                            口令同步
                          </span>
                          {passphraseReady && (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                              <span className="text-trim">自动同步</span>
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
                          {statusText(passphraseReady, '尚未设置口令')}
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
                          <span className="text-trim">
                            {passphraseReady ? '管理口令' : '设置口令'}
                          </span>
                        </motion.button>
                      </div>
                    )}
                  </div>
                )}

              {settings.syncProvider === 'gist' && (
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                      <GitBranch className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
                          GitHub Gist
                        </span>
                        {gistReady && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            <span className="text-trim">自动同步</span>
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
                        {statusText(gistReady, '尚未配置 GitHub Token')}
                      </p>
                    </div>
                  </div>

                  {glass ? (
                    <div className="flex items-center gap-2.5">
                      {gistReady && (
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
                      {!devMode && (
                        <GlassButton
                          size="sm"
                          material="clear"
                          icon={<SlidersHorizontal />}
                          iconPosition="start"
                          onClick={() => setShowServiceModal(true)}
                        >
                          配置
                        </GlassButton>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      {gistReady && (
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
                      {!devMode && (
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.96 }}
                          onClick={() => setShowServiceModal(true)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                          <span className="text-trim">配置</span>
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

              {/* Quiet Auth Switch Link (normal mode only) */}
              {!devMode &&
                ((settings.syncProvider === 'supabase' && hasServerConfig) ||
                  settings.syncProvider === 'gist') && (
                  <div className={`border-t pt-3.5 flex items-center text-[12px] text-[var(--text-muted)] ${dividerClass}`}>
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
                        <span className="text-trim">改用账号登录</span>
                      </button>
                    )}
                    {settings.syncProvider === 'gist' && (
                      <button
                        type="button"
                        onClick={() => void handleRestoreDefaultCloud()}
                        className="inline-flex items-center gap-1.5 py-0.5 text-[var(--accent)] hover:underline cursor-pointer"
                      >
                        <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                        <span className="text-trim">切回默认云端同步</span>
                      </button>
                    )}
                  </div>
                )}
            </div>
          </div>
        </CollapsibleSection>

        {/* Single Quiet Service Row (Developer Mode only — opens fixed-height modal) */}
        {devMode && (
          <div
            className={`border-t py-3.5 flex flex-wrap items-center justify-between gap-2.5 text-[12.5px] ${dividerClass}`}
          >
            <div className="min-w-0 flex items-center gap-1.5 text-[var(--text-muted)]">
              <span className="shrink-0">同步服务：</span>
              <span className="truncate font-medium text-[var(--text-primary)]">
                {serviceSummaryLabel}
              </span>
            </div>
            {glass ? (
              <GlassButton
                size="sm"
                material="clear"
                icon={<SlidersHorizontal />}
                iconPosition="start"
                onClick={() => setShowServiceModal(true)}
              >
                切换 / 配置
              </GlassButton>
            ) : (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => setShowServiceModal(true)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[12px] font-medium text-[var(--accent)] hover:border-[var(--accent)] transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                <span className="text-trim">切换 / 配置</span>
              </motion.button>
            )}
          </div>
        )}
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

      <AnimatePresence>
        {showServiceModal && (
          <SyncServiceModal
            settings={settings}
            onClose={() => setShowServiceModal(false)}
            onSave={onUpdate}
            onNotice={onNotice}
          />
        )}
      </AnimatePresence>
    </>
  );
}
