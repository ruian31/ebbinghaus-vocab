import type { DictBookMeta, WordItem } from '../../types/vocab';
import { createSeedData } from '../../data/seedWords';
import { db, notifyLocalDataChanged } from '../storage/db';
import {
  STARTER_BOOK_ID,
  getWordBookIds,
  isWordInBook,
  parseActiveBookIds,
} from './dictLoader';
import { getWordStemCandidates, normalizeLookupWord } from './wordRoots';

export type CompactSearchTuple = [string, string, string, string, number[]];

export interface GlobalSearchIndexFile {
  version: string;
  schemaVersion: 1;
  generatedAt: string;
  stats?: {
    bookCount: number;
    totalRawEntries: number;
    uniqueWords: number;
  };
  books: string[];
  entries: CompactSearchTuple[];
}

export interface GlobalSearchIndexEntry {
  key: string;
  word: string;
  wordLower: string;
  phonetic: string;
  pos: string;
  meaning: string;
  meaningLower: string;
  bookIds: string[];
}

export interface LoadedGlobalSearchIndex {
  version: string;
  books: string[];
  entries: GlobalSearchIndexEntry[];
  byKey: Map<string, GlobalSearchIndexEntry>;
}

export interface GlobalWordSearchHit {
  key: string;
  word: string;
  phonetic: string;
  pos: string;
  meaning: string;
  /** 单词归属的全部词书 ID（合并本地已关联词书与全库索引） */
  bookIds: string[];
  /** 若本地词库已有该词，携带其 WordItem（含学习状态与进度） */
  localWord?: WordItem;
  /** 是否曾在本地词库中存在但已被用户删除（支持一键恢复原词条与学习进度） */
  wasDeletedLocally?: boolean;
  /** 是否属于当前正在学习的词书 */
  inActiveBook: boolean;
  /** 是否通过词形还原命中原形（例如搜索 abandoned 命中 abandon） */
  matchedLemma?: boolean;
  /** 相关度排序分 */
  score: number;
}

export interface SearchGlobalWordsOptions {
  localWords: WordItem[];
  indexEntries: GlobalSearchIndexEntry[];
  activeBookId: string;
  installedBookIds?: Iterable<string>;
  /** 仅返回不属于当前词书的结果（用于“当前词书未找到时的跨书补全”） */
  excludeActiveBook?: boolean;
  limit?: number;
}

export const CUSTOM_BOOK_ID = 'custom';
const SEARCH_INDEX_PATH = '/dicts/search-index.json';
const RECENT_SEARCHES_KEY = 'ebbinghaus-global-search-history-v1';
const MAX_RECENT_SEARCHES = 8;

let loadedIndexCache: LoadedGlobalSearchIndex | null = null;
let loadIndexPromise: Promise<LoadedGlobalSearchIndex> | null = null;

function buildSeedEntriesMap(): Map<string, GlobalSearchIndexEntry> {
  const map = new Map<string, GlobalSearchIndexEntry>();
  const { words } = createSeedData();
  for (const w of words) {
    const word = w.word.trim();
    const wordLower = word.toLowerCase();
    const key = normalizeLookupWord(word) || wordLower;
    if (!key) continue;
    map.set(key, {
      key,
      word,
      wordLower,
      phonetic: w.phonetic || '',
      pos: w.pos || '',
      meaning: w.meaning || '',
      meaningLower: (w.meaning || '').toLowerCase(),
      bookIds: [STARTER_BOOK_ID],
    });
  }
  return map;
}

export function decodeGlobalSearchIndex(raw: Partial<GlobalSearchIndexFile>): LoadedGlobalSearchIndex {
  const books = Array.isArray(raw.books)
    ? raw.books.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : [];
  const byKey = buildSeedEntriesMap();

  if (Array.isArray(raw.entries)) {
    for (const tuple of raw.entries) {
      if (!Array.isArray(tuple) || tuple.length < 5) continue;
      const [rawWord, rawPhonetic, rawPos, rawMeaning, rawBookIndices] = tuple;
      const word = typeof rawWord === 'string' ? rawWord.trim() : '';
      const meaning = typeof rawMeaning === 'string' ? rawMeaning.trim() : '';
      if (!word || !meaning) continue;

      const wordLower = word.toLowerCase();
      const key = normalizeLookupWord(word) || wordLower;
      if (!key) continue;

      const bookIds: string[] = [];
      if (Array.isArray(rawBookIndices)) {
        for (const idx of rawBookIndices) {
          if (typeof idx === 'number' && idx >= 0 && idx < books.length) {
            const id = books[idx];
            if (id && !bookIds.includes(id)) bookIds.push(id);
          }
        }
      }

      const existing = byKey.get(key);
      if (existing) {
        if (!existing.phonetic && typeof rawPhonetic === 'string' && rawPhonetic.trim()) {
          existing.phonetic = rawPhonetic.trim();
        }
        if (!existing.pos && typeof rawPos === 'string' && rawPos.trim()) {
          existing.pos = rawPos.trim();
        }
        for (const id of bookIds) {
          if (!existing.bookIds.includes(id)) {
            existing.bookIds.push(id);
          }
        }
      } else {
        byKey.set(key, {
          key,
          word,
          wordLower,
          phonetic: typeof rawPhonetic === 'string' ? rawPhonetic.trim() : '',
          pos: typeof rawPos === 'string' ? rawPos.trim() : '',
          meaning,
          meaningLower: meaning.toLowerCase(),
          bookIds,
        });
      }
    }
  }

  return {
    version: typeof raw.version === 'string' ? raw.version : '',
    books: [STARTER_BOOK_ID, ...books.filter((id) => id !== STARTER_BOOK_ID)],
    entries: Array.from(byKey.values()),
    byKey,
  };
}

/**
 * 同步读取已常驻内存的跨书搜索索引（未加载时返回 null）
 */
export function getLoadedGlobalSearchIndexSync(): LoadedGlobalSearchIndex | null {
  return loadedIndexCache;
}

/**
 * 懒加载全词书搜索索引 `/dicts/search-index.json`（覆盖全部 35 本静态词书 + 内置入门词书，Workbox 自动离线缓存）
 */
export function loadGlobalSearchIndex(): Promise<LoadedGlobalSearchIndex> {
  if (loadedIndexCache) return Promise.resolve(loadedIndexCache);
  if (loadIndexPromise) return loadIndexPromise;

  loadIndexPromise = (async () => {
    if (typeof fetch === 'undefined') {
      loadedIndexCache = decodeGlobalSearchIndex({ books: [], entries: [] });
      return loadedIndexCache;
    }

    try {
      const res = await fetch(SEARCH_INDEX_PATH);
      if (res.ok) {
        const parsed = (await res.json()) as Partial<GlobalSearchIndexFile>;
        if (parsed && Array.isArray(parsed.entries) && Array.isArray(parsed.books)) {
          loadedIndexCache = decodeGlobalSearchIndex(parsed);
          return loadedIndexCache;
        }
      }
    } catch {
      // 离线且未缓存时回退内置入门词书，不中断用户本地词库搜索
    }

    const fallback = decodeGlobalSearchIndex({ books: [], entries: [] });
    return fallback;
  })();

  return loadIndexPromise.finally(() => {
    if (!loadedIndexCache) {
      loadIndexPromise = null;
    }
  });
}

export function resetGlobalSearchIndexCacheForTest(): void {
  loadedIndexCache = null;
  loadIndexPromise = null;
}

export function lookupInGlobalSearchIndexSync(
  candidates: string[]
): { matchedKey: string; entry: GlobalSearchIndexEntry } | null {
  if (!loadedIndexCache) return null;
  for (const raw of candidates) {
    const key = normalizeLookupWord(raw) || raw.trim().toLowerCase();
    if (!key) continue;
    const hit = loadedIndexCache.byKey.get(key);
    if (hit) return { matchedKey: key, entry: hit };
  }
  return null;
}

export async function lookupInGlobalSearchIndex(
  candidates: string[]
): Promise<{ matchedKey: string; entry: GlobalSearchIndexEntry } | null> {
  const index = await loadGlobalSearchIndex();
  for (const raw of candidates) {
    const key = normalizeLookupWord(raw) || raw.trim().toLowerCase();
    if (!key) continue;
    const hit = index.byKey.get(key);
    if (hit) return { matchedKey: key, entry: hit };
  }
  return null;
}

/**
 * 排序词书标签展示顺序：当前词书 > 已装词书 > 其他内置词书 > 自定义生词
 */
export function sortBookIdsForDisplay(
  bookIds: string[],
  activeBookSet: Set<string>,
  installedSet: Set<string>
): string[] {
  const unique = Array.from(new Set(bookIds.filter(Boolean)));
  const rank = (id: string): number => {
    if (id === CUSTOM_BOOK_ID) return 3;
    if (activeBookSet.has(id)) return 0;
    if (installedSet.has(id)) return 1;
    return 2;
  };
  return unique.sort((a, b) => rank(a) - rank(b));
}

export function resolveBookLabel(
  bookId: string,
  catalogMap: Map<string, DictBookMeta>
): string {
  if (bookId === CUSTOM_BOOK_ID) return '自定义生词';
  if (bookId === STARTER_BOOK_ID) return '精选高频入门';
  return catalogMap.get(bookId)?.name || bookId;
}

function isAsciiWordQuery(q: string): boolean {
  return /^[a-z][a-z\-' ]*$/i.test(q);
}

function scoreMeaningMatch(meaningLower: string, q: string): number {
  const idx = meaningLower.indexOf(q);
  if (idx < 0) return 0;
  // 若匹配到独立释义分项（例如按分号/逗号分隔的完整词义），给予更高权重
  const segments = meaningLower.split(/[；;，,、/\s()（）]+/);
  if (segments.some((seg) => seg === q)) {
    return 680;
  }
  if (segments.some((seg) => seg.startsWith(q))) {
    return 540 - Math.min(30, idx);
  }
  return 420 - Math.min(40, idx);
}

/**
 * 跨书全局查词（纯函数）：
 * - 合并用户本地全部词条（含自定义生词与学习进度）与全库 35 本静态词书索引
 * - 支持英文精确/词形还原/前缀/子串匹配，以及中文释义精准匹配
 * - 自动标注每个词的归属词书列表与当前词书归属状态
 */
export function searchGlobalWords(
  rawQuery: string,
  options: SearchGlobalWordsOptions
): GlobalWordSearchHit[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];

  const {
    localWords,
    indexEntries,
    activeBookId,
    installedBookIds,
    excludeActiveBook = false,
    limit = 60,
  } = options;

  const parsedActive = parseActiveBookIds(activeBookId);
  const installedSet = new Set(installedBookIds ? Array.from(installedBookIds) : []);
  const activeBookSet = new Set<string>(
    parsedActive === null ? Array.from(installedSet) : parsedActive
  );

  const asciiQuery = isAsciiWordQuery(q);
  const normalizedQ = asciiQuery ? normalizeLookupWord(q) || q : q;
  const stemCandidates = asciiQuery ? getWordStemCandidates(normalizedQ) : [];
  const lemmaSet = new Set(stemCandidates.filter((cand) => cand !== q && cand !== normalizedQ));

  // 建立本地词条映射（分别记录活跃词条与已删除墓碑词条，便于准确区分当前词书归属与支持一键恢复）
  const localByKey = new Map<string, WordItem>();
  const deletedByKey = new Map<string, WordItem>();
  for (const w of localWords) {
    const lower = w.word.trim().toLowerCase();
    const key = normalizeLookupWord(w.word) || lower;
    if (!key) continue;
    if (w.deleted) {
      const prevDeleted = deletedByKey.get(key);
      if (!prevDeleted || w.updatedAt > prevDeleted.updatedAt) {
        deletedByKey.set(key, w);
      }
      continue;
    }
    const prev = localByKey.get(key);
    if (!prev || w.updatedAt > prev.updatedAt) {
      localByKey.set(key, w);
    }
  }

  const hits: GlobalWordSearchHit[] = [];
  const seenKeys = new Set<string>();

  const evaluateCandidate = (params: {
    key: string;
    word: string;
    wordLower: string;
    phonetic: string;
    pos: string;
    meaning: string;
    meaningLower: string;
    bookIds: string[];
    localWord?: WordItem;
    wasDeletedLocally?: boolean;
  }) => {
    // 只有本地未删除且属于当前词书的词条才视为「已在当前词书」；
    // 若用户刚从当前词书删除了该词，即使静态词书目录包含它，也不应误判为已在当前词书而被过滤或无法重新加入。
    const inActiveBook = Boolean(params.localWord && isWordInBook(params.localWord, activeBookId));

    if (excludeActiveBook && inActiveBook) {
      return;
    }

    let baseScore = 0;
    let matchedLemma = false;

    if (params.wordLower === q || params.key === normalizedQ) {
      baseScore = 1000;
    } else if (lemmaSet.size > 0 && (lemmaSet.has(params.wordLower) || lemmaSet.has(params.key))) {
      baseScore = 880;
      matchedLemma = true;
    } else if (params.wordLower.startsWith(q)) {
      baseScore = 760 - Math.min(80, Math.max(0, params.wordLower.length - q.length) * 4);
    } else if (asciiQuery && params.wordLower.includes(q)) {
      const idx = params.wordLower.indexOf(q);
      baseScore = 520 - Math.min(60, idx * 3);
    } else {
      baseScore = scoreMeaningMatch(params.meaningLower, q);
      // 非纯英文查询时也允许命中含符号的英文原词
      if (baseScore === 0 && params.wordLower.includes(q)) {
        baseScore = 500;
      }
    }

    if (baseScore <= 0) return;

    const sortedBooks = sortBookIdsForDisplay(params.bookIds, activeBookSet, installedSet);
    const freqBonus = Math.min(18, sortedBooks.filter((id) => id !== CUSTOM_BOOK_ID).length * 2);
    const activeBonus = inActiveBook ? 30 : 0;
    const localBonus = params.localWord ? 15 : 0;

    hits.push({
      key: params.key,
      word: params.word,
      phonetic: params.phonetic,
      pos: params.pos,
      meaning: params.meaning,
      bookIds: sortedBooks,
      localWord: params.localWord,
      wasDeletedLocally: params.wasDeletedLocally || undefined,
      inActiveBook,
      matchedLemma: matchedLemma || undefined,
      score: baseScore + activeBonus + localBonus + freqBonus,
    });
  };

  // 1) 扫描全库索引，并合并本机已有词条的进度与 bookIds
  for (const entry of indexEntries) {
    seenKeys.add(entry.key);
    const localWord = localByKey.get(entry.key);
    const wasDeletedLocally = !localWord && deletedByKey.has(entry.key);
    const mergedBookIds = localWord
      ? [...getWordBookIds(localWord), ...entry.bookIds]
      : entry.bookIds;

    evaluateCandidate({
      key: entry.key,
      word: localWord?.word || entry.word,
      wordLower: (localWord?.word || entry.word).toLowerCase(),
      phonetic: localWord?.phonetic || entry.phonetic,
      pos: localWord?.pos || entry.pos,
      meaning: localWord?.meaning || entry.meaning,
      meaningLower: (localWord?.meaning || entry.meaning).toLowerCase(),
      bookIds: mergedBookIds,
      localWord,
      wasDeletedLocally,
    });
  }

  // 2) 补充仅存在于本地词库（如自定义生词、外部导入词或离线未加载索引时）的词条
  for (const [key, localWord] of localByKey) {
    if (seenKeys.has(key)) continue;
    const wordLower = localWord.word.trim().toLowerCase();
    evaluateCandidate({
      key,
      word: localWord.word,
      wordLower,
      phonetic: localWord.phonetic || '',
      pos: localWord.pos || '',
      meaning: localWord.meaning || '',
      meaningLower: (localWord.meaning || '').toLowerCase(),
      bookIds: getWordBookIds(localWord),
      localWord,
    });
  }

  hits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.word.length - b.word.length || a.word.localeCompare(b.word);
  });

  return hits.slice(0, limit);
}

/**
 * 将跨书搜索命中的词一键加入本机词库（或关联到当前正在学习的词书 / 恢复曾删除的词条），不破坏任何已有复习进度。
 */
export async function addGlobalHitToVocab(
  hit: GlobalWordSearchHit,
  activeBookId: string
): Promise<{ word: WordItem; action: 'added' | 'linked' | 'restored' | 'already-active' }> {
  const now = Date.now();
  const normalizedTarget = hit.word.trim().toLowerCase();
  const selectedIds = parseActiveBookIds(activeBookId);
  const targetBookIds = Array.from(new Set([...(selectedIds ?? []), CUSTOM_BOOK_ID]));

  // 先检查本地 IndexedDB 是否已有该词（含未传 localWord、刚刚新增、或此前被软删除的词条）
  let existingActive: WordItem | undefined;
  let existingDeleted: WordItem | undefined;

  if (hit.localWord && !hit.localWord.deleted) {
    const latest = await db.words.get(hit.localWord.id);
    if (latest && !latest.deleted) {
      existingActive = latest;
    } else if (latest && latest.deleted) {
      existingDeleted = latest;
    } else {
      existingActive = hit.localWord;
    }
  } else {
    const allWords = await db.words.toArray();
    for (const w of allWords) {
      if (w.word.trim().toLowerCase() !== normalizedTarget) continue;
      if (!w.deleted) {
        if (!existingActive || w.updatedAt > existingActive.updatedAt) {
          existingActive = w;
        }
      } else if (!existingDeleted || w.updatedAt > existingDeleted.updatedAt) {
        existingDeleted = w;
      }
    }
  }

  if (existingActive) {
    if (isWordInBook(existingActive, activeBookId)) {
      return { word: existingActive, action: 'already-active' };
    }
    const currentBooks = getWordBookIds(existingActive);
    const nextBooks = Array.from(new Set([...currentBooks, ...targetBookIds]));
    const updated: WordItem = {
      ...existingActive,
      bookIds: nextBooks,
      phonetic: existingActive.phonetic || hit.phonetic || '',
      pos: existingActive.pos || hit.pos || '',
      meaning: existingActive.meaning || hit.meaning,
      updatedAt: now,
    };
    await db.words.put(updated);
    notifyLocalDataChanged();
    return { word: updated, action: 'linked' };
  }

  if (existingDeleted) {
    const currentBooks = getWordBookIds(existingDeleted);
    const nextBooks = Array.from(new Set([...currentBooks, ...targetBookIds]));
    const restored: WordItem = {
      ...existingDeleted,
      deleted: false,
      bookIds: nextBooks,
      phonetic: existingDeleted.phonetic || hit.phonetic || '',
      pos: existingDeleted.pos || hit.pos || '',
      meaning: existingDeleted.meaning || hit.meaning,
      updatedAt: now,
    };
    await db.words.put(restored);
    notifyLocalDataChanged();
    return { word: restored, action: 'restored' };
  }

  const safeSlug = normalizedTarget.replace(/[^a-z0-9-]+/g, '_').replace(/^_+|_+$/g, '');
  const hasCatalogBook = hit.bookIds.some((id) => id !== CUSTOM_BOOK_ID);
  const id =
    hasCatalogBook && safeSlug
      ? `dict-${safeSlug}`
      : `custom-${safeSlug || 'word'}-${now.toString(36)}`;

  const created: WordItem = {
    id,
    word: hit.word,
    phonetic: hit.phonetic || '',
    pos: hit.pos || '',
    meaning: hit.meaning || '（待补充释义）',
    example: '',
    exampleCn: '',
    mnemonic: '',
    bookIds: targetBookIds,
    stage: 0,
    ease: 1.0,
    stabilityHours: 12,
    nextReviewAt: 0,
    lastReviewedAt: null,
    reviewCount: 0,
    lapseCount: 0,
    inSessionRetry: false,
    status: 'new',
    createdAt: now,
    updatedAt: now,
  };

  await db.words.put(created);
  notifyLocalDataChanged();
  return { word: created, action: 'added' };
}

export function loadRecentGlobalSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

export function recordRecentGlobalSearch(term: string): string[] {
  const cleaned = term.trim();
  if (!cleaned) return loadRecentGlobalSearches();
  const prev = loadRecentGlobalSearches();
  const lower = cleaned.toLowerCase();
  const next = [cleaned, ...prev.filter((item) => item.toLowerCase() !== lower)].slice(
    0,
    MAX_RECENT_SEARCHES
  );
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function clearRecentGlobalSearches(): void {
  try {
    localStorage.removeItem(RECENT_SEARCHES_KEY);
  } catch {
    // ignore storage errors
  }
}
