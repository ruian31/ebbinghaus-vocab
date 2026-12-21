import { describe, expect, it } from 'vitest';
import type { WordItem } from '../../types/vocab';
import { DEFAULT_SETTINGS, HOUR_MS } from '../ebbinghaus';
import {
  DAILY_REMINDER_ID,
  deferOutOfQuietHours,
  isWithinQuietHours,
  planReviewReminders,
} from '../reminders';

function makeWord(id: string, word: string, nextReviewAt: number, overrides: Partial<WordItem> = {}): WordItem {
  return {
    id,
    word,
    phonetic: '',
    pos: 'n.',
    meaning: '测试词义',
    example: '',
    exampleCn: '',
    bookIds: ['starter-core'],
    stage: 1,
    ease: 1.0,
    stabilityHours: 12,
    nextReviewAt,
    lastReviewedAt: nextReviewAt - 12 * HOUR_MS,
    reviewCount: 1,
    lapseCount: 0,
    inSessionRetry: false,
    status: 'learning',
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('reminders quiet hours and Ebbinghaus scheduling', () => {
  it('identifies overnight quiet hours and defers 04:00 AM reviews to quietEnd (08:00 AM)', () => {
    const fourAm = new Date(2026, 11, 22, 4, 0, 0, 0).getTime();
    const elevenPm = new Date(2026, 11, 21, 23, 15, 0, 0).getTime();
    const noon = new Date(2026, 11, 22, 12, 0, 0, 0).getTime();

    expect(isWithinQuietHours(fourAm, '22:30', '08:00')).toBe(true);
    expect(isWithinQuietHours(elevenPm, '22:30', '08:00')).toBe(true);
    expect(isWithinQuietHours(noon, '22:30', '08:00')).toBe(false);

    const deferredFourAm = new Date(deferOutOfQuietHours(fourAm, '22:30', '08:00'));
    expect(deferredFourAm.getDate()).toBe(22);
    expect(deferredFourAm.getHours()).toBe(8);
    expect(deferredFourAm.getMinutes()).toBe(0);

    const deferredElevenPm = new Date(deferOutOfQuietHours(elevenPm, '22:30', '08:00'));
    expect(deferredElevenPm.getDate()).toBe(22);
    expect(deferredElevenPm.getHours()).toBe(8);
    expect(deferredElevenPm.getMinutes()).toBe(0);

    expect(deferOutOfQuietHours(noon, '22:30', '08:00')).toBe(noon);
  });

  it('returns empty schedule when reminders are disabled', () => {
    const now = new Date(2026, 11, 21, 10, 0, 0, 0).getTime();
    const words = [makeWord('w1', 'abandon', now + 2 * HOUR_MS)];
    const plan = planReviewReminders(
      words,
      { ...DEFAULT_SETTINGS, reminderEnabled: false },
      now
    );
    expect(plan).toEqual([]);
  });

  it('clusters words due within 45 minutes into a single golden-window reminder and avoids colliding with daily reminder', () => {
    const now = new Date(2026, 11, 21, 10, 0, 0, 0).getTime();
    const t1 = new Date(2026, 11, 21, 14, 0, 0, 0).getTime();
    const t2 = new Date(2026, 11, 21, 14, 20, 0, 0).getTime();
    const t3 = new Date(2026, 11, 21, 14, 35, 0, 0).getTime();
    // 另一波落在 20:15，与默认 20:30 每日兜底提醒相距不足 60 分钟，应把每日兜底顺延至次日
    const t4 = new Date(2026, 11, 21, 20, 15, 0, 0).getTime();

    const words = [
      makeWord('w1', 'resilient', t1, { lastReviewedAt: now - 2 * HOUR_MS }),
      makeWord('w2', 'coherent', t2, { lastReviewedAt: now - 2 * HOUR_MS }),
      makeWord('w3', 'pragmatic', t3, { lastReviewedAt: now - 2 * HOUR_MS }),
      makeWord('w4', 'ubiquitous', t4, { lastReviewedAt: now - 1 * HOUR_MS }),
    ];

    const plan = planReviewReminders(
      words,
      {
        ...DEFAULT_SETTINGS,
        activeBookId: 'starter-core',
        reminderEnabled: true,
        reminderDailyTime: '20:30',
        reminderQuietStart: '22:30',
        reminderQuietEnd: '08:00',
      },
      now
    );

    const windowAlerts = plan.filter((p) => p.kind === 'window');
    const dailyAlert = plan.find((p) => p.id === DAILY_REMINDER_ID);

    expect(windowAlerts).toHaveLength(2);
    expect(windowAlerts[0].wordCount).toBe(3);
    expect(windowAlerts[0].at).toBe(t3);
    expect(windowAlerts[0].body).toContain('3 个单词');

    expect(windowAlerts[1].wordCount).toBe(1);
    expect(windowAlerts[1].at).toBe(t4);

    expect(dailyAlert).toBeDefined();
    expect(new Date(dailyAlert!.at).getDate()).toBe(22);
    expect(new Date(dailyAlert!.at).getHours()).toBe(20);
    expect(new Date(dailyAlert!.at).getMinutes()).toBe(30);
  });

  it('defers overnight cross-day 04:00 AM reviews into one 08:00 AM morning batch', () => {
    const now = new Date(2026, 11, 21, 18, 0, 0, 0).getTime();
    const nextDayFourAm = new Date(2026, 11, 22, 4, 0, 0, 0).getTime();

    const words = [
      makeWord('w1', 'ephemeral', nextDayFourAm),
      makeWord('w2', 'lucid', nextDayFourAm),
    ];

    const plan = planReviewReminders(
      words,
      {
        ...DEFAULT_SETTINGS,
        activeBookId: 'starter-core',
        reminderEnabled: true,
        reminderDailyTime: '20:30',
        reminderQuietStart: '22:30',
        reminderQuietEnd: '08:00',
      },
      now
    );

    const windowAlerts = plan.filter((p) => p.kind === 'window');
    expect(windowAlerts).toHaveLength(1);
    const fire = new Date(windowAlerts[0].at);
    expect(fire.getDate()).toBe(22);
    expect(fire.getHours()).toBe(8);
    expect(fire.getMinutes()).toBe(0);
    expect(windowAlerts[0].wordCount).toBe(2);
  });
});
