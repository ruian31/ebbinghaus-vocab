import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Cloud,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Sparkles,
  X,
} from 'lucide-react';
import { GlassCard } from '@/components/liquid-glass';
import type { SupabaseAuthMode, UserSettings } from '../../types/vocab';
import { DEFAULT_SETTINGS, HAS_ENV_SUPABASE } from '../../lib/learning/ebbinghaus';
import {
  getSupabaseDashboardLinks,
  GITHUB_GIST_TOKEN_URL,
  isCustomSupabaseConfig,
} from '../../lib/storage/supabaseClient';
import {
  generateSyncPassphrase,
  MIN_SYNC_KEY_LENGTH,
  SUPABASE_SETUP_SQL,
} from '../../lib/storage/sync';
import { refreshNestedGlass, SPRING_SNAPPY } from '../../lib/ui/motion';
import { useAnchoredModal } from '../../hooks/ui/useAnchoredModal';
import { useBackInterceptor } from '../../hooks/ui/useBackInterceptor';
import { useGlassReady } from '../../hooks/ui/useGlassReady';
import { useIsMobile } from '../../hooks/ui/useIsMobile';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { ModalBackdrop } from '../ui/ModalBackdrop';

export type SyncServiceSource = 'official' | 'selfSupabase' | 'gist';

const TAB_PANEL_VARIANTS = {
  enter: (dir: number) => ({ x: dir * 26, opacity: 0 }),
  center: { x: 0, opacity: 1 },
  exit: (dir: number) => ({ x: dir * -26, opacity: 0 }),
};

function ModalSecretInput({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative flex items-center">
      <input
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`${className} pr-9 font-mono`}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? '隐藏内容' : '显示内容'}
        className="absolute right-2 flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
      >
        {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}

interface SyncServiceModalProps {
  settings: UserSettings;
  onClose: () => void;
  onSave: (partial: Partial<UserSettings>) => Promise<UserSettings>;
  onNotice: (message: string) => void;
}

export function SyncServiceModal({
  settings,
  onClose,
  onSave,
  onNotice,
}: SyncServiceModalProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const useWebGLModal = glass && !isMobile;
  const mobileGlass = glass && isMobile;

  const isCurrentlyCustomSupabase = isCustomSupabaseConfig(
    settings.supabaseUrl,
    settings.supabaseAnonKey,
    DEFAULT_SETTINGS.supabaseUrl,
    DEFAULT_SETTINGS.supabaseAnonKey,
    HAS_ENV_SUPABASE
  );

  const initialSource: SyncServiceSource =
    settings.syncProvider === 'gist'
      ? 'gist'
      : isCurrentlyCustomSupabase || !HAS_ENV_SUPABASE
      ? 'selfSupabase'
      : 'official';

  const [source, setSource] = useState<SyncServiceSource>(initialSource);
  const [slideDir, setSlideDir] = useState(1);
  // 切到自建 Supabase 时不把官方默认 URL/Key 填进输入框，避免混淆
  const [selfUrl, setSelfUrl] = useState(
    isCurrentlyCustomSupabase ? settings.supabaseUrl : ''
  );
  const [selfKey, setSelfKey] = useState(
    isCurrentlyCustomSupabase ? settings.supabaseAnonKey : ''
  );
  const [selfAuthMode, setSelfAuthMode] = useState<SupabaseAuthMode>(
    isCurrentlyCustomSupabase ? settings.supabaseAuthMode || 'passphrase' : 'passphrase'
  );
  const [selfPassphrase, setSelfPassphrase] = useState(settings.supabaseProfileId);
  const [gistToken, setGistToken] = useState(settings.gistToken);
  const [gistId, setGistId] = useState(settings.gistId);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const glassReady = useGlassReady(dialogRef, 180, undefined, useWebGLModal);
  useAnchoredModal({
    dialogRef,
    ready: useWebGLModal ? glassReady : true,
    fallbackY: useWebGLModal ? 0 : 16,
    onEntered: () => {
      if (useWebGLModal) refreshNestedGlass(dialogRef.current);
    },
  });

  useBackInterceptor(true, onClose);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const dashboardLinks = getSupabaseDashboardLinks(selfUrl);
  const cleanGistId = gistId.trim();

  const copyText = async (key: string, text: string, noticeText?: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (noticeText) onNotice(noticeText);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      onNotice('复制失败，请手动复制');
    }
  };

  const handleGeneratePassphrase = () => {
    setSelfPassphrase(generateSyncPassphrase());
    setError(null);
  };

  const handleSubmit = async () => {
    setError(null);

    if (source === 'official') {
      if (!HAS_ENV_SUPABASE) {
        setError('当前构建未配置默认云端服务器');
        return;
      }
      setSaving(true);
      try {
        await onSave({
          syncProvider: 'supabase',
          supabaseUrl: DEFAULT_SETTINGS.supabaseUrl,
          supabaseAnonKey: DEFAULT_SETTINGS.supabaseAnonKey,
          supabaseAuthMode: 'account',
        });
        onNotice('已切换为官方云端');
        onClose();
      } finally {
        setSaving(false);
      }
      return;
    }

    if (source === 'gist') {
      const nextToken = gistToken.trim();
      if (!nextToken) {
        setError('请先填写 GitHub Token');
        return;
      }
      setSaving(true);
      try {
        await onSave({
          syncProvider: 'gist',
          gistToken: nextToken,
          gistId: gistId.trim(),
        });
        onNotice('已切换为 GitHub Gist 同步');
        onClose();
      } finally {
        setSaving(false);
      }
      return;
    }

    // selfSupabase
    const nextUrl = selfUrl.trim();
    const nextKey = selfKey.trim();
    if (!nextUrl || !nextKey) {
      setError('请填写 Project URL 和 Publishable / Anon Key');
      return;
    }

    if (selfAuthMode === 'passphrase') {
      const nextPass = selfPassphrase.trim();
      if (nextPass.length < MIN_SYNC_KEY_LENGTH) {
        setError(`同步口令至少需要 ${MIN_SYNC_KEY_LENGTH} 位，可点「随机生成」`);
        return;
      }
      setSaving(true);
      try {
        await onSave({
          syncProvider: 'supabase',
          supabaseUrl: nextUrl,
          supabaseAnonKey: nextKey,
          supabaseAuthMode: 'passphrase',
          supabaseProfileId: nextPass,
        });
        onNotice('已保存自建 Supabase 配置');
        onClose();
      } finally {
        setSaving(false);
      }
      return;
    }

    setSaving(true);
    try {
      await onSave({
        syncProvider: 'supabase',
        supabaseUrl: nextUrl,
        supabaseAnonKey: nextKey,
        supabaseAuthMode: 'account',
      });
      onNotice('已保存自建 Supabase，请在主卡片登录');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const tabs: Array<{ id: SyncServiceSource; label: string }> = HAS_ENV_SUPABASE
    ? [
        { id: 'official', label: '官方云端' },
        { id: 'selfSupabase', label: '自建 Supabase' },
        { id: 'gist', label: 'GitHub Gist' },
      ]
    : [
        { id: 'selfSupabase', label: '自建 Supabase' },
        { id: 'gist', label: 'GitHub Gist' },
      ];

  const activeTabIndex = Math.max(
    0,
    tabs.findIndex((t) => t.id === source)
  );

  const handleSelectSource = (next: SyncServiceSource) => {
    if (next === source) return;
    const nextIdx = tabs.findIndex((t) => t.id === next);
    setSlideDir(nextIdx >= activeTabIndex ? 1 : -1);
    setSource(next);
    setError(null);
  };

  const inputClass = useWebGLModal
    ? 'w-full rounded-xl border border-black/10 dark:border-white/14 bg-white/60 dark:bg-black/25 px-3 py-2 text-[13px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)] transition-colors'
    : 'w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)]/70 px-3 py-2 text-[13px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)] focus:bg-[var(--bg-surface)] transition-colors';

  const chipBtnClass =
    'inline-flex h-6 items-center justify-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer';

  const modalInner = (
    <div data-glass-skip="" className="flex flex-col">
      {/* Fixed Header */}
      <div className="flex items-center justify-between gap-3 pb-3.5">
        <h3 className="text-[15.5px] font-semibold text-[var(--text-primary)]">
          同步服务配置
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭"
          className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Fixed 3-Tab Source Selector with Smooth Sliding Pill */}
      <div
        role="tablist"
        aria-label="同步服务源"
        className={`relative grid rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 p-1 select-none ${
          tabs.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
        }`}
      >
        <div className="pointer-events-none absolute inset-1">
          <motion.span
            aria-hidden="true"
            initial={false}
            animate={{ x: `${activeTabIndex * 100}%` }}
            transition={SPRING_SNAPPY}
            style={{ width: `${100 / tabs.length}%` }}
            className="block h-full rounded-lg bg-[var(--accent)] shadow-xs will-change-transform"
          />
        </div>
        {tabs.map((tab) => {
          const active = source === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleSelectSource(tab.id)}
              className={`relative z-10 rounded-lg px-2 py-2 text-[12px] font-medium transition-colors duration-150 cursor-pointer ${
                active
                  ? 'text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Fixed-Height Body Area with Directional Slide Transition */}
      <div className="relative mt-3.5 h-[328px] max-h-[58dvh] overflow-hidden">
        <AnimatePresence initial={false} custom={slideDir}>
          <motion.div
            key={source}
            custom={slideDir}
            variants={TAB_PANEL_VARIANTS}
            initial="enter"
            animate="center"
            exit="exit"
            transition={SPRING_SNAPPY}
            className="absolute inset-0 overflow-y-auto overflow-x-hidden no-scrollbar space-y-3 will-change-transform"
          >
        {source === 'official' && (
          <div className="flex h-full flex-col items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/45 px-5 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
              <Cloud className="h-5 w-5" />
            </div>
            <div className="mt-3 text-[13.5px] font-semibold text-[var(--text-primary)]">
              官方默认云端
            </div>
            <p className="mt-1.5 max-w-[260px] text-[12px] leading-relaxed text-[var(--text-muted)]">
              无需填写任何服务器地址或密钥，保存后在主卡片登录或设置口令即可多端同步。
            </p>
          </div>
        )}

        {source === 'selfSupabase' && (
          <>
            {/* Compact 1-line Quick Links + Copy */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 px-3 py-2 text-[11.5px]">
              <span className="text-[var(--text-muted)]">快捷入口</span>
              <div className="flex flex-wrap items-center gap-1.5">
                <a
                  href={dashboardLinks.apiSettingsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 font-medium text-[var(--accent)] hover:underline"
                >
                  <span>API 设置</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <span className="text-[var(--border-strong)]">|</span>
                <a
                  href={dashboardLinks.sqlEditorUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 font-medium text-[var(--accent)] hover:underline"
                >
                  <span>SQL 面板</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <span className="text-[var(--border-strong)]">|</span>
                <button
                  type="button"
                  onClick={() =>
                    void copyText('sql', SUPABASE_SETUP_SQL, '已复制建表 SQL')
                  }
                  className="inline-flex items-center gap-0.5 font-medium text-[var(--accent)] hover:underline cursor-pointer"
                >
                  {copiedKey === 'sql' ? (
                    <Check className="h-3 w-3 text-emerald-500" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copiedKey === 'sql' ? '已复制' : '复制 SQL'}</span>
                </button>
              </div>
            </div>

            <label className="block space-y-1">
              <span className="flex items-center justify-between gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
                <span>Project URL</span>
                {selfUrl.trim() && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      void copyText('self-url', selfUrl.trim());
                    }}
                    className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    {copiedKey === 'self-url' ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedKey === 'self-url' ? '已复制' : '复制'}</span>
                  </button>
                )}
              </span>
              <input
                value={selfUrl}
                onChange={(e) => {
                  setSelfUrl(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="https://xxxx.supabase.co"
                className={`${inputClass} font-mono`}
              />
            </label>

            <label className="block space-y-1">
              <span className="block text-[12px] font-medium text-[var(--text-secondary)]">
                Publishable / Anon Key
              </span>
              <ModalSecretInput
                value={selfKey}
                onChange={(val) => {
                  setSelfKey(val);
                  if (error) setError(null);
                }}
                placeholder="sb_publishable_... 或 eyJ..."
                className={inputClass}
              />
            </label>

            {selfAuthMode === 'passphrase' ? (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[12px] font-medium text-[var(--text-secondary)]">
                    同步口令（免登录）
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleGeneratePassphrase}
                      className={chipBtnClass}
                    >
                      <Sparkles className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                      <span>随机生成</span>
                    </button>
                    <button
                      type="button"
                      disabled={!selfPassphrase.trim()}
                      onClick={() =>
                        void copyText('pass', selfPassphrase.trim(), '已复制同步口令')
                      }
                      className={`${chipBtnClass} disabled:opacity-40`}
                    >
                      {copiedKey === 'pass' ? (
                        <Check className="h-3 w-3 shrink-0 text-emerald-500" />
                      ) : (
                        <Copy className="h-3 w-3 shrink-0" />
                      )}
                      <span>{copiedKey === 'pass' ? '已复制' : '复制'}</span>
                    </button>
                  </div>
                </div>
                <ModalSecretInput
                  value={selfPassphrase}
                  onChange={(val) => {
                    setSelfPassphrase(val);
                    if (error) setError(null);
                  }}
                  placeholder={`至少 ${MIN_SYNC_KEY_LENGTH} 位，多端填同一个`}
                  className={inputClass}
                />
              </div>
            ) : (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 px-3 py-2.5 text-[12px] leading-relaxed text-[var(--text-muted)]">
                保存后在主卡片登录你的自建库即可（若提示验证邮箱，请在 Supabase 后台关闭{' '}
                <span className="font-mono text-[11px]">Confirm email</span>）。
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setSelfAuthMode((m) => (m === 'passphrase' ? 'account' : 'passphrase'));
                  setError(null);
                }}
                className="text-[11.5px] text-[var(--text-muted)] hover:text-[var(--accent)] transition-colors cursor-pointer"
              >
                {selfAuthMode === 'passphrase'
                  ? '不使用口令，改用账号登录 →'
                  : '← 改用口令同步（免登录）'}
              </button>
            </div>
          </>
        )}

        {source === 'gist' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 px-3 py-2 text-[11.5px]">
              <span className="text-[var(--text-muted)]">获取 Token（已勾选 gist）</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    void copyText('gist-url', GITHUB_GIST_TOKEN_URL, '已复制 Token 创建链接')
                  }
                  className={chipBtnClass}
                >
                  {copiedKey === 'gist-url' ? (
                    <Check className="h-3 w-3 shrink-0 text-emerald-500" />
                  ) : (
                    <Copy className="h-3 w-3 shrink-0" />
                  )}
                  <span>{copiedKey === 'gist-url' ? '已复制' : '复制链接'}</span>
                </button>
                <a
                  href={GITHUB_GIST_TOKEN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-6 items-center gap-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--accent)] hover:border-[var(--accent)] transition-colors"
                >
                  <span>去生成</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            <label className="block space-y-1">
              <span className="block text-[12px] font-medium text-[var(--text-secondary)]">
                GitHub Token
              </span>
              <ModalSecretInput
                value={gistToken}
                onChange={(val) => {
                  setGistToken(val);
                  if (error) setError(null);
                }}
                placeholder="ghp_xxxxxxxxxxxx"
                className={inputClass}
              />
            </label>

            <label className="block space-y-1">
              <span className="flex items-center justify-between gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
                <span>Gist ID（可选，首次留空自动创建）</span>
                {cleanGistId && (
                  <a
                    href={`https://gist.github.com/${encodeURIComponent(cleanGistId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--accent)] hover:underline"
                  >
                    <span>查看备份</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </span>
              <input
                value={gistId}
                onChange={(e) => setGistId(e.target.value)}
                placeholder="留空自动生成"
                className={`${inputClass} font-mono`}
              />
            </label>
          </>
        )}
            {error && (
              <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-600 dark:text-rose-400">
                {error}
              </p>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Fixed Footer (Apple-style balanced full-width capsule actions) */}
      <div className="mt-3.5 grid grid-cols-2 gap-2.5 border-t border-[var(--border-subtle)] pt-3.5">
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={onClose}
          className="inline-flex h-10 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.09] px-4 text-[13.5px] font-medium text-[var(--text-primary)] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] transition-colors cursor-pointer"
        >
          <span className="text-trim">取消</span>
        </motion.button>
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          disabled={saving}
          onClick={() => void handleSubmit()}
          className="inline-flex h-10 items-center justify-center rounded-full bg-[var(--accent)] px-4 text-[13.5px] font-medium text-white shadow-xs hover:opacity-92 disabled:opacity-45 transition-opacity cursor-pointer"
        >
          <span className="text-trim">{saving ? '保存中...' : '保存并应用'}</span>
        </motion.button>
      </div>
    </div>
  );

  if (!useWebGLModal) {
    return (
      <div
        data-glass-skip=""
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
      >
        <ModalBackdrop onClick={onClose} />
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="同步服务配置"
          onClick={(e) => e.stopPropagation()}
          className={`relative z-10 w-full max-w-md p-5 will-change-transform ${
            mobileGlass
              ? 'rounded-[24px] border border-black/10 bg-[#fbfcfe] shadow-[0_18px_48px_rgba(15,23,42,0.22)] dark:border-white/14 dark:bg-[#151a24] dark:shadow-[0_18px_52px_rgba(0,0,0,0.58)]'
              : 'rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl'
          }`}
        >
          {modalInner}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <ModalBackdrop onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="同步服务配置"
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-md will-change-transform"
      >
        <GlassCard tint={0.78} blur={12} className="w-full rounded-[28px] p-5">
          {modalInner}
        </GlassCard>
      </div>
    </div>
  );
}
