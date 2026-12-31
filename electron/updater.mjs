import crypto from 'node:crypto';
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

export function parseContentRangeTotal(contentRange) {
  if (!contentRange || typeof contentRange !== 'string') return 0;
  const match = /\/(\d+)\s*$/.exec(contentRange.trim());
  if (!match) return 0;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function formatDesktopInstallError(err, platform = process.platform) {
  const raw = (err instanceof Error ? err.message : String(err || '')).trim();
  if (platform === 'linux') {
    if (/exited with code 126|dismiss|cancel|not authorized/i.test(raw)) {
      return '已取消管理员授权，未执行安装；可点击「重试安装」，或点击「打开安装包」/「在文件夹中显示」手动安装';
    }
    if (/exited with code 127|no authentication agent|pkexec/i.test(raw)) {
      return '当前桌面环境未启用图形授权代理（Polkit），无法自动提权安装 .deb；可点击「打开安装包」或「在文件夹中显示」，在终端执行 sudo dpkg -i 完成升级';
    }
    if (/\bdpkg\b|\bapt(?:-get)?\b/i.test(raw)) {
      return '系统包管理器安装失败，请点击「在文件夹中显示」后在终端执行 sudo apt install 手动安装';
    }
  }
  return raw ? `启动自动安装失败：${raw}` : '启动自动安装失败，请重试或手动打开安装包';
}

/**
 * 通用 HTTP Range 断点续传下载器（供桌面端自动更新预缓存与直链安装包下载复用）
 */
export async function downloadFileResumable({
  url,
  targetPath,
  expectedSize = 0,
  signal,
  fetchImpl = fetch,
  onProgress,
}) {
  const dir = path.dirname(targetPath);
  const tempPath = `${targetPath}.part`;
  fs.mkdirSync(dir, { recursive: true });

  // 若目标文件已存在且长度匹配，直接复用
  if (fs.existsSync(targetPath)) {
    const existingFinal = fs.statSync(targetPath).size;
    if (existingFinal > 0 && (expectedSize <= 0 || existingFinal === expectedSize)) {
      onProgress?.({
        percent: 100,
        transferred: existingFinal,
        total: existingFinal,
        bytesPerSecond: 0,
      });
      return { filePath: targetPath, size: existingFinal, resumed: false, cached: true };
    }
  }

  let existingBytes = fs.existsSync(tempPath) ? fs.statSync(tempPath).size : 0;
  if (expectedSize > 0 && existingBytes >= expectedSize) {
    try {
      fs.unlinkSync(tempPath);
    } catch {
      // ignore
    }
    existingBytes = 0;
  }

  const doRequest = (rangeStart) =>
    fetchImpl(url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': 'ebbinghaus-vocab-desktop/1.0',
        ...(rangeStart > 0 ? { Range: `bytes=${rangeStart}-` } : {}),
      },
      signal,
    });

  let response = await doRequest(existingBytes);
  // 416 Range Not Satisfiable：本地 .part 长度越界，清空后从头重下一次
  if (response.status === 416 && existingBytes > 0) {
    try {
      fs.unlinkSync(tempPath);
    } catch {
      // ignore
    }
    existingBytes = 0;
    response = await doRequest(0);
  }

  if ((response.status !== 200 && response.status !== 206) || !response.body) {
    throw new Error(`下载安装包失败（HTTP ${response.status}）`);
  }

  const isResume = response.status === 206 && existingBytes > 0;
  const startOffset = isResume ? existingBytes : 0;
  const contentLength = Number(response.headers.get('content-length') || '0');
  let total = 0;
  if (isResume) {
    const rangeTotal = parseContentRangeTotal(response.headers.get('content-range'));
    if (rangeTotal > 0) {
      total = rangeTotal;
    } else if (Number.isFinite(contentLength) && contentLength > 0) {
      total = startOffset + contentLength;
    } else {
      total = expectedSize;
    }
  } else {
    total = Number.isFinite(contentLength) && contentLength > 0 ? contentLength : expectedSize;
  }

  const startTime = Date.now();
  let lastEmitAt = 0;
  let transferred = startOffset;
  let sessionTransferred = 0;

  if (startOffset > 0 && total > 0) {
    onProgress?.({
      percent: Math.min(99.5, (startOffset / total) * 100),
      transferred: startOffset,
      total,
      bytesPerSecond: 0,
    });
  }

  const fileStream = fs.createWriteStream(tempPath, {
    flags: isResume ? 'a' : 'w',
  });
  const nodeReadable = Readable.fromWeb(response.body);

  try {
    await new Promise((resolve, reject) => {
      const handleAbort = () => {
        nodeReadable.destroy();
        fileStream.end(() => {
          const abortErr = new Error('下载已暂停');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      };

      if (signal) {
        if (signal.aborted) {
          handleAbort();
          return;
        }
        signal.addEventListener('abort', handleAbort, { once: true });
      }

      const cleanupListeners = () => {
        if (signal) {
          signal.removeEventListener('abort', handleAbort);
        }
      };

      nodeReadable.on('data', (chunk) => {
        transferred += chunk.length;
        sessionTransferred += chunk.length;
        const now = Date.now();
        if (now - lastEmitAt >= PROGRESS_EMIT_INTERVAL_MS) {
          lastEmitAt = now;
          const elapsedSec = Math.max(0.2, (now - startTime) / 1000);
          const percent = total > 0 ? Math.min(99.5, (transferred / total) * 100) : 0;
          onProgress?.({
            percent,
            transferred,
            total,
            bytesPerSecond: Math.round(sessionTransferred / elapsedSec),
          });
        }
      });

      nodeReadable.on('error', (err) => {
        cleanupListeners();
        fileStream.end(() => reject(err));
      });
      fileStream.on('error', (err) => {
        cleanupListeners();
        reject(err);
      });
      fileStream.on('finish', () => {
        cleanupListeners();
        resolve();
      });

      nodeReadable.pipe(fileStream);
    });
  } catch (err) {
    // 刻意保留 tempPath（.part），支持暂停/断网后继续从断点续传
    throw err;
  }

  if (fs.existsSync(targetPath)) {
    fs.unlinkSync(targetPath);
  }
  fs.renameSync(tempPath, targetPath);

  const finalSize = fs.statSync(targetPath).size;
  onProgress?.({
    percent: 100,
    transferred: finalSize,
    total: finalSize,
    bytesPerSecond: 0,
  });

  return { filePath: targetPath, size: finalSize, resumed: isResume, cached: false };
}

function computeFileSha512Base64(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha512');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('base64')));
  });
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
 * - 优先使用 electron-updater（Windows NSIS / 已上传 yml 的 Linux .deb）实现自动校验、安装与重启；
 * - 两种模式均采用 HTTP Range 断点续传，暂停/断网/重启 App 后再次点击均可从上次进度继续下载。
 */
export function createDesktopUpdater({
  app,
  shell,
  getMainWindow,
  onBeforeQuitForUpdate,
  onCancelQuitForUpdate,
  autoUpdaterOverride,
  platformOverride,
  isPackagedOverride,
}) {
  const platform = platformOverride ?? process.platform;
  const isPackaged = isPackagedOverride ?? Boolean(app.isPackaged);
  const updaterMod = autoUpdaterOverride ? null : isPackaged ? loadElectronUpdaterModule() : null;
  const autoUpdater = autoUpdaterOverride ?? updaterMod?.autoUpdater ?? null;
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
  let activeAbortController = null;
  let autoUpdateContext = null; // { fileName, sha512, size, isAdminRightsRequired, downloadUrl }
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

  function resolveDirectTargetPath(release) {
    const defaultExt = platform === 'win32' ? '.exe' : platform === 'darwin' ? '.dmg' : '.deb';
    const filename = sanitizeFilename(
      release?.assetName,
      `ebbinghaus-vocab-${release?.version || 'latest'}${defaultExt}`
    );
    return path.join(app.getPath('downloads'), filename);
  }

  function resolveAutoStagingPath(fileName) {
    const stagingDir = path.join(app.getPath('userData'), 'update-downloads');
    return path.join(stagingDir, sanitizeFilename(fileName, 'update-installer'));
  }

  function cleanupStaleStagingFiles(stagingDir, keepBaseName) {
    try {
      if (!fs.existsSync(stagingDir)) return;
      const keepPart = `${keepBaseName}.part`;
      for (const name of fs.readdirSync(stagingDir)) {
        if (name === keepBaseName || name === keepPart) continue;
        try {
          fs.unlinkSync(path.join(stagingDir, name));
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
  }

  function readSavedProgressForTarget(targetPath, expectedSize = 0) {
    const tempPath = `${targetPath}.part`;
    if (fs.existsSync(targetPath)) {
      const size = fs.statSync(targetPath).size;
      if (size > 0 && (expectedSize <= 0 || size === expectedSize)) {
        return {
          kind: 'downloaded',
          filePath: targetPath,
          progress: { percent: 100, transferred: size, total: size, bytesPerSecond: 0 },
        };
      }
    }
    if (fs.existsSync(tempPath)) {
      const partialSize = fs.statSync(tempPath).size;
      if (partialSize > 0 && (expectedSize <= 0 || partialSize < expectedSize)) {
        const total = expectedSize > 0 ? expectedSize : 0;
        const percent = total > 0 ? Math.min(99.5, (partialSize / total) * 100) : 0;
        return {
          kind: 'partial',
          filePath: null,
          progress: { percent, transferred: partialSize, total, bytesPerSecond: 0 },
        };
      }
    }
    return { kind: 'none', filePath: null, progress: null };
  }

  async function findValidPendingAutoUpdate(ctx) {
    if (!autoUpdater || !ctx?.fileName || !ctx?.sha512) return null;
    if (typeof autoUpdater.getOrCreateDownloadHelper !== 'function') return null;
    try {
      const helper = await autoUpdater.getOrCreateDownloadHelper();
      const pendingDir = helper?.cacheDirForPendingUpdate;
      if (!pendingDir) return null;
      const infoPath = path.join(pendingDir, 'update-info.json');
      if (!fs.existsSync(infoPath)) return null;
      const cachedInfo = JSON.parse(fs.readFileSync(infoPath, 'utf8'));
      if (cachedInfo?.fileName !== ctx.fileName || cachedInfo?.sha512 !== ctx.sha512) {
        return null;
      }
      const pendingFile = path.join(pendingDir, ctx.fileName);
      if (!fs.existsSync(pendingFile)) return null;
      const stat = fs.statSync(pendingFile);
      if (stat.size <= 0 || (ctx.size > 0 && stat.size !== ctx.size)) {
        return null;
      }
      return { filePath: pendingFile, size: stat.size };
    } catch {
      return null;
    }
  }

  function handleInstallFailure(err) {
    if (state.status !== 'installing') return;
    if (typeof onCancelQuitForUpdate === 'function') {
      onCancelQuitForUpdate();
    }
    setState({
      status: 'error',
      errorMessage: formatDesktopInstallError(err, platform),
    });
  }

  if (autoUpdater) {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = platform !== 'linux';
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
      const resolvedFilePath =
        typeof info?.downloadedFile === 'string' && info.downloadedFile
          ? info.downloadedFile
          : typeof autoUpdater.downloadedUpdateHelper?.file === 'string' &&
            autoUpdater.downloadedUpdateHelper.file
          ? autoUpdater.downloadedUpdateHelper.file
          : state.downloadedFilePath;
      let total = state.progress?.total || state.release?.assetSize || 0;
      if (total <= 0 && resolvedFilePath && fs.existsSync(resolvedFilePath)) {
        try {
          total = fs.statSync(resolvedFilePath).size;
        } catch {
          // ignore
        }
      }
      setState({
        status: 'downloaded',
        mode: 'electron-auto',
        downloadedFilePath: resolvedFilePath || null,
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
      if (state.status === 'installing') {
        handleInstallFailure(err);
        return;
      }
      if (state.status !== 'downloading') return;
      activeCancellationToken = null;
      const msg = err instanceof Error ? err.message : String(err || '自动更新下载失败');
      if (/cancel/i.test(msg)) {
        setState({
          status: 'available',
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
    if (state.status === 'downloading' || state.status === 'installing') {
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
      autoUpdateContext = null;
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
          const primaryFile = Array.isArray(updateInfo?.files) ? updateInfo.files[0] : null;
          const fileName = path.basename(String(primaryFile?.url || metadata?.assetName || ''));
          const tag = metadata?.tagName || `v${autoVersion}`;
          const resolvedAssetUrl =
            metadata?.assetUrl ||
            (fileName
              ? `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(fileName)}`
              : undefined);
          const expectedSize = Number(primaryFile?.size) || metadata?.assetSize || 0;

          autoUpdateContext =
            fileName && resolvedAssetUrl
              ? {
                  fileName,
                  sha512: typeof primaryFile?.sha512 === 'string' ? primaryFile.sha512 : '',
                  size: expectedSize,
                  isAdminRightsRequired: primaryFile?.isAdminRightsRequired === true,
                  downloadUrl: resolvedAssetUrl,
                }
              : null;

          const mergedRelease = {
            version: autoVersion,
            tagName: tag,
            name: metadata?.name || updateInfo?.releaseName || tag,
            notes: metadata?.notes || fallbackNotes,
            publishedAt: metadata?.publishedAt || updateInfo?.releaseDate || '',
            htmlUrl:
              metadata?.htmlUrl ||
              `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/tag/${encodeURIComponent(tag)}`,
            assetName: fileName || metadata?.assetName,
            assetSize: expectedSize,
            assetUrl: resolvedAssetUrl,
          };

          // 若 electron-updater 的 pending 目录已有校验匹配的安装包，直接恢复为已下载就绪态（免重复下载）
          if (autoUpdateContext) {
            const pendingCached = await findValidPendingAutoUpdate(autoUpdateContext);
            if (pendingCached) {
              state = {
                ...state,
                mode: 'electron-auto',
                currentVersion,
                release: mergedRelease,
                downloadedFilePath: pendingCached.filePath,
                errorMessage: null,
              };
              try {
                await autoUpdater.downloadUpdate();
                if (state.status === 'downloaded') {
                  return state;
                }
              } catch {
                // 缓存恢复失败时回退为可下载状态
              }
            }
          }

          // 检查本地断点续传缓存进度
          let savedProgress = null;
          if (autoUpdateContext) {
            const stagingPath = resolveAutoStagingPath(autoUpdateContext.fileName);
            const saved = readSavedProgressForTarget(stagingPath, expectedSize);
            if (saved.kind === 'partial') {
              savedProgress = saved.progress;
            }
          }

          return setState({
            status: 'available',
            mode: 'electron-auto',
            currentVersion,
            release: mergedRelease,
            progress: savedProgress,
            downloadedFilePath: null,
            errorMessage: null,
          });
        }

        if (!metadata) {
          autoUpdateContext = null;
          return setState({
            status: 'not-available',
            currentVersion,
            release: null,
            progress: null,
            errorMessage: null,
          });
        }
      } catch {
        autoUpdateContext = null;
        // 若 Release 未附带 latest.yml / latest-linux.yml，继续降级到直链进度下载模式
      }
    }

    // 3. 降级模式：发现新版本但无法走 electron-updater，改用主进程内置断点续传下载
    if (metadata && compareDesktopSemver(metadata.version, currentVersion) > 0) {
      autoUpdateContext = null;
      const directPath = resolveDirectTargetPath(metadata);
      const saved = readSavedProgressForTarget(directPath, metadata.assetSize || 0);
      if (saved.kind === 'downloaded') {
        return setState({
          status: 'downloaded',
          mode: 'electron-direct',
          currentVersion,
          release: metadata,
          progress: saved.progress,
          downloadedFilePath: saved.filePath,
          errorMessage: null,
        });
      }
      return setState({
        status: 'available',
        mode: 'electron-direct',
        currentVersion,
        release: metadata,
        progress: saved.kind === 'partial' ? saved.progress : null,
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

  async function handoffResumedFileToAutoUpdater(stagedFilePath, ctx) {
    if (!autoUpdater || !ctx?.sha512) {
      return false;
    }
    const actualSha512 = await computeFileSha512Base64(stagedFilePath);
    if (actualSha512 !== ctx.sha512) {
      // 文件校验失败，删除损坏缓存并报错以便重新下载
      try {
        fs.unlinkSync(stagedFilePath);
      } catch {
        // ignore
      }
      throw new Error('安装包完整性校验失败，请重新下载');
    }

    if (typeof autoUpdater.getOrCreateDownloadHelper !== 'function') {
      return false;
    }

    const helper = await autoUpdater.getOrCreateDownloadHelper();
    const pendingDir = helper?.cacheDirForPendingUpdate;
    if (!pendingDir) {
      return false;
    }

    fs.mkdirSync(pendingDir, { recursive: true });
    const pendingFile = path.join(pendingDir, ctx.fileName);
    fs.copyFileSync(stagedFilePath, pendingFile);
    fs.writeFileSync(
      path.join(pendingDir, 'update-info.json'),
      JSON.stringify({
        fileName: ctx.fileName,
        sha512: ctx.sha512,
        isAdminRightsRequired: Boolean(ctx.isAdminRightsRequired),
      }),
      'utf8'
    );

    // 清理暂存文件，交由 electron-updater 直接通过校验命中 pending 缓存并触发 update-downloaded
    try {
      fs.unlinkSync(stagedFilePath);
    } catch {
      // ignore
    }

    state = {
      ...state,
      downloadedFilePath: pendingFile,
    };
    await autoUpdater.downloadUpdate();
    return true;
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

    const targetPath = resolveDirectTargetPath(release);
    const savedBefore = readSavedProgressForTarget(targetPath, release.assetSize || 0);
    activeAbortController = new AbortController();

    setState({
      status: 'downloading',
      mode: 'electron-direct',
      downloadedFilePath: null,
      errorMessage: null,
      progress: savedBefore.progress || {
        percent: 0,
        transferred: 0,
        total: release.assetSize || 0,
        bytesPerSecond: 0,
      },
    });

    try {
      const res = await downloadFileResumable({
        url: downloadUrl,
        targetPath,
        expectedSize: release.assetSize || 0,
        signal: activeAbortController.signal,
        onProgress: (progress) => {
          setState({
            status: 'downloading',
            mode: 'electron-direct',
            progress,
            errorMessage: null,
          });
        },
      });

      activeAbortController = null;
      return setState({
        status: 'downloaded',
        mode: 'electron-direct',
        downloadedFilePath: res.filePath,
        progress: {
          percent: 100,
          transferred: res.size,
          total: res.size,
          bytesPerSecond: 0,
        },
        errorMessage: null,
      });
    } catch (err) {
      activeAbortController = null;
      const savedAfter = readSavedProgressForTarget(targetPath, release.assetSize || 0);
      const isAbort = err && typeof err === 'object' && err.name === 'AbortError';
      if (isAbort) {
        return setState({
          status: 'available',
          progress: savedAfter.progress,
          errorMessage: null,
        });
      }
      return setState({
        status: 'error',
        progress: savedAfter.progress,
        errorMessage:
          err instanceof Error ? err.message : '安装包下载中断，可点击重试继续从断点下载',
      });
    }
  }

  async function download() {
    if (state.status === 'downloading' || state.status === 'installing') return state;
    if (
      state.status === 'downloaded' &&
      state.downloadedFilePath &&
      fs.existsSync(state.downloadedFilePath)
    ) {
      return state;
    }
    if (!state.release) {
      return setState({
        status: 'error',
        errorMessage: '请先检查更新后再下载',
      });
    }

    if (state.mode === 'electron-auto' && autoUpdater) {
      // 若 pending 目录已有完整且 sha512 匹配的缓存包，直接移交 electron-updater 校验完成，避免清零重下
      if (autoUpdateContext) {
        const pendingCached = await findValidPendingAutoUpdate(autoUpdateContext);
        if (pendingCached) {
          state = {
            ...state,
            downloadedFilePath: pendingCached.filePath,
            errorMessage: null,
          };
          try {
            await autoUpdater.downloadUpdate();
            if (state.status === 'downloaded') {
              return state;
            }
          } catch {
            // 若校验不通过则继续走下方断点续传重新下载
          }
        }
      }

      // 优先使用支持 HTTP Range 断点续传的暂存下载 + SHA-512 校验移交 electron-updater
      if (autoUpdateContext?.downloadUrl && autoUpdateContext?.sha512) {
        const stagingPath = resolveAutoStagingPath(autoUpdateContext.fileName);
        cleanupStaleStagingFiles(path.dirname(stagingPath), path.basename(stagingPath));
        const savedBefore = readSavedProgressForTarget(stagingPath, autoUpdateContext.size);
        activeAbortController = new AbortController();

        setState({
          status: 'downloading',
          mode: 'electron-auto',
          errorMessage: null,
          progress: savedBefore.progress || {
            percent: 0,
            transferred: 0,
            total: autoUpdateContext.size || state.release.assetSize || 0,
            bytesPerSecond: 0,
          },
        });

        try {
          const res = await downloadFileResumable({
            url: autoUpdateContext.downloadUrl,
            targetPath: stagingPath,
            expectedSize: autoUpdateContext.size,
            signal: activeAbortController.signal,
            onProgress: (progress) => {
              setState({
                status: 'downloading',
                mode: 'electron-auto',
                progress,
                errorMessage: null,
              });
            },
          });
          activeAbortController = null;

          const handedOff = await handoffResumedFileToAutoUpdater(res.filePath, autoUpdateContext);
          if (handedOff) {
            return state;
          }
        } catch (err) {
          activeAbortController = null;
          const savedAfter = readSavedProgressForTarget(stagingPath, autoUpdateContext.size);
          const isAbort = err && typeof err === 'object' && err.name === 'AbortError';
          if (isAbort) {
            return setState({
              status: 'available',
              progress: savedAfter.progress,
              errorMessage: null,
            });
          }
          return setState({
            status: 'error',
            progress: savedAfter.progress,
            errorMessage:
              err instanceof Error ? err.message : '自动更新下载中断，可点击重试继续下载',
          });
        }
      }

      // 兜底：直接调用 electron-updater 内置下载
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
    if (activeAbortController) {
      try {
        activeAbortController.abort();
      } catch {
        // ignore
      }
      activeAbortController = null;
    }

    // 暂停后立即同步磁盘上实际落盘的断点进度
    let savedProgress = state.progress;
    if (state.release) {
      if (state.mode === 'electron-auto' && autoUpdateContext) {
        savedProgress = readSavedProgressForTarget(
          resolveAutoStagingPath(autoUpdateContext.fileName),
          autoUpdateContext.size
        ).progress;
      } else {
        savedProgress = readSavedProgressForTarget(
          resolveDirectTargetPath(state.release),
          state.release.assetSize || 0
        ).progress;
      }
    }

    return setState({
      status: state.release ? 'available' : 'idle',
      progress: savedProgress,
      errorMessage: null,
    });
  }

  async function installAndRestart() {
    if (state.mode !== 'electron-auto' || !autoUpdater) {
      return openDownloadedFile();
    }
    if (state.status === 'installing') {
      return { ok: true };
    }
    const canInstallFromError =
      state.status === 'error' &&
      Boolean(state.downloadedFilePath && fs.existsSync(state.downloadedFilePath));
    if (state.status !== 'downloaded' && !canInstallFromError) {
      return { ok: false, error: '更新包尚未下载完成' };
    }
    try {
      setState({
        status: 'installing',
        errorMessage: null,
      });
      if (typeof onBeforeQuitForUpdate === 'function') {
        onBeforeQuitForUpdate();
      }
      // 稍延后一个事件循环让 IPC 返回后再退出重启，避免渲染进程 Promise 悬空
      setTimeout(() => {
        try {
          autoUpdater.quitAndInstall(false, true);
        } catch (err) {
          handleInstallFailure(err);
        }
      }, 150);
      return { ok: true };
    } catch (err) {
      handleInstallFailure(err);
      return {
        ok: false,
        error: formatDesktopInstallError(err, platform),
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
