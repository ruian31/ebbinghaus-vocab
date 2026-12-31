import { App as CapacitorApp } from '@capacitor/app';
import { APP_VERSION, GITHUB_RELEASES_URL, GITHUB_REPO_URL, type DesktopOs } from './appInstall';
import { isElectronApp, isNativeApp } from './native';
import {
  canAndroidInstallPackages,
  cancelAndroidApkDownload,
  downloadAndroidApk,
  getAndroidApkDownloadState,
  getAndroidNativeVersion,
  installAndroidApk,
  isAndroidNativeUpdateAvailable,
  openAndroidInstallPermissionSettings,
  subscribeAndroidDownloadProgress,
} from './androidUpdate';

export const DEFAULT_RELEASE_PROXY_ORIGIN = 'https://app.ebbinghaus-vocab.workers.dev';
export const GITHUB_LATEST_RELEASE_API_URL =
  'https://api.github.com/repos/ruian31/ebbinghaus-vocab/releases/latest';

const SKIPPED_VERSION_STORAGE_KEY = 'ebbinghaus-update-skipped-version-v1';
const REMIND_LATER_STORAGE_KEY = 'ebbinghaus-update-remind-later-v1';
const REMIND_LATER_COOLDOWN_MS = 12 * 60 * 60 * 1000; // 12 小时内不再自动弹窗打扰
const RELEASE_FETCH_TIMEOUT_MS = 10_000;

export type AppUpdatePlatform = 'electron' | 'android' | 'web';
export type AppUpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'error';

export type AppUpdateMode = 'electron-auto' | 'electron-direct' | 'android-native' | 'external';

export interface ReleaseAssetInfo {
  name: string;
  size: number;
  downloadUrl: string;
  contentType?: string;
}

export interface DesktopDownloadOption {
  os: 'windows' | 'linux';
  label: string;
  subtitle: string;
  formatLabel: string;
  url: string;
  isDirectDownload: boolean;
  fileName: string | null;
  sizeBytes: number;
  recommended: boolean;
}

export interface AppReleaseInfo {
  tagName: string;
  version: string;
  name: string;
  body: string;
  publishedAt: string;
  htmlUrl: string;
  prerelease: boolean;
  assets: ReleaseAssetInfo[];
  matchedAsset: ReleaseAssetInfo | null;
}

export interface AppUpdateProgress {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

export interface ReleaseNoteBlock {
  type: 'heading' | 'bullet' | 'paragraph';
  text: string;
}

const IGNORED_NOTE_SECTIONS_RE =
  /^(?:校验信息|文件校验|安装说明|下载与安装|checksums?|sha-?256|hashes?|installation|install)$/i;

/**
 * 将单条更新要点按首个冒号拆分为「核心标题 + 补充说明」，便于弹窗中以清晰层级排版
 */
export function splitReleaseBullet(text: string): { lead: string | null; body: string } {
  const match = /^([^：:]{2,28})[：:]\s*(.+)$/.exec(text.trim());
  if (!match) {
    return { lead: null, body: text };
  }
  return { lead: match[1].trim(), body: match[2].trim() };
}

export interface AppUpdateViewFlags {
  isDownloading: boolean;
  isDownloaded: boolean;
  isInstalling: boolean;
  isError: boolean;
  hasDownloadedFile: boolean;
  hasInstallError: boolean;
  hasPausedProgress: boolean;
}

export function resolveAppUpdateViewFlags(params: {
  status: AppUpdateStatus;
  progress: AppUpdateProgress | null;
  downloadedFilePath?: string | null;
}): AppUpdateViewFlags {
  const { status, progress, downloadedFilePath } = params;
  const isDownloading = status === 'downloading';
  const isDownloaded = status === 'downloaded';
  const isInstalling = status === 'installing';
  const isError = status === 'error';
  const hasDownloadedFile = Boolean(downloadedFilePath);
  const hasInstallError = isError && hasDownloadedFile;
  const hasPausedProgress = Boolean(
    !isDownloading &&
      !isDownloaded &&
      !isInstalling &&
      !hasDownloadedFile &&
      progress &&
      progress.transferred > 0 &&
      (progress.total <= 0 || progress.transferred < progress.total)
  );
  return {
    isDownloading,
    isDownloaded,
    isInstalling,
    isError,
    hasDownloadedFile,
    hasInstallError,
    hasPausedProgress,
  };
}

export interface AppUpdateToastNotice {
  kind: 'available' | 'downloaded' | 'up-to-date';
  version: string;
  nonce: number;
}

export interface AppUpdateSnapshot {
  supported: boolean;
  platform: AppUpdatePlatform;
  electronPlatform: string | null;
  currentVersion: string;
  status: AppUpdateStatus;
  mode: AppUpdateMode;
  release: AppReleaseInfo | null;
  progress: AppUpdateProgress | null;
  downloadedFilePath: string | null;
  errorMessage: string | null;
  modalOpen: boolean;
  pendingNotice: AppUpdateToastNotice | null;
  lastCheckedAt: number | null;
  isManualCheck: boolean;
  needsInstallPermission: boolean;
  skippedVersion: string | null;
}

// ---------------------------------------------------------------------------
// Pure helpers (exported for unit tests)
// ---------------------------------------------------------------------------

export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

/**
 * 解析语义化版本号（兼容 `v1.2.0`、`1.2.0-beta.1`、`1.2.0-debug`）
 * Android Debug 构建的 `-debug` 后缀视为同正式版基线比较，避免调试壳无限误报。
 */
export function parseSemver(raw: string | null | undefined): ParsedSemver | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^v/i, '').split('+')[0] || '';
  if (!cleaned) return null;

  const [corePart, ...preParts] = cleaned.split('-');
  const coreMatch = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(corePart || '');
  if (!coreMatch) return null;

  const major = Number(coreMatch[1]);
  const minor = Number(coreMatch[2] ?? 0);
  const patch = Number(coreMatch[3] ?? 0);
  if (![major, minor, patch].every((n) => Number.isInteger(n) && n >= 0)) {
    return null;
  }

  const preJoined = preParts.join('-').trim();
  const prerelease =
    preJoined && preJoined.toLowerCase() !== 'debug'
      ? preJoined.split('.').filter(Boolean)
      : [];

  return { major, minor, patch, prerelease };
}

/**
 * 比较两个语义化版本：a > b 返回 1，a < b 返回 -1，相等返回 0
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;

  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

  const aPre = pa.prerelease;
  const bPre = pb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1; // 正式版 > 预发布版
  if (bPre.length === 0) return -1;

  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    const ai = aPre[i];
    const bi = bPre[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    const aNum = /^\d+$/.test(ai);
    const bNum = /^\d+$/.test(bi);
    if (aNum && bNum) {
      const diff = Number(ai) - Number(bi);
      if (diff !== 0) return diff > 0 ? 1 : -1;
    } else if (aNum !== bNum) {
      return aNum ? -1 : 1;
    } else if (ai !== bi) {
      return ai > bi ? 1 : -1;
    }
  }
  return 0;
}

export function isUpdateAvailable(currentVersion: string, latestVersion: string): boolean {
  return compareSemver(latestVersion, currentVersion) > 0;
}

export function selectPlatformReleaseAsset(
  assets: ReleaseAssetInfo[],
  target: 'android' | 'win32' | 'linux' | 'darwin'
): ReleaseAssetInfo | null {
  if (!Array.isArray(assets) || assets.length === 0) return null;

  if (target === 'android') {
    return (
      assets.find((a) => /\.apk$/i.test(a.name) && !/debug|unsigned/i.test(a.name)) ||
      assets.find((a) => /\.apk$/i.test(a.name)) ||
      null
    );
  }

  if (target === 'win32') {
    return (
      assets.find((a) => /-win-x64-setup\.exe$/i.test(a.name)) ||
      assets.find((a) => /\.exe$/i.test(a.name) && !/blockmap/i.test(a.name)) ||
      null
    );
  }

  if (target === 'linux') {
    return (
      assets.find((a) => /\.deb$/i.test(a.name)) ||
      assets.find((a) => /\.AppImage$/i.test(a.name)) ||
      null
    );
  }

  if (target === 'darwin') {
    return (
      assets.find((a) => /\.dmg$/i.test(a.name)) ||
      assets.find((a) => /-mac.*\.zip$/i.test(a.name)) ||
      null
    );
  }

  return null;
}

/**
 * 组装桌面端 Release 下载选项（自动按当前系统排序并绑定直链，未加载或缺失产物时平滑回退到 Releases 页面）
 */
export function buildDesktopReleaseDownloads(
  release: Pick<AppReleaseInfo, 'assets' | 'htmlUrl'> | null | undefined,
  preferredOs: DesktopOs = 'unknown'
): DesktopDownloadOption[] {
  const assets = release?.assets ?? [];
  const fallbackUrl = release?.htmlUrl || GITHUB_RELEASES_URL;
  const winAsset = selectPlatformReleaseAsset(assets, 'win32');
  const linuxAsset = selectPlatformReleaseAsset(assets, 'linux');

  const items: DesktopDownloadOption[] = [
    {
      os: 'windows',
      label: 'Windows 客户端',
      subtitle: 'Windows 10 / 11 (x64)',
      formatLabel: '.exe',
      url: winAsset?.downloadUrl || fallbackUrl,
      isDirectDownload: Boolean(winAsset?.downloadUrl),
      fileName: winAsset?.name || null,
      sizeBytes: winAsset?.size || 0,
      recommended: preferredOs === 'windows',
    },
    {
      os: 'linux',
      label: 'Linux 客户端',
      subtitle: 'Ubuntu / Debian (amd64)',
      formatLabel: '.deb',
      url: linuxAsset?.downloadUrl || fallbackUrl,
      isDirectDownload: Boolean(linuxAsset?.downloadUrl),
      fileName: linuxAsset?.name || null,
      sizeBytes: linuxAsset?.size || 0,
      recommended: preferredOs === 'linux',
    },
  ];

  if (preferredOs === 'linux') {
    return [items[1], items[0]];
  }
  return items;
}

export function normalizeReleasePayload(
  raw: unknown,
  assetTarget: 'android' | 'win32' | 'linux' | 'darwin'
): AppReleaseInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const tagName =
    typeof obj.tagName === 'string' && obj.tagName.trim()
      ? obj.tagName.trim()
      : typeof obj.tag_name === 'string' && obj.tag_name.trim()
      ? obj.tag_name.trim()
      : '';
  const version =
    typeof obj.version === 'string' && obj.version.trim()
      ? obj.version.trim().replace(/^v/i, '')
      : tagName.replace(/^v/i, '').trim();

  if (!version) return null;

  const rawAssets = Array.isArray(obj.assets) ? obj.assets : [];
  const assets: ReleaseAssetInfo[] = rawAssets
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const downloadUrl =
        typeof item.downloadUrl === 'string'
          ? item.downloadUrl.trim()
          : typeof item.browser_download_url === 'string'
          ? item.browser_download_url.trim()
          : '';
      return {
        name: typeof item.name === 'string' ? item.name.trim() : '',
        size: typeof item.size === 'number' && Number.isFinite(item.size) ? item.size : 0,
        downloadUrl,
        contentType:
          typeof item.contentType === 'string'
            ? item.contentType
            : typeof item.content_type === 'string'
            ? item.content_type
            : undefined,
      };
    })
    .filter((a) => a.name && /^https?:\/\//i.test(a.downloadUrl));

  const htmlUrl =
    typeof obj.htmlUrl === 'string' && /^https?:\/\//i.test(obj.htmlUrl)
      ? obj.htmlUrl
      : typeof obj.html_url === 'string' && /^https?:\/\//i.test(obj.html_url)
      ? obj.html_url
      : tagName
      ? `${GITHUB_REPO_URL}/releases/tag/${encodeURIComponent(tagName)}`
      : GITHUB_RELEASES_URL;

  return {
    tagName: tagName || `v${version}`,
    version,
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : tagName || `v${version}`,
    body: typeof obj.body === 'string' ? obj.body : '',
    publishedAt:
      typeof obj.publishedAt === 'string'
        ? obj.publishedAt
        : typeof obj.published_at === 'string'
        ? obj.published_at
        : '',
    htmlUrl,
    prerelease: Boolean(obj.prerelease),
    assets,
    matchedAsset: selectPlatformReleaseAsset(assets, assetTarget),
  };
}

/**
 * 清理 Markdown 行内标记（粗体/斜体/行内代码/链接）为纯文本，避免引入重量级 Markdown 解析库或 XSS 风险
 */
function stripInlineMarkdown(line: string): string {
  return line
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

/**
 * 将 GitHub Release Notes（Markdown 或 HTML 片段）解析为结构化展示块
 */
export function parseReleaseNotes(rawNotes: string | null | undefined): ReleaseNoteBlock[] {
  if (!rawNotes || typeof rawNotes !== 'string') return [];

  // 若 electron-updater 或 releases.atom 传入 HTML 格式，先还原为标题与列表行
  const normalized = rawNotes
    .replace(/\r\n/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<h[1-6][^>]*>/gi, '\n## ')
    .replace(/<\/(p|div|li|h[1-6]|ul|ol)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ');

  const blocks: ReleaseNoteBlock[] = [];
  const lines = normalized.split('\n');
  let skippingSection = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (/^[-*_]{3,}$/.test(trimmed)) continue;
    // 过滤 GitHub 自动生成的冗长 Full Changelog 链接行
    if (/^\*\*Full Changelog\*\*/i.test(trimmed) || /^Full Changelog:/i.test(trimmed)) {
      continue;
    }

    const headingMatch = /^#{1,6}\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const text = stripInlineMarkdown(headingMatch[1]);
      if (IGNORED_NOTE_SECTIONS_RE.test(text)) {
        skippingSection = true;
        continue;
      }
      skippingSection = false;
      if (text) blocks.push({ type: 'heading', text });
      continue;
    }

    if (skippingSection) continue;

    const bulletMatch = /^(?:[-*+]|\d+[.)])\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      const text = stripInlineMarkdown(bulletMatch[1]);
      if (text) blocks.push({ type: 'bullet', text });
      continue;
    }

    const text = stripInlineMarkdown(trimmed);
    if (text) {
      blocks.push({ type: 'paragraph', text });
    }
  }

  return blocks;
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatTransferSpeed(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '';
  return `${formatByteSize(bytesPerSecond)}/s`;
}

export function resolveReleaseCheckUrls(
  envSiteUrl: string | undefined = import.meta.env?.VITE_SITE_URL,
  forceRefresh = false,
  runtimeDevOrigin?: string
): string[] {
  const candidates: string[] = [];
  const query = forceRefresh ? '?refresh=1' : '';

  // 开发热重载态（如 android:dev / android:dev:lan）优先走本地 Vite /api/releases/latest（自带无限流兜底）
  const devOrigin =
    runtimeDevOrigin !== undefined
      ? runtimeDevOrigin
      : import.meta.env?.DEV &&
        typeof window !== 'undefined' &&
        /^https?:\/\//i.test(window.location.origin) &&
        Boolean(window.location.port)
      ? window.location.origin
      : '';
  if (devOrigin) {
    candidates.push(`${devOrigin.replace(/\/+$/, '')}/api/releases/latest${query}`);
  }

  const rawOrigin = (envSiteUrl || DEFAULT_RELEASE_PROXY_ORIGIN).trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(rawOrigin)) {
    candidates.push(`${rawOrigin}/api/releases/latest${query}`);
  }
  candidates.push(GITHUB_LATEST_RELEASE_API_URL);
  return candidates;
}

export function shouldAutoPresentUpdate(params: {
  version: string;
  skippedVersion: string | null;
  remindLaterUntil: number | null;
  now?: number;
}): boolean {
  const { version, skippedVersion, remindLaterUntil, now = Date.now() } = params;
  if (!version) return false;
  if (skippedVersion && compareSemver(version, skippedVersion) <= 0) {
    return false;
  }
  if (remindLaterUntil && now < remindLaterUntil) {
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Local storage helpers
// ---------------------------------------------------------------------------

function readSkippedVersion(): string | null {
  try {
    const val = window.localStorage.getItem(SKIPPED_VERSION_STORAGE_KEY)?.trim();
    return val || null;
  } catch {
    return null;
  }
}

function writeSkippedVersion(version: string | null): void {
  try {
    if (version) {
      window.localStorage.setItem(SKIPPED_VERSION_STORAGE_KEY, version);
    } else {
      window.localStorage.removeItem(SKIPPED_VERSION_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

function readRemindLaterUntil(): number | null {
  try {
    const raw = window.localStorage.getItem(REMIND_LATER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeRemindLaterUntil(timestamp: number | null): void {
  try {
    if (timestamp && Number.isFinite(timestamp)) {
      window.localStorage.setItem(REMIND_LATER_STORAGE_KEY, String(timestamp));
    } else {
      window.localStorage.removeItem(REMIND_LATER_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Runtime store (singleton, consumed via useAppUpdate)
// ---------------------------------------------------------------------------

function detectPlatform(): AppUpdatePlatform {
  if (isElectronApp()) return 'electron';
  if (isNativeApp()) return 'android';
  return 'web';
}

export function isAppUpdateSupported(): boolean {
  const platform = detectPlatform();
  return platform === 'electron' || platform === 'android';
}

const initialPlatform = detectPlatform();

let snapshot: AppUpdateSnapshot = {
  supported: initialPlatform === 'electron' || initialPlatform === 'android',
  platform: initialPlatform,
  electronPlatform:
    initialPlatform === 'electron' && typeof window !== 'undefined'
      ? window.ebbinghausDesktop?.platform ?? null
      : null,
  currentVersion: APP_VERSION,
  status: 'idle',
  mode:
    initialPlatform === 'electron'
      ? 'electron-auto'
      : initialPlatform === 'android'
      ? 'android-native'
      : 'external',
  release: null,
  progress: null,
  downloadedFilePath: null,
  errorMessage: null,
  modalOpen: false,
  pendingNotice: null,
  lastCheckedAt: null,
  isManualCheck: false,
  needsInstallPermission: false,
  skippedVersion: typeof window !== 'undefined' ? readSkippedVersion() : null,
};

const listeners = new Set<() => void>();
let runtimeInitialized = false;
let checkInFlight: Promise<AppUpdateSnapshot> | null = null;
let lastSilentAutoCheckDone = false;
let lastNotifiedAvailableVersion: string | null = null;
let lastNotifiedDownloadedVersion: string | null = null;
let awaitingInstallPermissionReturn = false;

function emit(patch: Partial<AppUpdateSnapshot>): AppUpdateSnapshot {
  snapshot = { ...snapshot, ...patch };
  for (const listener of listeners) {
    listener();
  }
  return snapshot;
}

export function getAppUpdateSnapshot(): AppUpdateSnapshot {
  return snapshot;
}

export function subscribeAppUpdate(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function mapDesktopStateToPatch(
  desktopState: DesktopUpdateState,
  options?: { allowAutoOpen?: boolean; isManual?: boolean }
): Partial<AppUpdateSnapshot> {
  const allowAutoOpen = options?.allowAutoOpen ?? false;
  const isManual =
    options?.isManual ?? (Boolean(desktopState.userInitiated) || snapshot.isManualCheck);

  let status: AppUpdateStatus = 'idle';
  switch (desktopState.status) {
    case 'checking':
      status = 'checking';
      break;
    case 'available':
      status = 'available';
      break;
    case 'not-available':
      status = 'up-to-date';
      break;
    case 'downloading':
      status = 'downloading';
      break;
    case 'downloaded':
      status = 'downloaded';
      break;
    case 'installing':
      status = 'installing';
      break;
    case 'error':
      status = 'error';
      break;
    default:
      status = 'idle';
      break;
  }

  const release: AppReleaseInfo | null = desktopState.release
    ? {
        tagName: desktopState.release.tagName || `v${desktopState.release.version}`,
        version: desktopState.release.version,
        name: desktopState.release.name || desktopState.release.tagName,
        body: desktopState.release.notes || '',
        publishedAt: desktopState.release.publishedAt || '',
        htmlUrl: desktopState.release.htmlUrl || GITHUB_RELEASES_URL,
        prerelease: false,
        assets: desktopState.release.assetUrl
          ? [
              {
                name: desktopState.release.assetName || '',
                size: desktopState.release.assetSize || 0,
                downloadUrl: desktopState.release.assetUrl,
              },
            ]
          : [],
        matchedAsset: desktopState.release.assetUrl
          ? {
              name: desktopState.release.assetName || '',
              size: desktopState.release.assetSize || 0,
              downloadUrl: desktopState.release.assetUrl,
            }
          : null,
      }
    : snapshot.release;

  let nextModalOpen = snapshot.modalOpen;
  let nextPendingNotice = snapshot.pendingNotice;

  if (status === 'available' && release) {
    if (isManual) {
      nextModalOpen = true;
    } else if (
      allowAutoOpen &&
      !nextModalOpen &&
      lastNotifiedAvailableVersion !== release.version &&
      shouldAutoPresentUpdate({
        version: release.version,
        skippedVersion: readSkippedVersion(),
        remindLaterUntil: readRemindLaterUntil(),
      })
    ) {
      // 启动自动检查改为轻量通知，避免突然弹出遮罩层导致误触
      lastNotifiedAvailableVersion = release.version;
      nextPendingNotice = {
        kind: 'available',
        version: release.version,
        nonce: Date.now(),
      };
    }
  } else if (status === 'downloaded' && release) {
    // 若用户已把弹窗切到后台下载，不强行弹弹窗打断背词，改为轻量通知提示点击安装
    if (!nextModalOpen && lastNotifiedDownloadedVersion !== release.version) {
      lastNotifiedDownloadedVersion = release.version;
      nextPendingNotice = {
        kind: 'downloaded',
        version: release.version,
        nonce: Date.now(),
      };
    }
  } else if (status === 'up-to-date' && isManual && Boolean(desktopState.userInitiated) && !snapshot.isManualCheck) {
    // 系统托盘右键主动点「检查更新」且已是最新版时给出轻提示
    nextPendingNotice = {
      kind: 'up-to-date',
      version: desktopState.currentVersion || snapshot.currentVersion,
      nonce: Date.now(),
    };
  }

  return {
    currentVersion: desktopState.currentVersion || snapshot.currentVersion,
    electronPlatform: desktopState.platform || snapshot.electronPlatform,
    mode: desktopState.mode,
    status,
    release,
    progress: desktopState.progress,
    downloadedFilePath: desktopState.downloadedFilePath,
    errorMessage: desktopState.errorMessage,
    modalOpen: nextModalOpen,
    pendingNotice: nextPendingNotice,
    ...(status !== 'checking' && status !== 'idle' ? { lastCheckedAt: Date.now() } : {}),
  };
}

/**
 * 初始化更新运行时（仅 Electron / Android 生效，Web 端直接跳过）
 */
export function initAppUpdateRuntime(): void {
  if (runtimeInitialized || typeof window === 'undefined') return;
  const platform = detectPlatform();
  if (platform === 'web') return;
  runtimeInitialized = true;

  if (platform === 'electron') {
    const bridge = window.ebbinghausDesktop;
    if (bridge?.getAppVersion) {
      void bridge
        .getAppVersion()
        .then((ver) => {
          if (ver) emit({ currentVersion: ver });
        })
        .catch(() => {});
    }
    if (bridge?.updater) {
      bridge.updater.onStateChange((desktopState) => {
        emit(
          mapDesktopStateToPatch(desktopState, {
            allowAutoOpen: Boolean(desktopState.userInitiated),
            isManual: Boolean(desktopState.userInitiated),
          })
        );
      });
      void bridge.updater
        .getState()
        .then((desktopState) => {
          emit(mapDesktopStateToPatch(desktopState, { allowAutoOpen: false }));
        })
        .catch(() => {});
    }
    return;
  }

  if (platform === 'android') {
    void getAndroidNativeVersion().then((ver) => {
      if (ver) emit({ currentVersion: ver });
    });
    void subscribeAndroidDownloadProgress((progress) => {
      emit({
        status: 'downloading',
        progress: {
          percent: Math.max(0, Math.min(100, Number(progress.percent) || 0)),
          transferred: Math.max(0, Number(progress.transferred) || 0),
          total: Math.max(0, Number(progress.total) || 0),
          bytesPerSecond: Math.max(0, Number(progress.bytesPerSecond) || 0),
        },
      });
    });

    // 从系统「允许安装未知应用」设置页切回 App 时，若已授权则自动继续调起安装
    const handleReturnFromPermissionSettings = () => {
      if (!awaitingInstallPermissionReturn || !snapshot.downloadedFilePath) return;
      awaitingInstallPermissionReturn = false;
      void canAndroidInstallPackages().then((granted) => {
        if (granted && snapshot.downloadedFilePath) {
          emit({ needsInstallPermission: false });
          void installAppUpdate();
        }
      });
    };

    try {
      void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          handleReturnFromPermissionSettings();
        }
      });
    } catch {
      // ignore
    }
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        handleReturnFromPermissionSettings();
      }
    });
  }
}

async function fetchLatestRelease(
  assetTarget: 'android' | 'win32' | 'linux' | 'darwin',
  forceRefresh: boolean,
  extraUrls: string[] = []
): Promise<AppReleaseInfo> {
  const urls = Array.from(
    new Set([
      ...extraUrls,
      ...resolveReleaseCheckUrls(import.meta.env?.VITE_SITE_URL, forceRefresh),
    ])
  );
  let lastError: Error | null = null;

  for (const url of urls) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), RELEASE_FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: forceRefresh ? 'no-store' : 'default',
        signal: controller.signal,
      });
      if (!res.ok) {
        lastError = new Error(`检查更新失败（HTTP ${res.status}）`);
        continue;
      }
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('application/json')) {
        lastError = new Error('版本服务返回了非 JSON 内容');
        continue;
      }
      const raw: unknown = await res.json();
      const normalized = normalizeReleasePayload(raw, assetTarget);
      if (!normalized) {
        lastError = new Error('版本信息解析失败');
        continue;
      }
      return normalized;
    } catch (err) {
      lastError =
        err instanceof Error && err.name === 'AbortError'
          ? new Error('检查更新超时，请检查网络后重试')
          : new Error('无法连接到更新服务器，请检查网络');
    } finally {
      window.clearTimeout(timer);
    }
  }

  throw lastError || new Error('检查更新失败，请稍后重试');
}

const PUBLIC_RELEASE_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedPublicRelease: { data: AppReleaseInfo; fetchedAt: number } | null = null;
let publicReleaseInFlight: Promise<AppReleaseInfo | null> | null = null;

/**
 * 供 Web 端下载弹窗懒加载最新 Release 资产直链（带 5 分钟内存缓存，失败静默返回 null 以回退到 GitHub Releases 页面）
 */
export async function fetchLatestPublicRelease(): Promise<AppReleaseInfo | null> {
  const now = Date.now();
  if (cachedPublicRelease && now - cachedPublicRelease.fetchedAt < PUBLIC_RELEASE_CACHE_TTL_MS) {
    return cachedPublicRelease.data;
  }
  if (publicReleaseInFlight) {
    return publicReleaseInFlight;
  }

  const sameOriginUrls: string[] = [];
  if (typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol)) {
    sameOriginUrls.push(`${window.location.origin.replace(/\/+$/, '')}/api/releases/latest`);
  }

  publicReleaseInFlight = fetchLatestRelease('win32', false, sameOriginUrls)
    .then((release) => {
      cachedPublicRelease = { data: release, fetchedAt: Date.now() };
      return release;
    })
    .catch(() => null)
    .finally(() => {
      publicReleaseInFlight = null;
    });

  return publicReleaseInFlight;
}

export async function checkForAppUpdate(options?: {
  manual?: boolean;
  silent?: boolean;
}): Promise<AppUpdateSnapshot> {
  const manual = Boolean(options?.manual);
  const silent = Boolean(options?.silent);

  if (!snapshot.supported) {
    return snapshot;
  }

  if (snapshot.status === 'downloading' || snapshot.status === 'installing') {
    if (manual) {
      emit({ modalOpen: true });
    }
    return snapshot;
  }

  if (checkInFlight) {
    return checkInFlight;
  }

  initAppUpdateRuntime();

  const run = async (): Promise<AppUpdateSnapshot> => {
    emit({
      status: 'checking',
      isManualCheck: manual,
      errorMessage: null,
      needsInstallPermission: false,
    });

    try {
      // Electron 优先走主进程 updater（自动整合 electron-updater 与兜底直链下载）
      if (snapshot.platform === 'electron' && window.ebbinghausDesktop?.updater) {
        const desktopState = await window.ebbinghausDesktop.updater.check({
          forceRefresh: manual,
          userInitiated: manual,
        });
        return emit(
          mapDesktopStateToPatch(desktopState, {
            allowAutoOpen: true,
            isManual: manual,
          })
        );
      }

      // Android 端（或 Electron 无 updater 桥接兜底）
      const assetTarget: 'android' | 'win32' | 'linux' | 'darwin' =
        snapshot.platform === 'android'
          ? 'android'
          : snapshot.electronPlatform === 'win32'
          ? 'win32'
          : snapshot.electronPlatform === 'darwin'
          ? 'darwin'
          : 'linux';

      const currentVersion =
        snapshot.platform === 'android'
          ? (await getAndroidNativeVersion()) || snapshot.currentVersion
          : snapshot.currentVersion;

      const release = await fetchLatestRelease(assetTarget, manual);

      if (!isUpdateAvailable(currentVersion, release.version)) {
        return emit({
          currentVersion,
          status: 'up-to-date',
          release,
          lastCheckedAt: Date.now(),
          errorMessage: null,
        });
      }

      const canNativeAndroid =
        snapshot.platform === 'android' &&
        isAndroidNativeUpdateAvailable() &&
        Boolean(release.matchedAsset?.downloadUrl);

      let restoredStatus: AppUpdateStatus = 'available';
      let restoredFilePath: string | null = null;
      let restoredProgress: AppUpdateProgress | null = null;

      if (canNativeAndroid && release.matchedAsset) {
        const saved = await getAndroidApkDownloadState(
          release.matchedAsset.name,
          release.matchedAsset.size
        );
        if (saved?.status === 'downloaded' && saved.filePath) {
          const total = saved.total || release.matchedAsset.size || saved.transferred;
          restoredStatus = 'downloaded';
          restoredFilePath = saved.filePath;
          restoredProgress = {
            percent: 100,
            transferred: saved.transferred || total,
            total,
            bytesPerSecond: 0,
          };
        } else if (saved?.status === 'partial' && saved.transferred > 0) {
          const total = saved.total || release.matchedAsset.size || 0;
          restoredProgress = {
            percent: total > 0 ? Math.min(99.5, (saved.transferred / total) * 100) : 0,
            transferred: saved.transferred,
            total,
            bytesPerSecond: 0,
          };
        }
      }

      const shouldNotify =
        !manual &&
        (restoredStatus === 'downloaded'
          ? lastNotifiedDownloadedVersion !== release.version
          : lastNotifiedAvailableVersion !== release.version) &&
        shouldAutoPresentUpdate({
          version: release.version,
          skippedVersion: readSkippedVersion(),
          remindLaterUntil: readRemindLaterUntil(),
        });
      if (shouldNotify) {
        if (restoredStatus === 'downloaded') {
          lastNotifiedDownloadedVersion = release.version;
        } else {
          lastNotifiedAvailableVersion = release.version;
        }
      }

      return emit({
        currentVersion,
        status: restoredStatus,
        mode: canNativeAndroid ? 'android-native' : 'external',
        release,
        progress: restoredProgress,
        downloadedFilePath: restoredFilePath,
        errorMessage: null,
        lastCheckedAt: Date.now(),
        modalOpen: manual,
        pendingNotice: shouldNotify
          ? {
              kind: restoredStatus === 'downloaded' ? 'downloaded' : 'available',
              version: release.version,
              nonce: Date.now(),
            }
          : snapshot.pendingNotice,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '检查更新失败，请稍后再试';
      return emit({
        status: silent ? 'idle' : 'error',
        errorMessage: silent ? null : message,
        lastCheckedAt: Date.now(),
      });
    } finally {
      checkInFlight = null;
    }
  };

  checkInFlight = run();
  return checkInFlight;
}

export async function runStartupAppUpdateCheck(): Promise<void> {
  if (lastSilentAutoCheckDone || !snapshot.supported) return;
  lastSilentAutoCheckDone = true;
  await checkForAppUpdate({ manual: false, silent: true });
}

export async function startAppUpdateDownload(): Promise<void> {
  if (!snapshot.supported || !snapshot.release) return;

  // Electron 主进程下载（支持 HTTP Range 断点续传）
  if (snapshot.platform === 'electron' && window.ebbinghausDesktop?.updater) {
    emit({
      status: 'downloading',
      errorMessage: null,
      progress: snapshot.progress
        ? { ...snapshot.progress, bytesPerSecond: 0 }
        : {
            percent: 0,
            transferred: 0,
            total: snapshot.release.matchedAsset?.size || 0,
            bytesPerSecond: 0,
          },
    });
    try {
      const nextState = await window.ebbinghausDesktop.updater.download();
      emit(mapDesktopStateToPatch(nextState, { isManual: true }));
    } catch (err) {
      emit({
        status: 'error',
        errorMessage: err instanceof Error ? err.message : '下载更新失败，请稍后重试',
      });
    }
    return;
  }

  // Android 原生下载 APK（支持 HTTP Range 断点续传）并自动调起系统安装
  if (snapshot.platform === 'android' && snapshot.mode === 'android-native') {
    const asset = snapshot.release.matchedAsset;
    if (!asset?.downloadUrl) {
      openUpdateReleasePage();
      return;
    }

    emit({
      status: 'downloading',
      errorMessage: null,
      needsInstallPermission: false,
      progress: snapshot.progress
        ? { ...snapshot.progress, bytesPerSecond: 0 }
        : {
            percent: 0,
            transferred: 0,
            total: asset.size || 0,
            bytesPerSecond: 0,
          },
    });

    try {
      const result = await downloadAndroidApk(
        asset.downloadUrl,
        asset.name,
        asset.size,
        snapshot.release.version
      );
      const notifyInBackground =
        !snapshot.modalOpen && lastNotifiedDownloadedVersion !== snapshot.release.version;
      if (notifyInBackground) {
        lastNotifiedDownloadedVersion = snapshot.release.version;
      }
      emit({
        status: 'downloaded',
        downloadedFilePath: result.filePath,
        progress: {
          percent: 100,
          transferred: result.size || asset.size || 0,
          total: result.size || asset.size || 0,
          bytesPerSecond: 0,
        },
        errorMessage: null,
        ...(notifyInBackground
          ? {
              pendingNotice: {
                kind: 'downloaded',
                version: snapshot.release.version,
                nonce: Date.now(),
              },
            }
          : {}),
      });
      // 仅当更新弹窗处于打开态时立刻调起系统安装器；后台下载完成时交给通知点击触发，避免打断背词
      if (snapshot.modalOpen) {
        await installAppUpdate();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'APK 下载失败，请重试或前往浏览器下载';
      const saved = await getAndroidApkDownloadState(asset.name, asset.size);
      const preservedProgress: AppUpdateProgress | null =
        saved?.status === 'partial' && saved.transferred > 0
          ? {
              percent:
                (saved.total || asset.size) > 0
                  ? Math.min(99.5, (saved.transferred / (saved.total || asset.size)) * 100)
                  : snapshot.progress?.percent ?? 0,
              transferred: saved.transferred,
              total: saved.total || asset.size || snapshot.progress?.total || 0,
              bytesPerSecond: 0,
            }
          : snapshot.progress && snapshot.progress.transferred > 0
          ? { ...snapshot.progress, bytesPerSecond: 0 }
          : null;

      // 主动暂停/取消不作为错误提示，保留断点进度
      if (/cancel|取消|暂停/i.test(msg)) {
        emit({
          status: 'available',
          progress: preservedProgress,
          errorMessage: null,
        });
        return;
      }
      emit({
        status: 'error',
        progress: preservedProgress,
        errorMessage: msg,
      });
    }
    return;
  }

  // 兜底：外部浏览器打开安装包直链或 GitHub Release 页面
  openUpdateReleasePage();
}

export async function cancelAppUpdateDownload(): Promise<void> {
  if (snapshot.status !== 'downloading') return;
  if (snapshot.platform === 'electron' && window.ebbinghausDesktop?.updater) {
    try {
      const nextState = await window.ebbinghausDesktop.updater.cancelDownload();
      emit(mapDesktopStateToPatch(nextState));
      return;
    } catch {
      // fallback
    }
  }
  if (snapshot.platform === 'android') {
    await cancelAndroidApkDownload();
    const asset = snapshot.release?.matchedAsset;
    const saved = asset ? await getAndroidApkDownloadState(asset.name, asset.size) : null;
    const preserved: AppUpdateProgress | null =
      saved?.status === 'partial' && saved.transferred > 0
        ? {
            percent:
              (saved.total || asset?.size || 0) > 0
                ? Math.min(99.5, (saved.transferred / (saved.total || asset?.size || 1)) * 100)
                : snapshot.progress?.percent ?? 0,
            transferred: saved.transferred,
            total: saved.total || asset?.size || snapshot.progress?.total || 0,
            bytesPerSecond: 0,
          }
        : snapshot.progress && snapshot.progress.transferred > 0
        ? { ...snapshot.progress, bytesPerSecond: 0 }
        : null;
    emit({
      status: 'available',
      progress: preserved,
      errorMessage: null,
    });
    return;
  }
  emit({
    status: 'available',
    progress:
      snapshot.progress && snapshot.progress.transferred > 0
        ? { ...snapshot.progress, bytesPerSecond: 0 }
        : null,
    errorMessage: null,
  });
}

export async function installAppUpdate(): Promise<{ ok: boolean; needsPermission?: boolean; error?: string }> {
  if (snapshot.platform === 'electron' && window.ebbinghausDesktop?.updater) {
    if (snapshot.mode === 'electron-auto') {
      emit({ status: 'installing', errorMessage: null });
      const res = await window.ebbinghausDesktop.updater.installAndRestart();
      if (!res.ok) {
        emit({
          status: 'error',
          errorMessage: res.error || '启动安装失败，请尝试重新下载或手动前往 Releases 安装',
        });
      }
      return res;
    }
    const res = await window.ebbinghausDesktop.updater.openDownloadedFile();
    if (!res.ok) {
      emit({
        status: 'error',
        errorMessage: res.error || '无法自动打开安装包，请点击打开目录手动安装',
      });
    }
    return res;
  }

  if (snapshot.platform === 'android' && snapshot.downloadedFilePath) {
    try {
      // 若当前已知缺少安装权限，先复查一次；仍未授权则直接跳系统设置，返回后自动续装
      if (snapshot.needsInstallPermission) {
        const granted = await canAndroidInstallPackages();
        if (!granted) {
          awaitingInstallPermissionReturn = true;
          await openAndroidInstallPermissionSettings();
          return { ok: false, needsPermission: true };
        }
      }

      emit({ status: 'installing', errorMessage: null, needsInstallPermission: false });
      const res = await installAndroidApk(snapshot.downloadedFilePath);
      if (res.needsPermission) {
        emit({
          status: 'downloaded',
          needsInstallPermission: true,
        });
        return { ok: false, needsPermission: true };
      }
      awaitingInstallPermissionReturn = false;
      emit({
        status: 'downloaded',
        needsInstallPermission: false,
      });
      return { ok: res.launched };
    } catch (err) {
      awaitingInstallPermissionReturn = false;
      const msg = err instanceof Error ? err.message : '调起系统安装器失败，请尝试浏览器下载安装';
      emit({
        status: 'error',
        errorMessage: msg,
      });
      return { ok: false, error: msg };
    }
  }

  openUpdateReleasePage();
  return { ok: true };
}

export async function openAndroidUnknownSourcesSettings(): Promise<void> {
  if (snapshot.platform !== 'android') return;
  await openAndroidInstallPermissionSettings();
}

export async function revealDesktopDownloadedFile(): Promise<void> {
  if (snapshot.platform === 'electron' && window.ebbinghausDesktop?.updater) {
    await window.ebbinghausDesktop.updater.showDownloadedInFolder();
  }
}

export async function openDesktopDownloadedFile(): Promise<{ ok: boolean; error?: string }> {
  if (snapshot.platform === 'electron' && window.ebbinghausDesktop?.updater) {
    const res = await window.ebbinghausDesktop.updater.openDownloadedFile();
    if (!res.ok) {
      emit({
        status: 'error',
        errorMessage: res.error || '无法自动打开安装包，请点击「在文件夹中显示」后手动安装',
      });
    }
    return res;
  }
  return { ok: false, error: '当前平台不支持直接打开本地安装包' };
}

export function openUpdateReleasePage(): void {
  if (typeof window === 'undefined') return;
  const targetUrl =
    snapshot.release?.matchedAsset?.downloadUrl ||
    snapshot.release?.htmlUrl ||
    GITHUB_RELEASES_URL;
  window.open(targetUrl, '_blank', 'noopener,noreferrer');
}

export function openUpdateModal(): void {
  if (!snapshot.supported) return;
  emit({ modalOpen: true, pendingNotice: null });
}

export function clearPendingUpdateNotice(): void {
  if (!snapshot.pendingNotice) return;
  emit({ pendingNotice: null });
}

export function closeUpdateModal(): void {
  emit({ modalOpen: false });
}

export function remindLaterUpdate(): void {
  writeRemindLaterUntil(Date.now() + REMIND_LATER_COOLDOWN_MS);
  emit({ modalOpen: false });
}

export function skipAvailableVersion(): void {
  const version = snapshot.release?.version;
  if (version) {
    writeSkippedVersion(version);
  }
  emit({
    skippedVersion: version || snapshot.skippedVersion,
    modalOpen: false,
  });
}

export function clearSkippedVersion(): void {
  writeSkippedVersion(null);
  writeRemindLaterUntil(null);
  emit({ skippedVersion: null });
}
