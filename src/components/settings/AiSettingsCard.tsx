import { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { motion } from 'motion/react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Unlock,
  Wifi,
} from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { toast } from '@/components/liquid-glass/glass-toast';
import type {
  AiCorsMode,
  AiMnemonicConfig,
  AiMnemonicStyle,
  AiProtocol,
  AiProviderId,
  UserSettings,
} from '../../types/vocab';
import type { SyncStatus } from '../../hooks/useSync';
import type { SupabaseAuthState } from '../../hooks/useSupabaseAuth';
import {
  AI_MNEMONIC_STYLES,
  AI_PROVIDER_PRESETS,
  fetchAvailableModels,
  getAiProviderPreset,
  isAiConfigReady,
  loadCachedModels,
  MAX_SELECTED_STYLES,
  normalizeAiConfig,
  testAiConnection,
} from '../../lib/aiMnemonic';
import {
  decryptAiConfig,
  deriveAccountVaultSecret,
  maskApiKey,
} from '../../lib/aiCrypto';
import { notifyLocalDataChanged } from '../../lib/db';
import { MIN_SYNC_KEY_LENGTH } from '../../lib/sync';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import { CollapsibleSection, SecretInput, Switch } from '../ui/Controls';

interface AiSettingsCardProps {
  settings: UserSettings;
  auth: SupabaseAuthState;
  syncStatus: SyncStatus;
  onUpdate: (partial: Partial<UserSettings>) => Promise<UserSettings>;
  onTriggerSync: () => Promise<boolean>;
  onOpenSyncSection: () => void;
  onNotice: (msg: string) => void;
}

const CARD_INPUT_OPTICS = {
  shadow: 0.45,
  shadowSoftness: 1,
  shadowOffset: 0.7,
} as const;

const PROTOCOL_OPTIONS: Array<{ id: AiProtocol; label: string }> = [
  { id: 'openai', label: 'OpenAI 兼容' },
  { id: 'gemini', label: 'Gemini 原生' },
  { id: 'claude', label: 'Claude 原生' },
];

const CORS_OPTIONS: Array<{ id: AiCorsMode; label: string; desc: string }> = [
  { id: 'auto', label: '自动', desc: '直连优先，遇跨域自动走本站代理' },
  { id: 'proxy', label: '本站代理', desc: '始终通过本站代理转发' },
  { id: 'direct', label: '仅直连', desc: '仅由浏览器直接请求目标接口' },
];

const VIA_LABELS: Record<'native' | 'direct' | 'proxy', string> = {
  native: '原生直连',
  direct: '浏览器直连',
  proxy: '本站无状态代理',
};

export function AiSettingsCard({
  settings,
  auth,
  syncStatus,
  onUpdate,
  onTriggerSync,
  onOpenSyncSection,
  onNotice,
}: AiSettingsCardProps) {
  const glass = useLiquidGlassEnabled();
  const isNative = Capacitor.isNativePlatform();
  const aiConfig = settings.aiConfig;
  const activePreset = getAiProviderPreset(aiConfig.provider);
  const configReady = isAiConfigReady(aiConfig);

  const [showAdvanced, setShowAdvanced] = useState(aiConfig.provider === 'custom');
  const [testing, setTesting] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [editingKey, setEditingKey] = useState(() => !aiConfig.apiKey.trim());
  const [keyDraft, setKeyDraft] = useState('');
  const [loadingModels, setLoadingModels] = useState(false);
  const [remoteModels, setRemoteModels] = useState<string[]>(() =>
    loadCachedModels(aiConfig.baseUrl, aiConfig.protocol)
  );
  const [modelFilter, setModelFilter] = useState('');
  const [modelsError, setModelsError] = useState<string | null>(null);
  const lastAutoFetchedKeyRef = useRef<string>('');
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // 待解锁云端加密配置 / 老会话激活密码验证
  const [unlockPassphrase, setUnlockPassphrase] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [activatePassword, setActivatePassword] = useState('');
  const [activating, setActivating] = useState(false);
  const [activateError, setActivateError] = useState<string | null>(null);

  const cloudEnabled = settings.syncProvider !== 'none';
  const authMode = settings.supabaseAuthMode || 'account';
  const usingPassphraseSync =
    settings.syncProvider === 'supabase' &&
    authMode === 'passphrase' &&
    settings.supabaseProfileId.trim().length >= MIN_SYNC_KEY_LENGTH;
  const usingAccountSync = settings.syncProvider === 'supabase' && authMode === 'account';
  const usingGistSync = settings.syncProvider === 'gist' && Boolean(settings.gistToken.trim());
  const accountLoggedIn = usingAccountSync && Boolean(auth.user?.id);
  const needsAccountPasswordActivation = accountLoggedIn && !auth.hasVaultKey;
  const hasSyncSecret =
    usingPassphraseSync ||
    usingGistSync ||
    (accountLoggedIn && auth.hasVaultKey);

  const patchAiConfig = async (
    partial: Partial<AiMnemonicConfig>,
    options?: { markSyncDirty?: boolean }
  ) => {
    const next: AiMnemonicConfig = {
      ...aiConfig,
      ...partial,
      updatedAt: Date.now(),
    };
    await onUpdate({ aiConfig: next });
    setTestResult(null);
    if (options?.markSyncDirty !== false && settings.aiSyncEnabled && cloudEnabled && hasSyncSecret) {
      notifyLocalDataChanged();
    }
  };

  // 当云端解密导入或外部更新填充了 API Key 时自动锁定隐藏，不再显示明文输入框
  useEffect(() => {
    if (aiConfig.apiKey.trim()) {
      setEditingKey(false);
      setKeyDraft('');
    } else {
      setEditingKey(true);
    }
  }, [aiConfig.apiKey]);

  // 切换平台/地址时立刻读取 24h 内缓存的真实模型列表
  useEffect(() => {
    setRemoteModels(loadCachedModels(aiConfig.baseUrl, aiConfig.protocol));
    setModelFilter('');
    setModelsError(null);
  }, [aiConfig.baseUrl, aiConfig.protocol]);

  // 填好 API Key 且有 Base URL 时，自动静默拉取当前平台真实可用模型（避免写死已下架模型）
  useEffect(() => {
    const key = aiConfig.apiKey.trim();
    const url = aiConfig.baseUrl.trim();
    if (key.length < 8 || !url) return;
    const fetchSig = `${aiConfig.protocol}|${url}|${key}`;
    if (lastAutoFetchedKeyRef.current === fetchSig) return;

    const cached = loadCachedModels(url, aiConfig.protocol);
    if (cached.length > 0 && aiConfig.model.trim()) {
      lastAutoFetchedKeyRef.current = fetchSig;
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      lastAutoFetchedKeyRef.current = fetchSig;
      setLoadingModels(true);
      setModelsError(null);
      void fetchAvailableModels(aiConfig, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          setRemoteModels(res.models);
          if (!aiConfig.model.trim() && res.models[0]) {
            void patchAiConfig({ model: res.models[0] }, { markSyncDirty: false });
          }
        })
        .catch(() => {
          // 静默自动拉取失败不打扰输入，用户可手动点「刷新模型」看详细报错
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setLoadingModels(false);
          }
        });
    }, 650);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [aiConfig.apiKey, aiConfig.baseUrl, aiConfig.protocol]);

  const filteredRemoteModels = useMemo(() => {
    const q = modelFilter.trim().toLowerCase();
    if (!q) return remoteModels;
    return remoteModels.filter((m) => m.toLowerCase().includes(q));
  }, [remoteModels, modelFilter]);

  const handleSelectProvider = (providerId: AiProviderId) => {
    setCopiedUrl(false);
    setModelsError(null);
    setModelFilter('');
    lastAutoFetchedKeyRef.current = '';
    const preset = getAiProviderPreset(providerId);
    if (providerId === 'custom') {
      setShowAdvanced(true);
      void patchAiConfig({ provider: 'custom' });
      return;
    }
    const cached = loadCachedModels(preset.defaultBaseUrl, preset.protocol);
    void patchAiConfig({
      provider: providerId,
      protocol: preset.protocol,
      baseUrl: preset.defaultBaseUrl,
      model: cached[0] ?? '',
    });
  };

  const handleFetchModels = async () => {
    if (loadingModels) return;
    const effectiveKey = editingKey && keyDraft.trim() ? keyDraft.trim() : aiConfig.apiKey.trim();
    const effectiveConfig: AiMnemonicConfig = { ...aiConfig, apiKey: effectiveKey };
    setLoadingModels(true);
    setModelsError(null);
    try {
      const res = await fetchAvailableModels(effectiveConfig);
      setRemoteModels(res.models);
      lastAutoFetchedKeyRef.current = `${effectiveConfig.protocol}|${effectiveConfig.baseUrl.trim()}|${effectiveKey}`;
      const patch: Partial<AiMnemonicConfig> = {};
      if (editingKey && keyDraft.trim()) {
        patch.apiKey = effectiveKey;
        setKeyDraft('');
        setEditingKey(false);
      }
      if (!effectiveConfig.model.trim() && res.models[0]) {
        patch.model = res.models[0];
      }
      if (Object.keys(patch).length > 0) {
        await patchAiConfig(patch);
      }
      if (patch.model) {
        onNotice(`已拉取 ${res.models.length} 个可用模型，并自动选用 ${patch.model}`);
      } else {
        onNotice(`已刷新 ${res.models.length} 个当前可用模型，点击即可切换`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '拉取模型列表失败';
      setModelsError(message);
      if (glass) toast.error(message);
    } finally {
      setLoadingModels(false);
    }
  };

  const handleCopyProviderUrl = async (url: string, providerName: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = url;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        textarea.remove();
      }
      setCopiedUrl(true);
      onNotice(`已复制 ${providerName} 平台链接，可粘贴到浏览器打开`);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      onNotice('复制失败，请长按或手动复制链接');
    }
  };

  const handleToggleStyle = (styleId: AiMnemonicStyle) => {
    const current = aiConfig.styles;
    if (current.includes(styleId)) {
      void patchAiConfig({ styles: current.filter((s) => s !== styleId) });
      return;
    }
    if (current.length >= MAX_SELECTED_STYLES) {
      const msg = `最多同时复选 ${MAX_SELECTED_STYLES} 种风格`;
      if (glass) toast(msg);
      else onNotice(msg);
      return;
    }
    void patchAiConfig({ styles: [...current, styleId] });
  };

  const handleSaveApiKey = async () => {
    const trimmed = keyDraft.trim();
    if (!trimmed) return;
    await patchAiConfig({ apiKey: trimmed });
    setKeyDraft('');
    setEditingKey(false);
    onNotice('API Key 已本地加密保存并隐藏');
  };

  const handleClearApiKey = async () => {
    await patchAiConfig({ apiKey: '' });
    setKeyDraft('');
    setEditingKey(true);
    setRemoteModels([]);
    setModelsError(null);
    onNotice('已清除当前 API Key');
  };

  const handleTestConnection = async () => {
    if (testing) return;
    const effectiveConfig: AiMnemonicConfig =
      editingKey && keyDraft.trim()
        ? { ...aiConfig, apiKey: keyDraft.trim() }
        : aiConfig;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testAiConnection(effectiveConfig);
      if (editingKey && keyDraft.trim()) {
        await patchAiConfig({ apiKey: keyDraft.trim() });
        setKeyDraft('');
        setEditingKey(false);
      }
      const message = `连接成功 · ${res.latencyMs}ms · ${VIA_LABELS[res.via]}`;
      setTestResult({ ok: true, message });
      if (glass) toast.success(message);
    } catch (err) {
      const message = err instanceof Error ? err.message : '连接测试失败';
      setTestResult({ ok: false, message });
      if (glass) toast.error(message);
    } finally {
      setTesting(false);
    }
  };

  const handleToggleAiSync = async (enabled: boolean) => {
    await onUpdate({ aiSyncEnabled: enabled });
    if (enabled && cloudEnabled && configReady && hasSyncSecret) {
      notifyLocalDataChanged();
      onNotice('已开启云端加密同步，将在下次同步时自动上传');
    }
  };

  const handleActivateAccountVault = async () => {
    if (!activatePassword || activating) return;
    setActivating(true);
    setActivateError(null);
    try {
      const ok = await auth.activateVaultWithPassword(activatePassword);
      if (ok) {
        setActivatePassword('');
        onNotice('已启用账号自动加密同步');
        if (configReady) {
          notifyLocalDataChanged({ immediate: true });
        }
      }
    } catch (err) {
      setActivateError(err instanceof Error ? err.message : '账号密码不正确，请重试');
    } finally {
      setActivating(false);
    }
  };

  const handleUnlockPending = async () => {
    const pending = settings.pendingRemoteEncryptedAiConfig;
    if (!pending || unlocking) return;
    setUnlocking(true);
    setUnlockError(null);
    try {
      let secretToUse = unlockPassphrase;
      if (pending.keySource === 'account' && auth.user?.id) {
        await auth.activateVaultWithPassword(unlockPassphrase);
        secretToUse = await deriveAccountVaultSecret(auth.user.id, unlockPassphrase);
      }
      const decrypted = await decryptAiConfig(pending, secretToUse);
      const normalized = normalizeAiConfig(decrypted);
      await onUpdate({
        aiConfig: normalized,
        aiSyncEnabled: true,
        pendingRemoteEncryptedAiConfig: null,
      });
      setUnlockPassphrase('');
      onNotice('已自动解锁并导入云端 AI 配置');
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : '密码不正确');
    } finally {
      setUnlocking(false);
    }
  };

  const cardClass = glass
    ? 'rounded-[22px] border border-black/8 dark:border-white/14 bg-white/[0.92] md:bg-white/62 dark:bg-[#161b26]/[0.94] md:dark:bg-[#141822]/70 md:backdrop-blur-xl p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.75),var(--card-shadow)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),var(--card-shadow)] space-y-5'
    : 'rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--card-shadow)] space-y-5';

  const activeStyleSummary =
    aiConfig.styles.length === 0
      ? '自动 · 1 条'
      : aiConfig.styles.length === 1
      ? '生成 1 条'
      : `复选 ${aiConfig.styles.length} 项 · 生成 ${aiConfig.styles.length} 条`;

  return (
    <div className="space-y-4">
      {/* Pending Remote Encrypted AI Config Unlock Banner */}
      {settings.pendingRemoteEncryptedAiConfig && (
        <section
          className={
            glass
              ? 'rounded-[22px] border border-amber-500/35 bg-amber-500/[0.09] dark:bg-amber-400/[0.11] md:backdrop-blur-xl p-4 sm:p-5 space-y-3'
              : 'rounded-[18px] border border-amber-500/35 bg-amber-500/[0.07] p-4 sm:p-5 space-y-3'
          }
        >
          <div className="flex items-start gap-2.5">
            <Unlock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0 flex-1">
              <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                检测到云端加密 AI 配置
              </h3>
              <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                {settings.pendingRemoteEncryptedAiConfig.keySource === 'account'
                  ? '输入账号登录密码解锁云端 AI 配置'
                  : '输入加密口令解锁云端 AI 配置'}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="flex-1 min-w-0">
              <SecretInput
                value={unlockPassphrase}
                onChange={setUnlockPassphrase}
                placeholder={
                  settings.pendingRemoteEncryptedAiConfig.keySource === 'account'
                    ? '输入当前账号的登录密码'
                    : '输入加密口令'
                }
              />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {glass ? (
                <>
                  <GlassButton
                    size="md"
                    material="tinted"
                    disabled={unlocking || !unlockPassphrase.trim()}
                    onClick={() => void handleUnlockPending()}
                    className="bg-amber-600 text-white"
                  >
                    {unlocking ? '解密中...' : '解锁导入'}
                  </GlassButton>
                  <GlassButton
                    size="md"
                    material="clear"
                    onClick={() => void onUpdate({ pendingRemoteEncryptedAiConfig: null })}
                  >
                    忽略
                  </GlassButton>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={unlocking || !unlockPassphrase.trim()}
                    onClick={() => void handleUnlockPending()}
                    className="inline-flex h-[38px] items-center justify-center rounded-xl bg-amber-600 px-3.5 text-[12.5px] font-medium text-white hover:opacity-92 disabled:opacity-45 cursor-pointer"
                  >
                    <span className="text-trim">{unlocking ? '解密中...' : '解锁导入'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onUpdate({ pendingRemoteEncryptedAiConfig: null })}
                    className="inline-flex h-[38px] items-center justify-center rounded-xl border border-[var(--border-strong)] px-3 text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                  >
                    <span className="text-trim">忽略</span>
                  </button>
                </>
              )}
            </div>
          </div>
          {unlockError && (
            <p className="text-[12px] text-rose-600 dark:text-rose-400">{unlockError}</p>
          )}
        </section>
      )}

      {/* Main AI Provider & Style Card */}
      <section className={cardClass}>
        <div className="flex items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-[15px] font-semibold">
            <Sparkles className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <span className="text-trim">AI 助记生成</span>
          </h3>
          {configReady && (
            <span className="inline-flex h-6 shrink-0 items-center justify-center gap-1 rounded-full bg-emerald-500/12 px-2.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-3 w-3 shrink-0" />
              <span className="text-trim">已就绪</span>
            </span>
          )}
        </div>

        {/* Provider Presets */}
        <div className="space-y-2">
          <div className="text-[13px] font-medium text-[var(--text-primary)]">选择 AI 平台</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {AI_PROVIDER_PRESETS.map((preset) => {
              const selected = aiConfig.provider === preset.id;
              const isCustom = preset.id === 'custom';
              return (
                <motion.button
                  key={preset.id}
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  onClick={() => handleSelectProvider(preset.id)}
                  className={`rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    isCustom ? 'col-span-2 sm:col-span-3' : ''
                  } ${
                    selected
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <div className="text-[12.5px] font-semibold leading-snug truncate">
                    {preset.name}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-muted)] truncate">
                    {preset.shortDesc}
                  </div>
                </motion.button>
              );
            })}
          </div>

          {activePreset.apiKeyUrl && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-3.5">
              <div className="min-w-0 flex-1">
                <div className="text-[11.5px] text-[var(--text-muted)]">
                  {activePreset.name} 官网
                </div>
                <div className="mt-0.5 truncate font-mono text-[11.5px] text-[var(--text-secondary)] select-all">
                  {activePreset.apiKeyUrl}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyProviderUrl(activePreset.apiKeyUrl!, activePreset.name)
                  }
                  className="inline-flex h-7 items-center justify-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                >
                  {copiedUrl ? (
                    <Check className="h-3 w-3 shrink-0 text-emerald-500" />
                  ) : (
                    <Copy className="h-3 w-3 shrink-0" />
                  )}
                  <span className="text-trim">{copiedUrl ? '已复制' : '复制链接'}</span>
                </button>
                <a
                  href={activePreset.apiKeyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-7 items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
                >
                  <ExternalLink className="h-3 w-3 shrink-0" />
                  <span className="text-trim">打开</span>
                </a>
              </div>
            </div>
          )}
        </div>

        {/* API Key (Encrypted at rest, locked & masked once configured) */}
        <div className="space-y-2 border-t border-[var(--border-subtle)] pt-5">
          <label className="block text-[13px] font-medium text-[var(--text-primary)]">
            API Key
          </label>
          {!editingKey && aiConfig.apiKey.trim() ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3.5">
              <div className="flex min-w-0 items-center gap-2">
                <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                <span className="text-[12.5px] font-medium text-emerald-700 dark:text-emerald-300">
                  已加密隐藏
                </span>
                <span className="truncate font-mono text-[12px] text-[var(--text-secondary)]">
                  {maskApiKey(aiConfig.apiKey)}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setKeyDraft('');
                    setEditingKey(true);
                  }}
                  className="inline-flex h-7 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                >
                  <span className="text-trim">更换</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleClearApiKey()}
                  className="inline-flex h-7 items-center justify-center rounded-lg border border-rose-500/25 bg-rose-500/[0.08] px-2.5 text-[11.5px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/15 transition-colors cursor-pointer"
                >
                  <span className="text-trim">清除</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="flex-1 min-w-0">
                {glass ? (
                  <GlassInput
                    size="md"
                    type="password"
                    optics={CARD_INPUT_OPTICS}
                    value={keyDraft}
                    onValueChange={setKeyDraft}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && keyDraft.trim()) {
                        e.preventDefault();
                        void handleSaveApiKey();
                      }
                    }}
                    clearable={false}
                    placeholder={
                      aiConfig.apiKey.trim()
                        ? '粘贴新的 API Key（不回显旧密钥）'
                        : activePreset.keyPlaceholder
                    }
                    className="w-full"
                  />
                ) : (
                  <input
                    type="password"
                    value={keyDraft}
                    onChange={(e) => setKeyDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && keyDraft.trim()) {
                        e.preventDefault();
                        void handleSaveApiKey();
                      }
                    }}
                    placeholder={
                      aiConfig.apiKey.trim()
                        ? '粘贴新的 API Key（不回显旧密钥）'
                        : activePreset.keyPlaceholder
                    }
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[13.5px] outline-none focus:border-[var(--accent)] transition-colors"
                  />
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {glass ? (
                  <>
                    <GlassButton
                      size="md"
                      material="tinted"
                      disabled={!keyDraft.trim()}
                      onClick={() => void handleSaveApiKey()}
                      className="bg-blue-600 text-white"
                    >
                      保存
                    </GlassButton>
                    {aiConfig.apiKey.trim() && (
                      <GlassButton
                        size="md"
                        material="clear"
                        onClick={() => {
                          setKeyDraft('');
                          setEditingKey(false);
                        }}
                      >
                        取消
                      </GlassButton>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={!keyDraft.trim()}
                      onClick={() => void handleSaveApiKey()}
                      className="inline-flex h-[38px] items-center justify-center rounded-xl bg-[var(--accent)] px-4 text-[12.5px] font-medium text-white hover:opacity-92 disabled:opacity-45 cursor-pointer"
                    >
                      <span className="text-trim">保存</span>
                    </button>
                    {aiConfig.apiKey.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          setKeyDraft('');
                          setEditingKey(false);
                        }}
                        className="inline-flex h-[38px] items-center justify-center rounded-xl border border-[var(--border-strong)] px-3 text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                      >
                        <span className="text-trim">取消</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Model */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="block text-[13px] font-medium text-[var(--text-primary)]">
              模型名称
            </label>
            <button
              type="button"
              disabled={
                loadingModels ||
                !(editingKey && keyDraft.trim() ? keyDraft.trim() : aiConfig.apiKey.trim()) ||
                !aiConfig.baseUrl.trim()
              }
              onClick={() => void handleFetchModels()}
              className="inline-flex h-7 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-45 transition-colors cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 shrink-0 ${loadingModels ? 'animate-spin' : ''}`} />
              <span className="text-trim">{loadingModels ? '拉取中...' : '获取可用模型'}</span>
            </button>
          </div>
          {glass ? (
            <GlassInput
              size="md"
              optics={CARD_INPUT_OPTICS}
              value={aiConfig.model}
              onValueChange={(val) => void patchAiConfig({ model: val })}
              placeholder="自动获取或手动输入模型名称"
              clearLabel="清空模型名"
              className="w-full"
            />
          ) : (
            <input
              type="text"
              value={aiConfig.model}
              onChange={(e) => void patchAiConfig({ model: e.target.value })}
              placeholder="自动获取或手动输入模型名称"
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[13.5px] outline-none focus:border-[var(--accent)] transition-colors"
            />
          )}
          {modelsError && (
            <p className="text-[11.5px] text-rose-600 dark:text-rose-400 break-words">
              {modelsError}
            </p>
          )}
          {remoteModels.length > 0 ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11.5px] text-emerald-600 dark:text-emerald-400">
                  可用模型（{remoteModels.length}）
                </span>
                {remoteModels.length > 8 && (
                  <div className="relative flex items-center">
                    <Search className="pointer-events-none absolute left-2.5 h-3 w-3 text-[var(--text-muted)]" />
                    <input
                      type="text"
                      value={modelFilter}
                      onChange={(e) => setModelFilter(e.target.value)}
                      placeholder="筛选模型..."
                      className="h-6 w-36 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 pl-7 pr-2 text-[11.5px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                )}
              </div>
              {filteredRemoteModels.length > 0 ? (
                <div className="flex max-h-32 flex-wrap items-center gap-1.5 overflow-y-auto pr-1">
                  {filteredRemoteModels.map((modelId) => {
                    const active = aiConfig.model === modelId;
                    return (
                      <button
                        key={modelId}
                        type="button"
                        onClick={() => void patchAiConfig({ model: modelId })}
                        className={`inline-flex h-6 items-center justify-center rounded-lg border px-2 font-mono text-[11.5px] transition-colors cursor-pointer ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <span className="text-trim">{modelId}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[11.5px] text-[var(--text-muted)]">
                  没有匹配「{modelFilter}」的模型
                </p>
              )}
            </div>
          ) : loadingModels ? (
            <p className="text-[11.5px] text-[var(--text-muted)]">正在拉取可用模型...</p>
          ) : null}
        </div>

        {/* Default Mnemonic Style Preferences */}
        <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[13px] font-medium text-[var(--text-primary)]">助记偏好</div>
            <span className="text-[11.5px] text-[var(--text-muted)]">{activeStyleSummary}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void patchAiConfig({ styles: [] })}
              className={`inline-flex h-8 items-center justify-center rounded-full border px-3 text-[12px] font-medium transition-colors cursor-pointer ${
                aiConfig.styles.length === 0
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
              }`}
            >
              <span className="text-trim">自动推荐</span>
            </button>
            {AI_MNEMONIC_STYLES.map((style) => {
              const selected = aiConfig.styles.includes(style.id);
              return (
                <button
                  key={style.id}
                  type="button"
                  title={style.shortDesc}
                  onClick={() => handleToggleStyle(style.id)}
                  className={`inline-flex h-8 items-center justify-center rounded-full border px-3 text-[12px] font-medium transition-colors cursor-pointer ${
                    selected
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span className="text-trim">{style.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Advanced Endpoint / Protocol / CORS Settings */}
        <div className="border-t border-[var(--border-subtle)] pt-5">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="flex w-full items-center justify-between text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <Wifi className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">
                {aiConfig.provider === 'custom'
                  ? '接口地址、协议与跨域代理设置'
                  : '接口地址与跨域代理设置'}
              </span>
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
                showAdvanced ? 'rotate-180' : ''
              }`}
            />
          </button>

          <CollapsibleSection open={showAdvanced} className="pt-3 space-y-3.5">
            <div className="space-y-1.5">
              <label className="block text-[12.5px] font-medium text-[var(--text-primary)]">
                Base URL（接口地址）
              </label>
              {glass ? (
                <GlassInput
                  size="md"
                  optics={CARD_INPUT_OPTICS}
                  value={aiConfig.baseUrl}
                  onValueChange={(val) => void patchAiConfig({ baseUrl: val })}
                  placeholder="https://api.openai.com/v1"
                  clearLabel="清空接口地址"
                  className="w-full"
                />
              ) : (
                <input
                  type="url"
                  value={aiConfig.baseUrl}
                  onChange={(e) => void patchAiConfig({ baseUrl: e.target.value })}
                  placeholder="https://api.openai.com/v1"
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-[12.5px] outline-none focus:border-[var(--accent)] transition-colors"
                />
              )}
            </div>

            {aiConfig.provider === 'custom' && (
              <div className="space-y-1.5">
                <div className="text-[12.5px] font-medium text-[var(--text-primary)]">接口协议</div>
                <div className="flex flex-wrap items-center gap-2">
                  {PROTOCOL_OPTIONS.map((opt) => {
                    const active = aiConfig.protocol === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => void patchAiConfig({ protocol: opt.id })}
                        className={`inline-flex h-8 items-center justify-center rounded-lg border px-3 text-[12px] font-medium transition-colors cursor-pointer ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <span className="text-trim">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                Web 端跨域处理
              </div>
              {isNative ? (
                <p className="text-[12px] text-emerald-600 dark:text-emerald-400">
                  原生 App 直连，无跨域限制
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    {CORS_OPTIONS.map((opt) => {
                      const active = aiConfig.corsMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void patchAiConfig({ corsMode: opt.id })}
                          className={`inline-flex h-8 items-center justify-center rounded-lg border px-2.5 text-[12px] font-medium transition-colors cursor-pointer ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <span className="text-trim">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11.5px] text-[var(--text-muted)]">
                    {CORS_OPTIONS.find((o) => o.id === aiConfig.corsMode)?.desc}
                  </p>
                </>
              )}
            </div>
          </CollapsibleSection>
        </div>

        {/* Test Connection Action */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-5">
          <div className="min-w-0 flex-1">
            {testResult && (
              <p
                className={`text-[12.5px] font-medium break-words ${
                  testResult.ok
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {testResult.message}
              </p>
            )}
          </div>
          {glass ? (
            <GlassButton
              size="sm"
              material="tinted"
              icon={testing ? <Loader2 className="animate-spin" /> : <Sparkles />}
              iconPosition="start"
              disabled={
                testing ||
                (!configReady &&
                  !(keyDraft.trim() && aiConfig.baseUrl.trim() && aiConfig.model.trim()))
              }
              onClick={() => void handleTestConnection()}
              className="shrink-0 bg-blue-600 text-white"
            >
              {testing ? '测试中...' : '测试连接'}
            </GlassButton>
          ) : (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              disabled={
                testing ||
                (!configReady &&
                  !(keyDraft.trim() && aiConfig.baseUrl.trim() && aiConfig.model.trim()))
              }
              onClick={() => void handleTestConnection()}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-[12.5px] font-medium text-white hover:opacity-92 disabled:opacity-45 cursor-pointer"
            >
              {testing ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="text-trim">{testing ? '测试中...' : '测试连接'}</span>
            </motion.button>
          )}
        </div>
      </section>

      {/* Cloud Encrypted Sync Card */}
      <section className={cardClass}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-[15px] font-semibold">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />
              <span className="text-trim">云端加密同步</span>
            </h3>
            <p className="mt-1 text-[12px] text-[var(--text-muted)]">
              本地加密后随云端进度同步，不存明文
            </p>
          </div>
          <div className="shrink-0">
            <Switch
              checked={settings.aiSyncEnabled}
              onChange={(checked) => void handleToggleAiSync(checked)}
            />
          </div>
        </div>

        {settings.aiSyncEnabled && (
          <div className="space-y-3 border-t border-[var(--border-subtle)] pt-5">
            {!cloudEnabled || (usingAccountSync && !accountLoggedIn) || (settings.syncProvider === 'gist' && !usingGistSync) || (settings.syncProvider === 'supabase' && authMode === 'passphrase' && !usingPassphraseSync) ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-3.5 text-[12.5px] text-[var(--text-secondary)]">
                <span>尚未开启云同步</span>
                <button
                  type="button"
                  onClick={onOpenSyncSection}
                  className="font-medium text-[var(--accent)] hover:underline cursor-pointer"
                >
                  去配置 →
                </button>
              </div>
            ) : needsAccountPasswordActivation ? (
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
                  <KeyRound className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                  <span className="text-trim">验证账号密码以启用加密同步</span>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <div className="flex-1 min-w-0">
                    <SecretInput
                      value={activatePassword}
                      onChange={setActivatePassword}
                      placeholder="输入账号登录密码"
                    />
                  </div>
                  {glass ? (
                    <GlassButton
                      size="md"
                      material="tinted"
                      disabled={activating || activatePassword.length < 6}
                      onClick={() => void handleActivateAccountVault()}
                      className="shrink-0 bg-blue-600 text-white"
                    >
                      {activating ? '验证中...' : '确认启用'}
                    </GlassButton>
                  ) : (
                    <button
                      type="button"
                      disabled={activating || activatePassword.length < 6}
                      onClick={() => void handleActivateAccountVault()}
                      className="inline-flex h-[38px] shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] px-4 text-[12.5px] font-medium text-white hover:opacity-92 disabled:opacity-45 cursor-pointer"
                    >
                      <span className="text-trim">{activating ? '验证中...' : '确认启用'}</span>
                    </button>
                  )}
                </div>
                {activateError && (
                  <p className="text-[12px] text-rose-600 dark:text-rose-400">{activateError}</p>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] p-3.5">
                <div className="flex items-center gap-2 text-[12px] text-emerald-700 dark:text-emerald-300">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  <span className="text-trim">
                    {usingAccountSync
                      ? '已就绪 · 随账号自动同步'
                      : usingPassphraseSync
                      ? '已就绪 · 随同步口令自动同步'
                      : '已就绪 · 随 Gist 自动同步'}
                  </span>
                </div>
                {configReady && (
                  glass ? (
                    <GlassButton
                      size="sm"
                      material="clear"
                      icon={
                        <RefreshCw className={syncStatus === 'syncing' ? 'animate-spin' : ''} />
                      }
                      iconPosition="start"
                      disabled={syncStatus === 'syncing'}
                      onClick={() => void onTriggerSync()}
                    >
                      {syncStatus === 'syncing' ? '同步中...' : '立即同步'}
                    </GlassButton>
                  ) : (
                    <button
                      type="button"
                      disabled={syncStatus === 'syncing'}
                      onClick={() => void onTriggerSync()}
                      className="inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-emerald-500/30 bg-white/60 dark:bg-black/20 px-2.5 text-[11.5px] font-medium text-emerald-700 dark:text-emerald-300 hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw
                        className={`h-3 w-3 shrink-0 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
                      />
                      <span className="text-trim">{syncStatus === 'syncing' ? '同步中...' : '立即同步'}</span>
                    </button>
                  )
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
