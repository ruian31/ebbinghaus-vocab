import type {
  SavedCognateItem,
  SavedMorphemePart,
  SavedWordRootAnalysis,
} from '../../types/vocab';
import { normalizeLookupWord, sanitizeSavedWordRootAnalysis } from './wordRoots';

export type CompactMorphemeTuple = [string, 'p' | 'r' | 's' | 't', string];
export type CompactCognateTuple = [string, string, string];

export interface CompactWordRootBankEntry {
  /** 'a' = AI 批量预生成, 'f' = 词库公式 */
  s: 'a' | 'f';
  p: CompactMorphemeTuple[];
  l: string;
  e?: string;
  c?: CompactCognateTuple[];
  /** 随 AI 批量预生成附带的精炼助记 */
  m?: string;
}

export interface WordRootsBankFile {
  version: string;
  generatedAt: string;
  stats?: {
    totalUniqueWords: number;
    coveredCount: number;
    aiCount: number;
    formulaCount: number;
    missingCount: number;
  };
  entries: Record<string, CompactWordRootBankEntry>;
}

export interface DecodedBankRootEntry {
  source: 'bank-ai' | 'dict-formula';
  analysis: SavedWordRootAnalysis;
  curatedMnemonic?: string;
}

const CHAR_TO_KIND: Record<'p' | 'r' | 's' | 't', SavedMorphemePart['kind']> = {
  p: 'prefix',
  r: 'root',
  s: 'suffix',
  t: 'stem',
};

let bankLoadPromise: Promise<Record<string, CompactWordRootBankEntry>> | null = null;
let loadedBankEntries: Record<string, CompactWordRootBankEntry> | null = null;

/**
 * 将静态包中的紧凑词条解码为结构化 SavedWordRootAnalysis（供查词引擎和单元测试直接复用）
 */
export function decodeBankRootEntry(
  word: string,
  compact: CompactWordRootBankEntry
): DecodedBankRootEntry | null {
  if (!compact || typeof compact !== 'object') return null;
  const parts: SavedMorphemePart[] = Array.isArray(compact.p)
    ? compact.p
        .map((tuple) => {
          if (!Array.isArray(tuple) || tuple.length < 3) return null;
          const [text, kindChar, meaning] = tuple;
          if (typeof text !== 'string' || !text.trim()) return null;
          return {
            text: text.trim(),
            kind: CHAR_TO_KIND[kindChar] ?? 'root',
            meaning: typeof meaning === 'string' ? meaning.trim() : '',
          };
        })
        .filter((p): p is SavedMorphemePart => Boolean(p))
    : [];

  const cognates: SavedCognateItem[] | undefined = Array.isArray(compact.c)
    ? compact.c
        .map((tuple) => {
          if (!Array.isArray(tuple) || tuple.length < 3) return null;
          const [w, pos, meaning] = tuple;
          if (typeof w !== 'string' || !w.trim() || typeof meaning !== 'string' || !meaning.trim()) {
            return null;
          }
          return {
            word: w.trim(),
            ...(typeof pos === 'string' && pos.trim() ? { pos: pos.trim() } : {}),
            meaning: meaning.trim(),
          };
        })
        .filter((c): c is SavedCognateItem => Boolean(c))
    : undefined;

  const clean = sanitizeSavedWordRootAnalysis({
    word,
    parts,
    logic: typeof compact.l === 'string' ? compact.l : '',
    etymology: typeof compact.e === 'string' ? compact.e : undefined,
    cognates,
    updatedAt: 1,
  });
  if (!clean) return null;

  return {
    source: compact.s === 'a' ? 'bank-ai' : 'dict-formula',
    analysis: clean,
    curatedMnemonic: typeof compact.m === 'string' && compact.m.trim() ? compact.m.trim() : undefined,
  };
}

/**
 * 懒加载静态去重词根包 `/dicts/word-roots-bank.json`（首次点词查词根时按需加载并常驻内存，零启动开销）
 */
export function loadWordRootsBankEntries(): Promise<Record<string, CompactWordRootBankEntry>> {
  if (loadedBankEntries) return Promise.resolve(loadedBankEntries);
  if (bankLoadPromise) return bankLoadPromise;

  bankLoadPromise = (async () => {
    if (typeof fetch === 'undefined') {
      loadedBankEntries = {};
      return loadedBankEntries;
    }
    try {
      const res = await fetch('/dicts/word-roots-bank.json');
      if (!res.ok) {
        loadedBankEntries = {};
        return loadedBankEntries;
      }
      const parsed = (await res.json()) as Partial<WordRootsBankFile>;
      if (parsed && parsed.entries && typeof parsed.entries === 'object') {
        loadedBankEntries = parsed.entries;
        return loadedBankEntries;
      }
    } catch {
      // 离线且未预缓存时静默回退到本机词库与规则引擎
    }
    loadedBankEntries = {};
    return loadedBankEntries;
  })();

  return bankLoadPromise;
}

/**
 * 同步查表：仅在词根包已常驻内存时返回结果（命中返回解码项，未命中返回 null）；
 * 若尚未加载则返回 undefined，由调用方回退到异步加载。
 */
export function lookupInWordRootsBankSync(
  words: string[]
): DecodedBankRootEntry | null | undefined {
  if (!loadedBankEntries) return undefined;
  for (const w of words) {
    const key = normalizeLookupWord(w);
    if (!key) continue;
    const hit = loadedBankEntries[key];
    if (hit) {
      const decoded = decodeBankRootEntry(w, hit);
      if (decoded) return decoded;
    }
  }
  return null;
}

export async function lookupInWordRootsBank(
  words: string[]
): Promise<DecodedBankRootEntry | null> {
  const entries = await loadWordRootsBankEntries();
  for (const w of words) {
    const key = normalizeLookupWord(w);
    if (!key) continue;
    const hit = entries[key];
    if (hit) {
      const decoded = decodeBankRootEntry(w, hit);
      if (decoded) return decoded;
    }
  }
  return null;
}
