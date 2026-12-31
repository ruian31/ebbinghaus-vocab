import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  User,
} from 'lucide-react';
import { authEmailToDisplayName } from '../../lib/storage/supabaseClient';

interface AdminLoginViewProps {
  status: 'unauthenticated' | 'unauthorized' | 'unconfigured';
  errorMessage: string | null;
  signedInEmail: string | null;
  submitting: boolean;
  onSignIn: (username: string, password: string) => Promise<string | null>;
  onSignOut: () => Promise<void>;
  onRetry: () => Promise<void>;
}

export function AdminLoginView({
  status,
  errorMessage,
  signedInEmail,
  submitting,
  onSignIn,
  onSignOut,
  onRetry,
}: AdminLoginViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const err = await onSignIn(username, password);
    if (err) {
      setFormError(err);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
      <div className="w-full max-w-md rounded-2xl border border-slate-200/80 bg-white p-7 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            {status === 'unauthorized' ? (
              <ShieldOff className="h-5 w-5" />
            ) : status === 'unconfigured' ? (
              <AlertTriangle className="h-5 w-5" />
            ) : (
              <ShieldCheck className="h-5 w-5" />
            )}
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              艾宾浩斯 · 后台管理
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              用户数据看板与账号运维控制台
            </p>
          </div>
        </div>

        {status === 'unconfigured' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              <p className="font-medium">后台服务端尚未完成配置</p>
              <p className="mt-1.5 text-xs leading-relaxed opacity-90">
                {errorMessage ||
                  '请先配置 Cloudflare Worker Secrets（SUPABASE_URL、SUPABASE_SERVICE_ROLE_KEY、ADMIN_USERNAMES / ADMIN_USER_IDS）并在 Supabase 运行迁移脚本。'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
              <p className="font-medium text-slate-800 dark:text-slate-200">配置检查项：</p>
              <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                <li>
                  在 Supabase SQL Editor 运行 <code>supabase/admin_dashboard.sql</code>
                </li>
                <li>
                  配置服务端环境变量 <code>SUPABASE_SERVICE_ROLE_KEY</code>（切勿加{' '}
                  <code>VITE_</code> 前缀）
                </li>
                <li>
                  配置管理员白名单 <code>ADMIN_USERNAMES</code> 或 <code>ADMIN_USER_IDS</code>
                </li>
              </ol>
            </div>
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => void onRetry()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-500"
              >
                <RefreshCw className="h-4 w-4" />
                重新检查
              </button>
              {signedInEmail && (
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <LogOut className="h-4 w-4" />
                  退出
                </button>
              )}
            </div>
          </div>
        )}

        {status === 'unauthorized' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
              <p className="font-medium">无管理员访问权限</p>
              <p className="mt-1.5 text-xs leading-relaxed opacity-90">
                当前登录账号{' '}
                <span className="font-semibold">
                  {authEmailToDisplayName(signedInEmail) || signedInEmail || '未知'}
                </span>{' '}
                不在后台管理员白名单内，也未配置 <code>app_metadata.role = &apos;admin&apos;</code>。
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
              >
                <LogOut className="h-4 w-4" />
                切换其他账号登录
              </button>
            </div>
          </div>
        )}

        {status === 'unauthenticated' && (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {(formError || errorMessage) && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                {formError || errorMessage}
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="admin-username"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                管理员用户名（或邮箱）
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="admin-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="请输入管理员用户名"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-3 pl-9 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  disabled={submitting}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-password"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                密码
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="admin-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="请输入密码"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-3 pl-9 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  disabled={submitting}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow-xs transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Lock className="h-4 w-4" />
              {submitting ? '正在验证身份...' : '登录后台'}
            </button>

            <p className="text-center text-[11px] leading-relaxed text-slate-400 dark:text-slate-500">
              仅限白名单管理员账号登录，所有敏感运维操作均记录审计日志
            </p>
          </form>
        )}

        <div className="mt-6 border-t border-slate-100 pt-4 dark:border-slate-800">
          <a
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回背单词主站
          </a>
        </div>
      </div>
    </div>
  );
}
