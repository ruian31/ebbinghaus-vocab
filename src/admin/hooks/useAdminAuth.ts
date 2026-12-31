import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  getSupabaseClient,
  usernameToAuthEmail,
  validateUsername,
} from '../../lib/storage/supabaseClient';
import { AdminApiError, fetchAdminMe } from '../lib/adminApi';
import type { AdminActor } from '../types';

export interface AdminAuthState {
  status: 'loading' | 'unauthenticated' | 'unauthorized' | 'unconfigured' | 'authenticated';
  actor: AdminActor | null;
  accessToken: string | null;
  errorMessage: string | null;
  signedInEmail: string | null;
}

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const SUPABASE_PUBLISHABLE_KEY = (
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  ''
).trim();

export function useAdminAuth() {
  const client = useMemo(
    () => getSupabaseClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY),
    []
  );

  const [state, setState] = useState<AdminAuthState>(() => ({
    status: client ? 'loading' : 'unconfigured',
    actor: null,
    accessToken: null,
    errorMessage: client
      ? null
      : '前端缺少 VITE_SUPABASE_URL 或 VITE_SUPABASE_PUBLISHABLE_KEY 配置，无法连接认证服务',
    signedInEmail: null,
  }));
  const [submitting, setSubmitting] = useState(false);

  const verifyToken = useCallback(async (token: string | null, email: string | null) => {
    if (!token) {
      setState({
        status: 'unauthenticated',
        actor: null,
        accessToken: null,
        errorMessage: null,
        signedInEmail: null,
      });
      return;
    }

    try {
      const { actor } = await fetchAdminMe(token);
      setState({
        status: 'authenticated',
        actor,
        accessToken: token,
        errorMessage: null,
        signedInEmail: email,
      });
    } catch (err) {
      if (err instanceof AdminApiError) {
        if (err.status === 503) {
          setState({
            status: 'unconfigured',
            actor: null,
            accessToken: token,
            errorMessage: err.message,
            signedInEmail: email,
          });
          return;
        }
        if (err.status === 403) {
          setState({
            status: 'unauthorized',
            actor: null,
            accessToken: null,
            errorMessage: err.message,
            signedInEmail: email,
          });
          return;
        }
      }
      setState({
        status: 'unauthenticated',
        actor: null,
        accessToken: null,
        errorMessage: err instanceof Error ? err.message : '登录会话校验失败，请重新登录',
        signedInEmail: null,
      });
    }
  }, []);

  useEffect(() => {
    if (!client) return undefined;
    let active = true;

    void (async () => {
      const { data } = await client.auth.getSession();
      if (!active) return;
      await verifyToken(
        data.session?.access_token ?? null,
        data.session?.user?.email ?? null
      );
    })();

    const { data: sub } = client.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      void verifyToken(
        session?.access_token ?? null,
        session?.user?.email ?? null
      );
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [client, verifyToken]);

  const signIn = useCallback(
    async (usernameInput: string, password: string): Promise<string | null> => {
      if (!client) {
        return '前端未配置 Supabase 连接信息';
      }
      const formatError = validateUsername(usernameInput);
      if (formatError) return formatError;
      if (!password) return '请输入密码';

      setSubmitting(true);
      try {
        const email = usernameToAuthEmail(usernameInput);
        const { data, error } = await client.auth.signInWithPassword({
          email,
          password,
        });
        if (error || !data.session) {
          const msg = error?.message || '用户名或密码错误';
          if (msg.toLowerCase().includes('invalid login credentials')) {
            return '用户名或密码不正确';
          }
          if (msg.toLowerCase().includes('banned')) {
            return '该账号已被禁用';
          }
          return msg;
        }

        await verifyToken(data.session.access_token, data.session.user?.email ?? email);
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : '登录失败，请稍后重试';
      } finally {
        setSubmitting(false);
      }
    },
    [client, verifyToken]
  );

  const signOut = useCallback(async () => {
    if (client) {
      await client.auth.signOut().catch(() => {});
    }
    setState({
      status: 'unauthenticated',
      actor: null,
      accessToken: null,
      errorMessage: null,
      signedInEmail: null,
    });
  }, [client]);

  const refreshAuth = useCallback(async () => {
    if (!client) return;
    const { data } = await client.auth.getSession();
    await verifyToken(
      data.session?.access_token ?? null,
      data.session?.user?.email ?? null
    );
  }, [client, verifyToken]);

  return {
    ...state,
    submitting,
    signIn,
    signOut,
    refreshAuth,
  };
}
