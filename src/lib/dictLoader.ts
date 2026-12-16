import type { DictBookMeta, WordItem } from '../types/vocab';
import { db } from './db';
import { createSeedData } from '../data/seedWords';
import { getWordMnemonics, mergeMnemonicCandidates } from './mnemonics';

export const STARTER_BOOK_ID = 'starter-core';

export interface PreviewWordEntry {
  word: string;
  phonetic: string;
  pos: string;
  meaning: string;
  mnemonics: string[];
  example?: string;
  exampleCn?: string;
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

interface CompactDictEntry {
  w: string;
  m: string;
  p?: string;
  s?: string;
  r?: string;
  rs?: string[];
  e?: string;
  ec?: string;
}

let catalogCache: DictBookMeta[] | null = null;
const previewCache = new Map<string, PreviewWordEntry[]>();
const backfilledBooks = new Set<string>();
const installingBooks = new Map<string, Promise<{ added: number; linked: number }>>();
const MATERIALIZED_BOOKS_KEY = 'materialized_books_v1';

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

function extractEntryMnemonics(entry: CompactDictEntry): string[] {
  if (Array.isArray(entry.rs) && entry.rs.length > 0) {
    return mergeMnemonicCandidates(entry.rs);
  }
  return entry.r ? [entry.r] : [];
}

/**
 * 仅在内存中按需拉取词书词表用于预览，不写入 IndexedDB（不污染用户本地词库）
 */
export async function fetchBookPreviewWords(
  book: DictBookMeta
): Promise<PreviewWordEntry[]> {
  const cached = previewCache.get(book.id);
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
    previewCache.set(book.id, list);
    return list;
  }

  const res = await fetch(book.file);
  if (!res.ok) {
    throw new Error(`加载词书预览失败 (HTTP ${res.status})`);
  }
  const raw = (await res.json()) as CompactDictEntry[];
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
    }));
  previewCache.set(book.id, list);
  return list;
}

/**
 * 读取静态词书目录（public/dicts/index.json），体积极小，毫秒级加载
 */
export async function fetchDictCatalog(): Promise<DictBookMeta[]> {
  if (catalogCache) return catalogCache;
  try {
    const res = await fetch('/dicts/index.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const remote = (await res.json()) as DictBookMeta[];
    catalogCache = [STARTER_BOOK, ...remote];
    return catalogCache;
  } catch {
    return [STARTER_BOOK];
  }
}

export function getWordBookIds(word: WordItem): string[] {
  if (word.bookIds && word.bookIds.length > 0) {
    return word.bookIds;
  }
  return [word.id.startsWith('seed-') ? STARTER_BOOK_ID : 'custom'];
}

export function isWordInBook(word: WordItem, activeBookId: string): boolean {
  if (!activeBookId || activeBookId === 'all') return true;
  return getWordBookIds(word).includes(activeBookId);
}

/**
 * 按需拉取某本词书的静态 JSON 并写入本地 IndexedDB：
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
    const res = await fetch(book.file);
    if (!res.ok) {
      throw new Error(`下载词书「${book.name}」失败 (HTTP ${res.status})`);
    }
    const entries = (await res.json()) as CompactDictEntry[];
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

        const needsLink = !currentBooks.includes(book.id) || existing.deleted;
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
 * 为本地已安装的老词书静默回填多条候选助记与双语例句（不改动学习进度与用户已选助记）
 */
export async function backfillBookMetadataInDB(book: DictBookMeta): Promise<number> {
  if (backfilledBooks.has(book.id)) return 0;
  backfilledBooks.add(book.id);

  try {
    const entries = await fetchBookPreviewWords(book);
    if (entries.length === 0) return 0;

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

      if (hasNewMnemonics || missingExample || missingExampleCn) {
        const activeIdx = w.activeMnemonicIndex ?? 0;
        const safeIdx = Math.min(activeIdx, Math.max(0, mergedList.length - 1));
        updates.push({
          ...w,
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
    return updates.length;
  } catch {
    return 0;
  }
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
      toPut.push({ ...w, bookIds: remaining.length > 0 ? remaining : ['custom'] });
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
 * 后台按需补齐下载本机缺失的远端已选词书（单本失败不影响其他词书与同步状态）
 */
export async function downloadMissingSyncedBooks(missingIds: string[]): Promise<string[]> {
  if (missingIds.length === 0) return [];
  const catalog = await fetchDictCatalog();
  const byId = new Map(catalog.map((b) => [b.id, b]));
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
