import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { ActiveBookUnitsMap, DictBookMeta, WordItem } from '../../types/vocab';
import { type CompactDictEntryRecord, db, subscribeWordsTableCleared } from '../storage/db';
import { createSeedData } from '../../data/seedWords';
import { getWordMnemonics, mergeMnemonicCandidates } from '../learning/mnemonics';
import {
  extractBookUnitIdsFromWord,
  makeWordUnitKey,
  mergeWordUnitKeys,
  removeBookUnitKeys,
} from './bookUnits';

export const STARTER_BOOK_ID = 'starter-core';
export const NO_BOOK_ID = 'none';

export function isNoBookSelected(activeBookId: string | undefined): boolean {
  return (activeBookId || '').trim() === NO_BOOK_ID;
}

export interface PreviewWordEntry {
  word: string;
  phonetic: string;
  pos: string;
  meaning: string;
  mnemonics: string[];
  example?: string;
  exampleCn?: string;
  unitId?: string;
}

export const STARTER_BOOK: DictBookMeta = {
  id: STARTER_BOOK_ID,
  name: '精选高频入门（含例句与助记）',
  category: '精选入门',
  description: '内置 36 个高频核心词，附音标、双语例句与多条助记，开箱即用',
  count: 36,
  file: '',
  builtIn: true,
};

export interface MergedCatalogResult {
  catalog: DictBookMeta[];
  addedBookIds: string[];
  updatedBookIds: string[];
}

const DEFAULT_REMOTE_DICT_ORIGIN = 'https://app.ebbinghaus-vocab.workers.dev';
const REMOTE_CATALOG_META_KEY = 'remote_dict_catalog_v1';
const MATERIALIZED_BOOKS_KEY = 'materialized_books_v1';

let catalogCache: DictBookMeta[] | null = null;
let bundledCatalogCache: DictBookMeta[] | null = null;
let bundledCatalogInFlight: Promise<DictBookMeta[]> | null = null;
const previewCache = new Map<string, PreviewWordEntry[]>();
const backfilledBooks = new Set<string>();
const backfillInFlight = new Map<string, Promise<number>>();
const installingBooks = new Map<string, Promise<{ added: number; linked: number }>>();
let remoteRefreshInFlight: Promise<MergedCatalogResult | null> | null = null;
let subscribedToWordsClear = false;

function ensureBackfillResetSubscription(): void {
  if (subscribedToWordsClear) return;
  subscribedToWordsClear = true;
  subscribeWordsTableCleared(() => {
    backfilledBooks.clear();
  });
}

function getEnvRemoteDictBaseUrl(): string {
  // 云端词库热更仅用于原生 App（离线内置包对齐线上最新词库）；
  // Web 端（含本地开发与线上 PWA）直接同源读取 /dicts/*，避免多余跨域请求与 CORS 报错。
  if (!Capacitor.isNativePlatform()) {
    return '';
  }
  const envMeta =
    typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : undefined;
  const raw = (envMeta?.VITE_DICT_REMOTE_BASE_URL ?? '').trim();
  if (raw) return raw.replace(/\/+$/, '');
  return DEFAULT_REMOTE_DICT_ORIGIN;
}

/**
 * 解析词库云端热更源地址：
 * - 原生 App 端优先读取 VITE_DICT_REMOTE_BASE_URL，未配置时默认指向已部署的 Cloudflare Workers 域名
 * - Web 端默认返回空串（直接读同源 /dicts/*），仅在显式传入 overrideBaseUrl 且非同源时返回远端地址
 */
export function resolveRemoteDictBaseUrl(overrideBaseUrl?: string): string {
  const raw = (overrideBaseUrl ?? getEnvRemoteDictBaseUrl()).trim().replace(/\/+$/, '');
  if (!raw) return '';
  if (!Capacitor.isNativePlatform() && typeof window !== 'undefined' && window.location?.origin) {
    try {
      const targetOrigin = new URL(raw).origin;
      if (targetOrigin === window.location.origin) {
        return '';
      }
    } catch {
      return '';
    }
  }
  return raw;
}

function buildRemoteUrl(baseUrl: string, filePath: string): string {
  if (/^https?:\/\//i.test(filePath)) return filePath;
  const normalizedPath = filePath.startsWith('/') ? filePath : `/${filePath}`;
  return `${baseUrl.replace(/\/+$/, '')}${normalizedPath}`;
}

function isValidBookMeta(item: unknown): item is DictBookMeta {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Partial<DictBookMeta>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.trim().length > 0 &&
    typeof candidate.name === 'string' &&
    typeof candidate.file === 'string'
  );
}

/**
 * 合并 APK/静态内置词书目录与云端权威目录：
 * - 远端新增的词书标记 remoteOnly=true，可直接按需下载并缓存
 * - 远端版本签名或词条数发生变化的词书标记 hasRemoteUpdate=true，优先拉取新版并无损回填
 */
export function mergeDictCatalogs(
  bundled: DictBookMeta[],
  remote: DictBookMeta[]
): MergedCatalogResult {
  const bundledMap = new Map<string, DictBookMeta>();
  const mergedList: DictBookMeta[] = [];
  const addedBookIds: string[] = [];
  const updatedBookIds: string[] = [];

  for (const b of bundled) {
    if (!b.id || b.id === STARTER_BOOK_ID) continue;
    bundledMap.set(b.id, { ...b, remoteOnly: false, hasRemoteUpdate: false });
  }

  const remoteMap = new Map<string, DictBookMeta>();
  for (const r of remote) {
    if (!r.id || r.id === STARTER_BOOK_ID) continue;
    remoteMap.set(r.id, r);
  }

  // 1. 保留内置词书顺序，并合并远端最新版本信息
  for (const b of bundledMap.values()) {
    const r = remoteMap.get(b.id);
    if (!r) {
      mergedList.push(b);
      continue;
    }

    const versionChanged = Boolean(
      (r.version && b.version && r.version !== b.version) ||
        (r.version && !b.version && r.count !== b.count) ||
        (!r.version && r.count !== b.count)
    );

    if (versionChanged) {
      updatedBookIds.push(b.id);
    }

    mergedList.push({
      ...b,
      name: r.name || b.name,
      category: r.category || b.category,
      description: r.description || b.description,
      count: typeof r.count === 'number' && r.count > 0 ? r.count : b.count,
      file: r.file || b.file,
      version: r.version || b.version,
      units: Array.isArray(r.units) && r.units.length > 0 ? r.units : b.units,
      remoteOnly: false,
      hasRemoteUpdate: versionChanged,
    });
  }

  // 2. 追加远端新增词书（旧版 APK 内置包中尚不存在）
  for (const r of remoteMap.values()) {
    if (bundledMap.has(r.id)) continue;
    addedBookIds.push(r.id);
    mergedList.push({
      ...r,
      remoteOnly: true,
      hasRemoteUpdate: true,
    });
  }

  return {
    catalog: [STARTER_BOOK, ...mergedList],
    addedBookIds,
    updatedBookIds,
  };
}

async function fetchJsonAdaptive<T>(url: string, timeoutMs: number): Promise<T> {
  const isRemoteAbsolute = /^https?:\/\//i.test(url);

  if (Capacitor.isNativePlatform() && isRemoteAbsolute) {
    const response = await CapacitorHttp.get({
      url,
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
      headers: {
        Accept: 'application/json',
      },
    });
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`HTTP ${response.status}`);
    }
    if (typeof response.data === 'string') {
      return JSON.parse(response.data) as T;
    }
    return response.data as T;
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
    return (await res.json()) as T;
  } finally {
    if (timer !== null) {
      globalThis.clearTimeout(timer);
    }
  }
}

async function fetchBundledCatalog(): Promise<DictBookMeta[]> {
  if (bundledCatalogCache) return bundledCatalogCache;
  if (bundledCatalogInFlight) return bundledCatalogInFlight;

  const task = (async () => {
    try {
      const res = await fetch('/dicts/index.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const parsed = (await res.json()) as unknown;
      bundledCatalogCache = Array.isArray(parsed) ? parsed.filter(isValidBookMeta) : [];
      return bundledCatalogCache;
    } catch {
      return [];
    } finally {
      bundledCatalogInFlight = null;
    }
  })();

  bundledCatalogInFlight = task;
  return task;
}

async function loadCachedRemoteCatalog(): Promise<DictBookMeta[]> {
  try {
    const row = await db.meta.get(REMOTE_CATALOG_META_KEY);
    if (row && Array.isArray(row.value)) {
      return row.value.filter(isValidBookMeta);
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

async function saveCachedRemoteCatalog(remote: DictBookMeta[]): Promise<void> {
  try {
    await db.meta.put({ key: REMOTE_CATALOG_META_KEY, value: remote });
  } catch {
    // ignore storage errors
  }
}

async function getMaterializedBookSet(seedIfEmpty: string[] = []): Promise<Set<string>> {
  const row = await db.meta.get(MATERIALIZED_BOOKS_KEY);
  if (row && Array.isArray(row.value)) {
    return new Set([STARTER_BOOK_ID, ...(row.value as string[])]);
  }
  const initial = new Set([STARTER_BOOK_ID, ...seedIfEmpty.filter((id) => id && id !== 'all')]);
  await db.meta.put({ key: MATERIALIZED_BOOKS_KEY, value: Array.from(initial) });
  return initial;
}

async function markBookMaterialized(bookId: string): Promise<void> {
  if (!bookId || bookId === 'all') return;
  const set = await getMaterializedBookSet();
  if (!set.has(bookId)) {
    set.add(bookId);
    await db.meta.put({ key: MATERIALIZED_BOOKS_KEY, value: Array.from(set) });
  }
}

async function unmarkBookMaterialized(bookId: string): Promise<void> {
  if (!bookId || bookId === STARTER_BOOK_ID) return;
  const row = await db.meta.get(MATERIALIZED_BOOKS_KEY);
  if (!row || !Array.isArray(row.value)) return;
  const next = (row.value as string[]).filter((id) => id !== bookId);
  await db.meta.put({ key: MATERIALIZED_BOOKS_KEY, value: next });
}

function extractEntryMnemonics(entry: CompactDictEntryRecord): string[] {
  if (Array.isArray(entry.rs) && entry.rs.length > 0) {
    return mergeMnemonicCandidates(entry.rs);
  }
  return entry.r ? [entry.r] : [];
}

/**
 * 混合加载词书原始词条（缓存命中 -> 云端新版热更 -> 本地内置兜底）：
 * - 若远端有更新版本或 APK 内置不存在该词书，则优先从 Cloudflare 拉取并缓存入 IndexedDB dictCache
 * - 断网或超时时自动无缝回退旧缓存或 APK 内置 JSON
 */
async function loadBookEntries(
  book: DictBookMeta,
  overrideRemoteBaseUrl?: string
): Promise<CompactDictEntryRecord[]> {
  if (book.builtIn || !book.file) {
    return [];
  }

  let cachedRecord: { version: string; entries: CompactDictEntryRecord[] } | undefined;
  try {
    cachedRecord = await db.dictCache.get(book.id);
  } catch {
    cachedRecord = undefined;
  }

  const cacheMatchesVersion = Boolean(
    cachedRecord &&
      Array.isArray(cachedRecord.entries) &&
      cachedRecord.entries.length > 0 &&
      (!book.version || cachedRecord.version === book.version)
  );

  // 已命中当前版本的本地持久化缓存，毫秒级离线返回
  if (cacheMatchesVersion && cachedRecord) {
    return cachedRecord.entries;
  }

  const remoteBase = resolveRemoteDictBaseUrl(overrideRemoteBaseUrl);
  const needsRemoteFetch = Boolean(remoteBase && (book.remoteOnly || book.hasRemoteUpdate));

  if (needsRemoteFetch) {
    try {
      const remoteUrl = buildRemoteUrl(remoteBase, book.file);
      const remoteEntries = await fetchJsonAdaptive<CompactDictEntryRecord[]>(remoteUrl, 12_000);
      if (Array.isArray(remoteEntries) && remoteEntries.length > 0) {
        try {
          await db.dictCache.put({
            bookId: book.id,
            version: book.version || '',
            entries: remoteEntries,
            updatedAt: Date.now(),
          });
        } catch {
          // ignore cache write failure
        }
        return remoteEntries;
      }
    } catch {
      // 网络不可用或超时，继续回退旧缓存或内置词书
      if (cachedRecord && cachedRecord.entries.length > 0) {
        return cachedRecord.entries;
      }
      if (book.remoteOnly) {
        throw new Error(`下载远端词书「${book.name}」失败，请检查网络连接后重试`);
      }
    }
  }

  // 回退读取本地内置静态词书（APK 资产或同源 Web 静态资源）
  const res = await fetch(book.file);
  if (!res.ok) {
    if (cachedRecord && cachedRecord.entries.length > 0) {
      return cachedRecord.entries;
    }
    throw new Error(`加载词书「${book.name}」失败 (HTTP ${res.status})`);
  }
  const bundledEntries = (await res.json()) as CompactDictEntryRecord[];
  return Array.isArray(bundledEntries) ? bundledEntries : [];
}

/**
 * 仅在内存中按需拉取词书词表用于预览，不写入 IndexedDB words（不污染用户本地词库）
 */
export async function fetchBookPreviewWords(
  book: DictBookMeta
): Promise<PreviewWordEntry[]> {
  const cacheKey = `${book.id}::${book.version || 'bundled'}`;
  const cached = previewCache.get(cacheKey);
  if (cached) return cached;

  if (book.builtIn || !book.file) {
    const { words } = createSeedData();
    const list: PreviewWordEntry[] = words.map((w) => ({
      word: w.word,
      phonetic: w.phonetic,
      pos: w.pos,
      meaning: w.meaning,
      mnemonics: getWordMnemonics(w),
      example: w.example,
      exampleCn: w.exampleCn,
    }));
    previewCache.set(cacheKey, list);
    return list;
  }

  const raw = await loadBookEntries(book);
  const list: PreviewWordEntry[] = raw
    .filter((item) => item.w && item.m)
    .map((item) => ({
      word: item.w,
      phonetic: item.p || '',
      pos: item.s || '',
      meaning: item.m,
      mnemonics: extractEntryMnemonics(item),
      example: item.e || '',
      exampleCn: item.ec || '',
      ...(item.u ? { unitId: item.u } : {}),
    }));
  previewCache.set(cacheKey, list);
  return list;
}

/**
 * 立即读取本地内置目录 + 已缓存的远端目录（毫秒级离线返回，绝不阻塞首屏）
 */
export async function fetchDictCatalog(): Promise<DictBookMeta[]> {
  if (catalogCache) return catalogCache;
  try {
    const [bundled, cachedRemote] = await Promise.all([
      fetchBundledCatalog(),
      loadCachedRemoteCatalog(),
    ]);
    const merged = mergeDictCatalogs(bundled, cachedRemote);
    catalogCache = merged.catalog;
    return catalogCache;
  } catch {
    return [STARTER_BOOK];
  }
}

/**
 * 后台静默向 Cloudflare 权威源对齐最新词书目录（短超时，失败静默回退本地）
 */
export async function refreshRemoteDictCatalog(options?: {
  timeoutMs?: number;
  overrideBaseUrl?: string;
}): Promise<MergedCatalogResult | null> {
  const remoteBase = resolveRemoteDictBaseUrl(options?.overrideBaseUrl);
  if (!remoteBase) return null;

  if (remoteRefreshInFlight && !options?.overrideBaseUrl) {
    return remoteRefreshInFlight;
  }

  const task = (async (): Promise<MergedCatalogResult | null> => {
    try {
      const [bundled, remoteRaw] = await Promise.all([
        fetchBundledCatalog(),
        fetchJsonAdaptive<unknown>(
          buildRemoteUrl(remoteBase, '/dicts/index.json'),
          options?.timeoutMs ?? 3500
        ),
      ]);

      if (!Array.isArray(remoteRaw)) return null;
      const remoteList = remoteRaw.filter(isValidBookMeta);
      if (remoteList.length === 0) return null;

      await saveCachedRemoteCatalog(remoteList);
      const merged = mergeDictCatalogs(bundled, remoteList);
      catalogCache = merged.catalog;

      for (const id of [...merged.updatedBookIds, ...merged.addedBookIds]) {
        backfilledBooks.delete(id);
      }
      return merged;
    } catch {
      return null;
    }
  })();

  if (!options?.overrideBaseUrl) {
    remoteRefreshInFlight = task;
  }
  try {
    return await task;
  } finally {
    if (remoteRefreshInFlight === task) {
      remoteRefreshInFlight = null;
    }
  }
}

export function resetDictLoaderCachesForTest(): void {
  catalogCache = null;
  bundledCatalogCache = null;
  bundledCatalogInFlight = null;
  previewCache.clear();
  backfilledBooks.clear();
  backfillInFlight.clear();
  remoteRefreshInFlight = null;
}

export function getWordBookIds(word: WordItem): string[] {
  if (word.bookIds && word.bookIds.length > 0) {
    return word.bookIds;
  }
  return [word.id.startsWith('seed-') ? STARTER_BOOK_ID : 'custom'];
}

/**
 * 解析 activeBookId：
 * - 'none' -> []（尚未选择词书，新用户初始态）
 * - 空字符串或 'all' -> null（表示全部已选词书）
 * - 单本 'cet4-core' -> ['cet4-core']
 * - 多选 'cet4-core,ielts-core' -> ['cet4-core', 'ielts-core']
 */
export function parseActiveBookIds(activeBookId: string | undefined): string[] | null {
  const raw = (activeBookId || '').trim();
  if (raw === NO_BOOK_ID) return [];
  if (!raw || raw === 'all') return null;
  const ids = Array.from(
    new Set(
      raw
        .split(',')
        .map((id) => id.trim())
        .filter((id) => Boolean(id) && id !== NO_BOOK_ID)
    )
  );
  if (ids.length === 0 || ids.includes('all')) return null;
  return ids;
}

/**
 * 将选中的词书 ID 列表序列化为规范的 activeBookId 字符串（多本时排序去重以保证队列快照与跨端同步稳定）
 */
export function serializeActiveBookIds(bookIds: string[]): string {
  const unique = Array.from(
    new Set(
      bookIds
        .map((id) => id.trim())
        .filter((id) => Boolean(id) && id !== 'all' && id !== NO_BOOK_ID)
    )
  );
  if (unique.length === 0) return STARTER_BOOK_ID;
  if (unique.length === 1) return unique[0];
  return unique.sort().join(',');
}

export function isWordInBook(
  word: WordItem,
  activeBookId: string,
  activeBookUnits?: ActiveBookUnitsMap
): boolean {
  const selectedIds = parseActiveBookIds(activeBookId);
  if (!selectedIds) return true;
  const wordBooks = getWordBookIds(word);
  return selectedIds.some((id) => {
    if (!wordBooks.includes(id)) return false;
    const unitScope = activeBookUnits?.[id];
    if (!unitScope || unitScope.length === 0) return true;
    const wordBookUnits = extractBookUnitIdsFromWord(word.unitIds, id);
    if (wordBookUnits.length === 0) return false;
    return wordBookUnits.some((uId) => unitScope.includes(uId));
  });
}

/**
 * 按需拉取某本词书的词条（内置兜底 + 云端新版）并写入本地 IndexedDB：
 * - 若单词已存在（例如在其他词书学过），保留全部学习进度与用户已选助记，合并补充多条候选助记与例句
 * - 生成确定性 ID（dict-<lowercase>），确保手机/电脑分别下载同一词书也能无缝合并进度
 */
export async function installBookIntoDB(
  book: DictBookMeta
): Promise<{ added: number; linked: number }> {
  if (book.builtIn || !book.file) {
    return { added: 0, linked: 0 };
  }

  const inflight = installingBooks.get(book.id);
  if (inflight) {
    return inflight;
  }

  const task = (async () => {
    const entries = await loadBookEntries(book);
    const now = Date.now();

    const existingAll = await db.words.toArray();
    const byLowerWord = new Map<string, WordItem>();
    for (const w of existingAll) {
      byLowerWord.set(w.word.trim().toLowerCase(), w);
    }

    const toPut: WordItem[] = [];
    let added = 0;
    let linked = 0;

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const wordText = String(entry.w || '').trim();
      const meaning = String(entry.m || '').trim();
      if (!wordText || !meaning) continue;

      const entryMnemonics = extractEntryMnemonics(entry);
      const lower = wordText.toLowerCase();
      const existing = byLowerWord.get(lower);

      if (existing) {
        const currentBooks = getWordBookIds(existing);
        const currentMnemonics = getWordMnemonics(existing);
        const mergedMnemonics = mergeMnemonicCandidates(currentMnemonics, entryMnemonics);
        const unitKey = entry.u ? makeWordUnitKey(book.id, entry.u) : '';
        const mergedUnitIds = unitKey
          ? mergeWordUnitKeys(existing.unitIds, [unitKey])
          : existing.unitIds;
        const needsUnit = Boolean(
          unitKey && !(existing.unitIds && existing.unitIds.includes(unitKey))
        );

        const needsLink = !currentBooks.includes(book.id) || existing.deleted || needsUnit;
        const needsMeta =
          mergedMnemonics.length > currentMnemonics.length ||
          (!existing.example && Boolean(entry.e)) ||
          (!existing.phonetic && Boolean(entry.p));

        if (needsLink || needsMeta) {
          const nextBooks = currentBooks.includes(book.id)
            ? currentBooks
            : [...currentBooks, book.id];
          const activeIdx = existing.activeMnemonicIndex ?? 0;
          const updated: WordItem = {
            ...existing,
            bookIds: nextBooks,
            ...(mergedUnitIds ? { unitIds: mergedUnitIds } : {}),
            phonetic: existing.phonetic || entry.p || '',
            pos: existing.pos || entry.s || '',
            mnemonics: mergedMnemonics,
            activeMnemonicIndex: Math.min(activeIdx, Math.max(0, mergedMnemonics.length - 1)),
            mnemonic: existing.mnemonic || mergedMnemonics[0] || '',
            example: existing.example || entry.e || '',
            exampleCn: existing.exampleCn || entry.ec || '',
            deleted: false,
          };
          byLowerWord.set(lower, updated);
          toPut.push(updated);
          linked++;
        }
        continue;
      }

      const safeSlug = lower.replace(/[^a-z0-9-]+/g, '_').replace(/^_+|_+$/g, '');
      const id = `dict-${safeSlug || i}`;
      const unitKey = entry.u ? makeWordUnitKey(book.id, entry.u) : '';
      const created: WordItem = {
        id,
        word: wordText,
        phonetic: entry.p || '',
        pos: entry.s || '',
        meaning,
        mnemonic: entryMnemonics[0] || '',
        mnemonics: entryMnemonics,
        activeMnemonicIndex: 0,
        example: entry.e || '',
        exampleCn: entry.ec || '',
        bookIds: [book.id],
        ...(unitKey ? { unitIds: [unitKey] } : {}),
        stage: 0,
        ease: 1.0,
        stabilityHours: 12,
        nextReviewAt: 0,
        lastReviewedAt: null,
        reviewCount: 0,
        lapseCount: 0,
        inSessionRetry: false,
        status: 'new',
        createdAt: now + i,
        updatedAt: now,
      };
      byLowerWord.set(lower, created);
      toPut.push(created);
      added++;
    }

    if (toPut.length > 0) {
      await db.words.bulkPut(toPut);
    }
    ensureBackfillResetSubscription();
    backfilledBooks.add(book.id);
    await markBookMaterialized(book.id);

    return { added, linked };
  })();

  installingBooks.set(book.id, task);
  try {
    return await task;
  } finally {
    installingBooks.delete(book.id);
  }
}

/**
 * 为本地已安装的词书静默回填多条候选助记与双语例句（含云端热更版本增量回填，绝不改动学习进度与用户已选助记）
 */
export async function backfillBookMetadataInDB(book: DictBookMeta): Promise<number> {
  ensureBackfillResetSubscription();
  const backfillKey = `${book.id}::${book.version || 'bundled'}`;
  if (backfilledBooks.has(backfillKey)) return 0;
  const inflight = backfillInFlight.get(backfillKey);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const entries = await fetchBookPreviewWords(book);
      if (entries.length === 0) {
        backfilledBooks.add(backfillKey);
        return 0;
      }

      const byLower = new Map<string, PreviewWordEntry>();
      for (const e of entries) {
        byLower.set(e.word.trim().toLowerCase(), e);
      }

      const all = await db.words.toArray();
      const updates: WordItem[] = [];

      for (const w of all) {
        if (w.deleted || !isWordInBook(w, book.id)) continue;
        const src = byLower.get(w.word.trim().toLowerCase());
        if (!src) continue;

        const currentList = getWordMnemonics(w);
        const mergedList = mergeMnemonicCandidates(currentList, src.mnemonics);

        const hasNewMnemonics =
          mergedList.length > currentList.length ||
          (!Array.isArray(w.mnemonics) && mergedList.length > 0);
        const missingExample = !w.example && Boolean(src.example);
        const missingExampleCn = !w.exampleCn && Boolean(src.exampleCn);
        const missingPhonetic = !w.phonetic && Boolean(src.phonetic);
        const unitKey = src.unitId ? makeWordUnitKey(book.id, src.unitId) : '';
        const missingUnit = Boolean(unitKey && !(w.unitIds && w.unitIds.includes(unitKey)));

        if (hasNewMnemonics || missingExample || missingExampleCn || missingPhonetic || missingUnit) {
          const activeIdx = w.activeMnemonicIndex ?? 0;
          const safeIdx = Math.min(activeIdx, Math.max(0, mergedList.length - 1));
          const mergedUnitIds = unitKey ? mergeWordUnitKeys(w.unitIds, [unitKey]) : w.unitIds;
          updates.push({
            ...w,
            ...(mergedUnitIds ? { unitIds: mergedUnitIds } : {}),
            phonetic: w.phonetic || src.phonetic || '',
            mnemonics: mergedList,
            activeMnemonicIndex: safeIdx,
            mnemonic: w.mnemonic || mergedList[safeIdx] || '',
            example: w.example || src.example || '',
            exampleCn: w.exampleCn || src.exampleCn || '',
          });
        }
      }

      if (updates.length > 0) {
        await db.words.bulkPut(updates);
      }
      backfilledBooks.add(backfillKey);
      return updates.length;
    } catch {
      return 0;
    } finally {
      backfillInFlight.delete(backfillKey);
    }
  })();

  backfillInFlight.set(backfillKey, task);
  return task;
}

/**
 * 卸载词书：仅移除词书关联并清理该词书下“未学过且不属于其他词书”的词条，绝不删除已学进度
 */
export async function uninstallBookFromDB(bookId: string): Promise<void> {
  if (bookId === STARTER_BOOK_ID) return;
  const all = await db.words.toArray();
  const toPut: WordItem[] = [];
  const toDelete: string[] = [];

  for (const w of all) {
    const books = getWordBookIds(w);
    if (!books.includes(bookId)) continue;
    const remaining = books.filter((b) => b !== bookId);
    if (remaining.length === 0 && w.status === 'new' && w.reviewCount === 0 && w.id.startsWith('dict-')) {
      toDelete.push(w.id);
    } else {
      const nextUnitIds = removeBookUnitKeys(w.unitIds, bookId);
      const nextWord: WordItem = { ...w, bookIds: remaining.length > 0 ? remaining : ['custom'] };
      if (nextUnitIds) nextWord.unitIds = nextUnitIds;
      else delete nextWord.unitIds;
      toPut.push(nextWord);
    }
  }

  await db.transaction('rw', db.words, async () => {
    if (toPut.length > 0) await db.words.bulkPut(toPut);
    if (toDelete.length > 0) await db.words.bulkDelete(toDelete);
  });
  await unmarkBookMaterialized(bookId);
}

/**
 * 同步后对账本地词书：
 * 1) 立即移除已在远端被卸载的词书（仅清理未学词条，绝不丢失已学进度）
 * 2) 计算出本机尚未下载完整的远端词书 ID 列表，供后台静默补齐下载
 */
export async function reconcileRemovedBooksAndFindMissing(
  prevInstalledBookIds: string[],
  nextInstalledBookIds: string[]
): Promise<{ removedIds: string[]; missingIds: string[] }> {
  const materialized = await getMaterializedBookSet(prevInstalledBookIds);
  const nextSet = new Set([STARTER_BOOK_ID, ...nextInstalledBookIds]);

  const candidateToRemove = new Set([...prevInstalledBookIds, ...materialized]);
  const removedIds: string[] = [];
  for (const id of candidateToRemove) {
    if (id && id !== STARTER_BOOK_ID && id !== 'all' && !nextSet.has(id)) {
      await uninstallBookFromDB(id);
      removedIds.push(id);
    }
  }

  const missingIds = Array.from(nextSet).filter(
    (id) => id && id !== STARTER_BOOK_ID && id !== 'all' && !materialized.has(id)
  );

  return { removedIds, missingIds };
}

/**
 * 后台按需补齐下载本机缺失的远端已选词书（自动先尝试刷新远端目录，确保电脑端新发布的词书也能顺利下载）
 */
export async function downloadMissingSyncedBooks(missingIds: string[]): Promise<string[]> {
  if (missingIds.length === 0) return [];
  let catalog = await fetchDictCatalog();
  let byId = new Map(catalog.map((b) => [b.id, b]));

  const hasUnknownBook = missingIds.some((id) => !byId.has(id));
  if (hasUnknownBook) {
    const refreshed = await refreshRemoteDictCatalog();
    if (refreshed) {
      catalog = refreshed.catalog;
      byId = new Map(catalog.map((b) => [b.id, b]));
    }
  }

  const installed: string[] = [];

  for (const id of missingIds) {
    const meta = byId.get(id);
    if (!meta || meta.builtIn || !meta.file) continue;
    try {
      await installBookIntoDB(meta);
      installed.push(id);
    } catch {
      // 网络暂不可用或单本拉取失败时静默跳过，下次同步自动重试
    }
  }

  return installed;
}
