import { registerPlugin } from '@capacitor/core';
import { APP_VERSION } from './appInstall';
import { DEFAULT_RELEASE_PROXY_ORIGIN } from './appUpdate';
import { isElectronApp, isNativeApp } from './native';

export type OtaPlatform = 'electron' | 'android' | 'web';
export type OtaCheckStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'ready'
  | 'requires-native-update'
  | 'applying'
  | 'error';

export interface OtaNativeState {
  supported: boolean;
  platform: OtaPlatform;
  nativeVersion: string;
  nativeApiVersion: number;
  builtInBundleHash: string | null;
  builtInBundleVersion: string | null;
  currentBundleHash: string | null;
  currentBundleVersion: string | null;
  pendingBundleHash: string | null;
  pendingBundleVersion: string | null;
  isUsingOta: boolean;
  rolledBackFrom: string | null;
  lastCheckedAt: number | null;
}

export interface OtaSnapshot extends OtaNativeState {
  status: OtaCheckStatus;
  errorMessage: string | null;
}

interface CapacitorOtaUpdaterPlugin {
  getState: () => Promise<OtaNativeState>;
  checkAndDownload: (options?: {
    manifestUrl?: string;
    force?: boolean;
  }) => Promise<{
    status: 'up-to-date' | 'ready' | 'requires-native-update' | 'error';
    errorMessage?: string;
    state?: OtaNativeState;
  }>;
  confirmReady: () => Promise<OtaNativeState>;
  applyNow: () => Promise<{ ok: boolean; error?: string; state?: OtaNativeState }>;
  rollbackToBuiltIn: () => Promise<{ ok: boolean; error?: string; state?: OtaNativeState }>;
}

const AndroidOtaUpdater = registerPlugin<CapacitorOtaUpdaterPlugin>('OtaUpdater');

const DEFAULT_OTA_MANIFEST_URL = `${DEFAULT_RELEASE_PROXY_ORIGIN}/ota/manifest.json`;
const SILENT_CHECK_COOLDOWN_MS = 30 * 60 * 1000;

function getNativeApiVersion(): number {
  return typeof __APP_NATIVE_API_VERSION__ === 'number' && __APP_NATIVE_API_VERSION__ > 0
    ? __APP_NATIVE_API_VERSION__
    : 1;
}

export function resolveOtaManifestUrl(): string {
  const explicit = import.meta.env.VITE_OTA_MANIFEST_URL?.trim();
  if (explicit) {
    return explicit;
  }
  const siteBase = (
    import.meta.env.VITE_SITE_URL ||
    import.meta.env.VITE_DICT_REMOTE_BASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  if (siteBase && /^https?:\/\//i.test(siteBase)) {
    return `${siteBase}/ota/manifest.json`;
  }
  return DEFAULT_OTA_MANIFEST_URL;
}

export function getOtaPlatform(): OtaPlatform {
  if (isElectronApp() && Boolean(window.ebbinghausDesktop?.ota)) {
    return 'electron';
  }
  if (isNativeApp()) {
    return 'android';
  }
  return 'web';
}

export function isOtaSupported(): boolean {
  return getOtaPlatform() !== 'web';
}

function createInitialSnapshot(): OtaSnapshot {
  const platform = getOtaPlatform();
  return {
    supported: platform !== 'web',
    platform,
    nativeVersion: APP_VERSION,
    nativeApiVersion: getNativeApiVersion(),
    builtInBundleHash: null,
    builtInBundleVersion: null,
    currentBundleHash: null,
    currentBundleVersion: null,
    pendingBundleHash: null,
    pendingBundleVersion: null,
    isUsingOta: false,
    rolledBackFrom: null,
    lastCheckedAt: null,
    status: 'idle',
    errorMessage: null,
  };
}

let snapshot: OtaSnapshot = createInitialSnapshot();
let initialized = false;
let confirmedBootReady = false;
let lastSilentAttemptAt = 0;
let inflightCheckPromise: Promise<OtaSnapshot> | null = null;
const listeners = new Set<() => void>();

function emitSnapshot(patch: Partial<OtaSnapshot>): OtaSnapshot {
  snapshot = { ...snapshot, ...patch };
  for (const listener of listeners) {
    listener();
  }
  return snapshot;
}

function applyNativeState(
  nativeState: OtaNativeState | null | undefined,
  extraPatch: Partial<OtaSnapshot> = {}
): OtaSnapshot {
  if (!nativeState) {
    return emitSnapshot(extraPatch);
  }
  const derivedStatus: OtaCheckStatus =
    extraPatch.status ??
    (nativeState.pendingBundleHash ? 'ready' : snapshot.status === 'checking' ? 'idle' : snapshot.status);
  return emitSnapshot({
    ...nativeState,
    supported: Boolean(nativeState.supported),
    status: derivedStatus,
    ...extraPatch,
  });
}

export function subscribeOtaUpdate(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getOtaUpdateSnapshot(): OtaSnapshot {
  return snapshot;
}

export function resetOtaStoreForTests(): void {
  snapshot = createInitialSnapshot();
  initialized = false;
  confirmedBootReady = false;
  lastSilentAttemptAt = 0;
  inflightCheckPromise = null;
}

async function callNativeGetState(): Promise<OtaNativeState | null> {
  const platform = getOtaPlatform();
  if (platform === 'electron') {
    return (await window.ebbinghausDesktop?.ota?.getState()) ?? null;
  }
  if (platform === 'android') {
    return await AndroidOtaUpdater.getState();
  }
  return null;
}

export async function initOtaRuntime(): Promise<OtaSnapshot> {
  const platform = getOtaPlatform();
  if (platform === 'web') {
    return snapshot;
  }
  if (initialized) {
    return snapshot;
  }
  initialized = true;
  try {
    const state = await callNativeGetState();
    return applyNativeState(state, {
      supported: true,
      platform,
    });
  } catch {
    return snapshot;
  }
}

/**
 * 首屏渲染就绪后通知原生层当前前端包启动健康，晋升 pending -> active 防止看门狗误回滚
 */
export async function confirmOtaBundleReady(): Promise<OtaSnapshot> {
  const platform = getOtaPlatform();
  if (platform === 'web' || confirmedBootReady) {
    return snapshot;
  }
  confirmedBootReady = true;
  try {
    let nextState: OtaNativeState | null = null;
    if (platform === 'electron') {
      nextState = (await window.ebbinghausDesktop?.ota?.confirmReady()) ?? null;
    } else if (platform === 'android') {
      nextState = await AndroidOtaUpdater.confirmReady();
    }
    return applyNativeState(nextState, { supported: true, platform });
  } catch {
    return snapshot;
  }
}

/**
 * 检查并静默下载前端热更新包：
 * - silent=true：后台静默检查，带 30 分钟冷却，不弹出任何打扰提示，下载后等待下次启动自动生效
 * - silent=false：用户在设置页手动点击「检查更新」触发，立即返回最新结果供设置页提示「立即生效」
 */
export async function checkForOtaUpdate(options?: {
  silent?: boolean;
  force?: boolean;
  manifestUrl?: string;
}): Promise<OtaSnapshot> {
  const platform = getOtaPlatform();
  if (platform === 'web') {
    return snapshot;
  }

  const silent = options?.silent ?? true;
  const force = Boolean(options?.force);

  if (silent && !force) {
    const now = Date.now();
    if (lastSilentAttemptAt > 0 && now - lastSilentAttemptAt < SILENT_CHECK_COOLDOWN_MS) {
      return snapshot;
    }
    lastSilentAttemptAt = now;
  }

  if (inflightCheckPromise) {
    return inflightCheckPromise;
  }

  const manifestUrl = options?.manifestUrl || resolveOtaManifestUrl();
  if (!silent) {
    emitSnapshot({ status: 'checking', errorMessage: null });
  }

  inflightCheckPromise = (async () => {
    try {
      const result =
        platform === 'electron'
          ? await window.ebbinghausDesktop!.ota!.checkAndDownload({ manifestUrl, force })
          : await AndroidOtaUpdater.checkAndDownload({ manifestUrl, force });

      if (!result) {
        return emitSnapshot({
          status: silent ? snapshot.status : 'error',
          errorMessage: silent ? null : '热更新服务未响应',
        });
      }

      if (result.status === 'ready') {
        return applyNativeState(result.state, {
          status: 'ready',
          errorMessage: null,
        });
      }
      if (result.status === 'requires-native-update') {
        return applyNativeState(result.state, {
          status: 'requires-native-update',
          errorMessage: null,
        });
      }
      if (result.status === 'up-to-date') {
        return applyNativeState(result.state, {
          status: 'up-to-date',
          errorMessage: null,
        });
      }

      return applyNativeState(result.state, {
        status: silent ? (result.state?.pendingBundleHash ? 'ready' : 'idle') : 'error',
        errorMessage: silent ? null : result.errorMessage || '热更新检查失败',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '热更新检查失败';
      return emitSnapshot({
        status: silent ? (snapshot.pendingBundleHash ? 'ready' : 'idle') : 'error',
        errorMessage: silent ? null : message,
      });
    } finally {
      inflightCheckPromise = null;
    }
  })();

  return inflightCheckPromise;
}

/**
 * 立即应用已下载就绪的热更新包并重载页面（仅在用户于设置页手动点击「立即生效」时调用）
 */
export async function applyPendingOtaNow(): Promise<{ ok: boolean; error?: string }> {
  const platform = getOtaPlatform();
  if (platform === 'web') {
    return { ok: false, error: '当前平台不支持前端热更新' };
  }
  emitSnapshot({ status: 'applying', errorMessage: null });
  try {
    const res =
      platform === 'electron'
        ? await window.ebbinghausDesktop!.ota!.applyNow()
        : await AndroidOtaUpdater.applyNow();
    if (!res?.ok) {
      applyNativeState(res?.state, {
        status: 'error',
        errorMessage: res?.error || '应用热更新失败',
      });
      return { ok: false, error: res?.error || '应用热更新失败' };
    }
    applyNativeState(res.state, { status: 'idle', errorMessage: null });
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : '应用热更新失败';
    emitSnapshot({ status: 'error', errorMessage: message });
    return { ok: false, error: message };
  }
}

/**
 * 兜底恢复为客户端内置前端版本（清除本地热更缓存并重载）
 */
export async function rollbackOtaToBuiltIn(): Promise<{ ok: boolean; error?: string }> {
  const platform = getOtaPlatform();
  if (platform === 'web') {
    return { ok: false, error: '当前平台不支持前端热更新' };
  }
  emitSnapshot({ status: 'applying', errorMessage: null });
  try {
    const res =
      platform === 'electron'
        ? await window.ebbinghausDesktop!.ota!.rollbackToBuiltIn()
        : await AndroidOtaUpdater.rollbackToBuiltIn();
    if (!res?.ok) {
      applyNativeState(res?.state, {
        status: 'error',
        errorMessage: res?.error || '恢复内置版本失败',
      });
      return { ok: false, error: res?.error || '恢复内置版本失败' };
    }
    applyNativeState(res.state, { status: 'idle', errorMessage: null });
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : '恢复内置版本失败';
    emitSnapshot({ status: 'error', errorMessage: message });
    return { ok: false, error: message };
  }
}
