import { describe, expect, it } from 'vitest';
import type { WordItem } from '../../types/vocab';
import { DEFAULT_SETTINGS, HOUR_MS } from '../learning/ebbinghaus';
import {
  DAILY_REMINDER_IDS,
  buildReminderPlanFingerprint,
  parseTimeHHMM,
  planReviewReminders,
} from '../platform/reminders';
import {
  type AndroidReminderKeepAliveStatus,
  getVendorKeepAliveGuide,
  isKeepAliveRecommendedReady,
  normalizeAndroidVendor,
} from '../platform/reminderSettings';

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

  it('schedules for today even when the chosen minute is less than 60 seconds away', () => {
    const now = new Date(2026, 11, 30, 16, 34, 45, 0).getTime();

    const plan = planReviewReminders(
      [],
      {
        ...DEFAULT_SETTINGS,
        activeBookId: 'starter-core',
        reminderEnabled: true,
        reminderDailyTime: '16:35',
      },
      now
    );

    const first = new Date(plan[0].at);
    expect(first.getFullYear()).toBe(2026);
    expect(first.getMonth()).toBe(11);
    expect(first.getDate()).toBe(30);
    expect(first.getHours()).toBe(16);
    expect(first.getMinutes()).toBe(35);
    expect(first.getSeconds()).toBe(0);
  });

  it('includes exact alarm mode in schedule fingerprint so permission upgrade triggers reschedule', () => {
    const now = new Date(2026, 11, 21, 10, 0, 0, 0).getTime();
    const plan = planReviewReminders(
      [],
      {
        ...DEFAULT_SETTINGS,
        reminderEnabled: true,
        reminderDailyTime: '20:30',
      },
      now
    );
    const inexactFp = buildReminderPlanFingerprint(plan, false);
    const exactFp = buildReminderPlanFingerprint(plan, true);
    expect(inexactFp).not.toBe(exactFp);
    expect(exactFp.startsWith('exact#')).toBe(true);
    expect(inexactFp.startsWith('inexact#')).toBe(true);
  });
});

describe('android keep-alive reminder guidance helpers', () => {
  const baseStatus: AndroidReminderKeepAliveStatus = {
    available: true,
    manufacturer: 'xiaomi',
    apiLevel: 34,
    notificationsGranted: true,
    batteryOptimizationIgnored: false,
    exactAlarmGranted: false,
    exactAlarmSupported: true,
    autoStartState: 'denied',
    channelHighImportance: true,
    channelLockscreenVisible: true,
    hasAutoStartPage: true,
    hasVendorBatteryPage: true,
  };

  it('normalizes vendor strings across common Android OEM brands', () => {
    expect(normalizeAndroidVendor('Xiaomi')).toBe('xiaomi');
    expect(normalizeAndroidVendor('Redmi')).toBe('xiaomi');
    expect(normalizeAndroidVendor('HUAWEI')).toBe('huawei');
    expect(normalizeAndroidVendor('HONOR')).toBe('honor');
    expect(normalizeAndroidVendor('OnePlus')).toBe('oppo');
    expect(normalizeAndroidVendor('realme')).toBe('oppo');
    expect(normalizeAndroidVendor('iQOO')).toBe('vivo');
    expect(normalizeAndroidVendor('Meizu')).toBe('meizu');
    expect(normalizeAndroidVendor('samsung')).toBe('samsung');
    expect(normalizeAndroidVendor('Google')).toBe('generic');
    expect(normalizeAndroidVendor(undefined)).toBe('generic');
  });

  it('provides vendor-specific battery and auto-start guidance copy', () => {
    expect(getVendorKeepAliveGuide('xiaomi').batteryTitle).toContain('无限制');
    expect(getVendorKeepAliveGuide('huawei').autoStartTitle).toContain('手动管理');
    expect(getVendorKeepAliveGuide('oppo').batteryHint).toContain('允许完全后台行为');
    expect(getVendorKeepAliveGuide('vivo').autoStartTitle).toContain('自启动');
    expect(getVendorKeepAliveGuide('generic').vendorLabel).toBe('Android');
  });

  it('evaluates recommended readiness accurately across auto-detected and manual-confirmed vendors', () => {
    expect(isKeepAliveRecommendedReady(baseStatus)).toBe(false);

    // 小米支持真实检测自启动：未开启时即便手动传 true 也仍为 false
    const xiaomiNoAutoStart: AndroidReminderKeepAliveStatus = {
      ...baseStatus,
      batteryOptimizationIgnored: true,
      autoStartState: 'denied',
    };
    expect(isKeepAliveRecommendedReady(xiaomiNoAutoStart, true)).toBe(false);

    const readyXiaomi: AndroidReminderKeepAliveStatus = {
      ...xiaomiNoAutoStart,
      autoStartState: 'granted',
    };
    expect(isKeepAliveRecommendedReady(readyXiaomi)).toBe(true);

    // 一加/OPPO 等无法自动读取自启动：未确认时 false，用户确认后 true
    const colorOsStatus: AndroidReminderKeepAliveStatus = {
      ...readyXiaomi,
      manufacturer: 'oppo',
      autoStartState: 'unknown',
    };
    expect(isKeepAliveRecommendedReady(colorOsStatus, false)).toBe(false);
    expect(isKeepAliveRecommendedReady(colorOsStatus, true)).toBe(true);
    expect(isKeepAliveRecommendedReady(null)).toBe(true);
  });
});
