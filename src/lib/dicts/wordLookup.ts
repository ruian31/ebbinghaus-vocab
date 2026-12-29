import type { SavedWordRootAnalysis, WordItem, WordRootCacheMap } from '../../types/vocab';
import { getMorphemeById, type MorphemeEntry } from '../../data/morphemes';
import {
  db,
  getCachedWordRootAnalyses,
  loadWordRootAnalyses,
  notifyLocalDataChanged,
  saveWordRootAnalysis,
  subscribeWordsTableCleared,
  type CompactDictEntryRecord,
} from '../storage/db';
import { getWordBookIds, parseActiveBookIds } from './dictLoader';
import {
  lookupInGlobalSearchIndex,
  lookupInGlobalSearchIndexSync,
  type GlobalSearchIndexEntry,
} from './globalSearch';
import { appendMnemonicOnWord, getWordMnemonics } from '../learning/mnemonics';
import {
  buildWordRootAnalysis,
  getWordStemCandidates,
  normalizeLookupWord,
  type PrebuiltWordRootInput,
  type WordRootAnalysis,
} from './wordRoots';
import { lookupInWordRootsBank, lookupInWordRootsBankSync } from './wordRootsBank';

export interface WordLookupResult {
  /** 用户点击的原始词 */
  queryWord: string;
  /** 实际命中的词条拼写（如点击 experienced 命中 experience） */
  word: string;
  phonetic: string;
  pos: string;
  meaning: string;
  example: string;
  exampleCn: string;
  mnemonics: string[];
  /** 若该词已存在于用户本地词库，返回其 WordItem 引用 */
  existingWord?: WordItem;
  /** 是否通过词形还原命中原形 */
  matchedLemma?: boolean;
  /** 数据来源 */
  dictionarySource: 'local-vocab' | 'dict-cache' | 'search-index' | 'bundled-dict' | 'morpheme-only';
  /** 单词归属的词书 ID 列表（用于展示“所属词书”） */
  bookIds?: string[];
  /** 词根词缀结构化分析 */
  analysis: WordRootAnalysis;
}

export interface MorphemeFamilyWord {
  word: string;
  meaning: string;
  pos?: string;
  phonetic?: string;
  inVocab: boolean;
}

export interface MorphemeFamilyResult {
  morpheme: MorphemeEntry;
  words: MorphemeFamilyWord[];
}

const FALLBACK_BUNDLED_BOOKS = [
  'cet4-core.json',
  'cet6-core.json',
  'gaokao-core.json',
  'kaoyan-core.json',
];

let bundledDictIndexPromise: Promise<Map<string, CompactDictEntryRecord>> | null = null;
let bundledDictIndexCache: Map<string, CompactDictEntryRecord> | null = null;
let localVocabMapCache: Map<string, WordItem> | null = null;
let localVocabMapPromise: Promise<Map<string, WordItem>> | null = null;
let localVocabMapVersion = 0;
let localVocabHooksInstalled = false;

export function invalidateLocalVocabMapCache(): void {
  localVocabMapVersion += 1;
  localVocabMapCache = null;
  localVocabMapPromise = null;
}

function ensureLocalVocabCacheHooks(): void {
  if (localVocabHooksInstalled) return;
  localVocabHooksInstalled = true;

  subscribeWordsTableCleared(invalidateLocalVocabMapCache);

  if (typeof db?.words?.hook !== 'function') return;

  db.words.hook('creating', () => {
    invalidateLocalVocabMapCache();
  });

  db.words.hook('deleting', () => {
    invalidateLocalVocabMapCache();
  });

  db.words.hook('updating', (modifications, _primKey, obj) => {
    if (!localVocabMapCache) return;
    if ('word' in modifications || 'deleted' in modifications) {
      invalidateLocalVocabMapCache();
      return;
    }
    const key = normalizeLookupWord(obj.word);
    if (key && localVocabMapCache.has(key)) {
      localVocabMapCache.set(key, { ...obj, ...modifications } as WordItem);
    }
  });
}

function collectCompactMnemonics(entry: CompactDictEntryRecord): string[] {
  const list: string[] = [];
  if (entry.r?.trim()) list.push(entry.r.trim());
  if (Array.isArray(entry.rs)) {
    for (const item of entry.rs) {
      if (typeof item === 'string' && item.trim() && !list.includes(item.trim())) {
        list.push(item.trim());
      }
    }
  }
  return list;
}

function loadBundledDictIndex(): Promise<Map<string, CompactDictEntryRecord>> {
  if (bundledDictIndexCache) return Promise.resolve(bundledDictIndexCache);
  if (bundledDictIndexPromise) return bundledDictIndexPromise;

  bundledDictIndexPromise = (async () => {
    const map = new Map<string, CompactDictEntryRecord>();
    if (typeof fetch === 'undefined') {
      bundledDictIndexCache = map;
      return map;
    }

    await Promise.all(
      FALLBACK_BUNDLED_BOOKS.map(async (file) => {
        try {
          const res = await fetch(`/dicts/${file}`);
          if (!res.ok) return;
          const entries = (await res.json()) as CompactDictEntryRecord[];
          if (!Array.isArray(entries)) return;
          for (const entry of entries) {
            const key = normalizeLookupWord(entry.w);
            if (!key) continue;
            const prev = map.get(key);
            // 优先保留包含助记/释义更完整的词条
            if (
              !prev ||
              ((!prev.rs || prev.rs.length === 0) && entry.rs && entry.rs.length > 0)
            ) {
              map.set(key, entry);
            }
          }
        } catch {
          // 离线且未缓存该词书时静默跳过
        }
      })
    );
    bundledDictIndexCache = map;
    return map;
  })();

  return bundledDictIndexPromise;
}

async function getLocalVocabMap(): Promise<Map<string, WordItem>> {
  ensureLocalVocabCacheHooks();
  if (localVocabMapCache) return localVocabMapCache;
  if (localVocabMapPromise) return localVocabMapPromise;

  const version = localVocabMapVersion;
  localVocabMapPromise = (async () => {
    const allWords = await db.words.toArray();
    const map = new Map<string, WordItem>();
    for (const w of allWords) {
      if (w.deleted) continue;
      const key = normalizeLookupWord(w.word);
      if (!key) continue;
      if (!map.has(key)) {
        map.set(key, w);
      }
    }
    if (localVocabMapVersion === version) {
      localVocabMapCache = map;
    }
    return map;
  })();

  return localVocabMapPromise;
}

async function findInDictCache(
  candidates: string[]
): Promise<{ matchedKey: string; entry: CompactDictEntryRecord; bookIds: string[] } | null> {
  const cachedBooks = await db.dictCache.toArray();
  if (cachedBooks.length === 0) return null;

  const candidateSet = new Set(candidates);
  const found = new Map<string, { entry: CompactDictEntryRecord; bookIds: string[] }>();

  for (const book of cachedBooks) {
    for (const entry of book.entries) {
      const key = normalizeLookupWord(entry.w);
      if (!candidateSet.has(key)) continue;
      const existing = found.get(key);
      if (!existing) {
        found.set(key, { entry, bookIds: [book.bookId] });
      } else if (!existing.bookIds.includes(book.bookId)) {
        existing.bookIds.push(book.bookId);
      }
    }
  }

  for (const key of candidates) {
    const hit = found.get(key);
    if (hit) return { matchedKey: key, entry: hit.entry, bookIds: hit.bookIds };
  }
  return null;
}

function findSavedAiAnalysis(
  cache: WordRootCacheMap,
  words: string[]
): SavedWordRootAnalysis | null {
  for (const w of words) {
    const key = normalizeLookupWord(w);
    if (key && cache[key]) {
      return cache[key];
    }
  }
  return null;
}

function mergeBookIdsForLookup(primary?: string[], extra?: string[]): string[] | undefined {
  const merged = Array.from(new Set([...(primary ?? []), ...(extra ?? [])].filter(Boolean)));
  return merged.length > 0 ? merged : undefined;
}

function buildResultFromWordItem(
  queryWord: string,
  item: WordItem,
  matchedLemma: boolean,
  savedAi?: SavedWordRootAnalysis | null,
  bankEntry?: PrebuiltWordRootInput | null
): WordLookupResult {
  const mnemonics = getWordMnemonics(item);
  const indexHit = lookupInGlobalSearchIndexSync([item.word]);
  return {
    queryWord,
    word: item.word,
    phonetic: item.phonetic || '',
    pos: item.pos || '',
    meaning: item.meaning || '',
    example: item.example || '',
    exampleCn: item.exampleCn || '',
    mnemonics,
    existingWord: item,
    matchedLemma,
    dictionarySource: 'local-vocab',
    bookIds: mergeBookIdsForLookup(getWordBookIds(item), indexHit?.entry.bookIds),
    analysis: buildWordRootAnalysis(item.word, mnemonics, savedAi, bankEntry),
  };
}

function buildResultFromCompactEntry(
  queryWord: string,
  entry: CompactDictEntryRecord,
  matchedLemma: boolean,
  source: 'dict-cache' | 'bundled-dict',
  savedAi?: SavedWordRootAnalysis | null,
  bankEntry?: PrebuiltWordRootInput | null,
  bookIds?: string[]
): WordLookupResult {
  const mnemonics = collectCompactMnemonics(entry);
  const indexHit = lookupInGlobalSearchIndexSync([entry.w]);
  return {
    queryWord,
    word: entry.w,
    phonetic: entry.p || '',
    pos: entry.s || '',
    meaning: entry.m || '',
    example: entry.e || '',
    exampleCn: entry.ec || '',
    mnemonics,
    matchedLemma,
    dictionarySource: source,
    bookIds: mergeBookIdsForLookup(bookIds, indexHit?.entry.bookIds),
    analysis: buildWordRootAnalysis(entry.w, mnemonics, savedAi, bankEntry),
  };
}

function buildResultFromSearchIndexEntry(
  queryWord: string,
  entry: GlobalSearchIndexEntry,
  matchedLemma: boolean,
  savedAi?: SavedWordRootAnalysis | null,
  bankEntry?: PrebuiltWordRootInput | null
): WordLookupResult {
  return {
    queryWord,
    word: entry.word,
    phonetic: entry.phonetic,
    pos: entry.pos,
    meaning: entry.meaning,
    example: '',
    exampleCn: '',
    mnemonics: [],
    matchedLemma,
    dictionarySource: 'search-index',
    bookIds: entry.bookIds.length > 0 ? [...entry.bookIds] : undefined,
    analysis: buildWordRootAnalysis(entry.word, [], savedAi, bankEntry),
  };
}

/**
 * 同步快速路径：当静态词根包与 AI 词根缓存均已常驻内存时，首帧直接返回查词结果，
 * 避免抽屉滑升动画期间出现 loading 骨架屏到正文的二次闪烁。
 */
export function lookupWordWithRootsSync(
  rawWord: string,
  knownWord?: WordItem
): WordLookupResult | null {
  const savedAiCache = getCachedWordRootAnalyses();
  if (!savedAiCache) return null;

  const normalized = normalizeLookupWord(rawWord) || rawWord.trim();
  const displayQuery = rawWord.trim() || normalized;

  if (knownWord && normalizeLookupWord(knownWord.word) === normalized) {
    const keys = [knownWord.word, normalized];
    const savedAi = findSavedAiAnalysis(savedAiCache, keys);
    const bankEntry = savedAi ? null : lookupInWordRootsBankSync(keys);
    if (bankEntry === undefined) return null;
    return buildResultFromWordItem(displayQuery, knownWord, false, savedAi, bankEntry);
  }

  if (localVocabMapCache) {
    const candidates = getWordStemCandidates(normalized);
    for (let i = 0; i < candidates.length; i += 1) {
      const hit = localVocabMapCache.get(candidates[i]);
      if (hit) {
        const keys = [hit.word, candidates[0]];
        const savedAi = findSavedAiAnalysis(savedAiCache, keys);
        const bankEntry = savedAi ? null : lookupInWordRootsBankSync(keys);
        if (bankEntry === undefined) return null;
        return buildResultFromWordItem(displayQuery, hit, i > 0, savedAi, bankEntry);
      }
    }

    const searchIndexSyncHit = lookupInGlobalSearchIndexSync(candidates);
    if (searchIndexSyncHit) {
      const keys = [searchIndexSyncHit.entry.word, candidates[0]];
      const savedAi = findSavedAiAnalysis(savedAiCache, keys);
      const bankEntry = savedAi ? null : lookupInWordRootsBankSync(keys);
      if (bankEntry === undefined) return null;
      return buildResultFromSearchIndexEntry(
        displayQuery,
        searchIndexSyncHit.entry,
        searchIndexSyncHit.matchedKey !== candidates[0],
        savedAi,
        bankEntry
      );
    }

    if (bundledDictIndexCache) {
      for (let i = 0; i < candidates.length; i += 1) {
        const hit = bundledDictIndexCache.get(candidates[i]);
        if (hit) {
          const keys = [hit.w, candidates[0]];
          const savedAi = findSavedAiAnalysis(savedAiCache, keys);
          const bankEntry = savedAi ? null : lookupInWordRootsBankSync(keys);
          if (bankEntry === undefined) return null;
          return buildResultFromCompactEntry(
            displayQuery,
            hit,
            i > 0,
            'bundled-dict',
            savedAi,
            bankEntry
          );
        }
      }
    }
  }

  return null;
}

/**
 * 多源离线查词：
 * 1) 传入的已知 WordItem（闪卡主词/词库项零延迟命中）
 * 2) 本机 IndexedDB 已装词库（含常见词形还原）
 * 3) IndexedDB dictCache 已下载词书缓存
 * 4) 按需懒加载内置核心静态词书（CET4/CET6/高中/考研，离线可用）
 * 5) 融合优先级：个人已同步 AI 拆解 > 官方静态预生成词根包 > 词库助记公式 > 离线规则引擎
 */
export async function lookupWordWithRoots(
  rawWord: string,
  knownWord?: WordItem
): Promise<WordLookupResult> {
  const normalized = normalizeLookupWord(rawWord) || rawWord.trim();
  const displayQuery = rawWord.trim() || normalized;
  const savedAiCache = await loadWordRootAnalyses();

  if (knownWord && normalizeLookupWord(knownWord.word) === normalized) {
    const keys = [knownWord.word, normalized];
    const savedAi = findSavedAiAnalysis(savedAiCache, keys);
    const bankEntry = savedAi ? null : await lookupInWordRootsBank(keys);
    return buildResultFromWordItem(displayQuery, knownWord, false, savedAi, bankEntry);
  }

  const candidates = getWordStemCandidates(normalized);
  if (candidates.length === 0) {
    const savedAi = findSavedAiAnalysis(savedAiCache, [displayQuery]);
    const bankEntry = savedAi ? null : await lookupInWordRootsBank([displayQuery]);
    return {
      queryWord: displayQuery,
      word: displayQuery,
      phonetic: '',
      pos: '',
      meaning: '',
      example: '',
      exampleCn: '',
      mnemonics: [],
      dictionarySource: 'morpheme-only',
      analysis: buildWordRootAnalysis(displayQuery, [], savedAi, bankEntry),
    };
  }

  // 1. 本机词库
  const vocabMap = await getLocalVocabMap();
  for (let i = 0; i < candidates.length; i += 1) {
    const hit = vocabMap.get(candidates[i]);
    if (hit) {
      const keys = [hit.word, candidates[0]];
      const savedAi = findSavedAiAnalysis(savedAiCache, keys);
      const bankEntry = savedAi ? null : await lookupInWordRootsBank(keys);
      return buildResultFromWordItem(displayQuery, hit, i > 0, savedAi, bankEntry);
    }
  }

  // 2. IndexedDB 词书缓存
  const cacheHit = await findInDictCache(candidates);
  if (cacheHit) {
    const keys = [cacheHit.entry.w, candidates[0]];
    const savedAi = findSavedAiAnalysis(savedAiCache, keys);
    const bankEntry = savedAi ? null : await lookupInWordRootsBank(keys);
    return buildResultFromCompactEntry(
      displayQuery,
      cacheHit.entry,
      cacheHit.matchedKey !== candidates[0],
      'dict-cache',
      savedAi,
      bankEntry,
      cacheHit.bookIds
    );
  }

  // 3. 懒加载全词书跨书索引（覆盖全部 35 本静态词书 + 内置入门词书）
  const searchIndexHit = await lookupInGlobalSearchIndex(candidates);
  if (searchIndexHit) {
    const keys = [searchIndexHit.entry.word, candidates[0]];
    const savedAi = findSavedAiAnalysis(savedAiCache, keys);
    const bankEntry = savedAi ? null : await lookupInWordRootsBank(keys);
    return buildResultFromSearchIndexEntry(
      displayQuery,
      searchIndexHit.entry,
      searchIndexHit.matchedKey !== candidates[0],
      savedAi,
      bankEntry
    );
  }

  // 4. 懒加载内置核心静态词书（兜底）
  const bundledIndex = await loadBundledDictIndex();
  for (let i = 0; i < candidates.length; i += 1) {
    const hit = bundledIndex.get(candidates[i]);
    if (hit) {
      const keys = [hit.w, candidates[0]];
      const savedAi = findSavedAiAnalysis(savedAiCache, keys);
      const bankEntry = savedAi ? null : await lookupInWordRootsBank(keys);
      return buildResultFromCompactEntry(displayQuery, hit, i > 0, 'bundled-dict', savedAi, bankEntry);
    }
  }

  // 4. 未命中词典时仍提供静态词根包、个人 AI 拆解或离线规则拆解
  const savedAi = findSavedAiAnalysis(savedAiCache, candidates);
  const bankEntry = savedAi ? null : await lookupInWordRootsBank(candidates);
  return {
    queryWord: displayQuery,
    word: normalized,
    phonetic: '',
    pos: '',
    meaning: '',
    example: '',
    exampleCn: '',
    mnemonics: [],
    dictionarySource: 'morpheme-only',
    analysis: buildWordRootAnalysis(normalized, [], savedAi, bankEntry),
  };
}

function areAllMorphemeExamplesInVocab(
  morpheme: MorphemeEntry,
  excludeKey: string,
  vocabMap: Map<string, WordItem>
): boolean {
  return morpheme.examples.every((exampleWord) => {
    const key = normalizeLookupWord(exampleWord);
    return !key || key === excludeKey || vocabMap.has(key);
  });
}

function buildMorphemeFamilyWords(
  morpheme: MorphemeEntry,
  excludeKey: string,
  vocabMap: Map<string, WordItem>,
  bundledIndex: Map<string, CompactDictEntryRecord> | null
): MorphemeFamilyResult {
  const seen = new Set<string>();
  const words: MorphemeFamilyWord[] = [];

  const pushCandidate = (wordText: string) => {
    const key = normalizeLookupWord(wordText);
    if (!key || seen.has(key) || key === excludeKey) return;
    const vocabHit = vocabMap.get(key);
    if (vocabHit) {
      seen.add(key);
      words.push({
        word: vocabHit.word,
        meaning: vocabHit.meaning,
        pos: vocabHit.pos,
        phonetic: vocabHit.phonetic,
        inVocab: true,
      });
      return;
    }
    const bundledHit = bundledIndex?.get(key);
    if (bundledHit) {
      seen.add(key);
      words.push({
        word: bundledHit.w,
        meaning: bundledHit.m,
        pos: bundledHit.s,
        phonetic: bundledHit.p,
        inVocab: false,
      });
      return;
    }
    seen.add(key);
    words.push({
      word: wordText,
      meaning: '点击查看拆解与释义',
      inVocab: false,
    });
  };

  // 1) 优先展示精选典型派生词
  for (const exampleWord of morpheme.examples) {
    pushCandidate(exampleWord);
  }

  // 2) 补充用户已装词库中包含该词根的单词（仅对 >=3 字母词根做子串补充，避免 2 字母前缀噪声过大）
  if (words.length < 10 && morpheme.kind === 'root') {
    const longForms = morpheme.forms.filter((f) => f.length >= 3);
    if (longForms.length > 0) {
      for (const [key, item] of vocabMap) {
        if (words.length >= 12) break;
        if (seen.has(key) || key === excludeKey) continue;
        if (longForms.some((form) => key.includes(form))) {
          seen.add(key);
          words.push({
            word: item.word,
            meaning: item.meaning,
            pos: item.pos,
            phonetic: item.phonetic,
            inVocab: true,
          });
        }
      }
    }
  }

  return {
    morpheme,
    words: words.slice(0, 12),
  };
}

/**
 * 同步快速路径：当本地词库映射与所需兜底词典均已常驻内存时，零延迟返回同族词；
 * 缓存未就绪时返回 undefined，由调用方在动画结束后异步加载。
 */
export function findMorphemeFamilyWordsSync(
  morphemeId: string,
  excludeWord?: string
): MorphemeFamilyResult | null | undefined {
  const morpheme = getMorphemeById(morphemeId);
  if (!morpheme) return null;
  if (!localVocabMapCache) return undefined;

  const excludeKey = excludeWord ? normalizeLookupWord(excludeWord) : '';
  const allExamplesInVocab = areAllMorphemeExamplesInVocab(morpheme, excludeKey, localVocabMapCache);
  if (!allExamplesInVocab && !bundledDictIndexCache) return undefined;

  return buildMorphemeFamilyWords(morpheme, excludeKey, localVocabMapCache, bundledDictIndexCache);
}

/**
 * 检索指定词根/词缀的同族词（结合内置精选示例词 + 本机已装词库 + 静态核心词库释义）
 */
export async function findMorphemeFamilyWords(
  morphemeId: string,
  excludeWord?: string
): Promise<MorphemeFamilyResult | null> {
  const morpheme = getMorphemeById(morphemeId);
  if (!morpheme) return null;

  const excludeKey = excludeWord ? normalizeLookupWord(excludeWord) : '';
  const vocabMap = await getLocalVocabMap();
  const allExamplesInVocab = areAllMorphemeExamplesInVocab(morpheme, excludeKey, vocabMap);
  const bundledIndex = allExamplesInVocab
    ? bundledDictIndexCache
    : await loadBundledDictIndex();

  return buildMorphemeFamilyWords(morpheme, excludeKey, vocabMap, bundledIndex);
}

/**
 * 将查词抽屉中的陌生词一键加入本机词库
 */
export async function addLookupResultToVocab(
  result: WordLookupResult,
  activeBookId: string
): Promise<WordItem> {
  if (result.existingWord && !result.existingWord.deleted) {
    return result.existingWord;
  }

  const now = Date.now();
  const normalized = normalizeLookupWord(result.word) || result.word.trim().toLowerCase();
  const selectedIds = parseActiveBookIds(activeBookId);
  const bookIds = Array.from(new Set([...(selectedIds ?? []), 'custom']));

  // 若本机存在同词的软删除记录，直接无损恢复（保留原例句、助记与进度），避免产生重复词条
  const allWords = await db.words.toArray();
  const existingDeleted = allWords
    .filter((w) => w.deleted && w.word.trim().toLowerCase() === result.word.trim().toLowerCase())
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];

  if (existingDeleted) {
    const restored: WordItem = {
      ...existingDeleted,
      deleted: false,
      bookIds: Array.from(new Set([...getWordBookIds(existingDeleted), ...bookIds])),
      phonetic: existingDeleted.phonetic || result.phonetic,
      pos: existingDeleted.pos || result.pos,
      meaning: existingDeleted.meaning || result.meaning || '（待补充释义）',
      example: existingDeleted.example || result.example,
      exampleCn: existingDeleted.exampleCn || result.exampleCn,
      updatedAt: now,
    };
    await db.words.put(restored);
    notifyLocalDataChanged();
    return restored;
  }

  const item: WordItem = {
    id: `custom-${normalized}-${now.toString(36)}`,
    word: result.word,
    phonetic: result.phonetic,
    pos: result.pos,
    meaning: result.meaning || '（待补充释义）',
    example: result.example,
    exampleCn: result.exampleCn,
    mnemonic: result.mnemonics[0] || result.analysis.rawFormula || '',
    mnemonics:
      result.mnemonics.length > 0
        ? result.mnemonics
        : result.analysis.rawFormula
        ? [result.analysis.rawFormula]
        : undefined,
    activeMnemonicIndex: 0,
    bookIds,
    stage: 0,
    ease: 1.0,
    stabilityHours: 0,
    nextReviewAt: 0,
    lastReviewedAt: null,
    reviewCount: 0,
    lapseCount: 0,
    inSessionRetry: false,
    status: 'new',
    createdAt: now,
    updatedAt: now,
  };

  await db.words.put(item);
  notifyLocalDataChanged();
  return item;
}

/**
 * 独立保存 AI 结构化词根拆解（存入 wordRootAnalyses 并触发云端跨端同步，绝不改动单词助记）
 */
export async function persistAiWordRootAnalysis(
  entry: SavedWordRootAnalysis
): Promise<SavedWordRootAnalysis | null> {
  return saveWordRootAnalysis(entry, { notifySync: true });
}

/**
 * 仅在用户主动点击「存入助记」时，将词根拆解追加到本机词条助记中
 */
export async function persistAiRootMnemonicToWord(
  wordId: string,
  mnemonicText: string
): Promise<WordItem | null> {
  const existing = await db.words.get(wordId);
  if (!existing || existing.deleted) return null;
  const updated = appendMnemonicOnWord(existing, mnemonicText, Date.now());
  await db.words.put(updated);
  notifyLocalDataChanged();
  return updated;
}
