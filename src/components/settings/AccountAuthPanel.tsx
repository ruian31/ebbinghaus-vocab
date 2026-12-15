import { useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Clock, LogIn, LogOut, RefreshCw, ShieldCheck, UserPlus } from 'lucide-react';
import type { SupabaseAuthState } from '../../hooks/useSupabaseAuth';
import type { SyncStatus } from '../../hooks/useSync';
import { SecretInput } from '../ui/Controls';

interface AccountAuthPanelProps {
  auth: SupabaseAuthState;
  hasServerConfig: boolean;
  syncStatus: SyncStatus;
  lastSyncedAt: number | null;
  onTriggerSync: () => Promise<boolean>;
}

function formatSyncTime(ts: number): string {
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return '刚刚同步';
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const today = new Date();
  if (
    d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate()
  ) {
    return `今日 ${hh}:${mm}`;
  }
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

export function AccountAuthPanel({
  auth,
  hasServerConfig,
  syncStatus,
  lastSyncedAt,
  onTriggerSync,
}: AccountAuthPanelProps) {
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
      <div className="flex flex-1 items-center justify-center text-[13px] text-[var(--text-muted)]">
        正在检查登录状态...
      </div>
    );
  }

  // 已登录：上半区账号操作条 + 下半区同步概览信息条（与口令/登录表单保持等高，切换零跳动）
  if (auth.user) {
    const initial = (auth.displayName || 'U').slice(0, 1).toUpperCase();
    const syncStateText =
      syncStatus === 'syncing'
        ? '正在与云端同步...'
        : syncStatus === 'error'
        ? '同步遇到异常，可点右上角重试'
        : lastSyncedAt
        ? `上次同步：${formatSyncTime(lastSyncedAt)}`
        : '已就绪，等待首次同步';

    return (
      <div className="flex flex-1 flex-col justify-between gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[16px] font-semibold text-white shadow-xs">
              <span className="text-trim">{initial}</span>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
                  {auth.displayName}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  <span className="text-trim">自动同步</span>
                </span>
              </div>
              <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                手机和电脑登录同一用户名即可实时互通学习进度
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              disabled={syncStatus === 'syncing'}
              onClick={() => void onTriggerSync()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-[13px] font-medium text-white hover:opacity-92 disabled:opacity-55 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 shrink-0 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
              />
              <span className="text-trim">{syncStatus === 'syncing' ? '同步中...' : '立即同步'}</span>
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              disabled={auth.submitting}
              onClick={() => void auth.signOut()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">退出</span>
            </motion.button>
          </div>
        </div>

        {/* Clean Sync Status Strip — balanced height & clear feedback */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 px-4 py-3 text-[12.5px]">
          <div className="flex items-center gap-2 text-[var(--text-secondary)]">
            <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span className="truncate py-[2px] text-trim">{syncStateText}</span>
          </div>
          <div className="flex items-center gap-2 text-[var(--text-secondary)]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
            <span className="truncate py-[2px] text-trim">
              停顿 4 秒或切后台自动上传 · 仅本人可见
            </span>
          </div>
        </div>

        {auth.notice ? (
          <div className="flex items-center gap-1.5 text-[12px] text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span className="text-trim">{auth.notice}</span>
          </div>
        ) : (
          <p className="text-[12px] text-[var(--text-muted)]">
            本地优先存储，断网也能正常背词，恢复联网后自动补传
          </p>
        )}
      </div>
    );
  }

  // 未登录：极简无套娃表单，单一明确主按钮 + 轻文字切换注册
  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-1 flex-col justify-between gap-4">
      <div>
        <h3 className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
          {mode === 'login' ? '登录以开启多端自动同步' : '注册新用户名'}
        </h3>
        <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
          {mode === 'login'
            ? '不登录也能离线背全部词库；登录后手机和电脑自动互通，本地已背进度会自动合并'
            : '无需邮箱验证，起一个好记的用户名和 6 位以上密码即可在多设备间同步'}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
            用户名
          </span>
          <input
            type="text"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="例如 ryan（2~32位字母/数字）"
            className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-[13.5px] outline-none transition-colors focus:border-[var(--accent)] focus:bg-[var(--bg-surface)]"
          />
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
            密码
          </span>
          <SecretInput
            value={password}
            onChange={setPassword}
            placeholder="至少 6 位密码"
            className="rounded-xl bg-[var(--bg-canvas)]/70 py-2.5 focus:bg-[var(--bg-surface)]"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            setMode((m) => (m === 'login' ? 'register' : 'login'));
            auth.clearMessages();
          }}
          className="text-[13px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
        >
          {mode === 'login' ? '还没有用户名？注册一个' : '已有用户名？返回登录'}
        </button>

        <motion.button
          type="submit"
          whileTap={{ scale: 0.97 }}
          disabled={auth.submitting || !hasServerConfig}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-[13.5px] font-medium text-white shadow-xs hover:opacity-92 disabled:opacity-50 cursor-pointer"
        >
          {mode === 'login' ? (
            <LogIn className="h-4 w-4 shrink-0" />
          ) : (
            <UserPlus className="h-4 w-4 shrink-0" />
          )}
          <span className="text-trim">
            {auth.submitting
              ? mode === 'login'
                ? '登录中...'
                : '注册中...'
              : mode === 'login'
              ? '登录并同步'
              : '注册并登录'}
          </span>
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
