import { useEffect, useState } from 'react';
import { Check, Code2, Copy, RotateCcw, Save, X } from 'lucide-react';
import { GlassButton, GlassTabs } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import type { SyncProvider, UserSettings } from '../../types/vocab';
import { DEFAULT_SETTINGS, HAS_ENV_SUPABASE } from '../../lib/ebbinghaus';
import { SUPABASE_SETUP_SQL } from '../../lib/sync';
import { SecretInput } from '../ui/Controls';

interface DeveloperSyncCardProps {
  settings: UserSettings;
  onUpdate: (partial: Partial<UserSettings>) => Promise<UserSettings>;
  onNotice: (message: string) => void;
}

export function DeveloperSyncCard({
  settings,
  onUpdate,
  onNotice,
}: DeveloperSyncCardProps) {
  const [draftUrl, setDraftUrl] = useState(settings.supabaseUrl);
  const [draftKey, setDraftKey] = useState(settings.supabaseAnonKey);
  const [copiedSql, setCopiedSql] = useState(false);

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
    <section className="rounded-[22px] border border-amber-500/35 bg-white/62 dark:bg-[#141822]/70 backdrop-blur-xl p-5 md:p-6 shadow-[var(--card-shadow)] space-y-4">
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
      </div>

      {/* Sync Backend Switcher */}
      <div>
        <span className="mb-2 block text-[12px] font-medium text-[var(--text-secondary)]">
          同步后端类型
        </span>
        <GlassTabs
          aria-label="同步后端类型"
          size="md"
          value={settings.syncProvider}
          onValueChange={(provider) => void onUpdate({ syncProvider: provider })}
          options={providers.map((p) => ({ value: p.id, label: p.label }))}
        />
      </div>

      {/* Draft-Protected Supabase Server Config */}
      {settings.syncProvider === 'supabase' && (
        <div className="space-y-3.5 border-t border-black/8 dark:border-white/10 pt-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="block">
              <span className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                Project URL
              </span>
              <GlassInput
                size="md"
                value={draftUrl}
                onValueChange={setDraftUrl}
                clearLabel="清空 Project URL"
                placeholder="https://xxxx.supabase.co"
                className="w-full"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                Publishable / Anon Key
              </span>
              <SecretInput
                value={draftKey}
                onChange={setDraftKey}
                placeholder="sb_publishable_... 或 eyJ..."
              />
            </label>
          </div>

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
        </div>
      )}
    </section>
  );
}
