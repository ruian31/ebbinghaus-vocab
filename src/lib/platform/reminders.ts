import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { UserSettings, WordItem } from '../../types/vocab';
import { isWordDueForStudy } from '../learning/ebbinghaus';
import { isWordInBook } from '../dicts/dictLoader';
import { getNativePlatform, isNativeApp } from './native';

export const REMINDER_CHANNEL_ID = 'ebbinghaus-review';
/** 保留旧版窗口提醒 ID 以便取消历史残留排期 */
const LEGACY_WINDOW_REMINDER_IDS = [4101, 4102, 4103] as const;
export const DAILY_REMINDER_IDS = [4201, 4202, 4203, 4204, 4205, 4206, 4207] as const;
export const DAILY_REMINDER_ID = DAILY_REMINDER_IDS[0];
export const TEST_REMINDER_ID = 4999;
export const MANAGED_REMINDER_IDS: number[] = [
  ...LEGACY_WINDOW_REMINDER_IDS,
  ...DAILY_REMINDER_IDS,
];

const MIN_LEAD_MS = 60 * 1000;

export interface PlannedReminder {
  id: number;
  kind: 'daily';
  at: number;
  title: string;
  body: string;
  wordCount: number;
}

export type ReminderPermissionState = 'granted' | 'denied' | 'prompt' | 'unsupported';

let channelCreated = false;

export function parseTimeHHMM(
  raw: string | undefined,
  fallbackHour: number,
  fallbackMinute: number
): { hour: number; minute: number } {
  if (!raw || typeof raw !== 'string') {
    return { hour: fallbackHour, minute: fallbackMinute };
  }
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) {
    return { hour: fallbackHour, minute: fallbackMinute };
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return { hour: fallbackHour, minute: fallbackMinute };
  }
  return { hour, minute };
}

function computeNextDailyTimestamp(dailyTime: string, now: number): number {
  const { hour, minute } = parseTimeHHMM(dailyTime, 20, 30);
  const candidate = new Date(now);
  candidate.setHours(hour, minute, 0, 0);
  if (candidate.getTime() <= now + MIN_LEAD_MS) {
    candidate.setDate(candidate.getDate() + 1);
    candidate.setHours(hour, minute, 0, 0);
  }
  return candidate.getTime();
}

/**
 * 每日定时复习提醒规划器（纯函数）：
 * 按用户设定的单一提醒时间，预约未来 7 天的每日定时通知，并统计对应时刻的待复习词数。
 */
export function planReviewReminders(
  words: WordItem[],
  settings: Pick<
    UserSettings,
    'activeBookId' | 'activeBookUnits' | 'reminderEnabled' | 'reminderDailyTime'
  >,
  now: number = Date.now()
): PlannedReminder[] {
  if (!settings.reminderEnabled) {
    return [];
  }

  const dailyTime = settings.reminderDailyTime || '20:30';
  const { hour, minute } = parseTimeHHMM(dailyTime, 20, 30);
  const firstFireAt = computeNextDailyTimestamp(dailyTime, now);

  const activeWords = words.filter(
    (w) =>
      !w.deleted &&
      w.status !== 'new' &&
      isWordInBook(w, settings.activeBookId, settings.activeBookUnits)
  );

  return DAILY_REMINDER_IDS.map((id, dayOffset) => {
    const fireDate = new Date(firstFireAt);
    fireDate.setDate(fireDate.getDate() + dayOffset);
    fireDate.setHours(hour, minute, 0, 0);
    const fireAt = fireDate.getTime();

    let dueCount = 0;
    for (const w of activeWords) {
      if (w.inSessionRetry || isWordDueForStudy(w, fireAt)) {
        dueCount++;
      }
    }

    return {
      id,
      kind: 'daily',
      at: fireAt,
      title: '艾宾浩斯复习提醒',
      body:
        dueCount > 0
          ? `有 ${dueCount} 个单词待复习，趁热花 3 分钟巩固一下吧`
          : '到点背单词啦，来背一组新词保持记忆节奏吧',
      wordCount: dueCount,
    };
  });
}

async function ensureReminderChannel(): Promise<void> {
  if (!isNativeApp() || getNativePlatform() !== 'android' || channelCreated) {
    return;
  }
  try {
    await LocalNotifications.createChannel({
      id: REMINDER_CHANNEL_ID,
      name: '艾宾浩斯复习提醒',
      description: '在每日设定时间提醒你复习待巩固单词',
      importance: 4,
      visibility: 1,
      vibration: true,
    });
    channelCreated = true;
  } catch {
    // ignore channel creation failure on older Android versions
  }
}

export async function getReminderPermissionStatus(): Promise<ReminderPermissionState> {
  if (!isNativeApp()) {
    return 'unsupported';
  }
  try {
    const res = await LocalNotifications.checkPermissions();
    if (res.display === 'granted') return 'granted';
    if (res.display === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'unsupported';
  }
}

export async function requestReminderPermission(): Promise<ReminderPermissionState> {
  if (!isNativeApp()) {
    return 'unsupported';
  }
  try {
    const res = await LocalNotifications.requestPermissions();
    if (res.display === 'granted') return 'granted';
    if (res.display === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'unsupported';
  }
}

export async function cancelManagedReminders(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await LocalNotifications.cancel({
      notifications: MANAGED_REMINDER_IDS.map((id) => ({ id })),
    });
  } catch {
    // ignore
  }
}

/**
 * 将最新规划的艾宾浩斯提醒队列同步写入系统本地通知调度器（Android / iOS 通用）
 */
export async function syncScheduledReminders(
  words: WordItem[],
  settings: UserSettings,
  now: number = Date.now()
): Promise<PlannedReminder[]> {
  const planned = planReviewReminders(words, settings, now);
  if (!isNativeApp()) {
    return planned;
  }

  await cancelManagedReminders();
  if (planned.length === 0) {
    return [];
  }

  const perm = await getReminderPermissionStatus();
  if (perm !== 'granted') {
    return [];
  }

  await ensureReminderChannel();

  const isAndroid = Capacitor.getPlatform() === 'android';
  let exactGranted = false;
  if (isAndroid) {
    try {
      const exact = await LocalNotifications.checkExactNotificationSetting();
      exactGranted = exact.exact_alarm === 'granted';
    } catch {
      exactGranted = false;
    }
  }

  await LocalNotifications.schedule({
    notifications: planned.map((item) => ({
      id: item.id,
      title: item.title,
      body: item.body,
      channelId: isAndroid ? REMINDER_CHANNEL_ID : undefined,
      isExactNotification: isAndroid ? exactGranted : undefined,
      schedule: {
        at: new Date(item.at),
        allowWhileIdle: true,
      },
      extra: {
        route: 'study',
        kind: item.kind,
      },
    })),
  });

  return planned;
}

/**
 * 发送一条 5 秒后触发的测试通知，方便用户在设置页立即验证系统通知权限与横幅展示
 */
export async function sendTestReminder(): Promise<{ ok: boolean; message: string }> {
  if (!isNativeApp()) {
    return {
      ok: false,
      message: '本地推送提醒需在 Android / iOS App 内使用',
    };
  }

  let perm = await getReminderPermissionStatus();
  if (perm !== 'granted') {
    perm = await requestReminderPermission();
  }
  if (perm !== 'granted') {
    return {
      ok: false,
      message: '未授予通知权限，请在系统设置中允许「艾宾浩斯背单词」发送通知',
    };
  }

  await ensureReminderChannel();
  const isAndroid = Capacitor.getPlatform() === 'android';
  let exactGranted = false;
  if (isAndroid) {
    try {
      const exact = await LocalNotifications.checkExactNotificationSetting();
      exactGranted = exact.exact_alarm === 'granted';
    } catch {
      exactGranted = false;
    }
  }

  await LocalNotifications.cancel({ notifications: [{ id: TEST_REMINDER_ID }] }).catch(() => {});

  const notificationPayload = {
    id: TEST_REMINDER_ID,
    title: '艾宾浩斯复习提醒 · 测试',
    body: '通知通道工作正常！点击可直接回到学习页背单词',
    channelId: isAndroid ? REMINDER_CHANNEL_ID : undefined,
    foreground: true,
    isExactNotification: isAndroid ? exactGranted : undefined,
    extra: {
      route: 'study',
      kind: 'test',
    },
  };

  if (!isAndroid || exactGranted) {
    await LocalNotifications.schedule({
      notifications: [
        {
          ...notificationPayload,
          schedule: {
            at: new Date(Date.now() + 3000),
            allowWhileIdle: true,
          },
        },
      ],
    });
  } else {
    // Android 12+ 未单独授精确闹钟权限时，3 秒后直接即时下发测试横幅，避免跳转系统设置页打断体验
    window.setTimeout(() => {
      void LocalNotifications.schedule({
        notifications: [notificationPayload],
      }).catch(() => {});
    }, 3000);
  }

  return {
    ok: true,
    message: '已预约测试通知，3 秒后弹出横幅提醒',
  };
}

/**
 * 监听用户点击本地复习通知，触发回调直达学习页
 */
export function subscribeReminderTap(onTap: () => void): () => void {
  if (!isNativeApp()) {
    return () => {};
  }

  let disposed = false;
  let handle: PluginListenerHandle | null = null;

  void LocalNotifications.addListener('localNotificationActionPerformed', () => {
    onTap();
  })
    .then((listener) => {
      if (disposed) {
        void listener.remove();
      } else {
        handle = listener;
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (handle) {
      void handle.remove();
      handle = null;
    }
  };
}
