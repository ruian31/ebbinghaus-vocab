import {
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
  type ReactNode,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  BookOpen,
  Download,
  Moon,
  ChartColumn,
  RefreshCw,
  ListChecks,
  Search,
  Settings2,
  Sun,
  User,
} from 'lucide-react';
import { GlassButton, GlassTabs } from '@/components/liquid-glass';
import { toast } from '@/components/ui/Toast';
import type { TabKey } from '../../types/vocab';
import type { SyncStatus } from '../../hooks/account/useSync';
import { usePwaInstall } from '../../hooks/platform/usePwaInstall';
import { useIsMobile } from '../../hooks/ui/useIsMobile';
import { useMobileKeyboardOpen } from '../../hooks/ui/useMobileKeyboardOpen';
import { GITHUB_REPO_URL } from '../../lib/platform/appInstall';
import { SPRING_SNAPPY } from '../../lib/ui/motion';
import { recordThemeTransitionOriginFromEvent } from '../../lib/ui/themeTransition';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { NativeLiveReloadBadge } from '../ui/NativeLiveReloadBadge';
import { InstallAppGuideModal } from '../settings/InstallAppGuideModal';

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
  onOpenGlobalSearch?: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  mainRef?: MutableRefObject<HTMLElement | null>;
  restoreScrollTopRef?: MutableRefObject<number | null>;
  scrollRestoreKey?: string;
  children: ReactNode;
}

function ThemeToggleIcon({
  isDark,
  className = 'h-4 w-4',
  animate = true,
}: {
  isDark: boolean;
  className?: string;
  animate?: boolean;
}) {
  const reducedMotion = useReducedMotion();
  if (reducedMotion || !animate) {
    return isDark ? <Sun className={className} /> : <Moon className={className} />;
  }
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={isDark ? 'sun' : 'moon'}
        initial={{ opacity: 0, rotate: isDark ? -45 : 45, scale: 0.72 }}
        animate={{ opacity: 1, rotate: 0, scale: 1 }}
        exit={{ opacity: 0, rotate: isDark ? 45 : -45, scale: 0.72 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        className="inline-flex items-center justify-center"
      >
        {isDark ? <Sun className={className} /> : <Moon className={className} />}
      </motion.span>
    </AnimatePresence>
  );
}

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
    </svg>
  );
}

function DesktopBrand() {
  return (
    <div className="flex h-[62px] items-center gap-2.5 px-5">
      <svg aria-hidden="true" viewBox="0 0 40 40" fill="currentColor" className="size-7 shrink-0 text-[var(--accent)]">
        <path opacity=".62" d="M3.6 11.9c5.7.35 11.1 2.3 15.1 5.65V35c-4.5-3.05-9.35-4.1-14.85-4.35A2.12 2.12 0 0 1 1.8 28.54V13.6c0-1.02.75-1.77 1.8-1.7Z" />
        <path d="M7.4 7.2c0-.85.78-1.3 1.6-.98 4.3 1.57 7.5 4.25 9.7 7.84v14.99c-2.4-3.2-6-5.55-10.14-6.66-.77-.19-1.16-.69-1.16-1.49Z" />
        <path d="M21.1 17.3c4.3-3.25 9.2-4.82 15.1-5.38 1.19-.12 1.9.69 1.9 1.61v14.94c0 1.2-.83 2.08-2.05 2.17-5.3.33-10.66 1.53-14.95 4.36Z" />
        <path opacity=".82" d="M26.5 1c1.1 4.3 2.15 5.35 6.5 6.5-4.35 1.15-5.4 2.2-6.5 6.5-1.1-4.3-2.15-5.35-6.5-6.5 4.35-1.15 5.4-2.2 6.5-6.5Z" />
      </svg>
      <span className="truncate text-[16px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
        艾宾浩斯背单词
      </span>
      {import.meta.env.DEV && <NativeLiveReloadBadge />}
    </div>
  );
}

const NAV_ITEMS: Array<{
  key: TabKey;
  desktopLabel: string;
  mobileLabel: string;
  icon: typeof ListChecks;
}> = [
  { key: 'study', desktopLabel: '学习复习', mobileLabel: '复习', icon: ListChecks },
  { key: 'vocab', desktopLabel: '词库管理', mobileLabel: '词库', icon: BookOpen },
  { key: 'stats', desktopLabel: '数据统计', mobileLabel: '统计', icon: ChartColumn },
  { key: 'settings', desktopLabel: '设置', mobileLabel: '设置', icon: Settings2 },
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
  onOpenGlobalSearch,
  isDark,
  onToggleTheme,
  mainRef,
  restoreScrollTopRef,
  scrollRestoreKey,
  children,
}: AppShellProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  // 手机设置顶栏在滚动区内，预留滚动条会让右侧露出一条背景色。
  const pageScrollClass = isMobile && activeTab === 'settings'
    ? 'overflow-y-auto overflow-x-hidden no-scrollbar'
    : 'overflow-y-auto overflow-x-hidden scroll-stable';
  const internalMainRef = useRef<HTMLElement | null>(null);
  const pwaInstall = usePwaInstall();
  const mobileKeyboardOpen = useMobileKeyboardOpen();
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const searchShortcutHint =
    typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent)
      ? '⌘K'
      : 'Ctrl K';

  const handleToggleThemeClick = (e: ReactMouseEvent<HTMLElement>) => {
    recordThemeTransitionOriginFromEvent(e);
    onToggleTheme();
  };

  const handleOneClickInstallFromShell = async () => {
    const outcome = await pwaInstall.triggerPrompt();
    if (outcome === 'accepted') {
      setInstallModalOpen(false);
      toast.success('已发起安装，稍后即可从桌面打开使用');
    } else if (outcome === 'unavailable') {
      setInstallModalOpen(true);
    }
  };

  const isDesktopReleaseWeb =
    !pwaInstall.env.isMobileBrowser && pwaInstall.env.desktopOs !== 'macos';

  const installEntryTitle = isDesktopReleaseWeb
    ? '下载桌面客户端或安装网页版'
    : pwaInstall.canOneClickInstall
    ? '安装到桌面 / 下载客户端'
    : '获取客户端';

  const installEntryLabel = isDesktopReleaseWeb
    ? '下载桌面端'
    : pwaInstall.canOneClickInstall
    ? '安装应用'
    : '获取客户端';

  const installModal = pwaInstall.showWebInstallEntry ? (
    <InstallAppGuideModal
      open={installModalOpen}
      onClose={() => setInstallModalOpen(false)}
      strategy={pwaInstall.strategy}
      isIos={pwaInstall.env.isIos}
      isMobileBrowser={pwaInstall.env.isMobileBrowser}
      desktopOs={pwaInstall.env.desktopOs}
      isInstalled={pwaInstall.isInstalled}
      prompting={pwaInstall.prompting}
      apkDownload={pwaInstall.apkDownload}
      onOneClickInstall={handleOneClickInstallFromShell}
    />
  ) : null;

  const assignMainRef = (el: HTMLElement | null) => {
    internalMainRef.current = el;
    if (mainRef) mainRef.current = el;
  };

  useLayoutEffect(() => {
    if (activeTab === 'study' && internalMainRef.current) {
      internalMainRef.current.scrollTop = 0;
    }
  }, [activeTab]);

  useLayoutEffect(() => {
    const el = internalMainRef.current;
    if (!el || !restoreScrollTopRef || restoreScrollTopRef.current === null) {
      return;
    }

    const target = activeTab === 'study' ? 0 : Math.max(0, restoreScrollTopRef.current);
    restoreScrollTopRef.current = null;
    el.scrollTop = target;

    if (target <= 0) {
      return;
    }

    const isSettled = () =>
      el.scrollHeight - el.clientHeight >= target - 2 && Math.abs(el.scrollTop - target) <= 2;

    if (isSettled()) {
      return;
    }

    let disposed = false;
    let observer: ResizeObserver | null = null;
    let rafId: number | null = null;
    let timeoutId: number | null = null;

    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      observer?.disconnect();
      observer = null;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
      el.removeEventListener('wheel', cleanup);
      el.removeEventListener('touchstart', cleanup);
      el.removeEventListener('pointerdown', cleanup);
    };

    const tryApply = () => {
      if (disposed) return;
      el.scrollTop = target;
      if (isSettled()) {
        cleanup();
      }
    };

    el.addEventListener('wheel', cleanup, { passive: true });
    el.addEventListener('touchstart', cleanup, { passive: true });
    el.addEventListener('pointerdown', cleanup, { passive: true });

    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(tryApply);
      observer.observe(el);
      if (el.firstElementChild) {
        observer.observe(el.firstElementChild);
      }
    }

    rafId = window.requestAnimationFrame(tryApply);
    timeoutId = window.setTimeout(cleanup, 650);

    return cleanup;
  }, [restoreScrollTopRef, activeTab, scrollRestoreKey]);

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

  if (!glass) {
    return (
      <div className="flex h-full w-full flex-col md:flex-row bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-hidden">
        {/* Desktop Left Sidebar (main classic style; unmounted on mobile to avoid redundant nodes) */}
        {!isMobile && (
        <aside className="hidden md:flex md:w-[228px] md:shrink-0 md:flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] select-none">
          <DesktopBrand />

          {onOpenGlobalSearch && (
            <div className="px-3 pb-2">
              <button
                type="button"
                onClick={onOpenGlobalSearch}
                title={`全局跨书查词 (${searchShortcutHint})`}
                className="flex h-9 w-full items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-left text-[13px] text-[var(--text-secondary)] hover:border-[var(--accent)]/45 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Search className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span className="truncate leading-normal">全局查词</span>
                </span>
                <kbd className="shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10.5px] leading-none text-[var(--text-muted)]">
                  {searchShortcutHint}
                </kbd>
              </button>
            </div>
          )}

          <nav className="flex-1 space-y-1 px-3 py-2" aria-label="主导航">
            {NAV_ITEMS.map(({ key, desktopLabel, icon: Icon }) => {
              const active = activeTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onTabChange(key)}
                  className={`relative flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-[14px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="desktop-nav-pill"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-xl bg-[var(--accent-soft)]"
                    />
                  )}
                  <Icon className="relative z-10 h-[17px] w-[17px] shrink-0" strokeWidth={1.9} />
                  <span className="relative z-10 text-trim">{desktopLabel}</span>
                </button>
              );
            })}
          </nav>

          {pwaInstall.showWebInstallEntry && (
            <div className="px-3 pb-2">
              <button
                type="button"
                onClick={() => setInstallModalOpen(true)}
                title={installEntryTitle}
                className="flex w-full items-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-3 py-2 text-left text-[12.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)]/40 hover:text-[var(--accent)] transition-colors cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <span className="truncate">{installEntryLabel}</span>
              </button>
            </div>
          )}

          <div className="border-t border-[var(--border-subtle)] px-3 py-3 space-y-1">
            {cloudSyncEnabled ? (
              <>
                <button
                  type="button"
                  onClick={onSyncClick}
                  title="点击立即同步"
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center">
                    <span className={`h-2 w-2 rounded-full ${statusDotColor}`} />
                  </span>
                  <span className="truncate py-[4px] text-trim">{statusText}</span>
                </button>

                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={onAccountClick}
                    title={accountName ? `当前用户：${accountName}` : '点击登录用户名开启云同步'}
                    className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[11px] font-semibold text-[var(--text-secondary)]">
                      {accountName ? (
                        <span className="text-trim">{accountName.slice(0, 1).toUpperCase()}</span>
                      ) : (
                        <User className="h-3.5 w-3.5" />
                      )}
                    </span>
                    <span className="truncate py-[4px] text-trim">
                      {accountName || '点击登录'}
                    </span>
                  </button>
                  <motion.a
                    href={GITHUB_REPO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    whileTap={{ scale: 0.92 }}
                    aria-label="访问 GitHub 仓库"
                    title="GitHub 仓库"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    <GitHubIcon className="h-4 w-4" />
                  </motion.a>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    onClick={handleToggleThemeClick}
                    aria-label="切换深浅色主题"
                    title={isDark ? '切换到浅色模式' : '切换到深色模式'}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    <ThemeToggleIcon isDark={isDark} className="h-4 w-4" />
                  </motion.button>
                </div>
              </>
            ) : (
              <div className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={onAccountClick}
                  title="本地使用中（可前往设置开启云端同步）"
                  className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-secondary)] transition-colors cursor-pointer"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center">
                    <span className={`h-2 w-2 rounded-full ${statusDotColor}`} />
                  </span>
                  <span className="truncate py-[4px] text-trim">{statusText}</span>
                </button>
                <motion.a
                  href={GITHUB_REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  whileTap={{ scale: 0.92 }}
                  aria-label="访问 GitHub 仓库"
                  title="GitHub 仓库"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <GitHubIcon className="h-4 w-4" />
                </motion.a>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  onClick={handleToggleThemeClick}
                  aria-label="切换深浅色主题"
                  title={isDark ? '切换到浅色模式' : '切换到深色模式'}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <ThemeToggleIcon isDark={isDark} className="h-4 w-4" />
                </motion.button>
              </div>
            )}
          </div>
        </aside>
        )}

        {/* Mobile Top Header */}
        {isMobile && activeTab !== 'settings' && (
        <header className="mobile-bar-surface md:hidden safe-top">
          <div className="flex h-12 items-center justify-between gap-2 px-4">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-[16px] font-semibold tracking-[-0.015em]">
                艾宾浩斯背单词
              </span>
              {import.meta.env.DEV && <NativeLiveReloadBadge />}
            </div>
            <div className="flex shrink-0 items-center">
              {onOpenGlobalSearch && (
                <>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    onClick={onOpenGlobalSearch}
                    aria-label="跨词书查词"
                    title="跨全部词书查词"
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 text-[12.5px] font-medium text-[var(--accent)] active:opacity-80 cursor-pointer"
                  >
                    <Search className="h-3.5 w-3.5 shrink-0" />
                    <span className="leading-normal">查词</span>
                  </motion.button>
                  <span
                    aria-hidden="true"
                    className="mx-2.5 h-4 w-px shrink-0 bg-[var(--border-subtle)]"
                  />
                </>
              )}
              <div className="flex items-center gap-1.5">
              {pwaInstall.showWebInstallEntry && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  onClick={() => setInstallModalOpen(true)}
                  aria-label="安装应用或下载客户端"
                  title={installEntryTitle}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--accent)] active:bg-[var(--bg-subtle)] cursor-pointer"
                >
                  <Download className="h-[17px] w-[17px]" />
                </motion.button>
              )}
              <motion.a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                whileTap={{ scale: 0.9 }}
                aria-label="访问 GitHub 仓库"
                title="GitHub 仓库"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] active:bg-[var(--bg-subtle)]"
              >
                <GitHubIcon className="h-[17px] w-[17px]" />
              </motion.a>
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={handleToggleThemeClick}
                aria-label="切换深浅色主题"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] active:bg-[var(--bg-subtle)]"
              >
                <ThemeToggleIcon isDark={isDark} animate={false} className="h-[18px] w-[18px]" />
              </motion.button>
              {cloudSyncEnabled && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  onClick={onSyncClick}
                  aria-label={syncStatus === 'syncing' ? '正在同步云端数据' : '立即同步云端数据'}
                  aria-busy={syncStatus === 'syncing'}
                  title={statusText}
                  className="relative flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] active:bg-[var(--bg-subtle)]"
                >
                  <RefreshCw
                    className={`h-[17px] w-[17px] ${
                      syncStatus === 'syncing'
                        ? 'animate-spin text-[var(--accent)]'
                        : syncStatus === 'error'
                        ? 'text-rose-500'
                        : ''
                    }`}
                  />
                  {syncStatus === 'error' && (
                    <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-rose-500" />
                  )}
                </motion.button>
              )}
              </div>
            </div>
          </div>
          <div className="h-[3px] w-full bg-[var(--bg-subtle)] overflow-hidden">
            <motion.div
              className="h-full bg-[var(--accent)] rounded-r-full"
              initial={false}
              animate={{ width: `${progressPercent}%` }}
              transition={SPRING_SNAPPY}
            />
          </div>
        </header>
        )}

        {/* Main Content Area */}
        <main
          ref={assignMainRef}
          className={`relative flex-1 flex flex-col min-w-0 ${
            activeTab === 'study'
              ? 'overflow-hidden'
              : pageScrollClass
          }`}
        >
          {children}
        </main>

        {/* Mobile Bottom 4-Tab Bar */}
        {isMobile && (
        <nav
          aria-label="底部导航"
          className="md:hidden sticky bottom-0 z-20 flex items-center justify-around border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 backdrop-blur-md pt-1.5 safe-bottom"
        >
          {NAV_ITEMS.map(({ key, mobileLabel, icon: Icon }) => {
            const active = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onTabChange(key)}
                className={`relative flex flex-1 flex-col items-center gap-0.5 py-1.5 text-[11px] font-medium transition-colors ${
                  active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-tab-indicator"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-x-0 top-0 mx-auto h-[2px] w-7 rounded-full bg-[var(--accent)]"
                  />
                )}
                <Icon className="h-[19px] w-[19px]" strokeWidth={active ? 2.1 : 1.75} />
                <span>{mobileLabel}</span>
              </button>
            );
          })}
        </nav>
        )}
        {installModal}
      </div>
    );
  }

  // 已选中的玻璃分段再次点击时不会触发 change，允许从设置详情直接回到设置首页。
  const handleReselectSettings = (event: ReactMouseEvent<HTMLElement>) => {
    if (activeTab === 'settings' && event.target instanceof Element &&
        event.target.closest('[role="radio"][aria-checked="true"]')) {
      onTabChange('settings');
    }
  };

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
    <div className="glass-ambient-canvas relative flex h-full w-full flex-col md:flex-row text-[var(--text-primary)] overflow-hidden">
      {/* Desktop Left Sidebar (Liquid Glass; unmounted on mobile so hidden WebGL2 glass hosts never run) */}
      {!isMobile && (
      <aside className="hidden md:flex md:w-[228px] md:shrink-0 md:flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/78 backdrop-blur-md select-none">
        <DesktopBrand />

        {onOpenGlobalSearch && (
          <div className="px-3 pb-2">
            <GlassButton
              size="sm"
              material="clear"
              onClick={onOpenGlobalSearch}
              title={`全局跨书查词 (${searchShortcutHint})`}
              className="w-full !h-9 !px-3 !justify-between text-[13px] font-medium"
            >
              <span className="flex w-full min-w-0 items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2 text-[var(--text-secondary)]">
                  <Search className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span className="truncate leading-normal">全局查词</span>
                </span>
                <kbd className="shrink-0 rounded-md border border-black/10 dark:border-white/15 bg-black/[0.05] dark:bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] leading-none text-[var(--text-muted)]">
                  {searchShortcutHint}
                </kbd>
              </span>
            </GlassButton>
          </div>
        )}

        <nav className="flex-1 px-3 py-2" aria-label="主导航" onClickCapture={handleReselectSettings}>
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

        {pwaInstall.showWebInstallEntry && (
          <div className="px-3 pb-2.5">
            <GlassButton
              size="sm"
              material="clear"
              icon={<Download />}
              iconPosition="start"
              onClick={() => setInstallModalOpen(true)}
              title={installEntryTitle}
              className="w-full justify-start !px-3 text-[12.5px] font-medium"
            >
              {installEntryLabel}
            </GlassButton>
          </div>
        )}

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
                  asChild
                  size="sm"
                  material="clear"
                  className="w-8 !px-0"
                >
                  <a
                    href={GITHUB_REPO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="访问 GitHub 仓库"
                    title="GitHub 仓库"
                  >
                    <GitHubIcon />
                  </a>
                </GlassButton>
                <GlassButton
                  size="sm"
                  material="clear"
                  icon={isDark ? <Sun /> : <Moon />}
                  onClick={handleToggleThemeClick}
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
                className="min-w-0 flex-1 justify-start !px-2.5 text-[12.5px] font-medium"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${statusDotColor}`} />
                  <span className="truncate leading-normal">{statusText}</span>
                </span>
              </GlassButton>
              <GlassButton
                asChild
                size="sm"
                material="clear"
                className="w-8 !px-0"
              >
                <a
                  href={GITHUB_REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="访问 GitHub 仓库"
                  title="GitHub 仓库"
                >
                  <GitHubIcon />
                </a>
              </GlassButton>
              <GlassButton
                size="sm"
                material="clear"
                icon={isDark ? <Sun /> : <Moon />}
                onClick={handleToggleThemeClick}
                aria-label="切换深浅色主题"
                title={isDark ? '切换到浅色模式' : '切换到深色模式'}
                className="w-8 !px-0"
              />
            </div>
          )}
        </div>
      </aside>
      )}

      {/* Mobile Top Header */}
      {isMobile && activeTab !== 'settings' && (
      <header className="mobile-bar-surface md:hidden safe-top">
        <div className="flex h-12 items-center justify-between gap-2 px-4">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[16px] font-semibold tracking-[-0.015em]">
              艾宾浩斯背单词
            </span>
            {import.meta.env.DEV && <NativeLiveReloadBadge />}
          </div>
          {/* 移动端顶栏采用轻量 CSS 玻璃圆形按钮，避免 WebGL2 阴影画布下溢到 <main> 导致滚动时每帧触发整页 DOM 快照 */}
          <div className="flex shrink-0 items-center">
            {onOpenGlobalSearch && (
              <>
                <button
                  type="button"
                  onClick={onOpenGlobalSearch}
                  aria-label="跨词书查词"
                  title="跨全部词书查词"
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-[var(--accent)]/25 bg-[var(--accent-soft)] px-2.5 text-[12.5px] font-medium text-[var(--accent)] shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_1px_4px_rgba(15,23,42,0.06)] active:scale-92 transition-transform cursor-pointer"
                >
                  <Search className="h-3.5 w-3.5 shrink-0" />
                  <span className="leading-normal">查词</span>
                </button>
                <span
                  aria-hidden="true"
                  className="mx-2.5 h-4 w-px shrink-0 bg-black/10 dark:bg-white/14"
                />
              </>
            )}
            <div className="flex items-center gap-2">
            {pwaInstall.showWebInstallEntry && (
              <button
                type="button"
                onClick={() => setInstallModalOpen(true)}
                aria-label="安装应用或下载客户端"
                title={installEntryTitle}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-black/8 bg-white/75 text-[var(--accent)] shadow-[inset_0_1px_0_rgba(255,255,255,0.65),0_1px_4px_rgba(15,23,42,0.06)] active:scale-90 transition-transform dark:border-white/14 dark:bg-white/10 cursor-pointer"
              >
                <Download className="h-[15px] w-[15px]" />
              </button>
            )}
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="访问 GitHub 仓库"
              title="GitHub 仓库"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-black/8 bg-white/75 text-[var(--text-secondary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.65),0_1px_4px_rgba(15,23,42,0.06)] active:scale-90 transition-transform dark:border-white/14 dark:bg-white/10 dark:text-white/90 cursor-pointer"
            >
              <GitHubIcon className="h-[15px] w-[15px]" />
            </a>
            <button
              type="button"
              onClick={handleToggleThemeClick}
              aria-label="切换深浅色主题"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-black/8 bg-white/75 text-[var(--text-secondary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.65),0_1px_4px_rgba(15,23,42,0.06)] active:scale-90 transition-transform dark:border-white/14 dark:bg-white/10 dark:text-white/90 cursor-pointer"
            >
              <ThemeToggleIcon isDark={isDark} animate={false} className="h-[16px] w-[16px]" />
            </button>
            {cloudSyncEnabled && (
              <button
                type="button"
                onClick={onSyncClick}
                aria-label={syncStatus === 'syncing' ? '正在同步云端数据' : '立即同步云端数据'}
                aria-busy={syncStatus === 'syncing'}
                title={statusText}
                className="relative flex h-8 w-8 items-center justify-center rounded-full border border-black/8 bg-white/75 text-[var(--text-secondary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.65),0_1px_4px_rgba(15,23,42,0.06)] active:scale-90 transition-transform dark:border-white/14 dark:bg-white/10 dark:text-white/90 cursor-pointer"
              >
                <RefreshCw
                  className={`h-[15px] w-[15px] ${
                    syncStatus === 'syncing'
                      ? 'animate-spin text-[var(--accent)]'
                      : syncStatus === 'error'
                      ? 'text-rose-500'
                      : ''
                  }`}
                />
                {syncStatus === 'error' && (
                  <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-rose-500" />
                )}
              </button>
            )}
            </div>
          </div>
        </div>
        <div className="h-[3px] w-full bg-[var(--bg-subtle)] overflow-hidden">
          <motion.div
            className="h-full bg-[var(--accent)] rounded-r-full"
            initial={false}
            animate={{ width: `${progressPercent}%` }}
            transition={SPRING_SNAPPY}
          />
        </div>
      </header>
      )}

      {/* Main Content Area */}
      <main
        ref={assignMainRef}
        className={`relative flex-1 min-w-0 ${
          activeTab === 'study'
            ? `flex flex-col overflow-hidden ${
                !mobileKeyboardOpen
                  ? 'pb-[calc(3.25rem+max(0.625rem,env(safe-area-inset-bottom)))] md:pb-0'
                  : ''
              }`
            : `block ${pageScrollClass}`
        }`}
      >
        {children}
        {activeTab !== 'study' && !mobileKeyboardOpen && (
          <div
            aria-hidden="true"
            className="md:hidden h-[calc(4.5rem+max(0.625rem,env(safe-area-inset-bottom)))]"
          />
        )}
      </main>

      {/* Mobile Bottom 4-Tab Bar (Floating Liquid Glass Capsule; hidden while soft keyboard is open) */}
      {isMobile && !mobileKeyboardOpen && (
        <>
          {activeTab !== 'study' && (
            <div
              aria-hidden="true"
              className="md:hidden pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[calc(5.25rem+max(0.625rem,env(safe-area-inset-bottom)))] bg-gradient-to-t from-[var(--bg-canvas)]/90 via-[var(--bg-canvas)]/45 to-transparent"
            />
          )}
          <nav
            aria-label="底部导航"
            onClickCapture={handleReselectSettings}
            className="md:hidden pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-center justify-center px-4 pb-[max(0.625rem,env(safe-area-inset-bottom))]"
          >
            <GlassTabs
              aria-label="底部导航"
              size="md"
              value={activeTab}
              onValueChange={onTabChange}
              options={mobileNavOptions}
              landingEffect="stable"
              highlightClassName="bg-white shadow-[0_2px_6px_rgba(15,23,42,0.12),0_0_0_0.5px_rgba(15,23,42,0.05)] dark:bg-[#323d52] dark:shadow-[0_2px_8px_rgba(0,0,0,0.3)]"
              className="pointer-events-auto w-full max-w-[400px] !p-[5px] [&_[role=radio]]:flex-1 [&_[role=radio]]:h-9 [&_[role=radio]]:px-2 border border-white/80 !bg-[#e8edf5]/78 backdrop-blur-xl shadow-[0_10px_28px_-8px_rgba(15,23,42,0.16),0_2px_8px_-2px_rgba(15,23,42,0.06),0_0_0_0.5px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/[0.15] dark:!bg-[#161b26]/74 dark:shadow-[0_12px_32px_-8px_rgba(0,0,0,0.58),0_2px_10px_-2px_rgba(0,0,0,0.34),inset_0_1px_0_rgba(255,255,255,0.16)]"
            />
          </nav>
        </>
      )}
      {installModal}
    </div>
  );
}
