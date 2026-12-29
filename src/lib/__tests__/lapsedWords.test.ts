import { describe, expect, it } from 'vitest';
import type { ReviewLog, WordItem } from '../../types/vocab';
import {
  buildLapsedWordsSummary,
  classifySeverityTier,
  formatLastLapsedLabel,
  toggleLapsedTier,
} from '../learning/lapsedWords';

function makeWord(overrides: Partial<WordItem> = {}): WordItem {
  const now = new Date(2026, 11, 21, 10, 0, 0).getTime();
  return {
    id: 'w-1',
    word: 'resilient',
    phonetic: '/rɪˈzɪliənt/',
    pos: 'adj.',
    meaning: '有韧性的',
    example: '',
    exampleCn: '',
    stage: 1,
    ease: 0.9,
    stabilityHours: 24,
    nextReviewAt: now + 24 * 3600 * 1000,
    lastReviewedAt: now,
    reviewCount: 2,
    lapseCount: 0,
    inSessionRetry: false,
    status: 'learning',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('buildLapsedWordsSummary (scientific tiers & stalled duration)', () => {
  it('classifies severity tiers using ease-floor (2~4) and Leech (>=5) thresholds', () => {
    expect(classifySeverityTier(0)).toBe('occasional');
    expect(classifySeverityTier(1)).toBe('occasional');
    expect(classifySeverityTier(2)).toBe('frequent');
    expect(classifySeverityTier(4)).toBe('frequent');
    expect(classifySeverityTier(5)).toBe('stubborn');
    expect(classifySeverityTier(12)).toBe('stubborn');
  });

  it('excludes mastered words by default, classifies stubborn/frequent/stalled/occasional, and ranks priority', () => {
    const now = new Date(2026, 11, 21, 16, 0, 0).getTime();
    const tenDaysAgo = new Date(2026, 11, 11, 12, 0, 0).getTime();
    const yesterday = new Date(2026, 11, 20, 20, 0, 0).getTime();

    const words: WordItem[] = [
      makeWord({ id: 'w-clean', word: 'smooth', lapseCount: 0 }),
      makeWord({ id: 'w-mastered', word: 'overcome', lapseCount: 6, status: 'mastered', lastReviewedAt: tenDaysAgo }),
      makeWord({ id: 'w-stubborn', word: 'ubiquitous', lapseCount: 5, stage: 1, lastReviewedAt: yesterday }),
      makeWord({ id: 'w-frequent-stalled', word: 'tenacious', lapseCount: 3, stage: 2, lastReviewedAt: yesterday }),
      makeWord({ id: 'w-retry', word: 'ephemeral', lapseCount: 1, stage: 1, inSessionRetry: true, lastReviewedAt: now - 1000 }),
      makeWord({ id: 'w-fuzzy', word: 'pragmatic', lapseCount: 0, stage: 3, lastReviewedAt: yesterday }),
    ];

    const logs: ReviewLog[] = [
      // w-frequent-stalled first studied 10 days ago, still at stage 2 -> isStalled = true
      { id: 'l-old', wordId: 'w-frequent-stalled', rating: 3, prevStage: 0, nextStage: 1, reviewedAt: tenDaysAgo, dateKey: '2026-12-11' },
      { id: 'l-old2', wordId: 'w-frequent-stalled', rating: 1, prevStage: 2, nextStage: 0, reviewedAt: yesterday, dateKey: '2026-12-20' },
      { id: 'l-1', wordId: 'w-fuzzy', rating: 2, prevStage: 3, nextStage: 2, reviewedAt: yesterday, dateKey: '2026-12-20' },
      { id: 'l-2', wordId: 'w-stubborn', rating: 1, prevStage: 2, nextStage: 0, reviewedAt: yesterday, dateKey: '2026-12-20' },
      // undone log should be ignored
      { id: 'l-undone', wordId: 'w-clean', rating: 1, prevStage: 1, nextStage: 0, reviewedAt: now - 500, dateKey: '2026-12-21', deleted: true },
    ];

    const summary = buildLapsedWordsSummary(words, logs, { now });
    expect(summary.totalUnmastered).toBe(4);
    expect(summary.totalMastered).toBe(1);
    expect(summary.stubbornCount).toBe(1);
    expect(summary.frequentCount).toBe(1);
    expect(summary.stalledCount).toBe(1);
    expect(summary.occasionalCount).toBe(2);
    expect(summary.categoryCounts).toEqual({
      all: 4,
      stubborn: 1,
      frequent: 1,
      stalled: 1,
      occasional: 2,
    });

    // Order: inSessionRetry -> stubborn (5) -> frequent (3) -> fuzzy (0)
    expect(summary.items.map((i) => i.word.id)).toEqual([
      'w-retry',
      'w-stubborn',
      'w-frequent-stalled',
      'w-fuzzy',
    ]);

    const stalledOnly = buildLapsedWordsSummary(words, logs, { now, category: 'stalled' });
    expect(stalledOnly.items.map((i) => i.word.id)).toEqual(['w-frequent-stalled']);
    expect(stalledOnly.items[0].studiedDays).toBe(11);

    const stubbornOnly = buildLapsedWordsSummary(words, logs, { now, category: 'stubborn' });
    expect(stubbornOnly.items.map((i) => i.word.id)).toEqual(['w-stubborn']);

    // Multi-select union: frequent + stalled deduplicates overlap and combines cleanly
    const multiUnion = buildLapsedWordsSummary(words, logs, {
      now,
      categories: ['stubborn', 'stalled'],
    });
    expect(multiUnion.items.map((i) => i.word.id)).toEqual(['w-stubborn', 'w-frequent-stalled']);

    const withMastered = buildLapsedWordsSummary(words, logs, {
      now,
      includeMastered: true,
    });
    expect(withMastered.items.map((i) => i.word.id)).toContain('w-mastered');
  });

  it('toggles multi-select tiers and normalizes selecting all 4 tiers back to empty (all)', () => {
    let selected = toggleLapsedTier([], 'frequent');
    expect(selected).toEqual(['frequent']);
    selected = toggleLapsedTier(selected, 'stalled');
    expect(selected).toEqual(['frequent', 'stalled']);
    selected = toggleLapsedTier(selected, 'frequent');
    expect(selected).toEqual(['stalled']);
    selected = toggleLapsedTier(selected, 'frequent');
    selected = toggleLapsedTier(selected, 'stubborn');
    selected = toggleLapsedTier(selected, 'occasional');
    // All 4 selected collapses cleanly back to [] ("all")
    expect(selected).toEqual([]);
  });

  it('filters by timeRange and search query, and supports sorting by recent and duration', () => {
    const now = new Date(2026, 11, 21, 16, 0, 0).getTime();
    const todayMorning = new Date(2026, 11, 21, 9, 0, 0).getTime();
    const fiveDaysAgo = new Date(2026, 11, 16, 15, 0, 0).getTime();
    const fortyDaysAgo = new Date(2026, 10, 10, 15, 0, 0).getTime();

    const words: WordItem[] = [
      makeWord({ id: 'w-today', word: 'lucid', meaning: '清晰的', lapseCount: 1, lastReviewedAt: todayMorning }),
      makeWord({ id: 'w-5d', word: 'candid', meaning: '坦率的', lapseCount: 2, lastReviewedAt: fiveDaysAgo }),
      makeWord({ id: 'w-40d', word: 'archaic', meaning: '古老的', lapseCount: 5, lastReviewedAt: fortyDaysAgo }),
    ];

    const logs: ReviewLog[] = [
      { id: 'l1', wordId: 'w-today', rating: 1, prevStage: 1, nextStage: 0, reviewedAt: todayMorning, dateKey: '2026-12-21' },
      { id: 'l2', wordId: 'w-5d', rating: 1, prevStage: 1, nextStage: 0, reviewedAt: fiveDaysAgo, dateKey: '2026-12-16' },
      { id: 'l3', wordId: 'w-40d', rating: 1, prevStage: 1, nextStage: 0, reviewedAt: fortyDaysAgo, dateKey: '2026-11-10' },
    ];

    expect(buildLapsedWordsSummary(words, logs, { now, timeRange: 'today' }).items.map((i) => i.word.id)).toEqual(['w-today']);
    expect(buildLapsedWordsSummary(words, logs, { now, timeRange: '7d' }).items.map((i) => i.word.id)).toEqual(['w-5d', 'w-today']);
    expect(buildLapsedWordsSummary(words, logs, { now, timeRange: 'all', sortBy: 'recent' }).items.map((i) => i.word.id)).toEqual([
      'w-today',
      'w-5d',
      'w-40d',
    ]);
    expect(buildLapsedWordsSummary(words, logs, { now, timeRange: 'all', sortBy: 'duration' }).items.map((i) => i.word.id)).toEqual([
      'w-40d',
      'w-5d',
      'w-today',
    ]);
    expect(buildLapsedWordsSummary(words, logs, { now, query: '坦率' }).items.map((i) => i.word.id)).toEqual(['w-5d']);
  });

  it('formats relative last-lapsed labels aligned to 04:00 study day', () => {
    const now = new Date(2026, 11, 21, 16, 0, 0).getTime();
    expect(formatLastLapsedLabel(new Date(2026, 11, 21, 8, 0, 0).getTime(), now)).toBe('今天忘过');
    expect(formatLastLapsedLabel(new Date(2026, 11, 20, 22, 0, 0).getTime(), now)).toBe('昨天忘过');
    expect(formatLastLapsedLabel(new Date(2026, 11, 16, 12, 0, 0).getTime(), now)).toBe('5 天前忘过');
    expect(formatLastLapsedLabel(new Date(2026, 9, 10, 12, 0, 0).getTime(), now)).toBe('2 个月前忘过');
  });
});
