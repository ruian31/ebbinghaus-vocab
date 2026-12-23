import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Code2, Copy, Film, RotateCcw, Save, Sparkles, Trash2, X } from 'lucide-react';
import { GlassButton, GlassTabs } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import type { SyncProvider, UserSettings } from '../../types/vocab';
import { DEFAULT_SETTINGS, HAS_ENV_SUPABASE } from '../../lib/ebbinghaus';
import { SUPABASE_SETUP_SQL } from '../../lib/sync';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import { SecretInput } from '../ui/Controls';

interface DeveloperSyncCardProps {
  settings: UserSettings;
  demoModeActive: boolean;
  onUpdate: (partial: Partial<UserSettings>) => Promise<UserSettings>;
  onLoadDemoData: () => Promise<void>;
  onExitDemoMode: () => Promise<void>;
  onReplayOnboarding: () => void;
  onNotice: (message: string) => void;
}

const CARD_INPUT_OPTICS = {
  shadow: 0.45,
  shadowSoftness: 1,
  shadowOffset: 0.7,
} as const;

export function DeveloperSyncCard({
  settings,
  demoModeActive,
  onUpdate,
  onLoadDemoData,
  onExitDemoMode,
  onReplayOnboarding,
  onNotice,
}: DeveloperSyncCardProps) {
  const glass = useLiquidGlassEnabled();
  const [draftUrl, setDraftUrl] = useState(settings.supabaseUrl);
  const [draftKey, setDraftKey] = useState(settings.supabaseAnonKey);
  const [copiedSql, setCopiedSql] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);

  // 外部变更（如恢复默认）时同步刷新草稿
  useEffect(() => {
    setDraftUrl(settings.supabaseUrl);
    setDraftKey(settings.supabaseAnonKey);
  }, [settings.supabaseUrl, settings.supabaseAnonKey]);

  const hasUnsavedChanges =
    draftUrl.trim() !== settings.supabaseUrl.trim() ||
    draftKey.trim() !== settings.supabaseAnonKey.trim();

  const isCustomServer =
    HAS_ENV_SUPABASE &&
    (settings.syncProvider !== 'supabase' ||
      settings.supabaseUrl.trim() !== DEFAULT_SETTINGS.supabaseUrl ||
      settings.supabaseAnonKey.trim() !== DEFAULT_SETTINGS.supabaseAnonKey);

  const handleSaveServer = async () => {
    const nextUrl = draftUrl.trim();
    const nextKey = draftKey.trim();
    if (!nextUrl || !nextKey) {
      onNotice('Project URL 和 Publishable Key 均不能为空');
      return;
    }
    await onUpdate({
      syncProvider: 'supabase',
      supabaseUrl: nextUrl,
      supabaseAnonKey: nextKey,
    });
    onNotice('已保存自定义 Supabase 服务器配置');
  };

  const handleRestoreDefaults = async () => {
    if (!HAS_ENV_SUPABASE) return;
    await onUpdate({
      syncProvider: 'supabase',
      supabaseUrl: DEFAULT_SETTINGS.supabaseUrl,
      supabaseAnonKey: DEFAULT_SETTINGS.supabaseAnonKey,
    });
    onNotice('已一键恢复默认云端服务器配置');
  };

  const handleCopySql = async () => {
    await navigator.clipboard.writeText(SUPABASE_SETUP_SQL);
    setCopiedSql(true);
    window.setTimeout(() => setCopiedSql(false), 1800);
  };

  const handleExitDeveloperMode = async () => {
    // 退出开发者模式时，若当前 Supabase 配置被清空，自动恢复默认配置防止普通界面不可用
    const needsAutoRestore =
      HAS_ENV_SUPABASE &&
      settings.syncProvider === 'supabase' &&
      (!settings.supabaseUrl.trim() || !settings.supabaseAnonKey.trim());

    await onUpdate(
      needsAutoRestore
        ? {
            developerMode: false,
            supabaseUrl: DEFAULT_SETTINGS.supabaseUrl,
            supabaseAnonKey: DEFAULT_SETTINGS.supabaseAnonKey,
          }
        : { developerMode: false }
    );
    onNotice('已关闭开发者模式');
  };

  const providers: Array<{ id: SyncProvider; label: string }> = [
    { id: 'supabase', label: '云端同步（Supabase）' },
    { id: 'gist', label: 'GitHub Gist' },
    { id: 'none', label: '仅本地离线' },
  ];

  return (
    <section
      className={
        glass
          ? 'rounded-[22px] border border-amber-500/35 bg-white/[0.92] md:bg-white/62 dark:bg-[#161b26]/[0.94] md:dark:bg-[#141822]/70 md:backdrop-blur-xl p-5 md:p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.75),var(--card-shadow)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),var(--card-shadow)] space-y-4'
          : 'rounded-[18px] border border-amber-500/30 bg-[var(--bg-surface)] p-5 md:p-6 shadow-[var(--card-shadow)] space-y-4'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <Code2 className="h-4 w-4 shrink-0 text-amber-500" />
          <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
            <span className="text-trim">开发者配置</span>
          </h3>
          <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
            <span className="text-trim">已开启</span>
          </span>
        </div>

        {glass ? (
          <div className="flex items-center gap-2.5">
            {isCustomServer && (
              <GlassButton
                size="sm"
                material="clear"
                icon={<RotateCcw />}
                iconPosition="start"
                onClick={() => void handleRestoreDefaults()}
              >
                恢复默认服务器
              </GlassButton>
            )}
            <GlassButton
              size="sm"
              material="clear"
              icon={<X />}
              iconPosition="start"
              onClick={() => void handleExitDeveloperMode()}
            >
              关闭开发者模式
            </GlassButton>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            {isCustomServer && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => void handleRestoreDefaults()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--accent)] hover:opacity-90 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                <span className="text-trim">恢复默认服务器</span>
              </motion.button>
            )}
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => void handleExitDeveloperMode()}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">关闭开发者模式</span>
            </motion.button>
          </div>
        )}
      </div>

      {/* Sync Backend Switcher */}
      <div>
        <span className="mb-2 block text-[12px] font-medium text-[var(--text-secondary)]">
          同步后端类型
        </span>
        {glass ? (
          <GlassTabs
            aria-label="同步后端类型"
            size="md"
            value={settings.syncProvider}
            onValueChange={(provider) => void onUpdate({ syncProvider: provider })}
            options={providers.map((p) => ({ value: p.id, label: p.label }))}
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            {providers.map((p) => {
              const active = settings.syncProvider === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => void onUpdate({ syncProvider: p.id })}
                  className={`rounded-xl border px-3 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span className="text-trim">{p.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Draft-Protected Supabase Server Config */}
      {settings.syncProvider === 'supabase' && (
        <div
          className={`space-y-3.5 border-t pt-4 ${
            glass ? 'border-black/8 dark:border-white/10' : 'border-[var(--border-subtle)]'
          }`}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="block">
              <span className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                Project URL
              </span>
              {glass ? (
                <GlassInput
                  size="md"
                  value={draftUrl}
                  onValueChange={setDraftUrl}
                  clearLabel="清空 Project URL"
                  placeholder="https://xxxx.supabase.co"
                  optics={CARD_INPUT_OPTICS}
                  className="w-full"
                />
              ) : (
                <input
                  value={draftUrl}
                  onChange={(e) => setDraftUrl(e.target.value)}
                  placeholder="https://xxxx.supabase.co"
                  className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)]/70 px-3 py-2 text-[13px] outline-none focus:border-[var(--accent)] focus:bg-[var(--bg-surface)]"
                />
              )}
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                Publishable / Anon Key
              </span>
              <SecretInput
                value={draftKey}
                onChange={setDraftKey}
                placeholder="sb_publishable_... 或 eyJ..."
                className={glass ? '' : 'rounded-xl bg-[var(--bg-canvas)]/70 focus:bg-[var(--bg-surface)]'}
              />
            </label>
          </div>

          {glass ? (
            <div className="flex items-center justify-end gap-2.5 pt-0.5">
              <GlassButton
                size="sm"
                material="clear"
                icon={copiedSql ? <Check className="text-emerald-500" /> : <Copy />}
                iconPosition="start"
                onClick={() => void handleCopySql()}
              >
                {copiedSql ? '已复制 SQL' : '复制建表 SQL'}
              </GlassButton>
              <GlassButton
                size="sm"
                material="tinted"
                icon={<Save />}
                iconPosition="start"
                disabled={!hasUnsavedChanges}
                onClick={() => void handleSaveServer()}
                className="bg-blue-600 text-white"
              >
                保存配置
              </GlassButton>
            </div>
          ) : (
            <div className="flex items-center justify-end gap-2 pt-0.5">
              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                onClick={() => void handleCopySql()}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {copiedSql ? (
                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="text-trim">{copiedSql ? '已复制 SQL' : '复制建表 SQL'}</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                disabled={!hasUnsavedChanges}
                onClick={() => void handleSaveServer()}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[12px] font-medium text-white hover:opacity-92 disabled:opacity-40 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5 shrink-0" />
                <span className="text-trim">保存配置</span>
              </motion.button>
            </div>
          )}
        </div>
      )}
      {/* Demo & Onboarding Debug Tools */}
      <div
        className={`space-y-3 border-t pt-4 ${
          glass ? 'border-black/8 dark:border-white/10' : 'border-[var(--border-subtle)]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Film className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <span className="text-[13.5px] font-medium text-[var(--text-primary)]">
              演示模式与首屏引导
            </span>
            {demoModeActive && (
              <span className="rounded-full bg-blue-500/12 px-2 py-0.5 text-[11px] font-medium text-blue-600 dark:text-blue-400">
                演示中 · 已暂停云同步
              </span>
            )}
          </div>
        </div>
        <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
          用于视频录制或功能展示：灌入近 18 天打卡热力图、遗忘曲线与四档易忘词演示数据；也可在无痕窗口直接访问{' '}
          <code className="rounded bg-black/[0.06] dark:bg-white/[0.09] px-1 py-0.5 font-mono text-[11px]">
            ?demo=1
          </code>{' '}
          自动进入。
        </p>
        {glass ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <GlassButton
              size="sm"
              material="clear"
              disabled={demoBusy}
              icon={<Film />}
              iconPosition="start"
              onClick={() => {
                setDemoBusy(true);
                void onLoadDemoData().finally(() => setDemoBusy(false));
              }}
            >
              {demoModeActive ? '重新灌入演示数据' : '灌入演示数据'}
            </GlassButton>
            {demoModeActive && (
              <GlassButton
                size="sm"
                material="clear"
                disabled={demoBusy}
                icon={<Trash2 />}
                iconPosition="start"
                onClick={() => {
                  setDemoBusy(true);
                  void onExitDemoMode().finally(() => setDemoBusy(false));
                }}
              >
                还原干净初始词库
              </GlassButton>
            )}
            <GlassButton
              size="sm"
              material="clear"
              icon={<Sparkles />}
              iconPosition="start"
              onClick={onReplayOnboarding}
            >
              预览选书轻提示
            </GlassButton>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              disabled={demoBusy}
              onClick={() => {
                setDemoBusy(true);
                void onLoadDemoData().finally(() => setDemoBusy(false));
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50 cursor-pointer"
            >
              <Film className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">
                {demoModeActive ? '重新灌入演示数据' : '灌入演示数据'}
              </span>
            </motion.button>
            {demoModeActive && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                disabled={demoBusy}
                onClick={() => {
                  setDemoBusy(true);
                  void onExitDemoMode().finally(() => setDemoBusy(false));
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-[12px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/16 disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span className="text-trim">还原干净初始词库</span>
              </motion.button>
            )}
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onReplayOnboarding}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">预览选书轻提示</span>
            </motion.button>
          </div>
        )}
      </div>
    </section>
  );
}
