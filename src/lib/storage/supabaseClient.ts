import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const USERNAME_EMAIL_DOMAIN = 'user.ebbinghaus.app';
export const SUPABASE_DASHBOARD_URL = 'https://supabase.com/dashboard/projects';
export const GITHUB_GIST_TOKEN_URL =
  'https://github.com/settings/tokens/new?scopes=gist&description=Ebbinghaus+Vocab+Sync';

export interface SupabaseDashboardLinks {
  consoleUrl: string;
  apiSettingsUrl: string;
  sqlEditorUrl: string;
  isProjectScoped: boolean;
}

let cachedKey = '';
let cachedClient: SupabaseClient | null = null;

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

/**
 * 提取展示用服务器域名（如 my-vocab.supabase.co），非法地址时安全回退
 */
export function getSupabaseHost(url: string): string {
  const trimmed = normalizeBaseUrl(url);
  if (!trimmed) return '';
  try {
    return new URL(trimmed).host || trimmed;
  } catch {
    return trimmed.replace(/^https?:\/\//i, '');
  }
}

/**
 * 从官方托管的 Supabase 项目地址（https://<ref>.supabase.co）中提取项目 ref
 */
export function extractSupabaseProjectRef(url: string): string | null {
  const trimmed = normalizeBaseUrl(url);
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const match = parsed.hostname.toLowerCase().match(/^([a-z0-9-]+)\.supabase\.co$/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

/**
 * 生成 Supabase 控制台直达链接：若已填写标准项目 URL，则直接定位到该项目的 API 设置页与 SQL Editor
 */
export function getSupabaseDashboardLinks(url: string): SupabaseDashboardLinks {
  const ref = extractSupabaseProjectRef(url);
  if (ref) {
    return {
      consoleUrl: `https://supabase.com/dashboard/project/${ref}`,
      apiSettingsUrl: `https://supabase.com/dashboard/project/${ref}/settings/api`,
      sqlEditorUrl: `https://supabase.com/dashboard/project/${ref}/sql/new`,
      isProjectScoped: true,
    };
  }
  return {
    consoleUrl: SUPABASE_DASHBOARD_URL,
    apiSettingsUrl: SUPABASE_DASHBOARD_URL,
    sqlEditorUrl: SUPABASE_DASHBOARD_URL,
    isProjectScoped: false,
  };
}

/**
 * 判断当前是否连接到非官方默认（即用户自建/自定义）的 Supabase 服务器
 */
export function isCustomSupabaseConfig(
  url: string,
  apiKey: string,
  defaultUrl: string,
  defaultKey: string,
  hasEnvDefault: boolean
): boolean {
  const cleanUrl = normalizeBaseUrl(url);
  const cleanKey = apiKey.trim();
  if (!cleanUrl && !cleanKey) return false;
  if (!hasEnvDefault) {
    return Boolean(cleanUrl && cleanKey);
  }
  return (
    cleanUrl !== normalizeBaseUrl(defaultUrl) ||
    cleanKey !== defaultKey.trim()
  );
}

/**
 * 获取单例 SupabaseClient（按 URL + Key 缓存，避免重复创建 GoTrueClient 实例）
 */
export function getSupabaseClient(
  url: string,
  apiKey: string
): SupabaseClient | null {
  const baseUrl = normalizeBaseUrl(url);
  const key = apiKey.trim();
  if (!baseUrl || !key) return null;

  const cacheKey = `${baseUrl}::${key}`;
  if (cachedClient && cachedKey === cacheKey) {
    return cachedClient;
  }

  cachedKey = cacheKey;
  cachedClient = createClient(baseUrl, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
  return cachedClient;
}

/**
 * 校验用户名格式（允许纯用户名：字母/数字/下划线/短横线，2~32 位；也兼容直接输入邮箱）
 */
export function validateUsername(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return '请输入用户名';
  if (trimmed.includes('@')) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      return '格式不正确，请输入字母/数字组成的用户名';
    }
    return null;
  }
  if (trimmed.length < 2 || trimmed.length > 32) {
    return '用户名长度需为 2~32 位';
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
    return '用户名仅支持英文字母、数字、下划线(_)和短横线(-)';
  }
  return null;
}

/**
 * 将纯用户名映射为 Supabase Auth 使用的内部标识（不暴露给用户，UI 仅展示用户名）
 */
export function usernameToAuthEmail(raw: string): string {
  const normalized = raw.trim().toLowerCase();
  if (normalized.includes('@')) return normalized;
  return `${normalized}@${USERNAME_EMAIL_DOMAIN}`;
}

/**
 * 将 Supabase Auth 存储的内部标识还原为展示用用户名
 */
export function authEmailToDisplayName(email?: string | null): string {
  if (!email) return '';
  const suffix = `@${USERNAME_EMAIL_DOMAIN}`;
  if (email.toLowerCase().endsWith(suffix)) {
    return email.slice(0, -suffix.length);
  }
  return email;
}
