import { useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, LogIn, LogOut, User, UserPlus } from 'lucide-react';
import type { SupabaseAuthState } from '../../hooks/useSupabaseAuth';
import { SPRING_SNAPPY } from '../../lib/motion';
import { SecretInput } from '../ui/Controls';

interface AccountAuthPanelProps {
  auth: SupabaseAuthState;
  hasServerConfig: boolean;
}

export function AccountAuthPanel({ auth, hasServerConfig }: AccountAuthPanelProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const ok =
      mode === 'login'
        ? await auth.signIn(username, password)
        : await auth.signUp(username, password);
    if (ok) {
      setPassword('');
    }
  };

  if (auth.loading) {
    return (
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-5 text-center text-[13px] text-[var(--text-muted)]">
        正在检查登录状态...
      </div>
    );
  }

  if (auth.user) {
    const initial = (auth.displayName || 'U').slice(0, 1).toUpperCase();
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] px-4 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[14px] font-semibold text-white">
              {initial}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                  {auth.displayName}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3 w-3" />
                  已登录
                </span>
              </div>
              <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                手机和电脑登录同一用户名即可自动双向同步，数据仅本人可见
              </p>
            </div>
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            disabled={auth.submitting}
            onClick={() => void auth.signOut()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            退出登录
          </motion.button>
        </div>

        {auth.notice && (
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2 text-[12.5px] text-emerald-700 dark:text-emerald-300">
            {auth.notice}
          </div>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
      {/* Login / Register Toggle */}
      <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 select-none">
        {(
          [
            { id: 'login', label: '登录' },
            { id: 'register', label: '注册新用户名' },
          ] as const
        ).map((tab) => {
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMode(tab.id);
                auth.clearMessages();
              }}
              className={`relative rounded-md px-3 py-1 text-[12.5px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="auth-form-mode-pill"
                  transition={SPRING_SNAPPY}
                  className="absolute inset-0 rounded-md bg-[var(--accent-soft)]"
                />
              )}
              <span className="relative z-10 text-trim">{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1 flex items-center gap-1 text-[12px] text-[var(--text-secondary)]">
            <User className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            用户名
          </span>
          <input
            type="text"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="例如 ryan（2~32位字母/数字）"
            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[13.5px] outline-none focus:border-[var(--accent)]"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-[12px] text-[var(--text-secondary)]">密码</span>
          <SecretInput
            value={password}
            onChange={setPassword}
            placeholder="至少 6 位密码"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <p className="text-[11.5px] text-[var(--text-muted)]">
          {mode === 'login'
            ? '登录后本地已背单词会自动合并到云端，不会覆盖'
            : '仅需用户名和密码，注册后手机电脑登录同一用户名即可同步'}
        </p>

        <motion.button
          type="submit"
          whileTap={{ scale: 0.96 }}
          disabled={auth.submitting || !hasServerConfig}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:opacity-92 disabled:opacity-50 cursor-pointer"
        >
          {mode === 'login' ? (
            <LogIn className="h-3.5 w-3.5" />
          ) : (
            <UserPlus className="h-3.5 w-3.5" />
          )}
          {auth.submitting
            ? mode === 'login'
              ? '登录中...'
              : '注册中...'
            : mode === 'login'
            ? '登录并同步'
            : '注册并登录'}
        </motion.button>
      </div>

      {auth.error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] text-rose-600 dark:text-rose-400">
          {auth.error}
        </div>
      )}

      {auth.notice && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-[12.5px] text-amber-700 dark:text-amber-300">
          {auth.notice}
        </div>
      )}
    </form>
  );
}
