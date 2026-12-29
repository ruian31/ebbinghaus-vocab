import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WordItem } from '../../types/vocab';
import { db } from '../storage/db';
import {
  CUSTOM_BOOK_ID,
  addGlobalHitToVocab,
  decodeGlobalSearchIndex,
  loadGlobalSearchIndex,
  lookupInGlobalSearchIndex,
  resetGlobalSearchIndexCacheForTest,
  searchGlobalWords,
  sortBookIdsForDisplay,
} from '../dicts/globalSearch';
import { invalidateLocalVocabMapCache, lookupWordWithRoots } from '../dicts/wordLookup';

function makeWord(partial: Partial<WordItem> & { word: string; meaning: string }): WordItem {
  return {
    id: `w-${partial.word}`,
    phonetic: '',
    pos: 'n.',
    example: '',
    exampleCn: '',
    mnemonic: '',
    bookIds: ['cet4-core'],
    stage: 0,
    ease: 1,
    stabilityHours: 12,
    nextReviewAt: 0,
    lastReviewedAt: null,
    reviewCount: 0,
    lapseCount: 0,
    inSessionRetry: false,
    status: 'new',
    createdAt: 1,
    updatedAt: 1,
    ...partial,
  };
}

describe('globalSearch', () => {
  beforeEach(() => {
    resetGlobalSearchIndexCacheForTest();
    invalidateLocalVocabMapCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('decodes compact search index and merges starter-core entries', () => {
    const decoded = decodeGlobalSearchIndex({
      version: 'abc123',
      schemaVersion: 1,
      books: ['cet4-core', 'ielts-core', 'tem-8'],
      entries: [
        ['ephemeral', '/ɪˈfemərəl/', 'adj.', '短暂的，转瞬即逝的', [1, 2]],
        ['perspicacious', '/ˌpɜːspɪˈkeɪʃəs/', 'adj.', '有洞察力的，敏锐的', [2]],
        ['abandon', '/əˈbændən/', 'v.', '放弃，抛弃', [0, 1]],
      ],
    });

    expect(decoded.books).toContain('starter-core');
    expect(decoded.books).toContain('tem-8');
    // ephemeral 本身在 starter-core 中，应与索引中的 ielts-core / tem-8 自动合并
    const ephemeral = decoded.byKey.get('ephemeral');
    expect(ephemeral).toBeDefined();
    expect(ephemeral?.bookIds).toEqual(['starter-core', 'ielts-core', 'tem-8']);
    expect(ephemeral?.meaning).toContain('短暂');
    // 非入门词则仅保留索引中的所属词书
    const perspicacious = decoded.byKey.get('perspicacious');
    expect(perspicacious?.bookIds).toEqual(['tem-8']);
  });

  it('ranks exact, lemma, prefix, and Chinese meaning matches across all books', () => {
    const decoded = decodeGlobalSearchIndex({
      books: ['cet4-core', 'ielts-core', 'gre-3000'],
      entries: [
        ['abandon', '/əˈbændən/', 'v.', '放弃，抛弃', [0, 1]],
        ['abundant', '/əˈbʌndənt/', 'adj.', '丰富的，充裕的', [0, 1]],
        ['perspicacious', '/ˌpɜːspɪˈkeɪʃəs/', 'adj.', '有洞察力的，敏锐的', [2]],
      ],
    });

    const localWords: WordItem[] = [
      makeWord({
        word: 'abandon',
        meaning: '放弃，抛弃',
        bookIds: ['cet4-core'],
        status: 'learning',
        stage: 2,
      }),
      makeWord({
        word: 'mycustom',
        meaning: '个人自定义的生词',
        bookIds: [CUSTOM_BOOK_ID],
      }),
    ];

    // 1. 词形还原（查询 abandoned 应命中 abandon 并标记 matchedLemma）
    const lemmaHits = searchGlobalWords('abandoned', {
      localWords,
      indexEntries: decoded.entries,
      activeBookId: 'cet4-core',
      installedBookIds: ['cet4-core'],
    });
    expect(lemmaHits[0]?.word).toBe('abandon');
    expect(lemmaHits[0]?.matchedLemma).toBe(true);
    expect(lemmaHits[0]?.inActiveBook).toBe(true);
    expect(lemmaHits[0]?.bookIds).toEqual(['cet4-core', 'ielts-core']);

    // 2. 跨未安装词书搜索（当前在 cet4-core，直接找到 gre-3000 的 perspicacious）
    const crossHits = searchGlobalWords('perspicacious', {
      localWords,
      indexEntries: decoded.entries,
      activeBookId: 'cet4-core',
      installedBookIds: ['cet4-core'],
      excludeActiveBook: true,
    });
    expect(crossHits).toHaveLength(1);
    expect(crossHits[0].word).toBe('perspicacious');
    expect(crossHits[0].inActiveBook).toBe(false);
    expect(crossHits[0].bookIds).toEqual(['gre-3000']);

    // 3. 中文释义跨书搜索
    const cnHits = searchGlobalWords('洞察力', {
      localWords,
      indexEntries: decoded.entries,
      activeBookId: 'cet4-core',
      installedBookIds: ['cet4-core'],
    });
    expect(cnHits.some((h) => h.word === 'perspicacious')).toBe(true);

    // 4. 本地自定义词条也会被搜到
    const customHits = searchGlobalWords('mycustom', {
      localWords,
      indexEntries: decoded.entries,
      activeBookId: 'cet4-core',
      installedBookIds: ['cet4-core'],
    });
    expect(customHits[0]?.word).toBe('mycustom');
    expect(customHits[0]?.bookIds).toEqual([CUSTOM_BOOK_ID]);
  });

  it('sorts book badges as active > installed > catalog > custom', () => {
    const sorted = sortBookIdsForDisplay(
      [CUSTOM_BOOK_ID, 'gre-3000', 'cet6-core', 'cet4-core'],
      new Set(['cet4-core']),
      new Set(['cet4-core', 'cet6-core'])
    );
    expect(sorted).toEqual(['cet4-core', 'cet6-core', 'gre-3000', CUSTOM_BOOK_ID]);
  });

  it('adds a cross-book catalog word or links an existing local word without losing progress', async () => {
    const putSpy = vi.spyOn(db.words, 'put').mockResolvedValue('ok');
    vi.spyOn(db.words, 'toArray').mockResolvedValue([]);

    const added = await addGlobalHitToVocab(
      {
        key: 'ephemeral',
        word: 'ephemeral',
        phonetic: '/ɪˈfemərəl/',
        pos: 'adj.',
        meaning: '短暂的',
        bookIds: ['gre-3000'],
        inActiveBook: false,
        score: 1000,
      },
      'cet4-core'
    );

    expect(added.action).toBe('added');
    expect(added.word.id).toBe('dict-ephemeral');
    expect(added.word.bookIds).toEqual(['cet4-core', CUSTOM_BOOK_ID]);
    expect(putSpy).toHaveBeenCalledTimes(1);

    // 若该词已在其他词书学过，则只追加当前词书归属并保留 stage/status
    const existing = makeWord({
      id: 'dict-ephemeral',
      word: 'ephemeral',
      meaning: '短暂的',
      bookIds: ['gre-3000'],
      status: 'learning',
      stage: 3,
      reviewCount: 5,
    });
    vi.spyOn(db.words, 'get').mockResolvedValue(existing);

    const linked = await addGlobalHitToVocab(
      {
        key: 'ephemeral',
        word: 'ephemeral',
        phonetic: '/ɪˈfemərəl/',
        pos: 'adj.',
        meaning: '短暂的',
        bookIds: ['gre-3000'],
        localWord: existing,
        inActiveBook: false,
        score: 1000,
      },
      'cet4-core'
    );

    expect(linked.action).toBe('linked');
    expect(linked.word.stage).toBe(3);
    expect(linked.word.reviewCount).toBe(5);
    expect(linked.word.bookIds).toContain('gre-3000');
    expect(linked.word.bookIds).toContain('cet4-core');
  });

  it('integrates loaded search index into wordLookup fallback with full bookIds', async () => {
    vi.spyOn(db.meta, 'get').mockResolvedValue(undefined);
    vi.spyOn(db.words, 'toArray').mockResolvedValue([]);
    vi.spyOn(db.dictCache, 'toArray').mockResolvedValue([]);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('search-index.json')) {
        return new Response(
          JSON.stringify({
            version: 'v-test',
            schemaVersion: 1,
            books: ['tem-8', 'gre-3000'],
            entries: [['perspicacious', '/ˌpɜːspɪˈkeɪʃəs/', 'adj.', '有洞察力的', [0, 1]]],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ version: 'v-roots', entries: {} }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    await loadGlobalSearchIndex();
    const indexHit = await lookupInGlobalSearchIndex(['perspicacious']);
    expect(indexHit?.entry.bookIds).toEqual(['tem-8', 'gre-3000']);

    const lookup = await lookupWordWithRoots('perspicacious');
    expect(lookup.dictionarySource).toBe('search-index');
    expect(lookup.meaning).toBe('有洞察力的');
    expect(lookup.bookIds).toEqual(['tem-8', 'gre-3000']);
  });

  it('surfaces soft-deleted words from active book for search and one-click restoration', async () => {
    const decoded = decodeGlobalSearchIndex({
      books: ['pep-senior-1', 'bec-business'],
      entries: [['passbook', "/'pæs'bʊk/", 'n.', '银行存折；赊帐登录本', [0, 1]]],
    });

    const deletedPassbook = makeWord({
      id: 'dict-passbook',
      word: 'passbook',
      meaning: '银行存折；赊帐登录本',
      example: 'Please bring your passbook.',
      bookIds: ['pep-senior-1'],
      status: 'learning',
      stage: 2,
      deleted: true,
      updatedAt: 100,
    });

    // 即使在「当前词书」兜底模式（excludeActiveBook: true）下，也不应误判为已在当前词书而被过滤
    const fallbackHits = searchGlobalWords('passbook', {
      localWords: [deletedPassbook],
      indexEntries: decoded.entries,
      activeBookId: 'pep-senior-1',
      installedBookIds: ['pep-senior-1'],
      excludeActiveBook: true,
    });
    expect(fallbackHits).toHaveLength(1);
    expect(fallbackHits[0].word).toBe('passbook');
    expect(fallbackHits[0].inActiveBook).toBe(false);
    expect(fallbackHits[0].wasDeletedLocally).toBe(true);
    expect(fallbackHits[0].localWord).toBeUndefined();

    // 点击「恢复词条」应无损复活原记录（保留例句与 stage）
    const putSpy = vi.spyOn(db.words, 'put').mockResolvedValue('ok');
    vi.spyOn(db.words, 'toArray').mockResolvedValue([deletedPassbook]);

    const res = await addGlobalHitToVocab(fallbackHits[0], 'pep-senior-1');
    expect(res.action).toBe('restored');
    expect(res.word.id).toBe('dict-passbook');
    expect(res.word.deleted).toBe(false);
    expect(res.word.stage).toBe(2);
    expect(res.word.example).toBe('Please bring your passbook.');
    expect(putSpy).toHaveBeenCalledTimes(1);
  });
});
