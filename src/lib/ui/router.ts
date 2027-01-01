import type { SettingsSection, TabKey } from '../../types/vocab';

export interface AppRoute {
  tab: TabKey;
  settingsSection: SettingsSection;
}

const VALID_SETTINGS_SECTIONS = new Set<SettingsSection>([
  'plan',
  'appearance',
  'ai',
  'shortcuts',
  'sync',
  'about',
]);

function parseSettingsSection(raw: string | null | undefined): SettingsSection {
  const normalized = (raw || '').trim().toLowerCase() as SettingsSection;
  return VALID_SETTINGS_SECTIONS.has(normalized) ? normalized : 'plan';
}

export function parseRoute(pathname: string, search = ''): AppRoute {
  const segments = pathname
    .split('/')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const primary = segments[0];

  if (!primary || primary === 'study') {
    return { tab: 'study', settingsSection: 'plan' };
  }
  if (primary === 'vocab') {
    return { tab: 'vocab', settingsSection: 'plan' };
  }
  if (primary === 'stats') {
    return { tab: 'stats', settingsSection: 'plan' };
  }
  if (primary === 'settings') {
    if (segments[1]) {
      return { tab: 'settings', settingsSection: parseSettingsSection(segments[1]) };
    }
    const params = new URLSearchParams(search);
    return {
      tab: 'settings',
      settingsSection: parseSettingsSection(params.get('section')),
    };
  }

  return { tab: 'study', settingsSection: 'plan' };
}

export function buildRoutePath(
  tab: TabKey,
  settingsSection: SettingsSection = 'plan'
): string {
  switch (tab) {
    case 'study':
      return '/';
    case 'vocab':
      return '/vocab';
    case 'stats':
      return '/stats';
    case 'settings':
      return settingsSection === 'plan' ? '/settings' : `/settings/${settingsSection}`;
  }
}

export function getCanonicalUrl(
  pathname: string,
  search = '',
  hash = ''
): { route: AppRoute; url: string; needsReplace: boolean } {
  const route = parseRoute(pathname, search);
  const canonicalPath = buildRoutePath(route.tab, route.settingsSection);

  const params = new URLSearchParams(search);
  const hadSectionParam = params.has('section');
  if (hadSectionParam) {
    params.delete('section');
  }
  const nextSearch = params.toString() ? `?${params.toString()}` : '';
  const url = `${canonicalPath}${nextSearch}${hash}`;
  const currentUrl = `${pathname}${search}${hash}`;

  return {
    route,
    url,
    needsReplace: url !== currentUrl,
  };
}

export function getRouteTitle(tab: TabKey): string {
  switch (tab) {
    case 'vocab':
      return '词库管理 · 艾宾浩斯背单词';
    case 'stats':
      return '数据统计 · 艾宾浩斯背单词';
    case 'settings':
      return '设置 · 艾宾浩斯背单词';
    case 'study':
    default:
      return '艾宾浩斯背单词';
  }
}
