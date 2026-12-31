import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { extractZipBufferSafe } from './otaZip.mjs';

export const DEFAULT_OTA_ORIGIN = 'https://app.ebbinghaus-vocab.workers.dev';
export const DEFAULT_OTA_MANIFEST_URL = `${DEFAULT_OTA_ORIGIN}/ota/manifest.json`;
const MAX_OTA_ZIP_BYTES = 25 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;
const HASH_RE = /^[a-f0-9]{8,64}$/i;
const SHA256_RE = /^[a-f0-9]{64}$/i;

export function compareSemver(a, b) {
  const parse = (v) =>
    String(v || '0.0.0')
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((part) => {
        const n = Number.parseInt(part, 10);
        return Number.isFinite(n) ? n : 0;
      });
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va !== vb) return va > vb ? 1 : -1;
  }
  return 0;
}

export function isAllowedOtaUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function parseOtaManifest(raw, manifestUrl = DEFAULT_OTA_MANIFEST_URL) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const schemaVersion = Number(raw.schemaVersion);
  const bundleVersion = typeof raw.bundleVersion === 'string' ? raw.bundleVersion.trim() : '';
  const bundleHash = typeof raw.bundleHash === 'string' ? raw.bundleHash.trim().toLowerCase() : '';
  const minNativeVersion =
    typeof raw.minNativeVersion === 'string' ? raw.minNativeVersion.trim() : '';
  const nativeApiVersion = Number(raw.nativeApiVersion);
  const rawBundleUrl = typeof raw.bundleUrl === 'string' ? raw.bundleUrl.trim() : '';
  const sha256 = typeof raw.sha256 === 'string' ? raw.sha256.trim().toLowerCase() : '';
  const size = Number(raw.size);

  if (
    schemaVersion !== 1 ||
    !bundleVersion ||
    !HASH_RE.test(bundleHash) ||
    !minNativeVersion ||
    !Number.isInteger(nativeApiVersion) ||
    nativeApiVersion < 1 ||
    !rawBundleUrl ||
    !SHA256_RE.test(sha256) ||
    !Number.isFinite(size) ||
    size <= 0 ||
    size > MAX_OTA_ZIP_BYTES
  ) {
    return null;
  }

  let resolvedBundleUrl = '';
  try {
    resolvedBundleUrl = new URL(rawBundleUrl, manifestUrl).toString();
  } catch {
    return null;
  }
  if (!isAllowedOtaUrl(resolvedBundleUrl)) {
    return null;
  }

  const notes = Array.isArray(raw.notes)
    ? raw.notes.filter((item) => typeof item === 'string' && item.trim()).map((s) => s.trim())
    : [];

  return {
    schemaVersion: 1,
    bundleVersion,
    bundleHash,
    minNativeVersion,
    nativeApiVersion,
    bundleUrl: resolvedBundleUrl,
    sha256,
    size,
    publishedAt: typeof raw.publishedAt === 'string' ? raw.publishedAt.trim() : '',
    notes,
  };
}

export function isOtaManifestCompatible(manifest, { nativeVersion, nativeApiVersion }) {
  if (!manifest) return false;
  if (manifest.nativeApiVersion > nativeApiVersion) {
    return false;
  }
  if (compareSemver(nativeVersion, manifest.minNativeVersion) < 0) {
    return false;
  }
  return true;
}

async function readJsonSafe(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function writeJsonAtomic(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await fs.rename(tmpPath, filePath);
}

async function fileExists(filePath) {
  try {
    const st = await fs.stat(filePath);
    return st.isFile();
  } catch {
    return false;
  }
}

async function fetchWithTimeout(fetchImpl, url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Electron 桌面端前端 OTA 热更新管理器：
 * - 复用 Cloudflare Workers /ota/manifest.json 与 ~1MB 精简包
 * - SHA-256 校验 + 防 Zip Slip 原子解压 + 启动看门狗自动回滚
 * - 原生壳版本升级后自动清理过时热更包
 */
export function createElectronOtaUpdater({
  userDataDir,
  distDir,
  nativeVersion = '1.0.0',
  nativeApiVersion = 1,
  defaultManifestUrl = DEFAULT_OTA_MANIFEST_URL,
  fetchImpl = globalThis.fetch,
  onReloadWindow = null,
  bootWatchdogTimeoutMs = 12_000,
}) {
  const otaRootDir = path.join(userDataDir, 'ota');
  const bundlesDir = path.join(otaRootDir, 'bundles');
  const statePath = path.join(otaRootDir, 'state.json');

  let state = {
    baseNativeVersion: nativeVersion,
    active: null,
    previous: null,
    pending: null,
    failedHashes: [],
  };
  let builtInMeta = {
    bundleHash: null,
    bundleVersion: null,
  };
  let activeBootDir = null;
  let activeBootBundle = null;
  let bootedFromPending = false;
  let rolledBackFrom = null;
  let lastCheckedAt = null;
  let inflightCheck = null;
  let bootWatchdogTimer = null;

  function clearBootWatchdog() {
    if (bootWatchdogTimer) {
      clearTimeout(bootWatchdogTimer);
      bootWatchdogTimer = null;
    }
  }

  function scheduleBootWatchdog() {
    clearBootWatchdog();
    if (!bootedFromPending || !state.pending?.bundleHash || !(bootWatchdogTimeoutMs > 0)) {
      return;
    }
    bootWatchdogTimer = setTimeout(() => {
      bootWatchdogTimer = null;
      void rollbackUnconfirmedPending();
    }, bootWatchdogTimeoutMs);
    if (typeof bootWatchdogTimer.unref === 'function') {
      bootWatchdogTimer.unref();
    }
  }

  async function rollbackUnconfirmedPending() {
    if (!bootedFromPending || !state.pending?.bundleHash) {
      return getState();
    }
    rolledBackFrom = state.pending.bundleVersion || state.pending.bundleHash;
    if (!state.failedHashes.includes(state.pending.bundleHash)) {
      state.failedHashes.push(state.pending.bundleHash);
    }
    state.pending = null;
    bootedFromPending = false;

    if (state.active?.bundleHash) {
      const activeDir = bundleDirOf(state.active.bundleHash);
      if (await fileExists(path.join(activeDir, 'index.html'))) {
        activeBootDir = activeDir;
        activeBootBundle = {
          bundleVersion: state.active.bundleVersion,
          bundleHash: state.active.bundleHash,
        };
      } else {
        state.active = null;
        activeBootDir = null;
        activeBootBundle = null;
      }
    } else {
      activeBootDir = null;
      activeBootBundle = null;
    }

    await persistState();
    await pruneUnusedBundles();
    if (typeof onReloadWindow === 'function') {
      await onReloadWindow();
    }
    return getState();
  }

  function bundleDirOf(bundleHash) {
    return path.join(bundlesDir, bundleHash);
  }

  async function persistState() {
    await writeJsonAtomic(statePath, state);
  }

  async function pruneUnusedBundles() {
    const keep = new Set();
    if (state.active?.bundleHash) keep.add(state.active.bundleHash);
    if (state.previous?.bundleHash) keep.add(state.previous.bundleHash);
    if (state.pending?.bundleHash) keep.add(state.pending.bundleHash);
    if (activeBootBundle?.bundleHash) keep.add(activeBootBundle.bundleHash);

    try {
      const entries = await fs.readdir(bundlesDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!keep.has(entry.name)) {
          await fs.rm(path.join(bundlesDir, entry.name), { recursive: true, force: true });
        }
      }
    } catch {
      // bundlesDir may not exist yet
    }
  }

  async function initOnBoot() {
    const meta = await readJsonSafe(path.join(distDir, 'ota-meta.json'));
    if (meta && typeof meta === 'object') {
      builtInMeta = {
        bundleHash:
          typeof meta.bundleHash === 'string' && HASH_RE.test(meta.bundleHash)
            ? meta.bundleHash.toLowerCase()
            : null,
        bundleVersion: typeof meta.bundleVersion === 'string' ? meta.bundleVersion : null,
      };
    }

    const stored = await readJsonSafe(statePath);
    if (stored && typeof stored === 'object') {
      state = {
        baseNativeVersion:
          typeof stored.baseNativeVersion === 'string' ? stored.baseNativeVersion : nativeVersion,
        active: stored.active && typeof stored.active === 'object' ? stored.active : null,
        previous: stored.previous && typeof stored.previous === 'object' ? stored.previous : null,
        pending: stored.pending && typeof stored.pending === 'object' ? stored.pending : null,
        failedHashes: Array.isArray(stored.failedHashes)
          ? stored.failedHashes.filter((h) => typeof h === 'string')
          : [],
      };
    }

    // 原生壳版本发生变化（如用户安装了新版 .exe / .deb），清空旧热更包，优先使用新版内置前端
    if (state.baseNativeVersion !== nativeVersion) {
      state = {
        baseNativeVersion: nativeVersion,
        active: null,
        previous: null,
        pending: null,
        failedHashes: [],
      };
      activeBootDir = null;
      activeBootBundle = null;
      bootedFromPending = false;
      await fs.rm(bundlesDir, { recursive: true, force: true });
      await persistState();
      return getState();
    }

    // 检查 pending 包与启动看门狗
    if (state.pending?.bundleHash) {
      const pendingDir = bundleDirOf(state.pending.bundleHash);
      const hasIndex = await fileExists(path.join(pendingDir, 'index.html'));
      if (!hasIndex) {
        state.pending = null;
        await persistState();
      } else if ((state.pending.bootAttempts || 0) >= 1) {
        // 上次尝试启动该 pending 包未能调用 confirmReady()，自动回滚并拉黑坏版本
        rolledBackFrom = state.pending.bundleVersion || state.pending.bundleHash;
        if (!state.failedHashes.includes(state.pending.bundleHash)) {
          state.failedHashes.push(state.pending.bundleHash);
        }
        state.pending = null;
        await persistState();
        await pruneUnusedBundles();
      } else {
        state.pending.bootAttempts = 1;
        await persistState();
        activeBootDir = pendingDir;
        activeBootBundle = {
          bundleVersion: state.pending.bundleVersion,
          bundleHash: state.pending.bundleHash,
        };
        bootedFromPending = true;
        scheduleBootWatchdog();
        return getState();
      }
    }

    // 加载已确认健康的 active 热更包
    if (state.active?.bundleHash) {
      const activeDir = bundleDirOf(state.active.bundleHash);
      if (await fileExists(path.join(activeDir, 'index.html'))) {
        activeBootDir = activeDir;
        activeBootBundle = {
          bundleVersion: state.active.bundleVersion,
          bundleHash: state.active.bundleHash,
        };
        bootedFromPending = false;
        return getState();
      }
      state.active = null;
      await persistState();
    }

    activeBootDir = null;
    activeBootBundle = null;
    bootedFromPending = false;
    return getState();
  }

  function getActiveOtaDir() {
    return activeBootDir;
  }

  function getState() {
    const runningHash = activeBootBundle?.bundleHash || builtInMeta.bundleHash;
    const runningVersion = activeBootBundle?.bundleVersion || builtInMeta.bundleVersion;
    const hasPendingReady = Boolean(
      state.pending &&
        state.pending.bundleHash &&
        state.pending.bundleHash !== activeBootBundle?.bundleHash
    );
    return {
      supported: true,
      platform: 'electron',
      nativeVersion,
      nativeApiVersion,
      builtInBundleHash: builtInMeta.bundleHash,
      builtInBundleVersion: builtInMeta.bundleVersion,
      currentBundleHash: runningHash,
      currentBundleVersion: runningVersion,
      pendingBundleHash: hasPendingReady ? state.pending.bundleHash : null,
      pendingBundleVersion: hasPendingReady ? state.pending.bundleVersion : null,
      isUsingOta: Boolean(activeBootDir),
      rolledBackFrom,
      lastCheckedAt,
    };
  }

  async function confirmReady() {
    clearBootWatchdog();
    if (bootedFromPending && state.pending?.bundleHash) {
      if (state.active?.bundleHash && state.active.bundleHash !== state.pending.bundleHash) {
        state.previous = {
          bundleVersion: state.active.bundleVersion,
          bundleHash: state.active.bundleHash,
        };
      }
      state.active = {
        bundleVersion: state.pending.bundleVersion,
        bundleHash: state.pending.bundleHash,
        appliedAt: Date.now(),
      };
      state.pending = null;
      bootedFromPending = false;
      await persistState();
      await pruneUnusedBundles();
    }
    return getState();
  }

  async function checkAndDownload({ manifestUrl, force = false } = {}) {
    if (inflightCheck) {
      return inflightCheck;
    }

    inflightCheck = (async () => {
      const targetManifestUrl =
        typeof manifestUrl === 'string' && isAllowedOtaUrl(manifestUrl)
          ? manifestUrl
          : defaultManifestUrl;

      if (typeof fetchImpl !== 'function') {
        return {
          status: 'error',
          errorMessage: '当前环境不支持网络请求',
          state: getState(),
        };
      }

      try {
        const res = await fetchWithTimeout(fetchImpl, targetManifestUrl, {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) {
          return {
            status: 'error',
            errorMessage: `获取热更清单失败（HTTP ${res.status}）`,
            state: getState(),
          };
        }

        const rawJson = await res.json();
        const manifest = parseOtaManifest(rawJson, targetManifestUrl);
        lastCheckedAt = Date.now();
        if (!manifest) {
          return {
            status: 'error',
            errorMessage: '热更清单格式无效',
            state: getState(),
          };
        }

        if (!isOtaManifestCompatible(manifest, { nativeVersion, nativeApiVersion })) {
          return {
            status: 'requires-native-update',
            manifest,
            state: getState(),
          };
        }

        const currentRunningHash = activeBootBundle?.bundleHash || builtInMeta.bundleHash;
        if (currentRunningHash && manifest.bundleHash === currentRunningHash) {
          return {
            status: 'up-to-date',
            manifest,
            state: getState(),
          };
        }

        if (!force && state.failedHashes.includes(manifest.bundleHash)) {
          return {
            status: 'up-to-date',
            manifest,
            state: getState(),
          };
        }

        if (state.pending?.bundleHash === manifest.bundleHash) {
          const pendingIndex = path.join(bundleDirOf(manifest.bundleHash), 'index.html');
          if (await fileExists(pendingIndex)) {
            return {
              status: 'ready',
              manifest,
              state: getState(),
            };
          }
        }

        // 下载热更包并做 SHA-256 完整性校验
        const zipRes = await fetchWithTimeout(fetchImpl, manifest.bundleUrl, {
          cache: 'no-store',
        });
        if (!zipRes.ok) {
          return {
            status: 'error',
            errorMessage: `下载热更包失败（HTTP ${zipRes.status}）`,
            state: getState(),
          };
        }

        const zipBuf = Buffer.from(await zipRes.arrayBuffer());
        if (zipBuf.length > MAX_OTA_ZIP_BYTES) {
          return {
            status: 'error',
            errorMessage: '热更包体积超过安全限制',
            state: getState(),
          };
        }
        const actualSha256 = crypto.createHash('sha256').update(zipBuf).digest('hex');
        if (actualSha256 !== manifest.sha256) {
          return {
            status: 'error',
            errorMessage: '热更包 SHA-256 校验失败，已放弃本次更新',
            state: getState(),
          };
        }

        // 原子解压至临时目录后重命名
        await fs.mkdir(bundlesDir, { recursive: true });
        const stagingDir = path.join(bundlesDir, `.staging-${manifest.bundleHash}-${Date.now()}`);
        const finalDir = bundleDirOf(manifest.bundleHash);
        try {
          await extractZipBufferSafe(zipBuf, stagingDir);
          if (!(await fileExists(path.join(stagingDir, 'index.html')))) {
            throw new Error('热更包缺少入口文件 index.html');
          }
          await fs.rm(finalDir, { recursive: true, force: true });
          await fs.rename(stagingDir, finalDir);
        } catch (extractErr) {
          await fs.rm(stagingDir, { recursive: true, force: true });
          throw extractErr;
        }

        state.pending = {
          bundleVersion: manifest.bundleVersion,
          bundleHash: manifest.bundleHash,
          stagedAt: Date.now(),
          bootAttempts: 0,
        };
        if (force) {
          state.failedHashes = state.failedHashes.filter((h) => h !== manifest.bundleHash);
        }
        await persistState();
        await pruneUnusedBundles();

        return {
          status: 'ready',
          manifest,
          state: getState(),
        };
      } catch (err) {
        return {
          status: 'error',
          errorMessage: err instanceof Error ? err.message : '热更新检查失败',
          state: getState(),
        };
      } finally {
        inflightCheck = null;
      }
    })();

    return inflightCheck;
  }

  async function applyNow() {
    if (!state.pending?.bundleHash) {
      return { ok: false, error: '当前没有待生效的更新包', state: getState() };
    }
    const pendingDir = bundleDirOf(state.pending.bundleHash);
    if (!(await fileExists(path.join(pendingDir, 'index.html')))) {
      state.pending = null;
      await persistState();
      return { ok: false, error: '待生效的更新包已损坏，请重新检查更新', state: getState() };
    }

    state.pending.bootAttempts = 1;
    await persistState();

    activeBootDir = pendingDir;
    activeBootBundle = {
      bundleVersion: state.pending.bundleVersion,
      bundleHash: state.pending.bundleHash,
    };
    bootedFromPending = true;
    scheduleBootWatchdog();

    if (typeof onReloadWindow === 'function') {
      await onReloadWindow();
    }

    return { ok: true, state: getState() };
  }

  async function rollbackToBuiltIn() {
    clearBootWatchdog();
    state = {
      baseNativeVersion: nativeVersion,
      active: null,
      previous: null,
      pending: null,
      failedHashes: state.failedHashes,
    };
    activeBootDir = null;
    activeBootBundle = null;
    bootedFromPending = false;
    rolledBackFrom = null;
    await fs.rm(bundlesDir, { recursive: true, force: true });
    await persistState();

    if (typeof onReloadWindow === 'function') {
      await onReloadWindow();
    }

    return { ok: true, state: getState() };
  }

  return {
    initOnBoot,
    getActiveOtaDir,
    getState,
    confirmReady,
    checkAndDownload,
    applyNow,
    rollbackToBuiltIn,
  };
}
