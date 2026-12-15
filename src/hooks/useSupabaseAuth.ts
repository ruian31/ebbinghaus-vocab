import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  authEmailToDisplayName,
  getSupabaseClient,
  usernameToAuthEmail,
  validateUsername,
} from '../lib/supabaseClient';

export interface SupabaseAuthState {
  user: User | null;
  session: Session | null;
  displayName: string;
  loading: boolean;
  submitting: boolean;
  error: string | null;
  notice: string | null;
  signIn: (username: string, password: string) => Promise<boolean>;
  signUp: (username: string, password: string) => Promise<boolean>;
  signOut: () => Promise<void>;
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
  enabled: boolean
): SupabaseAuthState {
  const client = useMemo(
    () => (enabled ? getSupabaseClient(supabaseUrl, supabaseApiKey) : null),
    [enabled, supabaseUrl, supabaseApiKey]
  );

  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(Boolean(client));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!client) {
      setSession(null);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);

    client.auth.getSession().then(({ data }) => {
      if (active) {
        setSession(data.session ?? null);
        setLoading(false);
      }
    });

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (active) {
        setSession(nextSession ?? null);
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
        setSession(data.session ?? null);
        setNotice(`欢迎回来，${authEmailToDisplayName(data.user?.email)}！正在自动同步进度...`);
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
      await client.auth.signOut();
      setSession(null);
      setNotice('已退出登录（本机词库与已学进度仍保留在本地）');
    } finally {
      setSubmitting(false);
    }
  }, [client]);

  const user = session?.user ?? null;
  const displayName = authEmailToDisplayName(user?.email);

  return {
    user,
    session,
    displayName,
    loading,
    submitting,
    error,
    notice,
    signIn,
    signUp,
    signOut,
    clearMessages,
  };
}
