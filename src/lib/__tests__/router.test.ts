import { describe, expect, it } from 'vitest';
import {
  buildRoutePath,
  getCanonicalUrl,
  getRouteTitle,
  parseRoute,
} from '../ui/router';

describe('URL router utilities', () => {
  it('parses primary tabs and defaults unknown paths to study', () => {
    expect(parseRoute('/')).toEqual({ tab: 'study', settingsSection: 'plan' });
    expect(parseRoute('/study')).toEqual({ tab: 'study', settingsSection: 'plan' });
    expect(parseRoute('/vocab')).toEqual({ tab: 'vocab', settingsSection: 'plan' });
    expect(parseRoute('/Vocab/')).toEqual({ tab: 'vocab', settingsSection: 'plan' });
    expect(parseRoute('/stats')).toEqual({ tab: 'stats', settingsSection: 'plan' });
    expect(parseRoute('/unknown/path')).toEqual({ tab: 'study', settingsSection: 'plan' });
  });

  it('parses settings sub-sections from path segments or legacy query param', () => {
    expect(parseRoute('/settings')).toEqual({ tab: 'settings', settingsSection: 'plan' });
    expect(parseRoute('/settings/plan')).toEqual({ tab: 'settings', settingsSection: 'plan' });
    expect(parseRoute('/settings/appearance')).toEqual({
      tab: 'settings',
      settingsSection: 'appearance',
    });
    expect(parseRoute('/settings/ai')).toEqual({
      tab: 'settings',
      settingsSection: 'ai',
    });
    expect(parseRoute('/settings/shortcuts')).toEqual({
      tab: 'settings',
      settingsSection: 'shortcuts',
    });
    expect(parseRoute('/settings/sync')).toEqual({
      tab: 'settings',
      settingsSection: 'sync',
    });
    expect(parseRoute('/settings/about')).toEqual({
      tab: 'settings',
      settingsSection: 'about',
    });
    expect(parseRoute('/settings', '?section=sync')).toEqual({
      tab: 'settings',
      settingsSection: 'sync',
    });
    expect(parseRoute('/settings/invalid')).toEqual({
      tab: 'settings',
      settingsSection: 'plan',
    });
  });

  it('builds canonical route paths', () => {
    expect(buildRoutePath('study')).toBe('/');
    expect(buildRoutePath('vocab')).toBe('/vocab');
    expect(buildRoutePath('stats')).toBe('/stats');
    expect(buildRoutePath('settings', 'plan')).toBe('/settings');
    expect(buildRoutePath('settings', 'appearance')).toBe('/settings/appearance');
    expect(buildRoutePath('settings', 'ai')).toBe('/settings/ai');
    expect(buildRoutePath('settings', 'shortcuts')).toBe('/settings/shortcuts');
    expect(buildRoutePath('settings', 'sync')).toBe('/settings/sync');
    expect(buildRoutePath('settings', 'about')).toBe('/settings/about');
  });

  it('canonicalizes alias/invalid URLs while preserving unrelated query params and hash', () => {
    expect(getCanonicalUrl('/vocab')).toEqual({
      route: { tab: 'vocab', settingsSection: 'plan' },
      url: '/vocab',
      needsReplace: false,
    });

    expect(getCanonicalUrl('/study')).toEqual({
      route: { tab: 'study', settingsSection: 'plan' },
      url: '/',
      needsReplace: true,
    });

    expect(getCanonicalUrl('/settings', '?section=sync&utm=1', '#top')).toEqual({
      route: { tab: 'settings', settingsSection: 'sync' },
      url: '/settings/sync?utm=1#top',
      needsReplace: true,
    });

    expect(getCanonicalUrl('/settings', '?section=about')).toEqual({
      route: { tab: 'settings', settingsSection: 'about' },
      url: '/settings/about',
      needsReplace: true,
    });

    expect(getCanonicalUrl('/nonexistent')).toEqual({
      route: { tab: 'study', settingsSection: 'plan' },
      url: '/',
      needsReplace: true,
    });
  });

  it('generates readable document titles per tab', () => {
    expect(getRouteTitle('study')).toBe('艾宾浩斯背单词');
    expect(getRouteTitle('vocab')).toBe('词库管理 · 艾宾浩斯背单词');
    expect(getRouteTitle('stats')).toBe('数据统计 · 艾宾浩斯背单词');
    expect(getRouteTitle('settings')).toBe('设置 · 艾宾浩斯背单词');
  });
});
