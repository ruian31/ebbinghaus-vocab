import { ChevronRight } from 'lucide-react';
import type { SyncStatus } from '@/hooks/account/useSync';
import { useAppUpdate } from '@/hooks/platform/useAppUpdate';
import { getAiProviderPreset, isAiConfigReady } from '@/lib/ai/config';
import { findShortcutPreset } from '@/lib/ui/shortcuts';
import type { SettingsSection, UserSettings } from '@/types/vocab';
import { THEME_OPTIONS } from '../AppearanceSettingsCard';
import { SettingsIcon } from './SettingsIcon';

type Detail = Exclude<SettingsSection, 'plan'>;

export const SETTINGS_TITLES: Record<SettingsSection, string> = {
  plan: '设置',
  appearance: '外观与操作',
  ai: 'AI 助记',
  shortcuts: '快捷键',
  sync: '账号与数据',
  about: '关于与更新',
};

const SYNC_LABELS: Record<SyncStatus, string> = {
  syncing: '正在同步',
  synced: '已同步',
  error: '同步异常',
  idle: '待同步',
};

interface SettingsMenuProps {
  settings: UserSettings;
  isMobile: boolean;
  syncStatus: SyncStatus;
  syncConfigured: boolean;
  onOpen: (section: Detail) => void;
}

export function SettingsMenu({ settings, isMobile, syncStatus, syncConfigured, onOpen }: SettingsMenuProps) {
  const { currentVersion, status } = useAppUpdate();
  const { aiConfig, syncProvider, supabaseAuthMode } = settings;
  const accountSummary = syncProvider === 'none'
    ? '仅本机'
    : syncConfigured
    ? SYNC_LABELS[syncStatus]
    : syncProvider === 'supabase' && supabaseAuthMode === 'account'
    ? '未登录'
    : '待配置';

  const entries: { id: Detail; summary: string }[] = [
    { id: 'appearance', summary: THEME_OPTIONS.find(({ id }) => id === settings.theme)?.label ?? '跟随系统' },
    { id: 'ai', summary: isAiConfigReady(aiConfig) ? getAiProviderPreset(aiConfig.provider).name : '未配置' },
    { id: 'shortcuts', summary: findShortcutPreset(settings.shortcuts)?.label ?? '自定义' },
    { id: 'sync', summary: accountSummary },
    { id: 'about', summary: status === 'available' ? '有新版本' : `v${currentVersion}` },
  ];

  return (
    <section>
      <h2 className="settings-group-title">更多设置</h2>
      <div className="list-surface settings-list">
        {entries.map(({ id, summary }) => isMobile && id === 'shortcuts' ? null : (
          <button className="settings-row" type="button" key={id} onClick={() => onOpen(id)}>
            <span className="settings-label">
              <SettingsIcon name={id} />
              {SETTINGS_TITLES[id]}
            </span>
            <span className="settings-summary">
              <span className="truncate">{summary}</span>
              <ChevronRight className="size-4 shrink-0" aria-hidden />
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
