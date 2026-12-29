import { useCallback, useEffect, useRef, useState } from 'react';
import type { SettingsSection, TabKey } from '../../types/vocab';
import {
  buildRoutePath,
  getCanonicalUrl,
  getRouteTitle,
  parseRoute,
} from '../../lib/ui/router';
import {
  extractReturnSnapshotFromHistoryState,
  isSameRouteTarget,
  popReturnEntry,
  pushReturnEntry,
  type ReturnEntry,
} from '../../lib/ui/navigationStack';

export interface NavigateOptions {
  /** 是否记录本次来源位置，供返回键 / 浏览器后退回到原页面及滚动位置 */
  contextual?: boolean;
}

export interface UseRouteStateOptions {
  /** 即将离开当前页进行上下文跳转时，采集当前页的滚动位置与局部状态快照 */
  captureSnapshot?: (currentTab: TabKey) => Omit<ReturnEntry, 'tab' | 'settingsSection'>;
  /** 路由切换或返回时回调：返回命中快照时传入 entry，普通正向跳转时 entry 为 null 且 resetToTop 为 true */
  onRestoreSnapshot?: (entry: ReturnEntry | null, resetToTop: boolean) => void;
}

function readInitialRoute() {
  if (typeof window === 'undefined') {
    return { tab: 'study' as TabKey, settingsSection: 'plan' as SettingsSection };
  }
  return parseRoute(window.location.pathname, window.location.search);
}

function stampCurrentHistorySnapshot(snapshot: ReturnEntry): void {
  if (typeof window === 'undefined') return;
  try {
    const prev =
      window.history.state && typeof window.history.state === 'object'
        ? (window.history.state as Record<string, unknown>)
        : {};
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    window.history.replaceState({ ...prev, returnSnapshot: snapshot }, '', currentUrl);
  } catch {
    // ignore history API restriction in unusual webviews
  }
}

export function useRouteState(options: UseRouteStateOptions = {}) {
  const [initial] = useState(readInitialRoute);
  const [activeTab, setActiveTab] = useState<TabKey>(initial.tab);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>(
    initial.settingsSection
  );

  const activeTabRef = useRef<TabKey>(activeTab);
  activeTabRef.current = activeTab;
  const settingsSectionRef = useRef<SettingsSection>(settingsSection);
  settingsSectionRef.current = settingsSection;

  const captureSnapshotRef = useRef(options.captureSnapshot);
  captureSnapshotRef.current = options.captureSnapshot;
  const onRestoreSnapshotRef = useRef(options.onRestoreSnapshot);
  onRestoreSnapshotRef.current = options.onRestoreSnapshot;

  const returnStackRef = useRef<ReturnEntry[]>([]);

  // 首次加载时规范化别名或非法路径（如 /study、/vocab/、/settings?section=sync 等）
  useEffect(() => {
    const { url, needsReplace } = getCanonicalUrl(
      window.location.pathname,
      window.location.search,
      window.location.hash
    );
    if (needsReplace) {
      window.history.replaceState(window.history.state, '', url);
    }
  }, []);

  // 同步浏览器标签页标题，方便历史记录识别
  useEffect(() => {
    document.title = getRouteTitle(activeTab);
  }, [activeTab]);

  // 响应浏览器前进 / 后退（同步恢复原页滚动位置与子状态）
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const parsed = parseRoute(window.location.pathname, window.location.search);
      const stateSnapshot = extractReturnSnapshotFromHistoryState(event.state);

      const { entry: topEntry, rest } = popReturnEntry(returnStackRef.current);
      if (stateSnapshot && isSameRouteTarget(stateSnapshot, parsed)) {
        if (topEntry && isSameRouteTarget(topEntry, parsed)) {
          returnStackRef.current = rest;
        }
        onRestoreSnapshotRef.current?.(stateSnapshot, false);
      } else if (topEntry && isSameRouteTarget(topEntry, parsed)) {
        returnStackRef.current = rest;
        onRestoreSnapshotRef.current?.(topEntry, false);
      } else {
        onRestoreSnapshotRef.current?.(null, true);
      }

      activeTabRef.current = parsed.tab;
      setActiveTab(parsed.tab);
      if (parsed.tab === 'settings') {
        settingsSectionRef.current = parsed.settingsSection;
        setSettingsSection(parsed.settingsSection);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const clearReturnStack = useCallback(() => {
    returnStackRef.current = [];
  }, []);

  const navigateToTab = useCallback((tab: TabKey, navOptions?: NavigateOptions) => {
    const curTab = activeTabRef.current;
    const curSection = settingsSectionRef.current;
    if (tab === curTab) return;

    const targetSection: SettingsSection = tab === 'settings' ? curSection : 'plan';
    const contextual = Boolean(navOptions?.contextual);

    if (contextual) {
      const captured = captureSnapshotRef.current?.(curTab) ?? { scrollTop: 0 };
      const fromEntry: ReturnEntry = {
        tab: curTab,
        settingsSection: curSection,
        ...captured,
      };
      returnStackRef.current = pushReturnEntry(returnStackRef.current, fromEntry, {
        tab,
        settingsSection: targetSection,
      });
      stampCurrentHistorySnapshot(fromEntry);
    } else {
      returnStackRef.current = [];
    }

    const targetPath = buildRoutePath(tab, targetSection);
    if (window.location.pathname !== targetPath || window.location.search) {
      window.history.pushState(contextual ? { contextual: true } : null, '', targetPath);
    }

    onRestoreSnapshotRef.current?.(null, true);
    activeTabRef.current = tab;
    setActiveTab(tab);
  }, []);

  const navigateToSettingsSection = useCallback(
    (section: SettingsSection, navOptions?: NavigateOptions) => {
      const curTab = activeTabRef.current;
      const curSection = settingsSectionRef.current;
      if (curTab === 'settings' && curSection === section) return;

      const contextual = Boolean(navOptions?.contextual);

      if (contextual) {
        const captured = captureSnapshotRef.current?.(curTab) ?? { scrollTop: 0 };
        const fromEntry: ReturnEntry = {
          tab: curTab,
          settingsSection: curSection,
          ...captured,
        };
        returnStackRef.current = pushReturnEntry(returnStackRef.current, fromEntry, {
          tab: 'settings',
          settingsSection: section,
        });
        stampCurrentHistorySnapshot(fromEntry);
      } else {
        returnStackRef.current = [];
      }

      const targetPath = buildRoutePath('settings', section);
      if (window.location.pathname !== targetPath || window.location.search) {
        window.history.pushState(contextual ? { contextual: true } : null, '', targetPath);
      }

      onRestoreSnapshotRef.current?.(null, true);
      settingsSectionRef.current = section;
      activeTabRef.current = 'settings';
      setSettingsSection(section);
      setActiveTab('settings');
    },
    []
  );

  const goBackContextual = useCallback((): boolean => {
    const { entry, rest } = popReturnEntry(returnStackRef.current);
    if (!entry) return false;

    returnStackRef.current = rest;
    const targetPath = buildRoutePath(entry.tab, entry.settingsSection);
    try {
      window.history.replaceState({ returnSnapshot: entry }, '', targetPath);
    } catch {
      // ignore
    }

    onRestoreSnapshotRef.current?.(entry, false);
    if (entry.tab === 'settings') {
      settingsSectionRef.current = entry.settingsSection;
      setSettingsSection(entry.settingsSection);
    }
    activeTabRef.current = entry.tab;
    setActiveTab(entry.tab);
    return true;
  }, []);

  return {
    activeTab,
    settingsSection,
    navigateToTab,
    navigateToSettingsSection,
    goBackContextual,
    clearReturnStack,
  };
}
