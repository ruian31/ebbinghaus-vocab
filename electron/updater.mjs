import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Readable } from 'node:stream';
import { handleReleaseProxyRequest } from '../worker/release-proxy.mjs';

const GITHUB_OWNER = 'ruian31';
const GITHUB_REPO = 'ebbinghaus-vocab';
const DEFAULT_RELEASE_PROXY_URL = 'https://app.ebbinghaus-vocab.workers.dev/api/releases/latest';
const GITHUB_RELEASES_PAGE = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const CHECK_TIMEOUT_MS = 12_000;
const PROGRESS_EMIT_INTERVAL_MS = 120;

const require = createRequire(import.meta.url);

export function parseDesktopSemver(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^v/i, '').split('+')[0] || '';
  if (!cleaned) return null;
  const [corePart, ...preParts] = cleaned.split('-');
  const match = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(corePart || '');
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2] ?? 0);
  const patch = Number(match[3] ?? 0);
  const preJoined = preParts.join('-').trim();
  const prerelease = preJoined ? preJoined.split('.').filter(Boolean) : [];
  return { major, minor, patch, prerelease };
}

export function compareDesktopSemver(a, b) {
  const pa = parseDesktopSemver(a);
  const pb = parseDesktopSemver(b);
  if (!pa || !pb) return 0;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;
  if (pb.prerelease.length === 0) return -1;
  const len = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < len; i++) {
    const ai = pa.prerelease[i];
    const bi = pb.prerelease[i];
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

export function extractReleaseNotesText(releaseNotes) {
  if (!releaseNotes) return '';
  if (typeof releaseNotes === 'string') return releaseNotes;
  if (Array.isArray(releaseNotes)) {
    return releaseNotes
      .map((item) => {
        if (!item) return '';
        if (typeof item === 'string') return item;
        const ver = typeof item.version === 'string' ? `### v${item.version}\n` : '';
        const note = typeof item.note === 'string' ? item.note : '';
        return `${ver}${note}`.trim();
      })
      .filter(Boolean)
      .join('\n\n');
  }
  return '';
}

export function pickDesktopAsset(assets, platform = process.platform) {
  if (!Array.isArray(assets) || assets.length === 0) return null;
  if (platform === 'win32') {
    return (
      assets.find((a) => /-win-x64-setup\.exe$/i.test(a.name)) ||
      assets.find((a) => /\.exe$/i.test(a.name) && !/blockmap/i.test(a.name)) ||
      null
    );
  }
  if (platform === 'linux') {
    return (
      assets.find((a) => /\.deb$/i.test(a.name)) ||
      assets.find((a) => /\.AppImage$/i.test(a.name)) ||
      null
    );
  }
  if (platform === 'darwin') {
    return (
      assets.find((a) => /\.dmg$/i.test(a.name)) ||
      assets.find((a) => /-mac.*\.zip$/i.test(a.name)) ||
      null
    );
  }
  return null;
}

function normalizeMetadata(raw, platform) {
  if (!raw || typeof raw !== 'object') return null;
  const tagName =
    typeof raw.tagName === 'string' && raw.tagName.trim()
      ? raw.tagName.trim()
      : typeof raw.tag_name === 'string' && raw.tag_name.trim()
      ? raw.tag_name.trim()
      : '';
  const version =
    typeof raw.version === 'string' && raw.version.trim()
      ? raw.version.trim().replace(/^v/i, '')
      : tagName.replace(/^v/i, '').trim();
  if (!version) return null;

  const assets = Array.isArray(raw.assets)
    ? raw.assets
        .filter((a) => a && typeof a === 'object')
        .map((a) => ({
          name: typeof a.name === 'string' ? a.name.trim() : '',
          size: typeof a.size === 'number' && Number.isFinite(a.size) ? a.size : 0,
          downloadUrl:
            typeof a.downloadUrl === 'string'
              ? a.downloadUrl.trim()
              : typeof a.browser_download_url === 'string'
              ? a.browser_download_url.trim()
              : '',
        }))
        .filter((a) => a.name && /^https?:\/\//i.test(a.downloadUrl))
    : [];

  const matched = pickDesktopAsset(assets, platform);
  const htmlUrl =
    typeof raw.htmlUrl === 'string' && /^https?:\/\//i.test(raw.htmlUrl)
      ? raw.htmlUrl
      : typeof raw.html_url === 'string' && /^https?:\/\//i.test(raw.html_url)
      ? raw.html_url
      : tagName
      ? `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/tag/${encodeURIComponent(tagName)}`
      : GITHUB_RELEASES_PAGE;

  return {
    version,
    tagName: tagName || `v${version}`,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : tagName || `v${version}`,
    notes: typeof raw.body === 'string' ? raw.body : '',
    publishedAt:
      typeof raw.publishedAt === 'string'
        ? raw.publishedAt
        : typeof raw.published_at === 'string'
        ? raw.published_at
        : '',
    htmlUrl,
    assetName: matched?.name,
    assetSize: matched?.size,
    assetUrl: matched?.downloadUrl,
  };
}

function sanitizeFilename(rawName, fallbackName) {
  const base = path.basename(String(rawName || '')).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base || fallbackName;
}

function loadElectronUpdaterModule() {
  try {
    return require('electron-updater');
  } catch {
    return null;
  }
}

async function fetchReleaseMetadata(platform, forceRefresh = false) {
  const query = forceRefresh ? '?refresh=1' : '';
  const proxyUrl = `${DEFAULT_RELEASE_PROXY_URL}${query}`;
  let lastError = null;

  // 1. 优先请求 Cloudflare Worker 边缘缓存接口（跳过未部署时返回的 SPA HTML）
  {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
    try {
      const res = await fetch(proxyUrl, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'ebbinghaus-vocab-desktop/1.0',
        },
        signal: controller.signal,
      });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && contentType.includes('application/json')) {
        const raw = await res.json();
        const parsed = normalizeMetadata(raw, platform);
        if (parsed) return parsed;
      }
    } catch (err) {
      lastError = err;
    } finally {
      clearTimeout(timer);
    }
  }

  // 2. 复用内置 release-proxy（自动尝试 GitHub API，并在 403/限流时无缝切到无限流 Web 端点兜底）
  try {
    const localReq = new Request(`http://localhost/api/releases/latest${query}`, {
      method: 'GET',
    });
    const localRes = await handleReleaseProxyRequest(localReq, {
      allowLocalhost: true,
      rateLimit: false,
    });
    if (localRes.ok) {
      const raw = await localRes.json();
      const parsed = normalizeMetadata(raw, platform);
      if (parsed) return parsed;
    } else {
      const errBody = await localRes.json().catch(() => null);
      const errMsg = errBody?.error?.message;
      lastError = new Error(errMsg || `版本服务返回异常（HTTP ${localRes.status}）`);
    }
  } catch (err) {
    lastError =
      err && typeof err === 'object' && err.name === 'AbortError'
        ? new Error('检查更新超时，请稍后再试')
        : new Error('无法连接到更新服务器，请检查网络');
  }

  throw lastError instanceof Error ? lastError : new Error('检查更新失败，请稍后重试');
}

/**
 * 创建 Electron 桌面端更新管理器：
 * - 优先使用 electron-updater（Windows NSIS / 已上传 yml 的 Linux .deb）实现应用内下载 + 自动安装重启；
 * - 若 Release 缺少 yml 元数据或运行于开发环境，自动降级为内置直链进度下载 + 一键打开安装包。
 */
export function createDesktopUpdater({
  app,
  shell,
  getMainWindow,
  onBeforeQuitForUpdate,
}) {
  const platform = process.platform;
  const isPackaged = Boolean(app.isPackaged);
  const updaterMod = isPackaged ? loadElectronUpdaterModule() : null;
  const autoUpdater = updaterMod?.autoUpdater ?? null;
  const CancellationToken = updaterMod?.CancellationToken ?? null;

  let state = {
    status: 'idle',
    mode: autoUpdater ? 'electron-auto' : 'electron-direct',
    currentVersion: app.getVersion(),
    platform,
    isPackaged,
    userInitiated: false,
    release: null,
    progress: null,
    downloadedFilePath: null,
    errorMessage: null,
  };

  let activeCancellationToken = null;
  let directAbortController = null;
  let lastProgressEmitAt = 0;

  function broadcastState() {
    const win = getMainWindow();
    if (win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
      win.webContents.send('desktop:update-state', state);
    }
  }

  function setState(patch) {
    state = { ...state, ...patch };
    broadcastState();
    return state;
  }

  if (autoUpdater) {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;
    autoUpdater.logger = null;

    autoUpdater.on('download-progress', (info) => {
      const now = Date.now();
      const percent = Math.max(0, Math.min(100, Number(info?.percent) || 0));
      if (percent < 100 && now - lastProgressEmitAt < PROGRESS_EMIT_INTERVAL_MS) {
        return;
      }
      lastProgressEmitAt = now;
      setState({
        status: 'downloading',
        mode: 'electron-auto',
        progress: {
          percent,
          transferred: Math.max(0, Number(info?.transferred) || 0),
          total: Math.max(0, Number(info?.total) || 0),
          bytesPerSecond: Math.max(0, Number(info?.bytesPerSecond) || 0),
        },
        errorMessage: null,
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      activeCancellationToken = null;
      const total = state.progress?.total || state.release?.assetSize || 0;
      setState({
        status: 'downloaded',
        mode: 'electron-auto',
        downloadedFilePath: typeof info?.downloadedFile === 'string' ? info.downloadedFile : null,
        progress: {
          percent: 100,
          transferred: total,
          total,
          bytesPerSecond: 0,
        },
        errorMessage: null,
      });
    });

    autoUpdater.on('error', (err) => {
      if (state.mode !== 'electron-auto') return;
      if (state.status !== 'downloading') return;
      activeCancellationToken = null;
      const msg = err instanceof Error ? err.message : String(err || '自动更新下载失败');
      if (/cancel/i.test(msg)) {
        setState({
          status: 'available',
          progress: null,
          errorMessage: null,
        });
        return;
      }
      setState({
        status: 'error',
        errorMessage: `自动更新下载失败：${msg}`,
      });
    });
  }

  async function check(options = {}) {
    if (state.status === 'downloading') {
      return state;
    }

    const currentVersion = app.getVersion();
    const forceRefresh = Boolean(options?.forceRefresh);
    const userInitiated = Boolean(options?.userInitiated);
    setState({
      status: 'checking',
      currentVersion,
      userInitiated,
      errorMessage: null,
    });

    // 1. 先查轻量边缘缓存版本清单（速度快、不限流、附完整 Release Notes）
    let metadata = null;
    let metadataError = null;
    try {
      metadata = await fetchReleaseMetadata(platform, forceRefresh);
    } catch (err) {
      metadataError = err;
    }

    if (metadata && compareDesktopSemver(metadata.version, currentVersion) <= 0) {
      return setState({
        status: 'not-available',
        currentVersion,
        release: metadata,
        progress: null,
        errorMessage: null,
      });
    }

    // 2. 尝试通过 electron-updater 检查可自动安装更新（依赖 latest.yml / latest-linux.yml）
    if (autoUpdater) {
      try {
        const result = await autoUpdater.checkForUpdates();
        const updateInfo = result?.updateInfo;
        const autoVersion =
          typeof updateInfo?.version === 'string' ? updateInfo.version.trim() : '';

        if (autoVersion && compareDesktopSemver(autoVersion, currentVersion) > 0) {
          const fallbackNotes = extractReleaseNotesText(updateInfo?.releaseNotes);
          const mergedRelease = {
            version: autoVersion,
            tagName: metadata?.tagName || `v${autoVersion}`,
            name: metadata?.name || updateInfo?.releaseName || `v${autoVersion}`,
            notes: metadata?.notes || fallbackNotes,
            publishedAt: metadata?.publishedAt || updateInfo?.releaseDate || '',
            htmlUrl:
              metadata?.htmlUrl ||
              `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/tag/v${encodeURIComponent(autoVersion)}`,
            assetName: metadata?.assetName || updateInfo?.files?.[0]?.url,
            assetSize: metadata?.assetSize || updateInfo?.files?.[0]?.size || 0,
            assetUrl: metadata?.assetUrl,
          };

          return setState({
            status: 'available',
            mode: 'electron-auto',
            currentVersion,
            release: mergedRelease,
            progress: null,
            downloadedFilePath: null,
            errorMessage: null,
          });
        }

        if (!metadata) {
          return setState({
            status: 'not-available',
            currentVersion,
            release: null,
            progress: null,
            errorMessage: null,
          });
        }
      } catch {
        // 若 Release 未附带 latest.yml / latest-linux.yml，继续降级到直链进度下载模式
      }
    }

    // 3. 降级模式：发现新版本但无法走 electron-updater，改用主进程内置进度下载
    if (metadata && compareDesktopSemver(metadata.version, currentVersion) > 0) {
      return setState({
        status: 'available',
        mode: 'electron-direct',
        currentVersion,
        release: metadata,
        progress: null,
        downloadedFilePath: null,
        errorMessage: null,
      });
    }

    const message =
      metadataError instanceof Error ? metadataError.message : '检查更新失败，请检查网络连接';
    return setState({
      status: 'error',
      currentVersion,
      errorMessage: message,
    });
  }

  async function downloadViaDirectUrl() {
    const release = state.release;
    const downloadUrl = release?.assetUrl;
    if (!downloadUrl) {
      return setState({
        status: 'error',
        errorMessage: '未找到适用于当前系统的安装包附件，请前往 GitHub Releases 手动下载',
      });
    }

    const defaultExt = platform === 'win32' ? '.exe' : platform === 'darwin' ? '.dmg' : '.deb';
    const filename = sanitizeFilename(
      release.assetName,
      `ebbinghaus-vocab-${release.version}${defaultExt}`
    );
    const downloadsDir = app.getPath('downloads');
    const targetPath = path.join(downloadsDir, filename);
    const tempPath = `${targetPath}.part`;

    directAbortController = new AbortController();
    const startTime = Date.now();
    lastProgressEmitAt = 0;

    setState({
      status: 'downloading',
      mode: 'electron-direct',
      downloadedFilePath: null,
      errorMessage: null,
      progress: {
        percent: 0,
        transferred: 0,
        total: release.assetSize || 0,
        bytesPerSecond: 0,
      },
    });

    try {
      const response = await fetch(downloadUrl, {
        method: 'GET',
        redirect: 'follow',
        headers: { 'User-Agent': 'ebbinghaus-vocab-desktop/1.0' },
        signal: directAbortController.signal,
      });

      if (!response.ok || !response.body) {
        throw new Error(`下载安装包失败（HTTP ${response.status}）`);
      }

      const contentLength = Number(response.headers.get('content-length') || '0');
      const total =
        Number.isFinite(contentLength) && contentLength > 0
          ? contentLength
          : release.assetSize || 0;

      fs.mkdirSync(downloadsDir, { recursive: true });
      const fileStream = fs.createWriteStream(tempPath);
      const nodeReadable = Readable.fromWeb(response.body);

      let transferred = 0;
      await new Promise((resolve, reject) => {
        nodeReadable.on('data', (chunk) => {
          transferred += chunk.length;
          const now = Date.now();
          if (now - lastProgressEmitAt >= PROGRESS_EMIT_INTERVAL_MS) {
            lastProgressEmitAt = now;
            const elapsedSec = Math.max(0.2, (now - startTime) / 1000);
            const percent =
              total > 0 ? Math.min(99.5, (transferred / total) * 100) : 0;
            setState({
              status: 'downloading',
              progress: {
                percent,
                transferred,
                total,
                bytesPerSecond: Math.round(transferred / elapsedSec),
              },
            });
          }
        });
        nodeReadable.on('error', reject);
        fileStream.on('error', reject);
        fileStream.on('finish', resolve);
        nodeReadable.pipe(fileStream);
      });

      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }
      fs.renameSync(tempPath, targetPath);

      directAbortController = null;
      return setState({
        status: 'downloaded',
        mode: 'electron-direct',
        downloadedFilePath: targetPath,
        progress: {
          percent: 100,
          transferred: transferred || total,
          total: transferred || total,
          bytesPerSecond: 0,
        },
        errorMessage: null,
      });
    } catch (err) {
      directAbortController = null;
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {
        // ignore cleanup failure
      }
      const isAbort = err && typeof err === 'object' && err.name === 'AbortError';
      if (isAbort) {
        return setState({
          status: 'available',
          progress: null,
          errorMessage: null,
        });
      }
      return setState({
        status: 'error',
        errorMessage:
          err instanceof Error ? err.message : '安装包下载中断，请重试或前往浏览器下载',
      });
    }
  }

  async function download() {
    if (state.status === 'downloading') return state;
    if (!state.release) {
      return setState({
        status: 'error',
        errorMessage: '请先检查更新后再下载',
      });
    }

    if (state.mode === 'electron-auto' && autoUpdater) {
      setState({
        status: 'downloading',
        errorMessage: null,
        progress: {
          percent: 0,
          transferred: 0,
          total: state.release.assetSize || 0,
          bytesPerSecond: 0,
        },
      });
      try {
        activeCancellationToken = CancellationToken ? new CancellationToken() : null;
        await autoUpdater.downloadUpdate(activeCancellationToken || undefined);
        return state;
      } catch (err) {
        activeCancellationToken = null;
        const msg = err instanceof Error ? err.message : String(err || '下载失败');
        if (/cancel/i.test(msg)) {
          return setState({
            status: 'available',
            progress: null,
            errorMessage: null,
          });
        }
        // 若自动更新包下载异常且有明确直链附件，保留报错供用户重试或切换
        return setState({
          status: 'error',
          errorMessage: `自动更新下载失败：${msg}`,
        });
      }
    }

    return downloadViaDirectUrl();
  }

  async function cancelDownload() {
    if (activeCancellationToken) {
      try {
        activeCancellationToken.cancel();
      } catch {
        // ignore
      }
      activeCancellationToken = null;
    }
    if (directAbortController) {
      try {
        directAbortController.abort();
      } catch {
        // ignore
      }
      directAbortController = null;
    }
    return setState({
      status: state.release ? 'available' : 'idle',
      progress: null,
      errorMessage: null,
    });
  }

  async function installAndRestart() {
    if (state.mode !== 'electron-auto' || !autoUpdater) {
      return openDownloadedFile();
    }
    if (state.status !== 'downloaded') {
      return { ok: false, error: '更新包尚未下载完成' };
    }
    try {
      if (typeof onBeforeQuitForUpdate === 'function') {
        onBeforeQuitForUpdate();
      }
      // 稍延后一个事件循环让 IPC 返回后再退出重启，避免渲染进程 Promise 悬空
      setTimeout(() => {
        autoUpdater.quitAndInstall(false, true);
      }, 150);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : '启动自动安装失败',
      };
    }
  }

  async function openDownloadedFile() {
    if (!state.downloadedFilePath || !fs.existsSync(state.downloadedFilePath)) {
      return { ok: false, error: '未找到已下载的安装包文件，请重新下载' };
    }
    const errMsg = await shell.openPath(state.downloadedFilePath);
    if (errMsg) {
      return { ok: false, error: errMsg };
    }
    return { ok: true };
  }

  async function showDownloadedInFolder() {
    if (state.downloadedFilePath && fs.existsSync(state.downloadedFilePath)) {
      shell.showItemInFolder(state.downloadedFilePath);
      return { ok: true };
    }
    return { ok: false };
  }

  return {
    getState: () => state,
    check,
    download,
    cancelDownload,
    installAndRestart,
    openDownloadedFile,
    showDownloadedInFolder,
  };
}
