import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { db } from '../storage/db';
import { resolveRemoteDictBaseUrl } from '../dicts/dictLoader';
import type { PlacementBankData } from './placement';

const PLACEMENT_BANK_PATH = '/dicts/placement-bank.json';
const PLACEMENT_BANK_CACHE_META_KEY = 'placement_bank_cache_v2';
const RECENT_WORDS_STORAGE_KEY = 'ebbinghaus-placement-recent-words-v1';
const MAX_RECENT_WORDS = 160;

let memoryCache: PlacementBankData | null = null;
let inflightPromise: Promise<PlacementBankData> | null = null;

function isValidPlacementBank(raw: unknown): raw is PlacementBankData {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Partial<PlacementBankData>;
  return (
    typeof candidate.version === 'string' &&
    candidate.schemaVersion === 2 &&
    Array.isArray(candidate.bands) &&
    candidate.bands.length === 16 &&
    candidate.bands.every(
      (b) => typeof b.band === 'number' && Array.isArray(b.words) && b.words.length > 0
    ) &&
    Boolean(candidate.bookProfiles && typeof candidate.bookProfiles === 'object')
  );
}

/**
 * 读取本地最近几次测验出现过的单词（滚动保留 160 词，避免连续重测反复撞词）
 */
export function loadRecentPlacementWords(): Set<string> {
  try {
    const raw = localStorage.getItem(RECENT_WORDS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed
        .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
        .map((w) => w.trim().toLowerCase())
    );
  } catch {
    return new Set();
  }
}

export function recordRecentPlacementWords(words: string[]): void {
  if (words.length === 0) return;
  try {
    const existing = Array.from(loadRecentPlacementWords());
    const merged: string[] = [];
    const seen = new Set<string>();
    // 最新的词放末尾，超出上限时淘汰最早测过的词
    for (const w of [...existing, ...words.map((x) => x.trim().toLowerCase())]) {
      if (!w) continue;
      if (seen.has(w)) {
        const idx = merged.indexOf(w);
        if (idx >= 0) merged.splice(idx, 1);
      }
      seen.add(w);
      merged.push(w);
    }
    const trimmed = merged.slice(-MAX_RECENT_WORDS);
    localStorage.setItem(RECENT_WORDS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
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
