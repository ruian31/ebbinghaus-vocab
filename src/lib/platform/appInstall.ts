import { isElectronApp, isNativeApp } from './native';

export const GITHUB_REPO_URL = 'https://github.com/ruian31/ebbinghaus-vocab';
export const GITHUB_RELEASES_URL = `${GITHUB_REPO_URL}/releases/latest`;
export const GITHUB_ISSUES_URL = `${GITHUB_REPO_URL}/issues`;

export const APP_VERSION =
  typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ ? __APP_VERSION__ : '1.0.0';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

export type DesktopOs = 'windows' | 'linux' | 'macos' | 'unknown';

export interface InstallEnvironment {
  isNative: boolean;
  isDesktopApp: boolean;
  isStandalone: boolean;
  isIos: boolean;
  isIosSafari: boolean;
  isAndroid: boolean;
  isInAppBrowser: boolean;
  isMobileBrowser: boolean;
  desktopOs: DesktopOs;
}

export type PwaInstallStrategy =
  | 'native'
  | 'installed'
  | 'prompt'
  | 'ios-safari'
  | 'in-app-browser'
  | 'manual';

export interface AndroidApkDownloadInfo {
  url: string;
  isDirectApk: boolean;
  isCustom: boolean;
  sourceLabel: string;
}

export interface PwaInstallSnapshot {
  hasDeferredPrompt: boolean;
  isStandalone: boolean;
  justInstalled: boolean;
}

const IN_APP_BROWSER_RE =
  /MicroMessenger|QQ\/|MQQBrowser|BiliApp|xhs|XiaoHongShu|Aweme|ByteLocale|Toutiao|Weibo|DingTalk|AlipayClient|Feishu|Lark/i;

const IOS_THIRD_PARTY_BROWSER_RE = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|YaBrowser/i;

/**
 * 解析 Web 端 Android APK 下载配置（支持通过 VITE_ANDROID_APK_URL 指向 R2 / CDN 直链，默认回退 GitHub Releases）
 */
export function resolveAndroidApkDownload(
  envUrl: string | undefined = import.meta.env.VITE_ANDROID_APK_URL
): AndroidApkDownloadInfo {
  const raw = typeof envUrl === 'string' ? envUrl.trim() : '';
  let resolvedUrl = GITHUB_RELEASES_URL;
  let isCustom = false;

  if (raw) {
    if (raw.startsWith('/') && !raw.startsWith('//')) {
      resolvedUrl = raw;
      isCustom = true;
    } else {
      try {
        const parsed = new URL(raw);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          resolvedUrl = parsed.toString();
          isCustom = true;
        }
      } catch {
        // 无效地址回退到 GitHub Releases
      }
    }
  }

  const isDirectApk = /\.apk(?:[?#].*)?$/i.test(resolvedUrl);
  const sourceLabel = isCustom
    ? isDirectApk
      ? '官方直链'
      : '下载页面'
    : 'GitHub Releases';

  return {
    url: resolvedUrl,
    isDirectApk,
    isCustom,
    sourceLabel,
  };
}

/**
 * 识别当前运行环境与浏览器形态（纯函数，便于单元测试）
 */
export function detectInstallEnvironment(input: {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
  isStandalone?: boolean;
  isNative?: boolean;
  isDesktopApp?: boolean;
}): InstallEnvironment {
  const ua = input.userAgent || '';
  const platform = input.platform || '';
  const maxTouchPoints = input.maxTouchPoints ?? 0;
  const isNative = Boolean(input.isNative);
  const isDesktopApp = Boolean(input.isDesktopApp) || /\bElectron\//i.test(ua);
  const isStandalone = Boolean(input.isStandalone);

  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && maxTouchPoints > 1) ||
    (platform === 'MacIntel' && maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isInAppBrowser = IN_APP_BROWSER_RE.test(ua);
  const isSafariEngine = /Safari/i.test(ua) && !IOS_THIRD_PARTY_BROWSER_RE.test(ua);
  const isIosSafari = isIos && isSafariEngine && !isInAppBrowser;
  const isMobileBrowser = isIos || isAndroid || /Mobile|Tablet/i.test(ua);

  let desktopOs: DesktopOs = 'unknown';
  if (!isMobileBrowser) {
    if (/Windows/i.test(ua) || /^Win/i.test(platform)) {
      desktopOs = 'windows';
    } else if (/Macintosh|Mac OS X/i.test(ua) || /^Mac/i.test(platform)) {
      desktopOs = 'macos';
    } else if (/Linux|X11/i.test(ua) || /Linux/i.test(platform)) {
      desktopOs = 'linux';
    }
  }

  return {
    isNative,
    isDesktopApp,
    isStandalone,
    isIos,
    isIosSafari,
    isAndroid,
    isInAppBrowser,
    isMobileBrowser,
    desktopOs,
  };
}

/**
 * 根据运行环境与浏览器安装能力决定 PWA 引导策略
 */
export function getPwaInstallStrategy(params: {
  env: InstallEnvironment;
  hasDeferredPrompt: boolean;
  justInstalled?: boolean;
}): PwaInstallStrategy {
  const { env, hasDeferredPrompt, justInstalled = false } = params;
  if (env.isNative || env.isDesktopApp) {
    return 'native';
  }
  if (env.isStandalone || justInstalled) {
    return 'installed';
  }
  if (hasDeferredPrompt) {
    return 'prompt';
  }
  if (env.isInAppBrowser) {
    return 'in-app-browser';
  }
  if (env.isIosSafari) {
    return 'ios-safari';
  }
  return 'manual';
}

function readRuntimeStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.matchMedia?.('(display-mode: standalone)').matches) {
      return true;
    }
    const nav = window.navigator as Navigator & { standalone?: boolean };
    return nav.standalone === true;
  } catch {
    return false;
  }
}

export function getRuntimeInstallEnvironment(): InstallEnvironment {
  if (typeof window === 'undefined') {
    return detectInstallEnvironment({
      isNative: isNativeApp(),
      isDesktopApp: isElectronApp(),
    });
  }
  return detectInstallEnvironment({
    userAgent: window.navigator.userAgent,
    platform: window.navigator.platform,
    maxTouchPoints: window.navigator.maxTouchPoints,
    isStandalone: readRuntimeStandalone(),
    isNative: isNativeApp(),
    isDesktopApp: isElectronApp(),
  });
}

// ---------------------------------------------------------------------------
// Global beforeinstallprompt / appinstalled capture store
// ---------------------------------------------------------------------------

let captureInitialized = false;
let deferredPromptEvent: BeforeInstallPromptEvent | null = null;
let snapshot: PwaInstallSnapshot = {
  hasDeferredPrompt: false,
  isStandalone: readRuntimeStandalone(),
  justInstalled: false,
};
const listeners = new Set<() => void>();

function emitSnapshot(next: Partial<PwaInstallSnapshot>): void {
  const merged: PwaInstallSnapshot = {
    ...snapshot,
    ...next,
  };
  if (
    merged.hasDeferredPrompt === snapshot.hasDeferredPrompt &&
    merged.isStandalone === snapshot.isStandalone &&
    merged.justInstalled === snapshot.justInstalled
  ) {
    return;
  }
  snapshot = merged;
  for (const listener of listeners) {
    listener();
  }
}

/**
 * 尽早注册 PWA 安装事件监听（在 src/main.tsx 启动阶段调用，防止错过 beforeinstallprompt）
 */
export function initPwaInstallCapture(): void {
  if (captureInitialized || typeof window === 'undefined' || isNativeApp() || isElectronApp()) {
    return;
  }
  captureInitialized = true;
  emitSnapshot({ isStandalone: readRuntimeStandalone() });

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPromptEvent = event as BeforeInstallPromptEvent;
    emitSnapshot({ hasDeferredPrompt: true });
  });

  window.addEventListener('appinstalled', () => {
    deferredPromptEvent = null;
    emitSnapshot({
      hasDeferredPrompt: false,
      isStandalone: true,
      justInstalled: true,
    });
  });

  try {
    const mql = window.matchMedia?.('(display-mode: standalone)');
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      emitSnapshot({ isStandalone: e.matches || readRuntimeStandalone() });
    };
    if (mql) {
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', handleDisplayModeChange);
      } else if (typeof mql.addListener === 'function') {
        mql.addListener(handleDisplayModeChange);
      }
    }
  } catch {
    // ignore
  }
}

export function subscribePwaInstall(listener: () => void): () => void {
  initPwaInstallCapture();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPwaInstallSnapshot(): PwaInstallSnapshot {
  return snapshot;
}

export async function promptPwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const promptEvent = deferredPromptEvent;
  if (!promptEvent) {
    return 'unavailable';
  }
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    deferredPromptEvent = null;
    emitSnapshot({
      hasDeferredPrompt: false,
      ...(choice.outcome === 'accepted' ? { justInstalled: true } : {}),
    });
    return choice.outcome;
  } catch {
    deferredPromptEvent = null;
    emitSnapshot({ hasDeferredPrompt: false });
    return 'unavailable';
  }
}
