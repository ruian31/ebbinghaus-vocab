import { useCallback, useEffect, useState } from 'react';
import type { SettingsSection, TabKey } from '../types/vocab';
import {
  buildRoutePath,
  getCanonicalUrl,
  getRouteTitle,
  parseRoute,
} from '../lib/router';

function readInitialRoute() {
  if (typeof window === 'undefined') {
    return { tab: 'study' as TabKey, settingsSection: 'plan' as SettingsSection };
  }
  return parseRoute(window.location.pathname, window.location.search);
}

export function useRouteState() {
  const [initial] = useState(readInitialRoute);
  const [activeTab, setActiveTab] = useState<TabKey>(initial.tab);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>(
    initial.settingsSection
  );

  // 首次加载时规范化别名或非法路径（如 /study、/vocab/、/settings?section=sync 等）
  useEffect(() => {
    const { url, needsReplace } = getCanonicalUrl(
      window.location.pathname,
      window.location.search,
      window.location.hash
    );
    if (needsReplace) {
      window.history.replaceState(null, '', url);
    }
  }, []);

  // 同步浏览器标签页标题，方便历史记录识别
  useEffect(() => {
    document.title = getRouteTitle(activeTab);
  }, [activeTab]);

  // 响应浏览器前进 / 后退
  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseRoute(window.location.pathname, window.location.search);
      setActiveTab(parsed.tab);
      if (parsed.tab === 'settings') {
        setSettingsSection(parsed.settingsSection);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigateToTab = useCallback(
    (tab: TabKey) => {
      if (tab === activeTab) return;
      const targetPath = buildRoutePath(tab, tab === 'settings' ? settingsSection : 'plan');
      if (window.location.pathname !== targetPath || window.location.search) {
        window.history.pushState(null, '', targetPath);
      }
      setActiveTab(tab);
    },
    [activeTab, settingsSection]
  );

  const navigateToSettingsSection = useCallback(
    (section: SettingsSection) => {
      if (activeTab === 'settings' && settingsSection === section) return;
      const targetPath = buildRoutePath('settings', section);
      if (window.location.pathname !== targetPath || window.location.search) {
        window.history.pushState(null, '', targetPath);
      }
      setSettingsSection(section);
      setActiveTab('settings');
    },
    [activeTab, settingsSection]
  );

  return {
    activeTab,
    settingsSection,
    navigateToTab,
    navigateToSettingsSection,
  };
}
