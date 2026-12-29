import { describe, expect, it } from 'vitest';
import { createDemoData, createSeedData } from '../../data/seedWords';
import { hasDemoQueryParam, stripDemoQueryParam } from '../storage/demoMode';
import { buildLapsedWordsSummary } from '../learning/lapsedWords';
import { computeStats } from '../learning/stats';
import { DEFAULT_SETTINGS, buildTodayQueue } from '../learning/ebbinghaus';

describe('seedWords: clean seed vs rich demo data', () => {
  const fixedNow = new Date('2026-12-23T15:00:00+08:00').getTime();

  it('createSeedData returns 36 clean new words with zero review logs', () => {
    const { words, logs } = createSeedData(fixedNow);

    expect(words).toHaveLength(36);
    expect(logs).toHaveLength(0);

    for (const w of words) {
      expect(w.status).toBe('new');
      expect(w.stage).toBe(0);
      expect(w.reviewCount).toBe(0);
      expect(w.lapseCount).toBe(0);
      expect(w.lastReviewedAt).toBeNull();
      expect(w.nextReviewAt).toBe(0);
      expect(w.inSessionRetry).toBe(false);
      expect(w.bookIds).toEqual(['starter-core']);
      expect((w.mnemonics ?? []).length).toBeGreaterThan(0);
    }

    const stats = computeStats(words, logs, fixedNow, 60);
    expect(stats.streakDays).toBe(0);
    expect(stats.masteredWords).toBe(0);
    expect(stats.learningWords).toBe(0);
    expect(stats.todayReviews).toBe(0);
    expect(stats.newWords).toBe(36);
  });

  it('createDemoData provides rich streak, forecast, mastered, and 4-tier lapsed data', () => {
    const { words, logs } = createDemoData(fixedNow);

    expect(words).toHaveLength(36);
    expect(logs.length).toBeGreaterThan(100);

    const stats = computeStats(words, logs, fixedNow, 60);
    expect(stats.streakDays).toBeGreaterThanOrEqual(10);
    expect(stats.masteredWords).toBeGreaterThanOrEqual(5);
    expect(stats.learningWords).toBeGreaterThanOrEqual(10);
    expect(stats.todayReviews).toBeGreaterThan(0);
    expect(stats.forecast7Days.some((d) => d.count > 0)).toBe(true);

    const lapsed = buildLapsedWordsSummary(words, logs, { now: fixedNow });
    expect(lapsed.stubbornCount).toBeGreaterThanOrEqual(2);
    expect(lapsed.frequentCount).toBeGreaterThanOrEqual(1);
    expect(lapsed.stalledCount).toBeGreaterThanOrEqual(2);
    expect(lapsed.occasionalCount).toBeGreaterThanOrEqual(1);
    expect(lapsed.totalMastered).toBeGreaterThanOrEqual(1);

    const queue = buildTodayQueue(words, DEFAULT_SETTINGS, 0, 0, fixedNow);
    expect(queue.dueTotal).toBeGreaterThanOrEqual(5);
    expect(queue.queue.length).toBeGreaterThan(5);
  });
});

describe('demoMode URL helpers', () => {
  it('detects ?demo=1 / ?demo=true / ?demo=yes case-insensitively', () => {
    expect(hasDemoQueryParam('?demo=1')).toBe(true);
    expect(hasDemoQueryParam('?foo=bar&demo=true')).toBe(true);
    expect(hasDemoQueryParam('?demo=YES')).toBe(true);
    expect(hasDemoQueryParam('?demo=0')).toBe(false);
    expect(hasDemoQueryParam('?demo=false')).toBe(false);
    expect(hasDemoQueryParam('')).toBe(false);
  });

  it('strips only the demo query parameter while preserving other params and hash', () => {
    expect(stripDemoQueryParam('/', '?demo=1', '')).toEqual({
      url: '/',
      stripped: true,
    });
    expect(stripDemoQueryParam('/stats', '?foo=1&demo=true&bar=2', '#top')).toEqual({
      url: '/stats?foo=1&bar=2#top',
      stripped: true,
    });
    expect(stripDemoQueryParam('/vocab', '?q=test', '')).toEqual({
      url: '/vocab?q=test',
      stripped: false,
    });
  });
});
