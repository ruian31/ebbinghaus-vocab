import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WordItem } from '../../types/vocab';
import { db, resetWordRootAnalysesCache } from '../storage/db';
import {
  findMorphemeFamilyWords,
  findMorphemeFamilyWordsSync,
  invalidateLocalVocabMapCache,
  lookupWordWithRoots,
  lookupWordWithRootsSync,
} from '../dicts/wordLookup';

function makeWord(word: string, meaning: string): WordItem {
  return {
    id: `w-${word}`,
    word,
    phonetic: '',
    pos: 'v.',
    meaning,
    example: '',
    exampleCn: '',
    mnemonic: '',
    bookIds: ['cet4-core'],
    stage: 0,
    ease: 1,
    stabilityHours: 0,
    nextReviewAt: 0,
    lastReviewedAt: null,
    reviewCount: 0,
    lapseCount: 0,
    inSessionRetry: false,
    status: 'new',
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('wordLookup caching & sync fast-path', () => {
  beforeEach(() => {
    invalidateLocalVocabMapCache();
    resetWordRootAnalysesCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('caches local vocab map across repeated morpheme family lookups and serves sync fast-path', async () => {
    const tainWords = [
      makeWord('contain', '包含'),
      makeWord('maintain', '维持'),
      makeWord('obtain', '获得'),
      makeWord('retain', '保留'),
      makeWord('sustain', '支撑'),
      makeWord('entertain', '招待'),
      makeWord('continue', '继续'),
      makeWord('content', '内容'),
      makeWord('retention', '保留，保持'),
    ];

    const toArraySpy = vi.spyOn(db.words, 'toArray').mockResolvedValue(tainWords);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    // Cold cache: sync path defers to async
    expect(findMorphemeFamilyWordsSync('root:tain', 'retention')).toBeUndefined();

    // First async call scans db.words once, and skips bundled dict fetch because all examples are in local vocab
    const first = await findMorphemeFamilyWords('root:tain', 'retention');
    expect(first).not.toBeNull();
    expect(first?.words.map((w) => w.word)).toContain('retain');
    expect(first?.words.map((w) => w.word)).not.toContain('retention');
    expect(toArraySpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Second call reuses in-memory cache without touching IndexedDB again
    const second = await findMorphemeFamilyWords('root:tain', 'contain');
    expect(second?.words.map((w) => w.word)).not.toContain('contain');
    expect(toArraySpy).toHaveBeenCalledTimes(1);

    // Sync fast-path now resolves immediately in memory
    const syncHit = findMorphemeFamilyWordsSync('root:tain', 'retention');
    expect(syncHit).not.toBeUndefined();
    expect(syncHit?.words.map((w) => w.word)).toContain('maintain');
    expect(toArraySpy).toHaveBeenCalledTimes(1);

    // Explicit invalidation forces a fresh scan on next async call
    invalidateLocalVocabMapCache();
    expect(findMorphemeFamilyWordsSync('root:tain', 'retention')).toBeUndefined();
    await findMorphemeFamilyWords('root:tain', 'retention');
    expect(toArraySpy).toHaveBeenCalledTimes(2);
  });

  it('provides zero-delay lookupWordWithRootsSync once AI cache and roots bank are warm', async () => {
    const retentionWord: WordItem = {
      ...makeWord('retention', '保留，保持'),
      mnemonic: 're(重新) + ten(拿住) + tion → 重新拿住 → 保留，保持',
      mnemonics: ['re(重新) + ten(拿住) + tion → 重新拿住 → 保留，保持'],
    };

    vi.spyOn(db.meta, 'get').mockResolvedValue(undefined);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          version: 'test',
          generatedAt: '2026-01-01T00:00:00.000Z',
          entries: {
            retention: {
              s: 'f',
              p: [
                ['re-', 'p', '重新'],
                ['ten', 'r', '拿住'],
                ['-tion', 's', '构词后缀'],
              ],
              l: '重新拿住 → 保留，保持',
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    // Before warmup: sync lookup returns null
    expect(lookupWordWithRootsSync('retention', retentionWord)).toBeNull();

    // Async lookup warms caches
    const asyncRes = await lookupWordWithRoots('retention', retentionWord);
    expect(asyncRes.analysis.explorableMorphemeIds[0]).toBe('root:tain');

    // Subsequent opens resolve synchronously on frame 1
    const syncRes = lookupWordWithRootsSync('retention', retentionWord);
    expect(syncRes).not.toBeNull();
    expect(syncRes?.word).toBe('retention');
    expect(syncRes?.analysis.explorableMorphemeIds[0]).toBe('root:tain');
  });
});
