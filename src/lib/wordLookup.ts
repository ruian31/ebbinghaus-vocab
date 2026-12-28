import type { SavedWordRootAnalysis, WordItem, WordRootCacheMap } from '../types/vocab';
import { getMorphemeById, type MorphemeEntry } from '../data/morphemes';
import {
  db,
  loadWordRootAnalyses,
  notifyLocalDataChanged,
  saveWordRootAnalysis,
  type CompactDictEntryRecord,
} from './db';
import { parseActiveBookIds } from './dictLoader';
import { appendMnemonicOnWord, getWordMnemonics } from './mnemonics';
import {
  buildWordRootAnalysis,
  getWordStemCandidates,
  normalizeLookupWord,
  type PrebuiltWordRootInput,
  type WordRootAnalysis,
} from './wordRoots';
import { lookupInWordRootsBank } from './wordRootsBank';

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
  dictionarySource: 'local-vocab' | 'dict-cache' | 'bundled-dict' | 'morpheme-only';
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
  'senior-core.json',
  'kaoyan-core.json',
];

let bundledDictIndexPromise: Promise<Map<string, CompactDictEntryRecord>> | null = null;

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
  if (bundledDictIndexPromise) return bundledDictIndexPromise;

  bundledDictIndexPromise = (async () => {
    const map = new Map<string, CompactDictEntryRecord>();
    if (typeof fetch === 'undefined') return map;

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
    return map;
  })();

  return bundledDictIndexPromise;
}

async function getLocalVocabMap(): Promise<Map<string, WordItem>> {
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
  return map;
}

async function findInDictCache(
  candidates: string[]
): Promise<{ matchedKey: string; entry: CompactDictEntryRecord } | null> {
  const cachedBooks = await db.dictCache.toArray();
  if (cachedBooks.length === 0) return null;

  const candidateSet = new Set(candidates);
  const found = new Map<string, CompactDictEntryRecord>();

  for (const book of cachedBooks) {
    for (const entry of book.entries) {
      const key = normalizeLookupWord(entry.w);
      if (candidateSet.has(key) && !found.has(key)) {
        found.set(key, entry);
      }
    }
  }

  for (const key of candidates) {
    const entry = found.get(key);
    if (entry) return { matchedKey: key, entry };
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

function buildResultFromWordItem(
  queryWord: string,
  item: WordItem,
  matchedLemma: boolean,
  savedAi?: SavedWordRootAnalysis | null,
  bankEntry?: PrebuiltWordRootInput | null
): WordLookupResult {
  const mnemonics = getWordMnemonics(item);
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
    analysis: buildWordRootAnalysis(item.word, mnemonics, savedAi, bankEntry),
  };
}

function buildResultFromCompactEntry(
  queryWord: string,
  entry: CompactDictEntryRecord,
  matchedLemma: boolean,
  source: 'dict-cache' | 'bundled-dict',
  savedAi?: SavedWordRootAnalysis | null,
  bankEntry?: PrebuiltWordRootInput | null
): WordLookupResult {
  const mnemonics = collectCompactMnemonics(entry);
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
    analysis: buildWordRootAnalysis(entry.w, mnemonics, savedAi, bankEntry),
  };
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
      bankEntry
    );
  }

  // 3. 懒加载内置核心静态词书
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
  const bundledIndex = await loadBundledDictIndex();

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
    const bundledHit = bundledIndex.get(key);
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
