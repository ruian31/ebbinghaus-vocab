import { describe, expect, it } from 'vitest';
import type { ReviewLog, WordItem } from '../../types/vocab';
import {
  buildDailyReviewSummary,
  filterDailyReviewItems,
  formatDailyReviewDateLabel,
  getStudyDayRangeFromDateKey,
} from '../learning/dailyReview';

function makeWord(overrides: Partial<WordItem> = {}): WordItem {
  const now = new Date(2026, 11, 21, 10, 0, 0).getTime();
  return {
    id: 'w-1',
    word: 'resilient',
    phonetic: '/rɪˈzɪliənt/',
    pos: 'adj.',
    meaning: '有韧性的；能迅速恢复的',
    example: 'She remained resilient after the setback.',
    exampleCn: '遭遇挫折后她依然坚韧。',
    stage: 1,
    ease: 1.0,
    stabilityHours: 24,
    nextReviewAt: now + 24 * 3600 * 1000,
    lastReviewedAt: now,
    reviewCount: 1,
    lapseCount: 0,
    inSessionRetry: false,
    status: 'learning',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('buildDailyReviewSummary', () => {
  it('deduplicates multiple reviews of the same word on the same study day and sorts by latest review time', () => {
    const now = new Date(2026, 11, 21, 16, 0, 0).getTime();
    const t1 = new Date(2026, 11, 21, 9, 10, 0).getTime();
    const t2 = new Date(2026, 11, 21, 9, 15, 0).getTime();
    const t3 = new Date(2026, 11, 21, 9, 25, 0).getTime();
    const t4 = new Date(2026, 11, 21, 10, 0, 0).getTime();

    const words: WordItem[] = [
      makeWord({ id: 'w-new', word: 'ephemeral', meaning: '短暂的', inSessionRetry: false }),
      makeWord({ id: 'w-rev', word: 'pragmatic', meaning: '务实的', inSessionRetry: true }),
    ];

    const logs: ReviewLog[] = [
      {
        id: 'l-1',
        wordId: 'w-new',
        rating: 1,
        prevStage: 0,
        nextStage: 0,
        reviewedAt: t1,
        dateKey: '2026-12-21',
      },
      {
        id: 'l-2',
        wordId: 'w-new',
        rating: 3,
        prevStage: 0,
        nextStage: 1,
        reviewedAt: t3,
        dateKey: '2026-12-21',
      },
      {
        id: 'l-3',
        wordId: 'w-rev',
        rating: 2,
        prevStage: 2,
        nextStage: 1,
        reviewedAt: t2,
        dateKey: '2026-12-21',
      },
      {
        id: 'l-4',
        wordId: 'w-rev',
        rating: 3,
        prevStage: 1,
        nextStage: 1,
        reviewedAt: t4,
        dateKey: '2026-12-21',
      },
    ];

    const summary = buildDailyReviewSummary(words, logs, { now });

    expect(summary.dateKey).toBe('2026-12-21');
    expect(summary.isToday).toBe(true);
    expect(summary.totalWords).toBe(2);
    expect(summary.totalActions).toBe(4);
    expect(summary.newWordsCount).toBe(1);
    expect(summary.reviewWordsCount).toBe(1);
    expect(summary.lapsedWordsCount).toBe(2);
    expect(summary.forgotWordsCount).toBe(1);

    // w-rev has latest review at 10:00, so it comes first
    expect(summary.items.map((i) => i.word.id)).toEqual(['w-rev', 'w-new']);
    expect(summary.items[0]).toMatchObject({
      isNewToday: false,
      reviewCountToday: 2,
      forgotCountToday: 0,
      fuzzyCountToday: 1,
      hadLapseToday: true,
      firstRating: 2,
      latestRating: 3,
      lowestRating: 2,
      stillInRetry: true,
    });
    expect(summary.items[1]).toMatchObject({
      isNewToday: true,
      reviewCountToday: 2,
      forgotCountToday: 1,
      fuzzyCountToday: 0,
      hadLapseToday: true,
      firstRating: 1,
      latestRating: 3,
      lowestRating: 1,
      stillInRetry: false,
    });
  });

  it('respects the 04:00 study day cutoff and ignores undone (deleted) logs and deleted words', () => {
    const lateNight = new Date(2026, 11, 22, 1, 20, 0).getTime(); // belongs to 2026-12-21 study day
    const prevEvening = new Date(2026, 11, 21, 22, 30, 0).getTime();

    const words: WordItem[] = [
      makeWord({ id: 'w-1', word: 'candid', meaning: '坦率的' }),
      makeWord({ id: 'w-deleted', word: 'obsolete', deleted: true }),
    ];

    const logs: ReviewLog[] = [
      {
        id: 'l-keep',
        wordId: 'w-1',
        rating: 4,
        prevStage: 1,
        nextStage: 3,
        reviewedAt: lateNight,
        dateKey: '2026-12-22', // legacy wrong calendar key should still map via reviewedAt
      },
      {
        id: 'l-undone',
        wordId: 'w-1',
        rating: 1,
        prevStage: 1,
        nextStage: 0,
        reviewedAt: prevEvening,
        dateKey: '2026-12-21',
        deleted: true,
      },
      {
        id: 'l-deleted-word',
        wordId: 'w-deleted',
        rating: 3,
        prevStage: 0,
        nextStage: 1,
        reviewedAt: prevEvening,
        dateKey: '2026-12-21',
      },
    ];

    const summary = buildDailyReviewSummary(words, logs, { now: lateNight });
    expect(summary.dateKey).toBe('2026-12-21');
    expect(summary.isToday).toBe(true);
    expect(summary.totalWords).toBe(1);
    expect(summary.totalActions).toBe(1);
    expect(summary.lapsedWordsCount).toBe(0);
    expect(summary.items[0].latestRating).toBe(4);
  });

  it('supports querying a historical dateKey without marking words as stillInRetry', () => {
    const now = new Date(2026, 11, 21, 16, 0, 0).getTime();
    const yesterday = new Date(2026, 11, 20, 20, 0, 0).getTime();

    const words: WordItem[] = [
      makeWord({ id: 'w-1', word: 'lucid', inSessionRetry: true }),
    ];
    const logs: ReviewLog[] = [
      {
        id: 'l-yest',
        wordId: 'w-1',
        rating: 3,
        prevStage: 0,
        nextStage: 1,
        reviewedAt: yesterday,
        dateKey: '2026-12-20',
      },
    ];

    const summary = buildDailyReviewSummary(words, logs, {
      dateKey: '2026-12-20',
      now,
    });
    expect(summary.dateKey).toBe('2026-12-20');
    expect(summary.isToday).toBe(false);
    expect(summary.totalWords).toBe(1);
    expect(summary.items[0].stillInRetry).toBe(false);
  });

  it('marks masteredToday when a word has an active master action log and remains mastered', () => {
    const now = new Date(2026, 11, 21, 16, 0, 0).getTime();
    const words: WordItem[] = [
      makeWord({ id: 'w-slashed', word: 'apple', status: 'mastered', nextReviewAt: 0 }),
      makeWord({ id: 'w-normal', word: 'banana', status: 'learning' }),
    ];
    const logs: ReviewLog[] = [
      {
        id: 'l-master',
        wordId: 'w-slashed',
        rating: 4,
        action: 'master',
        prevStage: 0,
        nextStage: 7,
        reviewedAt: now - 1000,
        dateKey: '2026-12-21',
      },
      {
        id: 'l-normal',
        wordId: 'w-normal',
        rating: 3,
        action: 'rate',
        prevStage: 1,
        nextStage: 2,
        reviewedAt: now - 2000,
        dateKey: '2026-12-21',
      },
    ];

    const summary = buildDailyReviewSummary(words, logs, { now });
    const slashed = summary.items.find((i) => i.word.id === 'w-slashed');
    const normal = summary.items.find((i) => i.word.id === 'w-normal');
    expect(slashed?.masteredToday).toBe(true);
    expect(normal?.masteredToday).toBe(false);
  });
});

describe('filterDailyReviewItems & formatDailyReviewDateLabel', () => {
  it('filters by category and search query', () => {
    const now = new Date(2026, 11, 21, 15, 0, 0).getTime();
    const words = [
      makeWord({ id: 'w-new-ok', word: 'serene', meaning: '宁静的' }),
      makeWord({ id: 'w-rev-bad', word: 'tenacious', meaning: '顽强的' }),
    ];
    const logs: ReviewLog[] = [
      {
        id: 'l-1',
        wordId: 'w-new-ok',
        rating: 3,
        prevStage: 0,
        nextStage: 1,
        reviewedAt: now - 2000,
        dateKey: '2026-12-21',
      },
      {
        id: 'l-2',
        wordId: 'w-rev-bad',
        rating: 1,
        prevStage: 2,
        nextStage: 0,
        reviewedAt: now - 1000,
        dateKey: '2026-12-21',
      },
    ];

    const summary = buildDailyReviewSummary(words, logs, { now });
    expect(filterDailyReviewItems(summary.items, 'all')).toHaveLength(2);
    expect(filterDailyReviewItems(summary.items, 'lapsed').map((i) => i.word.id)).toEqual([
      'w-rev-bad',
    ]);
    expect(filterDailyReviewItems(summary.items, 'new').map((i) => i.word.id)).toEqual([
      'w-new-ok',
    ]);
    expect(filterDailyReviewItems(summary.items, 'review').map((i) => i.word.id)).toEqual([
      'w-rev-bad',
    ]);
    expect(filterDailyReviewItems(summary.items, 'all', '宁静').map((i) => i.word.id)).toEqual([
      'w-new-ok',
    ]);
    expect(filterDailyReviewItems(summary.items, 'all', 'TENAC').map((i) => i.word.id)).toEqual([
      'w-rev-bad',
    ]);
  });

  it('formats study day labels relative to now', () => {
    const now = new Date(2026, 11, 21, 16, 0, 0).getTime();
    expect(formatDailyReviewDateLabel('2026-12-21', now)).toBe('今天');
    expect(formatDailyReviewDateLabel('2026-12-20', now)).toBe('昨天');
    expect(formatDailyReviewDateLabel('2026-12-15', now)).toBe('12月15日');
    expect(formatDailyReviewDateLabel('2025-11-08', now)).toBe('2025年11月8日');
  });

  it('computes 04:00~next-04:00 timestamp range for indexed DB queries', () => {
    const range = getStudyDayRangeFromDateKey('2026-12-21');
    expect(range).not.toBeNull();
    expect(range!.start).toBe(new Date(2026, 11, 21, 4, 0, 0, 0).getTime());
    expect(range!.end).toBe(new Date(2026, 11, 22, 4, 0, 0, 0).getTime());
    expect(getStudyDayRangeFromDateKey('invalid')).toBeNull();
  });
});
