import { useEffect, useState } from 'react';
import { ChevronLeft, Moon, RefreshCw, Search, Sun } from 'lucide-react';
import { toast } from '@/components/ui/Toast';
import type { SettingsSection, UserSettings } from '../types/vocab';
import type { NavigateOptions } from '../hooks/ui/useRouteState';
import type { SyncStatus } from '../hooks/account/useSync';
import type { SupabaseAuthState } from '../hooks/account/useSupabaseAuth';
import { useIsMobile } from '../hooks/ui/useIsMobile';
import { recordThemeTransitionOriginFromEvent } from '../lib/ui/themeTransition';
import { SyncSettingsCard } from '../components/settings/SyncSettingsCard';
import { PlanSettingsCard } from '../components/settings/PlanSettingsCard';
import { AppearanceSettingsCard } from '../components/settings/AppearanceSettingsCard';
import { AppInstallAboutCard } from '../components/settings/AppInstallAboutCard';
import { ShortcutSettingsCard } from '../components/settings/ShortcutSettingsCard';
import { AiSettingsCard } from '../components/settings/AiSettingsCard';
import { LocalDataSettings } from '../components/settings/data/LocalDataSettings';
import { SettingsMenu, SETTINGS_TITLES } from '../components/settings/overview/SettingsMenu';

export type { SettingsSection };

interface SettingsPageProps {
  settings: UserSettings;
  auth: SupabaseAuthState;
  section: SettingsSection;
  depth: number;
  onSectionChange: (section: SettingsSection, options?: NavigateOptions) => void;
  onBack: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenGlobalSearch: () => void;
  onSyncClick: () => void;
  syncConfigured: boolean;
  syncStatus: SyncStatus;
  syncError: string | null;
  pendingLiquidGlass?: boolean | null;
  onUpdateSettings: (partial: Partial<UserSettings>) => Promise<UserSettings>;
  onTriggerSync: () => Promise<boolean>;
  onRefreshQueue: () => void;
}

export function SettingsPage({
  settings,
  auth,
  section,
  depth,
  onSectionChange,
  onBack,
  isDark,
  onToggleTheme,
  onOpenGlobalSearch,
  onSyncClick,
  syncConfigured,
  syncStatus,
  syncError,
  pendingLiquidGlass,
  onUpdateSettings,
  onTriggerSync,
  onRefreshQueue,
}: SettingsPageProps) {
  const isMobile = useIsMobile();
  const active = isMobile && section === 'shortcuts' ? 'plan' : section;

  useEffect(() => {
    if (isMobile && section === 'shortcuts') {
      onSectionChange('plan', { replace: true });
    }
  }, [isMobile, section, onSectionChange]);

  // 在新面板绘制前确定方向。保留访问过的面板，避免动画重建表单和玻璃控件。
  const [view, setView] = useState(() => ({
    active,
    depth,
    direction: '',
    visited: new Set([active]),
  }));
  if (view.active !== active || view.depth !== depth) {
    setView({
      active,
      depth,
      direction: depth < view.depth ? 'back' : 'forward',
      visited: new Set(view.visited).add(active),
    });
  }

  const mounted = (id: SettingsSection) => view.visited.has(id);
  const openSection = (id: SettingsSection) => onSectionChange(id, { contextual: true });
  const flashNotice = (msg: string) => { toast.success(msg); };

  return (
    <div
      data-settings-motion={view.direction || undefined}
      className="mx-auto w-full max-w-3xl overflow-x-clip px-4 pb-5 md:space-y-5 md:px-8 md:py-7"
    >
      <header
        className={`flex min-h-9 items-center justify-between gap-2 ${
          isMobile ? 'mobile-bar-surface -mx-4 mb-5 px-4 pt-[calc(0.375rem+env(safe-area-inset-top))] pb-1.5' : ''
        }`}
      >
        <div key={active} className="settings-heading flex min-w-0 items-center gap-2.5">
          {active !== 'plan' && (
            <button type="button" onClick={onBack} className="settings-header-button" aria-label="返回">
              <ChevronLeft className="size-5" />
            </button>
          )}
          <h1 className="text-[19px] font-semibold tracking-tight whitespace-nowrap min-[360px]:text-[21px] md:text-[22px]">
            {SETTINGS_TITLES[active]}
          </h1>
        </div>
        {isMobile && (
          <div className="flex items-center gap-1.5 min-[360px]:gap-2">
            <button type="button" onClick={onOpenGlobalSearch} className="settings-header-button search" aria-label="跨词书查词">
              <Search className="size-4" />
            </button>
            {settings.syncProvider !== 'none' && (
              <button
                type="button"
                onClick={onSyncClick}
                className="settings-header-button"
                aria-label="立即同步云端数据"
                aria-busy={syncStatus === 'syncing'}
              >
                <RefreshCw className={`size-4 ${syncStatus === 'syncing' ? 'animate-spin text-[var(--accent)]' : syncStatus === 'error' ? 'text-rose-500' : ''}`} />
              </button>
            )}
            <button
              type="button"
              className="settings-header-button"
              aria-label="切换深浅色主题"
              onClick={(event) => {
                recordThemeTransitionOriginFromEvent(event);
                onToggleTheme();
              }}
            >
              {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
          </div>
        )}
      </header>

      {mounted('plan') && (
        <div hidden={active !== 'plan'} className="settings-tab-panel space-y-5 md:space-y-6">
          <PlanSettingsCard settings={settings} onUpdate={onUpdateSettings} />
          <SettingsMenu
            settings={settings}
            isMobile={isMobile}
            syncStatus={syncStatus}
            syncConfigured={syncConfigured}
            onOpen={openSection}
          />
        </div>
      )}
      {mounted('appearance') && (
        <div hidden={active !== 'appearance'} className="settings-tab-panel">
          <AppearanceSettingsCard
            settings={settings}
            pendingLiquidGlass={pendingLiquidGlass}
            onUpdate={onUpdateSettings}
          />
        </div>
      )}
      {mounted('ai') && (
        <div hidden={active !== 'ai'} className="settings-tab-panel">
          <AiSettingsCard
            settings={settings}
            auth={auth}
            syncStatus={syncStatus}
            onUpdate={onUpdateSettings}
            onTriggerSync={onTriggerSync}
            onOpenSyncSection={() => openSection('sync')}
            onNotice={flashNotice}
          />
        </div>
      )}
      {!isMobile && mounted('shortcuts') && (
        <div hidden={active !== 'shortcuts'} className="settings-tab-panel">
          <ShortcutSettingsCard
            shortcuts={settings.shortcuts}
            isActive={active === 'shortcuts'}
            onChange={async (shortcuts) => {
              await onUpdateSettings({ shortcuts });
            }}
          />
        </div>
      )}
      {mounted('sync') && (
        <div hidden={active !== 'sync'} className="settings-tab-panel space-y-4">
          <SyncSettingsCard
            settings={settings}
            auth={auth}
            syncStatus={syncStatus}
            errorMessage={syncError}
            onUpdate={onUpdateSettings}
            onTriggerSync={onTriggerSync}
            onNotice={flashNotice}
          />
          <LocalDataSettings
            settings={settings}
            auth={auth}
            onUpdateSettings={onUpdateSettings}
            onRefreshQueue={onRefreshQueue}
          />
        </div>
      )}
      {mounted('about') && (
        <div hidden={active !== 'about'} className="settings-tab-panel">
          <AppInstallAboutCard />
        </div>
      )}
    </div>
  );
}
