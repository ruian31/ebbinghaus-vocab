import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import {
  BookOpen,
  Moon,
  PieChart,
  RefreshCw,
  RotateCw,
  Settings,
  Sun,
  User,
} from 'lucide-react';
import { GlassButton, GlassTabs } from '@/components/liquid-glass';
import type { TabKey, ThemeMode } from '../../types/vocab';
import type { SyncStatus } from '../../hooks/useSync';
import { SPRING_SNAPPY } from '../../lib/motion';

interface AppShellProps {
  activeTab: TabKey;
  onTabChange: (tab: TabKey) => void;
  progressPercent: number;
  cloudSyncEnabled: boolean;
  syncStatus: SyncStatus;
  providerLabel: string;
  accountName?: string;
  onSyncClick: () => void;
  onAccountClick: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  key: TabKey;
  desktopLabel: string;
  mobileLabel: string;
  icon: typeof RotateCw;
}> = [
  { key: 'study', desktopLabel: '学习复习', mobileLabel: '复习', icon: RotateCw },
  { key: 'vocab', desktopLabel: '词库管理', mobileLabel: '词库', icon: BookOpen },
  { key: 'stats', desktopLabel: '数据统计', mobileLabel: '统计', icon: PieChart },
  { key: 'settings', desktopLabel: '设置', mobileLabel: '设置', icon: Settings },
];

export function AppShell({
  activeTab,
  onTabChange,
  progressPercent,
  cloudSyncEnabled,
  syncStatus,
  providerLabel,
  accountName,
  onSyncClick,
  onAccountClick,
  theme,
  onToggleTheme,
  children,
}: AppShellProps) {
  const isDark = theme === 'dark';

  const statusDotColor = !cloudSyncEnabled
    ? 'bg-slate-400/70'
    : syncStatus === 'synced'
    ? 'bg-emerald-500'
    : syncStatus === 'syncing'
    ? 'bg-blue-500 animate-pulse'
    : syncStatus === 'error'
    ? 'bg-rose-500'
    : 'bg-slate-400';

  const statusText = !cloudSyncEnabled
    ? '本地使用'
    : syncStatus === 'syncing'
    ? '正在同步...'
    : syncStatus === 'synced'
    ? `已同步 (${providerLabel})`
    : syncStatus === 'error'
    ? '同步异常'
    : `待同步 (${providerLabel})`;

  const desktopNavOptions = NAV_ITEMS.map(({ key, desktopLabel, icon: Icon }) => ({
    value: key,
    label: desktopLabel,
    icon: <Icon strokeWidth={1.9} />,
  }));

  const mobileNavOptions = NAV_ITEMS.map(({ key, mobileLabel, icon: Icon }) => ({
    value: key,
    label: mobileLabel,
    icon: <Icon strokeWidth={1.9} />,
  }));

  return (
    <div className="glass-ambient-canvas flex h-full w-full flex-col md:flex-row text-[var(--text-primary)] overflow-hidden">
      {/* Desktop Left Sidebar */}
      <aside className="hidden md:flex md:w-[228px] md:shrink-0 md:flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/78 backdrop-blur-md select-none">
        <div className="flex h-[58px] items-center px-5">
          <span className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
            艾宾浩斯背单词
          </span>
        </div>

        <nav className="flex-1 px-3 py-2" aria-label="主导航">
          <GlassTabs
            aria-label="主导航"
            orientation="vertical"
            size="lg"
            value={activeTab}
            onValueChange={onTabChange}
            options={desktopNavOptions}
            className="w-full"
          />
        </nav>

        <div className="border-t border-[var(--border-subtle)] px-3 py-3 space-y-2.5">
          {cloudSyncEnabled ? (
            <>
              <GlassButton
                size="sm"
                material="clear"
                onClick={onSyncClick}
                title="点击立即同步"
                className="w-full justify-start !px-3 text-[12.5px] font-medium"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${statusDotColor}`} />
                  <span className="truncate leading-normal">{statusText}</span>
                </span>
              </GlassButton>

              <div className="flex items-center gap-2">
                <GlassButton
                  size="sm"
                  material="clear"
                  onClick={onAccountClick}
                  title={accountName ? `当前用户：${accountName}` : '点击登录用户名开启云同步'}
                  className="min-w-0 flex-1 justify-start !px-2.5 text-[12.5px] font-medium"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-black/10 dark:bg-white/15 text-[11px] font-semibold">
                      {accountName ? (
                        <span className="text-trim">{accountName.slice(0, 1).toUpperCase()}</span>
                      ) : (
                        <User className="h-3 w-3" />
                      )}
                    </span>
                    <span className="truncate leading-normal">
                      {accountName || '点击登录'}
                    </span>
                  </span>
                </GlassButton>
                <GlassButton
                  size="sm"
                  material="clear"
                  icon={isDark ? <Sun /> : <Moon />}
                  onClick={onToggleTheme}
                  aria-label="切换深浅色主题"
                  title={isDark ? '切换到浅色模式' : '切换到深色模式'}
                  className="w-8 !px-0"
                />
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <GlassButton
                size="sm"
                material="clear"
                onClick={onAccountClick}
                title="本地使用中（可前往设置开启云端同步）"
                className="min-w-0 flex-1 justify-start !px-3 text-[12.5px] font-medium"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${statusDotColor}`} />
                  <span className="truncate leading-normal">{statusText}</span>
                </span>
              </GlassButton>
              <GlassButton
                size="sm"
                material="clear"
                icon={isDark ? <Sun /> : <Moon />}
                onClick={onToggleTheme}
                aria-label="切换深浅色主题"
                title={isDark ? '切换到浅色模式' : '切换到深色模式'}
                className="w-8 !px-0"
              />
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="md:hidden sticky top-0 z-20 bg-[var(--bg-surface)]/75 backdrop-blur-md border-b border-[var(--border-subtle)]">
        <div className="flex h-12 items-center justify-between px-4">
          <span className="text-[16px] font-semibold tracking-[-0.015em]">
            艾宾浩斯背单词
          </span>
          <div className="flex items-center gap-2">
            <GlassButton
              size="sm"
              material="clear"
              icon={isDark ? <Sun /> : <Moon />}
              onClick={onToggleTheme}
              aria-label="切换深浅色主题"
              className="w-8 !px-0"
            />
            {cloudSyncEnabled && (
              <GlassButton
                size="sm"
                material="clear"
                icon={
                  <RefreshCw
                    className={syncStatus === 'syncing' ? 'animate-spin text-[var(--accent)]' : ''}
                  />
                }
                onClick={onSyncClick}
                aria-label="立即同步"
                className="w-8 !px-0"
              />
            )}
          </div>
        </div>
        {/* Smooth Progress Bar under Mobile Header */}
        <div className="h-[3px] w-full bg-[var(--bg-subtle)] overflow-hidden">
          <motion.div
            className="h-full bg-[var(--accent)] rounded-r-full"
            initial={false}
            animate={{ width: `${progressPercent}%` }}
            transition={SPRING_SNAPPY}
          />
        </div>
      </header>

      {/* Main Content Area */}
      <main className="relative flex-1 flex flex-col min-w-0 overflow-y-auto">
        {children}
      </main>

      {/* Mobile Bottom 4-Tab Bar (Liquid Glass Traveling Lens) */}
      <nav
        aria-label="底部导航"
        className="md:hidden sticky bottom-0 z-20 flex items-center justify-center border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 backdrop-blur-md px-3 pt-2 safe-bottom"
      >
        <GlassTabs
          aria-label="底部导航"
          size="md"
          value={activeTab}
          onValueChange={onTabChange}
          options={mobileNavOptions}
          className="w-full justify-between"
        />
      </nav>
    </div>
  );
}
