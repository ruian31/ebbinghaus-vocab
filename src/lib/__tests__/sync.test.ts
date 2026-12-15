import { describe, expect, it } from 'vitest';
import type { ReviewLog, WordItem } from '../../types/vocab';
import {
  buildSupabaseHeaders,
  extractSyncableWords,
  generateSyncPassphrase,
  mergeSyncData,
  MIN_SYNC_KEY_LENGTH,
} from '../sync';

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
