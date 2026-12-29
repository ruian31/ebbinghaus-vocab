import { describe, expect, it } from 'vitest';
import type { WordItem } from '../../types/vocab';
import { DEFAULT_SETTINGS, HOUR_MS } from '../learning/ebbinghaus';
import {
  DAILY_REMINDER_IDS,
  parseTimeHHMM,
  planReviewReminders,
} from '../platform/reminders';

function makeWord(
  id: string,
  word: string,
  nextReviewAt: number,
  overrides: Partial<WordItem> = {}
): WordItem {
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

describe('daily review reminder scheduling', () => {
  it('parses valid HH:mm strings and falls back safely on invalid input', () => {
    expect(parseTimeHHMM('07:45', 20, 30)).toEqual({ hour: 7, minute: 45 });
    expect(parseTimeHHMM('23:59', 20, 30)).toEqual({ hour: 23, minute: 59 });
    expect(parseTimeHHMM('25:99', 20, 30)).toEqual({ hour: 20, minute: 30 });
    expect(parseTimeHHMM(undefined, 20, 30)).toEqual({ hour: 20, minute: 30 });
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

  it('schedules 7 daily reminders at the exact user-chosen time starting today when still ahead', () => {
    const now = new Date(2026, 11, 21, 10, 0, 0, 0).getTime();
    const todayDue = new Date(2026, 11, 21, 18, 0, 0, 0).getTime();
    const tomorrowDue = new Date(2026, 11, 22, 4, 0, 0, 0).getTime();

    const words = [
      makeWord('w1', 'resilient', todayDue, { lastReviewedAt: now - 2 * HOUR_MS }),
      makeWord('w2', 'ephemeral', tomorrowDue, { lastReviewedAt: now }),
      makeWord('w3', 'other-book', todayDue, { bookIds: ['cet4'] }),
      makeWord('w4', 'new-word', 0, { status: 'new', lastReviewedAt: null }),
    ];

    const plan = planReviewReminders(
      words,
      {
        ...DEFAULT_SETTINGS,
        activeBookId: 'starter-core',
        reminderEnabled: true,
        reminderDailyTime: '20:30',
      },
      now
    );

    expect(plan).toHaveLength(DAILY_REMINDER_IDS.length);

    const day0 = new Date(plan[0].at);
    expect(day0.getDate()).toBe(21);
    expect(day0.getHours()).toBe(20);
    expect(day0.getMinutes()).toBe(30);
    expect(plan[0].wordCount).toBe(1);
    expect(plan[0].body).toContain('1 个单词待复习');

    const day1 = new Date(plan[1].at);
    expect(day1.getDate()).toBe(22);
    expect(day1.getHours()).toBe(20);
    expect(day1.getMinutes()).toBe(30);
    expect(plan[1].wordCount).toBe(2);
    expect(plan[1].body).toContain('2 个单词待复习');
  });

  it('starts from tomorrow when today reminder time has already passed', () => {
    const now = new Date(2026, 11, 21, 21, 0, 0, 0).getTime();

    const plan = planReviewReminders(
      [],
      {
        ...DEFAULT_SETTINGS,
        activeBookId: 'starter-core',
        reminderEnabled: true,
        reminderDailyTime: '20:30',
      },
      now
    );

    expect(plan).toHaveLength(DAILY_REMINDER_IDS.length);
    const first = new Date(plan[0].at);
    expect(first.getDate()).toBe(22);
    expect(first.getHours()).toBe(20);
    expect(first.getMinutes()).toBe(30);
    expect(plan[0].wordCount).toBe(0);
    expect(plan[0].body).toContain('到点背单词啦');
  });
});
