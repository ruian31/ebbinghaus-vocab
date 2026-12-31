import { useState, type ReactNode } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  ClipboardList,
  LogOut,
  Menu,
  Monitor,
  Moon,
  ShieldCheck,
  Sun,
  Users,
  X,
} from 'lucide-react';
import type { AdminActor, AdminTabKey } from '../types';
import type { AdminThemeMode } from '../hooks/useAdminTheme';

interface AdminLayoutProps {
  activeTab: AdminTabKey;
  onSelectTab: (tab: AdminTabKey) => void;
  actor: AdminActor;
  theme: AdminThemeMode;
  onCycleTheme: () => void;
  onSignOut: () => Promise<void>;
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  key: AdminTabKey;
  label: string;
  desc: string;
  icon: typeof BarChart3;
}> = [
  { key: 'overview', label: '总览看板', desc: '增长、活跃与存储健康', icon: BarChart3 },
  { key: 'users', label: '用户管理', desc: '检索、详情与账号运维', icon: Users },
  { key: 'audit', label: '审计日志', desc: '管理员敏感操作轨迹', icon: ClipboardList },
];

function getAuthSourceLabel(source: AdminActor['source']): string {
  switch (source) {
    case 'user_id_allowlist':
      return 'UUID 白名单';
    case 'username_allowlist':
      return '用户名白名单';
    case 'app_metadata_role':
      return 'Admin 角色';
  }
}

export function AdminLayout({
  activeTab,
  onSelectTab,
  actor,
  theme,
  onCycleTheme,
  onSignOut,
  children,
}: AdminLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;
  const themeLabel = theme === 'dark' ? '深色' : theme === 'light' ? '浅色' : '跟随系统';

  const handleNavClick = (tab: AdminTabKey) => {
    onSelectTab(tab);
    setMobileMenuOpen(false);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
          <ShieldCheck className="h-4.5 w-4.5" />
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
            艾宾浩斯后台
          </div>
          <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
            运营与用户控制台
          </div>
        </div>
      </div>

      <nav className="flex-1 space-y-1 p-3">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleNavClick(item.key)}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                active
                  ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
              }`}
            >
              <Icon className={`h-4.5 w-4.5 shrink-0 ${active ? 'text-indigo-600 dark:text-indigo-400' : ''}`} />
              <div className="min-w-0">
                <div className="text-sm font-medium">{item.label}</div>
                <div className="truncate text-[11px] opacity-75">{item.desc}</div>
              </div>
            </button>
          );
        })}
      </nav>

      <div className="space-y-2 border-t border-slate-200/80 p-3 dark:border-slate-800">
        <div className="rounded-xl bg-slate-100/80 px-3 py-2.5 dark:bg-slate-800/60">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
              {actor.username}
            </span>
            <span className="shrink-0 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
              {getAuthSourceLabel(actor.source)}
            </span>
          </div>
          <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
            {actor.userId}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <a
            href="/"
            className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            主站
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
          <button
            type="button"
            onClick={onCycleTheme}
            title={`切换主题（当前：${themeLabel}）`}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ThemeIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void onSignOut()}
            title="退出管理员登录"
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 transition hover:bg-rose-50 dark:border-slate-700 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/40"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* 桌面端固定侧边栏 */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-slate-200/80 bg-white lg:block dark:border-slate-800 dark:bg-slate-900">
        {sidebarContent}
      </aside>

      {/* 移动端顶栏 */}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200/80 bg-white/95 px-4 py-3 backdrop-blur lg:hidden dark:border-slate-800 dark:bg-slate-900/95">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 dark:border-slate-700 dark:text-slate-300"
            aria-label="打开菜单"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-sm font-semibold">艾宾浩斯后台</span>
        </div>
        <button
          type="button"
          onClick={onCycleTheme}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300"
        >
          <ThemeIcon className="h-3.5 w-3.5" />
          <span>{themeLabel}</span>
        </button>
      </header>

      {/* 移动端抽屉 */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="fixed inset-y-0 left-0 w-64 bg-white shadow-xl dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute top-3.5 right-3 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="关闭菜单"
            >
              <X className="h-4.5 w-4.5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* 主内容区域 */}
      <main className="lg:pl-60">
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">{children}</div>
      </main>
    </div>
  );
}
