import { describe, expect, it } from 'vitest';
import {
  authEmailToDisplayName,
  extractSupabaseProjectRef,
  getSupabaseDashboardLinks,
  getSupabaseHost,
  isCustomSupabaseConfig,
  SUPABASE_DASHBOARD_URL,
  USERNAME_EMAIL_DOMAIN,
  usernameToAuthEmail,
  validateUsername,
} from '../storage/supabaseClient';

describe('supabaseClient username helpers', () => {
  it('validates usernames cleanly', () => {
    expect(validateUsername('')).toBeTruthy();
    expect(validateUsername('a')).toBeTruthy();
    expect(validateUsername('bad name!')).toBeTruthy();
    expect(validateUsername('ryan')).toBeNull();
    expect(validateUsername('ryan_2026-ok')).toBeNull();
    expect(validateUsername('ryan@example.com')).toBeNull();
  });

  it('maps pure username to internal auth email and back cleanly', () => {
    const mapped = usernameToAuthEmail('  Ryan_01 ');
    expect(mapped).toBe(`ryan_01@${USERNAME_EMAIL_DOMAIN}`);
    expect(authEmailToDisplayName(mapped)).toBe('ryan_01');
  });

  it('preserves real email addresses when provided directly', () => {
    expect(usernameToAuthEmail('User@Example.com')).toBe('user@example.com');
    expect(authEmailToDisplayName('user@example.com')).toBe('user@example.com');
  });
});

describe('supabaseClient server & dashboard helpers', () => {
  it('extracts host and project ref from standard supabase URLs', () => {
    expect(getSupabaseHost('https://my-vocab.supabase.co/')).toBe('my-vocab.supabase.co');
    expect(getSupabaseHost('not-a-url')).toBe('not-a-url');
    expect(extractSupabaseProjectRef('https://my-vocab.supabase.co/')).toBe('my-vocab');
    expect(extractSupabaseProjectRef('https://db.example.com')).toBeNull();
  });

  it('builds project-scoped dashboard links when project ref is available', () => {
    const scoped = getSupabaseDashboardLinks('https://abc123.supabase.co');
    expect(scoped.isProjectScoped).toBe(true);
    expect(scoped.apiSettingsUrl).toBe('https://supabase.com/dashboard/project/abc123/settings/api');
    expect(scoped.sqlEditorUrl).toBe('https://supabase.com/dashboard/project/abc123/sql/new');

    const fallback = getSupabaseDashboardLinks('https://self-hosted.example.com');
    expect(fallback.isProjectScoped).toBe(false);
    expect(fallback.apiSettingsUrl).toBe(SUPABASE_DASHBOARD_URL);
    expect(fallback.sqlEditorUrl).toBe(SUPABASE_DASHBOARD_URL);
  });

  it('detects custom supabase config accurately', () => {
    const defUrl = 'https://official.supabase.co';
    const defKey = 'sb_publishable_official';

    expect(isCustomSupabaseConfig(defUrl, defKey, defUrl, defKey, true)).toBe(false);
    expect(isCustomSupabaseConfig('https://official.supabase.co/', defKey, defUrl, defKey, true)).toBe(false);
    expect(isCustomSupabaseConfig('https://mine.supabase.co', defKey, defUrl, defKey, true)).toBe(true);
    expect(isCustomSupabaseConfig(defUrl, 'sb_publishable_mine', defUrl, defKey, true)).toBe(true);
    expect(isCustomSupabaseConfig('', '', defUrl, defKey, true)).toBe(false);
    expect(isCustomSupabaseConfig('https://mine.supabase.co', 'key', '', '', false)).toBe(true);
  });
});
