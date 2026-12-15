import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const USERNAME_EMAIL_DOMAIN = 'user.ebbinghaus.app';

let cachedKey = '';
let cachedClient: SupabaseClient | null = null;

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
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
