import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  clearAccountVaultSecret,
  deriveAccountVaultSecret,
  loadAccountVaultSecret,
  saveAccountVaultSecret,
} from '../../lib/ai';
import { isNetworkVerificationError, timingSafeEqualString } from '../../lib/storage/resetGuard';
import {
  authEmailToDisplayName,
  getSupabaseClient,
  usernameToAuthEmail,
  validateUsername,
} from '../../lib/storage/supabaseClient';

export type AuthSessionOrigin = 'bootstrap' | 'signin' | 'signup' | null;

export interface UseSupabaseAuthOptions {
  /** 退出登录前保底同步钩子；返回 ok=false 时中止退出并展示错误，避免丢失未同步进度 */
  beforeSignOut?: () => Promise<{ ok: boolean; error?: string }>;
  /** 会话退出后清场钩子（清空本机学习进度、刷新设置与学习队列） */
  afterSignOut?: () => Promise<void>;
}

export interface SupabaseAuthState {
  user: User | null;
  session: Session | null;
  /** 当前会话来源：冷启动恢复 / 主动登录 / 主动注册 */
  sessionOrigin: AuthSessionOrigin;
  displayName: string;
  /** 本机是否已持有由当前账号密码派生的加密同步密钥 */
  hasVaultKey: boolean;
  loading: boolean;
  submitting: boolean;
  error: string | null;
  notice: string | null;
  signIn: (username: string, password: string) => Promise<boolean>;
  signUp: (username: string, password: string) => Promise<boolean>;
  signOut: () => Promise<void>;
  /** 对已登录的旧会话验证一次登录密码以在本地派生加密同步密钥 */
  activateVaultWithPassword: (password: string) => Promise<boolean>;
  /** 高危操作（如重置全部学习进度）前的当前账号密码校验；支持在线校验与离线本地凭据校验 */
  verifyPassword: (password: string) => Promise<void>;
  clearMessages: () => void;
}

function translateAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return '用户名或密码错误，请检查后重试';
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return '该用户名已被注册，请直接登录或换一个用户名';
  }
  if (lower.includes('email not confirmed')) {
    return '当前项目开启了邮箱验证，请先在 Supabase 后台 Authentication → Providers → Email 中关闭 Confirm email';
  }
  if (lower.includes('password should be at least') || lower.includes('weak_password')) {
    return '密码长度至少需要 6 位';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return '操作过于频繁，请稍候再试';
  }
  if (lower.includes('signups not allowed')) {
    return '当前 Supabase 项目已关闭新用户注册';
  }
  return message;
}

export function useSupabaseAuth(
  supabaseUrl: string,
  supabaseApiKey: string,
  enabled: boolean,
  options?: UseSupabaseAuthOptions
): SupabaseAuthState {
  const client = useMemo(
    () => (enabled ? getSupabaseClient(supabaseUrl, supabaseApiKey) : null),
    [enabled, supabaseUrl, supabaseApiKey]
  );

  const [session, setSession] = useState<Session | null>(null);
  const [sessionOrigin, setSessionOrigin] = useState<AuthSessionOrigin>(null);
  const [vaultVersion, setVaultVersion] = useState(0);
  const [loading, setLoading] = useState(Boolean(client));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const beforeSignOutRef = useRef(options?.beforeSignOut);
  beforeSignOutRef.current = options?.beforeSignOut;
  const afterSignOutRef = useRef(options?.afterSignOut);
  afterSignOutRef.current = options?.afterSignOut;

  useEffect(() => {
    if (!client) {
      setSession(null);
      setSessionOrigin(null);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);

    client.auth.getSession().then(({ data }) => {
      if (active) {
        const next = data.session ?? null;
        setSession(next);
        setSessionOrigin((prev) => (next ? prev ?? 'bootstrap' : null));
        setLoading(false);
      }
    });

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (active) {
        const next = nextSession ?? null;
        setSession(next);
        setSessionOrigin((prev) => (next ? prev ?? 'bootstrap' : null));
        setLoading(false);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [client]);

  const clearMessages = useCallback(() => {
    setError(null);
    setNotice(null);
  }, []);

  const signIn = useCallback(
    async (username: string, password: string): Promise<boolean> => {
      if (!client) {
        setError('请先填写 Supabase Project URL 和 Publishable Key');
        return false;
      }
      const userErr = validateUsername(username);
      if (userErr) {
        setError(userErr);
        return false;
      }
      if (password.length < 6) {
        setError('密码长度至少需要 6 位');
        return false;
      }

      setSubmitting(true);
      setError(null);
      setNotice(null);
      try {
        const { data, error: authErr } = await client.auth.signInWithPassword({
          email: usernameToAuthEmail(username),
          password,
        });
        if (authErr) {
          setError(translateAuthError(authErr.message));
          return false;
        }
        if (data.user?.id) {
          try {
            const secret = await deriveAccountVaultSecret(data.user.id, password);
            saveAccountVaultSecret(data.user.id, secret);
            setVaultVersion((v) => v + 1);
          } catch {
            // 不阻断正常登录流程
          }
        }
        setSessionOrigin('signin');
        setSession(data.session ?? null);
        setNotice(`欢迎回来，${authEmailToDisplayName(data.user?.email)}！正在同步云端进度...`);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : '登录失败，请检查网络');
        return false;
      } finally {
        setSubmitting(false);
      }
    },
    [client]
  );

  const signUp = useCallback(
    async (username: string, password: string): Promise<boolean> => {
      if (!client) {
        setError('请先填写 Supabase Project URL 和 Publishable Key');
        return false;
      }
      const userErr = validateUsername(username);
      if (userErr) {
        setError(userErr);
        return false;
      }
      if (password.length < 6) {
        setError('密码长度至少需要 6 位');
        return false;
      }

      setSubmitting(true);
      setError(null);
      setNotice(null);
      try {
        const cleanName = username.trim();
        const { data, error: authErr } = await client.auth.signUp({
          email: usernameToAuthEmail(cleanName),
          password,
          options: {
            data: { username: cleanName },
          },
        });
        if (authErr) {
          setError(translateAuthError(authErr.message));
          return false;
        }
        // Supabase 在关闭 Confirm email 时会直接返回 session；若未关闭则 session 为空
        if (data.session) {
          if (data.user?.id) {
            try {
              const secret = await deriveAccountVaultSecret(data.user.id, password);
              saveAccountVaultSecret(data.user.id, secret);
              setVaultVersion((v) => v + 1);
            } catch {
              // 不阻断正常注册流程
            }
          }
          setSessionOrigin('signup');
          setSession(data.session);
          setNotice(`注册并登录成功，${authEmailToDisplayName(data.user?.email)}！已自动开启云同步`);
          return true;
        }
        setNotice(
          '用户名已创建，但当前 Supabase 开启了邮箱确认（Confirm email）。请到 Supabase 后台关闭 Confirm email 后即可直接免验证登录。'
        );
        return false;
      } catch (err) {
        setError(err instanceof Error ? err.message : '注册失败，请检查网络');
        return false;
      } finally {
        setSubmitting(false);
      }
    },
    [client]
  );

  const signOut = useCallback(async () => {
    if (!client) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      if (beforeSignOutRef.current) {
        const flush = await beforeSignOutRef.current();
        if (!flush.ok) {
          setError(
            flush.error ||
              '当前有未同步的学习进度且无法连接云端，请联网同步后再退出，以免丢失数据'
          );
          return;
        }
      }
      const uid = session?.user?.id;
      await client.auth.signOut();
      if (uid) {
        clearAccountVaultSecret(uid);
        setVaultVersion((v) => v + 1);
      }
      setSession(null);
      setSessionOrigin(null);
      if (afterSignOutRef.current) {
        await afterSignOutRef.current();
      }
      setNotice('已退出登录，本机进度已清空（重新登录即可恢复）');
    } catch (err) {
      setError(err instanceof Error ? err.message : '退出登录失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  }, [client, session?.user?.id]);

  const activateVaultWithPassword = useCallback(
    async (password: string): Promise<boolean> => {
      if (!client || !session?.user?.id || !session.user.email) {
        return false;
      }
      const { error: verifyErr } = await client.auth.signInWithPassword({
        email: session.user.email,
        password,
      });
      if (verifyErr) {
        throw new Error(translateAuthError(verifyErr.message));
      }
      const secret = await deriveAccountVaultSecret(session.user.id, password);
      saveAccountVaultSecret(session.user.id, secret);
      setVaultVersion((v) => v + 1);
      return true;
    },
    [client, session?.user?.id, session?.user?.email]
  );

  const verifyPassword = useCallback(
    async (password: string): Promise<void> => {
      if (!session?.user?.id || !session.user.email) {
        throw new Error('当前未登录云同步账号');
      }
      if (!password) {
        throw new Error('请输入当前账号的登录密码');
      }

      const verifyOfflineWithVault = async (): Promise<void> => {
        const cachedSecret = loadAccountVaultSecret(session.user.id);
        if (!cachedSecret) {
          throw new Error('当前处于离线状态且本机未缓存密码凭据，请联网后再试');
        }
        const derived = await deriveAccountVaultSecret(session.user.id, password);
        if (!timingSafeEqualString(derived, cachedSecret)) {
          throw new Error('密码不正确，请检查后重试');
        }
      };

      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (isOffline || !client) {
        await verifyOfflineWithVault();
        return;
      }

      try {
        const { error: verifyErr } = await client.auth.signInWithPassword({
          email: session.user.email,
          password,
        });
        if (verifyErr) {
          const lower = verifyErr.message.toLowerCase();
          if (lower.includes('invalid login credentials')) {
            throw new Error('密码不正确，请检查后重试');
          }
          if (isNetworkVerificationError(new Error(verifyErr.message))) {
            await verifyOfflineWithVault();
            return;
          }
          throw new Error(translateAuthError(verifyErr.message));
        }

        // 在线校验通过后，如本机尚未缓存派生密钥则顺便补齐，方便后续离线校验与 AI 同步
        if (!loadAccountVaultSecret(session.user.id)) {
          try {
            const secret = await deriveAccountVaultSecret(session.user.id, password);
            saveAccountVaultSecret(session.user.id, secret);
            setVaultVersion((v) => v + 1);
          } catch {
            // 不影响主流程
          }
        }
      } catch (err) {
        if (isNetworkVerificationError(err)) {
          await verifyOfflineWithVault();
          return;
        }
        throw err;
      }
    },
    [client, session?.user?.id, session?.user?.email]
  );

  const user = session?.user ?? null;
  const displayName = authEmailToDisplayName(user?.email);
  const hasVaultKey = useMemo(
    () => Boolean(user?.id && loadAccountVaultSecret(user.id)),
    [user?.id, vaultVersion]
  );

  return {
    user,
    session,
    sessionOrigin,
    displayName,
    hasVaultKey,
    loading,
    submitting,
    error,
    notice,
    signIn,
    signUp,
    signOut,
    activateVaultWithPassword,
    verifyPassword,
    clearMessages,
  };
}
