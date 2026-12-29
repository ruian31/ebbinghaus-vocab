import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReviewLog, WordItem } from '../../types/vocab';
import {
  buildSupabaseHeaders,
  extractSyncableWords,
  fetchWithTimeout,
  generateSyncPassphrase,
  mergeBookState,
  mergeEncryptedAiConfig,
  mergePlacementResult,
  mergeSyncData,
  MIN_SYNC_KEY_LENGTH,
} from '../storage/sync';

function word(id: string, updatedAt: number, stage: number, deleted = false): WordItem {
  return {
    id,
    word: id,
    phonetic: '',
    pos: 'n.',
    meaning: 'meaning',
    example: '',
    exampleCn: '',
    stage,
    ease: 1,
    stabilityHours: 12,
    nextReviewAt: 0,
    lastReviewedAt: null,
    reviewCount: stage,
    lapseCount: 0,
    inSessionRetry: false,
    status: stage > 0 ? 'learning' : 'new',
    createdAt: 1000,
    updatedAt,
    deleted,
  };
}

describe('mergeSyncData (Last-Write-Wins)', () => {
  it('keeps the newer updatedAt version and respects deletion tombstones', () => {
    const localWords = [word('a', 2000, 3), word('b', 1000, 1), word('c', 3000, 2, true)];
    const remoteWords = [word('a', 1500, 2), word('b', 2500, 4), word('c', 2000, 2, false), word('d', 1800, 1)];

    const localLogs: ReviewLog[] = [
      { id: 'l1', wordId: 'a', rating: 3, prevStage: 2, nextStage: 3, reviewedAt: 2000, dateKey: '2026-12-14' },
    ];
    const remoteLogs: ReviewLog[] = [
      { id: 'l1', wordId: 'a', rating: 3, prevStage: 2, nextStage: 3, reviewedAt: 2000, dateKey: '2026-12-14' },
      { id: 'l2', wordId: 'b', rating: 4, prevStage: 2, nextStage: 4, reviewedAt: 2500, dateKey: '2026-12-14' },
    ];

    const merged = mergeSyncData(
      { words: localWords, reviewLogs: localLogs },
      { words: remoteWords, reviewLogs: remoteLogs }
    );

    const byId = new Map(merged.words.map((w) => [w.id, w]));
    expect(byId.get('a')?.stage).toBe(3); // local newer
    expect(byId.get('b')?.stage).toBe(4); // remote newer
    expect(byId.get('c')?.deleted).toBe(true); // tombstone preserved
    expect(byId.get('d')?.stage).toBe(1); // remote added
    expect(merged.reviewLogs.map((l) => l.id)).toEqual(['l1', 'l2']);
  });

  it('excludes untouched static dict words from cloud sync payload while keeping studied & custom words', () => {
    const untouchedDict = word('dict-apple', 1000, 0);
    const studiedDict = word('dict-banana', 2000, 2);
    const customNew = word('custom-myword', 1000, 0);
    const deletedDict = word('dict-old', 3000, 0, true);

    const syncable = extractSyncableWords([untouchedDict, studiedDict, customNew, deletedDict]);
    expect(syncable.map((w) => w.id)).toEqual(['dict-banana', 'custom-myword', 'dict-old']);
  });

  it('drops pre-reset review logs and resets stale word progress across devices via progressResetAt watermark', () => {
    const resetAt = 5000;
    const preResetWord: WordItem = {
      ...word('dict-apple', 3000, 3),
      lastReviewedAt: 3000,
      nextReviewAt: 9000,
      mnemonic: 'custom mnemonic',
      bookIds: ['cet4-core'],
    };
    const postResetWord: WordItem = {
      ...word('dict-banana', 6000, 1),
      lastReviewedAt: 6000,
      nextReviewAt: 12000,
    };

    const merged = mergeSyncData(
      {
        words: [{ ...preResetWord, stage: 0, status: 'new', reviewCount: 0, lastReviewedAt: null, nextReviewAt: 0, updatedAt: resetAt }],
        reviewLogs: [],
        progressResetAt: resetAt,
      },
      {
        words: [preResetWord, postResetWord],
        reviewLogs: [
          { id: 'old-log', wordId: 'dict-apple', rating: 3, prevStage: 2, nextStage: 3, reviewedAt: 3000, dateKey: '2026-12-14' },
          { id: 'new-log', wordId: 'dict-banana', rating: 3, prevStage: 0, nextStage: 1, reviewedAt: 6000, dateKey: '2026-12-15' },
        ],
        progressResetAt: 0,
      }
    );

    expect(merged.progressResetAt).toBe(resetAt);
    expect(merged.reviewLogs.map((l) => l.id)).toEqual(['new-log']);

    const byId = new Map(merged.words.map((w) => [w.id, w]));
    expect(byId.get('dict-apple')?.status).toBe('new');
    expect(byId.get('dict-apple')?.stage).toBe(0);
    expect(byId.get('dict-apple')?.mnemonic).toBe('custom mnemonic');
    expect(byId.get('dict-apple')?.bookIds).toEqual(['cet4-core']);
    expect(byId.get('dict-banana')?.stage).toBe(1);
    expect(byId.get('dict-banana')?.status).toBe('learning');
  });

  it('propagates remote progressResetAt to reset local pre-reset words even if remote omitted untouched dict words', () => {
    const resetAt = 5000;
    const localStudied: WordItem = {
      ...word('dict-apple', 3000, 4),
      lastReviewedAt: 3000,
      nextReviewAt: 9000,
    };
    const merged = mergeSyncData(
      {
        words: [localStudied],
        reviewLogs: [
          { id: 'l-old', wordId: 'dict-apple', rating: 3, prevStage: 3, nextStage: 4, reviewedAt: 3000, dateKey: '2026-12-14' },
        ],
        progressResetAt: 0,
      },
      {
        words: [],
        reviewLogs: [],
        progressResetAt: resetAt,
      }
    );

    expect(merged.progressResetAt).toBe(resetAt);
    expect(merged.reviewLogs).toEqual([]);
    expect(merged.words[0].status).toBe('new');
    expect(merged.words[0].stage).toBe(0);
    expect(merged.words[0].reviewCount).toBe(0);
  });

  it('preserves undone review log tombstones across devices in both directions', () => {
    const log1: ReviewLog = {
      id: 'log-local-undone',
      wordId: 'a',
      rating: 4,
      prevStage: 0,
      nextStage: 2,
      reviewedAt: 2000,
      dateKey: '2026-12-17',
    };
    const log2: ReviewLog = {
      id: 'log-remote-undone',
      wordId: 'b',
      rating: 4,
      prevStage: 1,
      nextStage: 3,
      reviewedAt: 2500,
      dateKey: '2026-12-17',
    };

    const merged = mergeSyncData(
      {
        words: [],
        reviewLogs: [{ ...log1, deleted: true }, log2],
      },
      {
        words: [],
        reviewLogs: [log1, { ...log2, deleted: true }],
      }
    );

    const byId = new Map(merged.reviewLogs.map((l) => [l.id, l]));
    expect(byId.get('log-local-undone')?.deleted).toBe(true);
    expect(byId.get('log-remote-undone')?.deleted).toBe(true);
  });
});

describe('mergeBookState', () => {
  it('applies newer remote book selection and uninstalls via bookStateUpdatedAt LWW', () => {
    const local = {
      installedBookIds: ['starter-core', 'cet4-core', 'ielts-core'],
      activeBookId: 'ielts-core',
      bookStateUpdatedAt: 1000,
    };
    const remote = {
      installedBookIds: ['starter-core', 'cet4-core'],
      activeBookId: 'cet4-core',
      bookStateUpdatedAt: 2000,
    };

    const merged = mergeBookState(local, remote);
    expect(merged).toEqual({
      installedBookIds: ['starter-core', 'cet4-core'],
      activeBookId: 'cet4-core',
      bookStateUpdatedAt: 2000,
    });
  });

  it('keeps newer local book state over older remote state', () => {
    const local = {
      installedBookIds: ['starter-core', 'gre-3000'],
      activeBookId: 'all',
      bookStateUpdatedAt: 5000,
    };
    const remote = {
      installedBookIds: ['starter-core', 'cet4-core'],
      activeBookId: 'cet4-core',
      bookStateUpdatedAt: 2000,
    };

    const merged = mergeBookState(local, remote);
    expect(merged).toEqual(local);
  });

  it('migrates legacy remote payload without bookStateUpdatedAt onto a fresh device', () => {
    const freshLocal = {
      installedBookIds: ['starter-core'],
      activeBookId: 'starter-core',
      bookStateUpdatedAt: 0,
    };
    const legacyRemote = {
      installedBookIds: ['starter-core', 'cet6-core'],
      activeBookId: 'cet6-core',
      exportedAt: 1700000000000,
    };

    const merged = mergeBookState(freshLocal, legacyRemote);
    expect(merged.installedBookIds).toEqual(['starter-core', 'cet6-core']);
    expect(merged.activeBookId).toBe('cet6-core');
    expect(merged.bookStateUpdatedAt).toBe(1700000000000);
  });
});

describe('buildSupabaseHeaders', () => {
  it('omits Authorization Bearer for modern sb_publishable keys', () => {
    const headers = buildSupabaseHeaders('sb_publishable_abc123_xyz');
    expect(headers.apikey).toBe('sb_publishable_abc123_xyz');
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers.Authorization).toBeUndefined();
  });

  it('includes Authorization Bearer for legacy 3-part JWT anon keys', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.signature';
    const headers = buildSupabaseHeaders(jwt);
    expect(headers.apikey).toBe(jwt);
    expect(headers.Authorization).toBe(`Bearer ${jwt}`);
  });
});

describe('generateSyncPassphrase', () => {
  it('generates a random passphrase meeting the minimum length requirement', () => {
    const first = generateSyncPassphrase();
    const second = generateSyncPassphrase();
    expect(first.length).toBeGreaterThanOrEqual(MIN_SYNC_KEY_LENGTH);
    expect(first).toMatch(/^ev-[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
    expect(first).not.toBe(second);
  });
});

describe('mergeEncryptedAiConfig (LWW)', () => {
  const makeBlob = (updatedAt: number, ciphertext: string) => ({
    v: 1 as const,
    alg: 'AES-GCM' as const,
    kdf: 'PBKDF2-SHA256' as const,
    iterations: 100_000,
    salt: 'c2FsdA==',
    iv: 'aXZpdg==',
    ciphertext,
    updatedAt,
    keySource: 'custom' as const,
  });

  it('picks the newer encrypted AI config blob and preserves remote blob when local has none', () => {
    const older = makeBlob(1000, 'old');
    const newer = makeBlob(2000, 'new');
    expect(mergeEncryptedAiConfig(older, newer)).toEqual(newer);
    expect(mergeEncryptedAiConfig(newer, older)).toEqual(newer);
    expect(mergeEncryptedAiConfig(null, newer)).toEqual(newer);
    expect(mergeEncryptedAiConfig(older, null)).toEqual(older);
  });
});

describe('mergePlacementResult', () => {
  it('keeps the newer testedAt placement result across devices and ignores malformed blobs', () => {
    const older = {
      version: 1 as const,
      testedAt: 1000,
      track: 'college' as const,
      theta: 3.8,
      estimatedVocab: 4500,
      levelLabel: '大学四级水平',
      levelSummary: 'summary',
      questionCount: 22,
      correctCount: 15,
      unknownCount: 4,
      bandStats: [{ band: 4, correct: 4, total: 6 }],
      recommendedBookIds: ['cet4-core'],
    };
    const newer = {
      ...older,
      testedAt: 2500,
      theta: 5.2,
      estimatedVocab: 6900,
      levelLabel: '六级 · 考研水平',
      recommendedBookIds: ['cet6-core'],
    };

    expect(mergePlacementResult(older, newer)).toEqual(newer);
    expect(mergePlacementResult(newer, older)).toEqual(newer);
    expect(mergePlacementResult(null, newer)).toEqual(newer);
    expect(mergePlacementResult(older, null)).toEqual(older);
    expect(mergePlacementResult(null, null)).toBeNull();
    expect(mergePlacementResult({ invalid: true } as unknown as typeof older, older)).toEqual(older);
  });
});

describe('mergeBookState with unselected (none) initial state', () => {
  it('adopts remote book when a brand-new device starts at activeBookId=none and logs into an existing account', () => {
    const mergedWithLegacyStarter = mergeBookState(
      { installedBookIds: ['starter-core'], activeBookId: 'none', bookStateUpdatedAt: 0 },
      { installedBookIds: ['starter-core'], activeBookId: 'starter-core', bookStateUpdatedAt: 0 }
    );
    expect(mergedWithLegacyStarter.activeBookId).toBe('starter-core');
    expect(mergedWithLegacyStarter.installedBookIds).not.toContain('none');

    const mergedWithCet4 = mergeBookState(
      { installedBookIds: ['starter-core'], activeBookId: 'none', bookStateUpdatedAt: 0 },
      { installedBookIds: ['starter-core', 'cet4-core'], activeBookId: 'cet4-core', bookStateUpdatedAt: 5000 }
    );
    expect(mergedWithCet4.activeBookId).toBe('cet4-core');
    expect(mergedWithCet4.installedBookIds).toContain('cet4-core');
  });

  it('preserves none without polluting installedBookIds when both devices have not picked a book yet', () => {
    const merged = mergeBookState(
      { installedBookIds: ['starter-core'], activeBookId: 'none', bookStateUpdatedAt: 0 },
      { installedBookIds: ['starter-core'], activeBookId: 'none', bookStateUpdatedAt: 0 }
    );
    expect(merged.activeBookId).toBe('none');
    expect(merged.installedBookIds).toEqual(['starter-core']);
  });
});

describe('fetchWithTimeout', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('aborts hung requests and throws a clear timeout message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('The operation was aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      })
    );

    await expect(fetchWithTimeout('https://example.supabase.co/rest/v1/test', {}, 30)).rejects.toThrow(
      /云端同步请求超时/
    );
  });

  it('translates network TypeError into a friendly Chinese error message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch')))
    );

    await expect(fetchWithTimeout('https://example.supabase.co/rest/v1/test')).rejects.toThrow(
      /网络连接失败/
    );
  });
});
