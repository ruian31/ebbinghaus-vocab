import { describe, expect, it } from 'vitest';
import type { ReviewLog, WordItem } from '../../types/vocab';
import { buildMonthCalendar, computeStats } from '../learning/stats';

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

  it('smoothly distributes overdue backlog across future days using dailyLimit without mutating words', () => {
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

  it('computes per-day date metadata and difficulty levels for heatmap cells', () => {
    const now = new Date(2026, 11, 21, 16, 0, 0).getTime(); // 2026-12-21 (Mon)
    const yest = new Date(2026, 11, 20, 20, 0, 0).getTime(); // 2026-12-20 (Sun)
    const twoDaysAgo = new Date(2026, 11, 19, 19, 0, 0).getTime(); // 2026-12-19 (Sat)

    const logs: ReviewLog[] = [
      // 12-19: 2 reviews, all remembered -> difficultyLevel 0
      { id: 'a1', wordId: 'w1', rating: 3, prevStage: 0, nextStage: 1, reviewedAt: twoDaysAgo, dateKey: '2026-12-19' },
      { id: 'a2', wordId: 'w2', rating: 4, prevStage: 1, nextStage: 3, reviewedAt: twoDaysAgo + 1000, dateKey: '2026-12-19' },
      // 12-20: 4 reviews, 3 forgot (75% hardRate) -> difficultyLevel 3
      { id: 'b1', wordId: 'w1', rating: 1, prevStage: 1, nextStage: 0, reviewedAt: yest, dateKey: '2026-12-20' },
      { id: 'b2', wordId: 'w2', rating: 1, prevStage: 1, nextStage: 0, reviewedAt: yest + 1000, dateKey: '2026-12-20' },
      { id: 'b3', wordId: 'w3', rating: 1, prevStage: 1, nextStage: 0, reviewedAt: yest + 2000, dateKey: '2026-12-20' },
      { id: 'b4', wordId: 'w3', rating: 3, prevStage: 0, nextStage: 1, reviewedAt: yest + 3000, dateKey: '2026-12-20' },
      // 12-21: 3 reviews, 1 fuzzy -> difficultyLevel 1
      { id: 'c1', wordId: 'w1', rating: 2, prevStage: 0, nextStage: 0, reviewedAt: now - 3000, dateKey: '2026-12-21' },
      { id: 'c2', wordId: 'w1', rating: 3, prevStage: 0, nextStage: 1, reviewedAt: now - 2000, dateKey: '2026-12-21' },
      { id: 'c3', wordId: 'w2', rating: 3, prevStage: 1, nextStage: 2, reviewedAt: now - 1000, dateKey: '2026-12-21' },
    ];

    const summary = computeStats([makeWord({ id: 'w1' }), makeWord({ id: 'w2' }), makeWord({ id: 'w3' })], logs, now);
    const cells = summary.heatmapCells;
    const day19 = cells[cells.length - 3];
    const day20 = cells[cells.length - 2];
    const day21 = cells[cells.length - 1];

    expect(day19).toMatchObject({
      dateKey: '2026-12-19',
      month: 12,
      dayOfMonth: 19,
      weekday: 6,
      isToday: false,
      uniqueWords: 2,
      forgotCount: 0,
      fuzzyCount: 0,
      hardRate: 0,
      difficultyLevel: 0,
    });
    expect(day20).toMatchObject({
      dateKey: '2026-12-20',
      uniqueWords: 3,
      forgotCount: 3,
      fuzzyCount: 0,
      hardRate: 75,
      difficultyLevel: 3,
    });
    expect(day21).toMatchObject({
      dateKey: '2026-12-21',
      dayOfMonth: 21,
      weekday: 1,
      isToday: true,
      uniqueWords: 2,
      forgotCount: 0,
      fuzzyCount: 1,
      hardRate: 33,
      difficultyLevel: 1,
    });
  });

  it('builds a Monday-aligned monthly calendar with future-day flags and hardest day summary', () => {
    const now = new Date(2026, 11, 21, 16, 0, 0).getTime(); // 2026-12-21 (Mon); 2026-12-01 is Tue (leadingBlanks=1)
    const logs: ReviewLog[] = [
      // Previous month log (should be excluded from Dec)
      {
        id: 'nov-1',
        wordId: 'w1',
        rating: 1,
        prevStage: 0,
        nextStage: 0,
        reviewedAt: new Date(2026, 10, 30, 18, 0, 0).getTime(),
        dateKey: '2026-11-30',
      },
      // Dec 5: 2 forgot
      {
        id: 'dec-5a',
        wordId: 'w1',
        rating: 1,
        prevStage: 1,
        nextStage: 0,
        reviewedAt: new Date(2026, 11, 5, 10, 0, 0).getTime(),
        dateKey: '2026-12-05',
      },
      {
        id: 'dec-5b',
        wordId: 'w2',
        rating: 1,
        prevStage: 1,
        nextStage: 0,
        reviewedAt: new Date(2026, 11, 5, 10, 5, 0).getTime(),
        dateKey: '2026-12-05',
      },
      // Dec 21: 1 smooth review
      {
        id: 'dec-21',
        wordId: 'w3',
        rating: 4,
        prevStage: 2,
        nextStage: 4,
        reviewedAt: now - 1000,
        dateKey: '2026-12-21',
      },
    ];

    const cal = buildMonthCalendar(logs, 2026, 12, now);
    expect(cal.days).toHaveLength(31);
    expect(cal.leadingBlanks).toBe(1); // 2026-12-01 is Tuesday -> 1 blank for Monday
    expect((cal.leadingBlanks + cal.days.length + cal.trailingBlanks) % 7).toBe(0);
    expect(cal.activeDays).toBe(2);
    expect(cal.totalReviews).toBe(3);
    expect(cal.totalForgot).toBe(2);
    expect(cal.hardestDay?.dateKey).toBe('2026-12-05');
    expect(cal.days[20].isToday).toBe(true);
    expect(cal.days[20].isFuture).toBeUndefined();
    expect(cal.days[21].isFuture).toBe(true);
  });
});
