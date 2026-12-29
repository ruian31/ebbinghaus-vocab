import { describe, expect, it } from 'vitest';
import type { DictBookMeta, WordItem } from '../../types/vocab';
import {
  NO_BOOK_ID,
  STARTER_BOOK_ID,
  isNoBookSelected,
  isWordInBook,
  mergeDictCatalogs,
  parseActiveBookIds,
  resolveRemoteDictBaseUrl,
  serializeActiveBookIds,
} from '../dicts/dictLoader';

const BUNDLED_BOOKS: DictBookMeta[] = [
  {
    id: 'cet4-core',
    name: '四级核心词',
    category: '大学四六级',
    description: '本地内置版',
    count: 1000,
    file: '/dicts/cet4-core.json',
    version: 'aaaa1111bbbb',
  },
  {
    id: 'ielts-core',
    name: '雅思核心词',
    category: '出国留学',
    description: '本地内置版',
    count: 2000,
    file: '/dicts/ielts-core.json',
    version: 'cccc2222dddd',
  },
];

describe('dictLoader hybrid catalog merging', () => {
  it('detects newly published remote-only books and updated book versions', () => {
    const remote: DictBookMeta[] = [
      {
        id: 'cet4-core',
        name: '四级核心词（2026精校版）',
        category: '大学四六级',
        description: '补充例句与助记',
        count: 1020,
        file: '/dicts/cet4-core.json',
        version: 'ffff9999eeee',
      },
      {
        id: 'ielts-core',
        name: '雅思核心词',
        category: '出国留学',
        description: '本地内置版',
        count: 2000,
        file: '/dicts/ielts-core.json',
        version: 'cccc2222dddd',
      },
      {
        id: 'ai-vocab',
        name: 'AI 工程高频词',
        category: '专项拓展',
        description: 'Cloudflare 新增词书',
        count: 450,
        file: '/dicts/ai-vocab.json',
        version: '1234abcd5678',
      },
    ];

    const result = mergeDictCatalogs(BUNDLED_BOOKS, remote);

    expect(result.catalog[0].id).toBe(STARTER_BOOK_ID);
    expect(result.updatedBookIds).toEqual(['cet4-core']);
    expect(result.addedBookIds).toEqual(['ai-vocab']);

    const cet4 = result.catalog.find((b) => b.id === 'cet4-core');
    expect(cet4?.hasRemoteUpdate).toBe(true);
    expect(cet4?.remoteOnly).toBe(false);
    expect(cet4?.version).toBe('ffff9999eeee');
    expect(cet4?.name).toBe('四级核心词（2026精校版）');

    const ielts = result.catalog.find((b) => b.id === 'ielts-core');
    expect(ielts?.hasRemoteUpdate).toBe(false);
    expect(ielts?.remoteOnly).toBe(false);

    const aiBook = result.catalog.find((b) => b.id === 'ai-vocab');
    expect(aiBook?.remoteOnly).toBe(true);
    expect(aiBook?.hasRemoteUpdate).toBe(true);
  });

  it('gracefully preserves bundled catalog when remote list is empty (offline fallback)', () => {
    const result = mergeDictCatalogs(BUNDLED_BOOKS, []);
    expect(result.addedBookIds).toEqual([]);
    expect(result.updatedBookIds).toEqual([]);
    expect(result.catalog.map((b) => b.id)).toEqual([
      STARTER_BOOK_ID,
      'cet4-core',
      'ielts-core',
    ]);
  });

  it('detects remote update by count even if remote index does not carry version yet', () => {
    const remoteWithoutVersion: DictBookMeta[] = [
      {
        id: 'cet4-core',
        name: '四级核心词',
        category: '大学四六级',
        description: '远端增补',
        count: 1050,
        file: '/dicts/cet4-core.json',
      },
    ];

    const result = mergeDictCatalogs(BUNDLED_BOOKS, remoteWithoutVersion);
    expect(result.updatedBookIds).toEqual(['cet4-core']);
    const cet4 = result.catalog.find((b) => b.id === 'cet4-core');
    expect(cet4?.hasRemoteUpdate).toBe(true);
    expect(cet4?.count).toBe(1050);
  });

  it('normalizes explicit remote dict base url cleanly and skips remote fetch by default on web', () => {
    expect(resolveRemoteDictBaseUrl()).toBe('');
    expect(resolveRemoteDictBaseUrl('https://app.ebbinghaus-vocab.workers.dev///')).toBe(
      'https://app.ebbinghaus-vocab.workers.dev'
    );
    expect(resolveRemoteDictBaseUrl('')).toBe('');
  });
});

describe('multi-book activeBookId helpers', () => {
  const sampleWord = (bookIds: string[]): WordItem => ({
    id: 'w-1',
    word: 'resilient',
    phonetic: '',
    pos: 'adj.',
    meaning: '有韧性的',
    example: '',
    exampleCn: '',
    bookIds,
    stage: 0,
    ease: 1,
    stabilityHours: 12,
    nextReviewAt: 0,
    lastReviewedAt: null,
    reviewCount: 0,
    lapseCount: 0,
    inSessionRetry: false,
    status: 'new',
    createdAt: 0,
    updatedAt: 0,
  });

  it('parses and canonically serializes single, multi-select, and all book IDs', () => {
    expect(parseActiveBookIds('all')).toBeNull();
    expect(parseActiveBookIds('')).toBeNull();
    expect(parseActiveBookIds('cet4-core')).toEqual(['cet4-core']);
    expect(parseActiveBookIds('ielts-core, cet4-core, ielts-core')).toEqual([
      'ielts-core',
      'cet4-core',
    ]);

    expect(serializeActiveBookIds([])).toBe(STARTER_BOOK_ID);
    expect(serializeActiveBookIds(['cet4-core'])).toBe('cet4-core');
    expect(serializeActiveBookIds(['ielts-core', 'cet4-core', 'ielts-core'])).toBe(
      'cet4-core,ielts-core'
    );
  });

  it('matches words belonging to any book in a multi-select activeBookId', () => {
    const cet4Word = sampleWord(['cet4-core']);
    const ieltsWord = sampleWord(['ielts-core']);
    const kaoyanWord = sampleWord(['kaoyan-core']);

    const multi = serializeActiveBookIds(['ielts-core', 'cet4-core']);
    expect(isWordInBook(cet4Word, multi)).toBe(true);
    expect(isWordInBook(ieltsWord, multi)).toBe(true);
    expect(isWordInBook(kaoyanWord, multi)).toBe(false);
    expect(isWordInBook(kaoyanWord, 'all')).toBe(true);
    expect(isWordInBook(cet4Word, NO_BOOK_ID)).toBe(false);
    expect(parseActiveBookIds(NO_BOOK_ID)).toEqual([]);
    expect(isNoBookSelected(NO_BOOK_ID)).toBe(true);
    expect(isNoBookSelected('all')).toBe(false);
  });
});
