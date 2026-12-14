import { describe, expect, it } from 'vitest';
import type { WordItem } from '../../types/vocab';
import {
  DAY_MS,
  DEFAULT_SETTINGS,
  HOUR_MS,
  INTERVAL_PRESETS,
  buildTodayQueue,
  estimateRetention,
  insertBackIntoQueue,
  postponeOverdueWords,
  scheduleNextReview,
} from '../ebbinghaus';

function makeWord(overrides: Partial<WordItem> = {}): WordItem {
  const now = 1_700_000_000_000;
  return {
    id: 'w-1',
    word: 'persistent',
    phonetic: '/pəˈsɪstənt/',
    pos: 'adj.',
    meaning: '坚持不懈的',
    example: 'He was persistent.',
    exampleCn: '他坚持不懈。',
    stage: 0,
    ease: 1.0,
    stabilityHours: 12,
    nextReviewAt: 0,
    lastReviewedAt: null,
    reviewCount: 0,
    lapseCount: 0,
    inSessionRetry: false,
    status: 'new',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('Ebbinghaus adaptive scheduler', () => {
  const now = 1_700_000_000_000;
  const standard = INTERVAL_PRESETS.standard.hours;

  it('requeues word into current session on Forgot (1) and sets inSessionRetry flag', () => {
    const w = makeWord({ stage: 4, status: 'learning', ease: 1.0 });
    const res = scheduleNextReview(w, 1, standard, now);
    expect(res.requeueOffset).toBe(3);
    expect(res.updatedWord.inSessionRetry).toBe(true);
    expect(res.updatedWord.stage).toBe(1);
    expect(res.updatedWord.lapseCount).toBe(1);
    expect(res.updatedWord.ease).toBeLessThan(1.0);
  });

  it('requeues word on Fuzzy (2) at +5 offset without resetting all progress', () => {
    const w = makeWord({ stage: 4, status: 'learning', ease: 1.0 });
    const res = scheduleNextReview(w, 2, standard, now);
    expect(res.requeueOffset).toBe(5);
    expect(res.updatedWord.inSessionRetry).toBe(true);
    expect(res.updatedWord.stage).toBe(3);
  });

  it('advances stage & clears inSessionRetry on Remember (3) and accelerates on Easy (4)', () => {
    const w = makeWord({ stage: 2, status: 'learning', ease: 1.0, inSessionRetry: false });
    const rem = scheduleNextReview(w, 3, standard, now);
    expect(rem.requeueOffset).toBeNull();
    expect(rem.updatedWord.inSessionRetry).toBe(false);
    expect(rem.updatedWord.stage).toBe(3);
    expect(rem.updatedWord.nextReviewAt).toBeGreaterThan(now);

    const easy = scheduleNextReview(w, 4, standard, now);
    expect(easy.updatedWord.stage).toBe(4);
    expect(easy.updatedWord.ease).toBeGreaterThan(1.0);
    expect(easy.updatedWord.nextReviewAt).toBeGreaterThan(rem.updatedWord.nextReviewAt);
  });

  it('marks word as mastered once surpassing custom intervals', () => {
    const customIntervals = [12, 24, 48];
    const w = makeWord({ stage: 3, status: 'learning', ease: 1.0 });
    const res = scheduleNextReview(w, 3, customIntervals, now);
    expect(res.updatedWord.status).toBe('mastered');
  });

  it('decays retention monotonically over elapsed time', () => {
    const w = makeWord({
      stage: 3,
      status: 'learning',
      stabilityHours: 48,
      lastReviewedAt: now - 10 * HOUR_MS,
    });
    const r10 = estimateRetention(w, now);
    const r60 = estimateRetention({ ...w, lastReviewedAt: now - 60 * HOUR_MS }, now);
    expect(r10).toBeGreaterThan(r60);
    expect(r10).toBeLessThanOrEqual(99);
    expect(r60).toBeGreaterThanOrEqual(5);
  });

  it('prioritizes unfinished inSessionRetry words at the head of today queue', () => {
    const retryWord = makeWord({ id: 'retry', bookIds: ['starter-core'], inSessionRetry: true, status: 'learning', stage: 1 });
    const dueWord = makeWord({
      id: 'due',
      bookIds: ['starter-core'],
      status: 'learning',
      stage: 2,
      nextReviewAt: now - HOUR_MS,
      lastReviewedAt: now - 20 * HOUR_MS,
    });
    const newWord = makeWord({ id: 'new', bookIds: ['starter-core'], status: 'new' });
    const otherBookWord = makeWord({ id: 'other', bookIds: ['cet4-core'], status: 'new' });

    const { queue } = buildTodayQueue(
      [newWord, dueWord, retryWord, otherBookWord],
      { ...DEFAULT_SETTINGS, activeBookId: 'starter-core' },
      0,
      0,
      now
    );
    expect(queue.map((w) => w.id)).toEqual(['retry', 'due', 'new']);

    const cet4Queue = buildTodayQueue(
      [newWord, dueWord, retryWord, otherBookWord],
      { ...DEFAULT_SETTINGS, activeBookId: 'cet4-core' },
      0,
      0,
      now
    );
    expect(cet4Queue.queue.map((w) => w.id)).toEqual(['other']);
  });

  it('inserts retry word back into queue without exceeding bounds', () => {
    const w1 = makeWord({ id: '1' });
    const w2 = makeWord({ id: '2' });
    const w3 = makeWord({ id: '3' });
    const next = insertBackIntoQueue([w1, w2, w3], w1, 5);
    expect(next.map((w) => w.id)).toEqual(['2', '3', '1']);
  });

  it('postpones excess overdue words across future days to prevent avalanche', () => {
    const overdue = Array.from({ length: 25 }, (_, i) =>
      makeWord({
        id: `d-${i}`,
        status: 'learning',
        stage: 2,
        nextReviewAt: now - (30 - i) * HOUR_MS,
      })
    );
    const moved = postponeOverdueWords(overdue, 10, now);
    expect(moved.length).toBe(15);
    expect(moved[0].nextReviewAt).toBe(now + DAY_MS);
    expect(moved[10].nextReviewAt).toBe(now + 2 * DAY_MS);
  });
});
