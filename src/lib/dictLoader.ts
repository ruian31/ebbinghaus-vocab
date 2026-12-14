import type { DictBookMeta, WordItem } from '../types/vocab';
import { db } from './db';
import { createSeedData } from '../data/seedWords';

export const STARTER_BOOK_ID = 'starter-core';

export interface PreviewWordEntry {
  word: string;
  phonetic: string;
  pos: string;
  meaning: string;
}

export const STARTER_BOOK: DictBookMeta = {
  id: STARTER_BOOK_ID,
  name: '精选高频入门（含双语例句）',
  category: '精选入门',
  description: '内置 36 个高频核心词，附音标与双语例句，开箱即用',
  count: 36,
  file: '',
  builtIn: true,
};

interface CompactDictEntry {
  w: string;
  m: string;
  p?: string;
  s?: string;
  e?: string;
  ec?: string;
}

let catalogCache: DictBookMeta[] | null = null;
const previewCache = new Map<string, PreviewWordEntry[]>();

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
 * - 若单词已存在（例如在其他词书学过），保留全部学习进度与例句，仅追加 bookId
 * - 生成确定性 ID（dict-<lowercase>），确保手机/电脑分别下载同一词书也能无缝合并进度
 */
export async function installBookIntoDB(
  book: DictBookMeta
): Promise<{ added: number; linked: number }> {
  if (book.builtIn || !book.file) {
    return { added: 0, linked: 0 };
  }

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

    const lower = wordText.toLowerCase();
    const existing = byLowerWord.get(lower);

    if (existing) {
      const currentBooks = getWordBookIds(existing);
      const needsLink = !currentBooks.includes(book.id) || existing.deleted;
      if (needsLink) {
        const nextBooks = currentBooks.includes(book.id)
          ? currentBooks
          : [...currentBooks, book.id];
        const updated: WordItem = {
          ...existing,
          bookIds: nextBooks,
          phonetic: existing.phonetic || entry.p || '',
          pos: existing.pos || entry.s || '',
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

  return { added, linked };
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
}
