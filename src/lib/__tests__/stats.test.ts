import { describe, expect, it } from 'vitest';
import type { ReviewLog, WordItem } from '../../types/vocab';
import { computeStats } from '../stats';

function makeWord(overrides: Partial<WordItem> = {}): WordItem {
  const now = new Date(2026, 11, 15, 10, 0, 0).getTime();
  return {
    id: 'w-1',
    word: 'test',
    phonetic: '',
    pos: 'n.',
    meaning: '测试',
    example: '',
    exampleCn: '',
    stage: 1,
    ease: 1.0,
    stabilityHours: 24,
    nextReviewAt: 0,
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

describe('computeStats (unified 04:00 study day boundary)', () => {
  it('groups 00:00~03:59 reviews into the previous study day for todayReviews, streak, and heatmap', () => {
    const lateNight0130 = new Date(2026, 11, 16, 1, 30, 0).getTime();
    const prevDayEvening = new Date(2026, 11, 14, 21, 0, 0).getTime();

    const logs: ReviewLog[] = [
      {
        id: 'l-prev',
        wordId: 'w-1',
        rating: 3,
        prevStage: 0,
        nextStage: 1,
        reviewedAt: prevDayEvening,
        dateKey: '2026-12-14',
      },
      {
        id: 'l-late',
        wordId: 'w-1',
        rating: 3,
        prevStage: 1,
        nextStage: 2,
        reviewedAt: lateNight0130,
        // 模拟历史旧日志曾按自然日写入 2026-12-16
        dateKey: '2026-12-16',
      },
    ];

    const summary = computeStats([makeWord()], logs, lateNight0130);
    expect(summary.todayReviews).toBe(1);
    expect(summary.streakDays).toBe(2);
    expect(summary.heatmapCells[summary.heatmapCells.length - 1]).toMatchObject({
      dateKey: '2026-12-15',
      count: 1,
    });
  });

  it('aligns 7-day forecast to 04:00 study days without double-counting legacy due words', () => {
    const now = new Date(2026, 11, 16, 10, 0, 0).getTime();
    const yesterday22 = new Date(2026, 11, 15, 22, 0, 0).getTime();
    const today22 = new Date(2026, 11, 16, 22, 0, 0).getTime();
    const tomorrow04 = new Date(2026, 11, 17, 4, 0, 0).getTime();
    const tomorrow02 = new Date(2026, 11, 17, 2, 0, 0).getTime();

    const words: WordItem[] = [
      // 1. 会话内待巩固词 → 计入今天
      makeWord({ id: 'retry', inSessionRetry: true, nextReviewAt: now }),
      // 2. 凌晨 02:00 到期（仍属今天 04:00~次日 04:00 学习日）→ 计入今天
      makeWord({ id: 'late-today', lastReviewedAt: now, nextReviewAt: tomorrow02 }),
      // 3. 历史精确时间戳词（昨天背的、今天 22:00 到期，isWordDueForStudy = true）→ 计入今天
      makeWord({ id: 'legacy-due', lastReviewedAt: yesterday22, nextReviewAt: today22 }),
      // 4. 明天 04:00 到期 → 计入明天
      makeWord({ id: 'tomorrow', lastReviewedAt: now, nextReviewAt: tomorrow04 }),
    ];

    const summary = computeStats(words, [], now);
    expect(summary.forecast7Days[0]).toMatchObject({ dateKey: '2026-12-16', label: '今天', count: 3 });
    expect(summary.forecast7Days[1]).toMatchObject({ dateKey: '2026-12-17', label: '明天', count: 1 });
  });

  it('smoothly distributes overdue backlog across future days using dailyReviewLimit without mutating words', () => {
    const now = new Date(2026, 11, 16, 10, 0, 0).getTime();
    const tomorrow04 = new Date(2026, 11, 17, 4, 0, 0).getTime();

    const backlogWords: WordItem[] = Array.from({ length: 25 }, (_, i) =>
      makeWord({
        id: `due-${i}`,
        nextReviewAt: now - 3600 * 1000,
      })
    );
    const tomorrowWords: WordItem[] = Array.from({ length: 3 }, (_, i) =>
      makeWord({
        id: `tmr-${i}`,
        lastReviewedAt: now,
        nextReviewAt: tomorrow04,
      })
    );

    const summary = computeStats([...backlogWords, ...tomorrowWords], [], now, 10);
    expect(summary.hasSmoothedBacklog).toBe(true);
    expect(summary.remainingBacklogAfter7Days).toBe(0);
    expect(summary.forecast7Days.map((d) => d.count)).toEqual([10, 10, 8, 0, 0, 0, 0]);
  });

  it('excludes tombstoned (undone) review logs from todayReviews, streak, and heatmap', () => {
    const now = new Date(2026, 11, 17, 11, 0, 0).getTime();
    const logs: ReviewLog[] = [
      {
        id: 'l-valid',
        wordId: 'w-1',
        rating: 1,
        prevStage: 0,
        nextStage: 0,
        reviewedAt: now - 1000,
        dateKey: '2026-12-17',
      },
      {
        id: 'l-undone',
        wordId: 'w-1',
        rating: 4,
        prevStage: 0,
        nextStage: 2,
        reviewedAt: now - 2000,
        dateKey: '2026-12-17',
        deleted: true,
      },
    ];

    const summary = computeStats([makeWord()], logs, now);
    expect(summary.todayReviews).toBe(1);
    expect(summary.heatmapCells[summary.heatmapCells.length - 1]).toMatchObject({
      dateKey: '2026-12-17',
      count: 1,
    });
  });
});
