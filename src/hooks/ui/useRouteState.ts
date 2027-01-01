import { useCallback, useEffect, useRef, useState } from 'react';
import type { SettingsSection, TabKey } from '../../types/vocab';
import {
  buildRoutePath,
  getCanonicalUrl,
  getRouteTitle,
  parseRoute,
  type AppRoute,
} from '../../lib/ui/router';
import {
  extractReturnSnapshotFromHistoryState,
  getSettingsDepth,
  isSameRouteTarget,
  popReturnEntry,
  pushReturnEntry,
  type ReturnEntry,
} from '../../lib/ui/navigationStack';

export interface NavigateOptions {
  /** 是否记录本次来源位置，供返回键 / 浏览器后退回到原页面及滚动位置 */
  contextual?: boolean;
  /** 直接打开详情或设备不支持该页时，回到设置首页并替换当前记录 */
  replace?: boolean;
}

export interface UseRouteStateOptions {
  /** 即将离开当前页进行上下文跳转时，采集当前页的滚动位置与局部状态快照 */
  captureSnapshot?: (currentTab: TabKey) => Omit<ReturnEntry, 'tab' | 'settingsSection'>;
  /** 路由切换或返回时回调：返回命中快照时传入 entry，普通正向跳转时 entry 为 null 且 resetToTop 为 true */
  onRestoreSnapshot?: (entry: ReturnEntry | null, resetToTop: boolean) => void;
}

function readInitialRoute(): AppRoute {
  if (typeof window === 'undefined') {
    return { tab: 'study', settingsSection: 'plan' };
  }
  return parseRoute(window.location.pathname, window.location.search);
}

function readRouteState(route: AppRoute) {
  const state = typeof window === 'undefined' ? null : window.history.state;
  return { route, settingsDepth: getSettingsDepth(route, state) };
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
  const [{ route, settingsDepth }, setRouteState] = useState(() => readRouteState(readInitialRoute()));
  const routeRef = useRef(route);
  const applyRoute = useCallback((next: AppRoute) => {
    routeRef.current = next;
    setRouteState(readRouteState(next));
  }, []);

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
    document.title = getRouteTitle(route.tab);
  }, [route.tab]);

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

      applyRoute(parsed);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [applyRoute]);

  const clearReturnStack = useCallback(() => {
    returnStackRef.current = [];
  }, []);

  const navigate = useCallback(
    (next: AppRoute, navOptions?: NavigateOptions) => {
      const current = routeRef.current;
      if (isSameRouteTarget(current, next)) return;

      const contextual = navOptions?.contextual && !navOptions.replace;
      if (contextual) {
        const captured = captureSnapshotRef.current?.(current.tab) ?? { scrollTop: 0 };
        const fromEntry: ReturnEntry = { ...current, ...captured };
        returnStackRef.current = pushReturnEntry(returnStackRef.current, fromEntry, next);
        stampCurrentHistorySnapshot(fromEntry);
      } else {
        returnStackRef.current = [];
      }

      const targetPath = buildRoutePath(next.tab, next.settingsSection);
      if (navOptions?.replace) {
        window.history.replaceState(null, '', targetPath);
      } else if (window.location.pathname !== targetPath || window.location.search) {
        const state = contextual
          ? {
              contextual: true,
              ...(next.tab === 'settings' && {
                settingsDepth: getSettingsDepth(current, window.history.state) + 1,
              }),
            }
          : null;
        window.history.pushState(state, '', targetPath);
      }

      onRestoreSnapshotRef.current?.(null, true);
      applyRoute(next);
    },
    [applyRoute]
  );

  // 从主导航进入设置（包括再次点击当前设置）始终回到首页，详情仅由明确的子页跳转打开。
  const navigateToTab = useCallback(
    (tab: TabKey, navOptions?: NavigateOptions) =>
      navigate({ tab, settingsSection: 'plan' }, navOptions),
    [navigate]
  );

  const navigateToSettingsSection = useCallback(
    (section: SettingsSection, navOptions?: NavigateOptions) =>
      navigate({ tab: 'settings', settingsSection: section }, navOptions),
    [navigate]
  );

  const goBackContextual = useCallback((): boolean => {
    // 设置子页的来源已保存在上一个历史条目。使用真实后退，避免把同一设置页连续写入两次。
    if (
      routeRef.current.tab === 'settings' &&
      window.history.state?.contextual &&
      window.history.length > 1
    ) {
      window.history.back();
      return true;
    }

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
    applyRoute({ tab: entry.tab, settingsSection: entry.settingsSection });
    return true;
  }, [applyRoute]);

  return {
    activeTab: route.tab,
    settingsSection: route.settingsSection,
    settingsDepth,
    navigateToTab,
    navigateToSettingsSection,
    goBackContextual,
    clearReturnStack,
  };
}
