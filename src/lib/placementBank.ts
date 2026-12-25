import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { db } from './db';
import { resolveRemoteDictBaseUrl } from './dictLoader';
import type { PlacementBankData } from './placement';

const PLACEMENT_BANK_PATH = '/dicts/placement-bank.json';
const PLACEMENT_BANK_CACHE_META_KEY = 'placement_bank_cache_v1';

let memoryCache: PlacementBankData | null = null;
let inflightPromise: Promise<PlacementBankData> | null = null;

function isValidPlacementBank(raw: unknown): raw is PlacementBankData {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Partial<PlacementBankData>;
  return (
    typeof candidate.version === 'string' &&
    Array.isArray(candidate.bands) &&
    candidate.bands.length > 0 &&
    candidate.bands.every(
      (b) => typeof b.band === 'number' && Array.isArray(b.words) && b.words.length > 0
    ) &&
    Boolean(candidate.bookProfiles && typeof candidate.bookProfiles === 'object')
  );
}

async function fetchJson(url: string, timeoutMs = 8000): Promise<unknown> {
  const isRemoteAbsolute = /^https?:\/\//i.test(url);

  if (Capacitor.isNativePlatform() && isRemoteAbsolute) {
    const res = await CapacitorHttp.get({
      url,
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
      headers: { Accept: 'application/json' },
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`HTTP ${res.status}`);
    }
    return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && typeof globalThis.setTimeout === 'function'
      ? globalThis.setTimeout(() => controller.abort(), timeoutMs)
      : null;

  try {
    const res = await fetch(url, {
      signal: controller?.signal,
      cache: isRemoteAbsolute ? 'no-cache' : 'default',
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    if (timer !== null) {
      globalThis.clearTimeout(timer);
    }
  }
}

async function loadCachedBank(): Promise<PlacementBankData | null> {
  try {
    const row = await db.meta.get(PLACEMENT_BANK_CACHE_META_KEY);
    if (isValidPlacementBank(row?.value)) {
      return row.value;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

async function saveCachedBank(bank: PlacementBankData): Promise<void> {
  try {
    await db.meta.put({ key: PLACEMENT_BANK_CACHE_META_KEY, value: bank });
  } catch {
    // ignore storage errors
  }
}

/**
 * 加载选书测验题库（~30 KB）：
 * - 优先内存命中；其次同源 /dicts/placement-bank.json（受 Workbox CacheFirst 离线保护）
 * - 原生 App 端后台静默对齐云端最新版题库（适配未来新增的词书与画像），断网无缝回退本地内置或缓存
 */
export async function loadPlacementBank(): Promise<PlacementBankData> {
  if (memoryCache) return memoryCache;
  if (inflightPromise) return inflightPromise;

  const task = (async (): Promise<PlacementBankData> => {
    const cached = await loadCachedBank();

    // 原生端优先尝试云端最新题库（短超时），失败回退内置
    const remoteBase = resolveRemoteDictBaseUrl();
    if (remoteBase) {
      try {
        const remoteRaw = await fetchJson(`${remoteBase}${PLACEMENT_BANK_PATH}`, 4000);
        if (isValidPlacementBank(remoteRaw)) {
          memoryCache = remoteRaw;
          void saveCachedBank(remoteRaw);
          return remoteRaw;
        }
      } catch {
        // 回退本地内置或缓存
      }
    }

    try {
      const localRaw = await fetchJson(PLACEMENT_BANK_PATH, 8000);
      if (isValidPlacementBank(localRaw)) {
        memoryCache = localRaw;
        void saveCachedBank(localRaw);
        return localRaw;
      }
    } catch {
      if (cached) {
        memoryCache = cached;
        return cached;
      }
      throw new Error('加载测验题库失败，请检查网络连接后重试');
    }

    if (cached) {
      memoryCache = cached;
      return cached;
    }
    throw new Error('测验题库数据格式无效，请刷新页面后重试');
  })();

  inflightPromise = task;
  try {
    return await task;
  } finally {
    if (inflightPromise === task) {
      inflightPromise = null;
    }
  }
}

export function resetPlacementBankCacheForTest(): void {
  memoryCache = null;
  inflightPromise = null;
}
