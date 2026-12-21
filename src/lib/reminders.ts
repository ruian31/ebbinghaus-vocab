import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { UserSettings, WordItem } from '../types/vocab';
import { HOUR_MS, isWordDueForStudy } from './ebbinghaus';
import { isWordInBook } from './dictLoader';
import { getNativePlatform, isNativeApp } from './native';

export const REMINDER_CHANNEL_ID = 'ebbinghaus-review';
export const WINDOW_REMINDER_IDS = [4101, 4102, 4103] as const;
export const DAILY_REMINDER_ID = 4201;
export const TEST_REMINDER_ID = 4999;
export const MANAGED_REMINDER_IDS: number[] = [...WINDOW_REMINDER_IDS, DAILY_REMINDER_ID];

const MIN_LEAD_MS = 5 * 60 * 1000;
const CLUSTER_WINDOW_MS = 45 * 60 * 1000;
const MIN_GAP_BETWEEN_ALERTS_MS = 60 * 60 * 1000;
const HORIZON_MS = 48 * HOUR_MS;

export interface PlannedReminder {
  id: number;
  kind: 'window' | 'daily';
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

function toMinutesOfDay(hour: number, minute: number): number {
  return hour * 60 + minute;
}

/**
 * 判断某时间戳是否落入免打扰区间（支持跨夜区间如 22:30~08:00 与同日区间如 12:30~14:00）
 */
export function isWithinQuietHours(
  timestamp: number,
  quietStart: string,
  quietEnd: string
): boolean {
  const start = parseTimeHHMM(quietStart, 22, 30);
  const end = parseTimeHHMM(quietEnd, 8, 0);
  const startMin = toMinutesOfDay(start.hour, start.minute);
  const endMin = toMinutesOfDay(end.hour, end.minute);
  if (startMin === endMin) return false;

  const d = new Date(timestamp);
  const curMin = toMinutesOfDay(d.getHours(), d.getMinutes());

  if (startMin > endMin) {
    // 跨夜免打扰：例如 22:30 ~ 次日 08:00
    return curMin >= startMin || curMin < endMin;
  }
  // 同日免打扰：例如 12:30 ~ 14:00
  return curMin >= startMin && curMin < endMin;
}

/**
 * 若时间戳落入免打扰时段，自动顺延至免打扰结束时刻（例如凌晨 04:00 的跨天词统一顺延至 08:00 晨间提醒）
 */
export function deferOutOfQuietHours(
  timestamp: number,
  quietStart: string,
  quietEnd: string
): number {
  if (!isWithinQuietHours(timestamp, quietStart, quietEnd)) {
    return timestamp;
  }

  const end = parseTimeHHMM(quietEnd, 8, 0);
  const target = new Date(timestamp);
  const curMin = toMinutesOfDay(target.getHours(), target.getMinutes());
  const endMin = toMinutesOfDay(end.hour, end.minute);

  if (curMin >= endMin) {
    target.setDate(target.getDate() + 1);
  }
  target.setHours(end.hour, end.minute, 0, 0);
  return target.getTime();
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
 * 艾宾浩斯遗忘节点本地推送调度规划器（纯函数）：
 * 1) 扫描未来 48 小时内到期的词条，按 45 分钟窗口智能聚合（避免短时间频繁轰炸）
 * 2) 落入夜间免打扰（含凌晨 04:00 跨天对齐点）自动顺延至免打扰结束时刻
 * 3) 最多生成 3 条精准「黄金复习窗口」提醒 + 1 条每日兜底打卡提醒（自动避开 60 分钟内重复）
 */
export function planReviewReminders(
  words: WordItem[],
  settings: Pick<
    UserSettings,
    | 'activeBookId'
    | 'reminderEnabled'
    | 'reminderDailyTime'
    | 'reminderQuietStart'
    | 'reminderQuietEnd'
  >,
  now: number = Date.now()
): PlannedReminder[] {
  if (!settings.reminderEnabled) {
    return [];
  }

  const quietStart = settings.reminderQuietStart || '22:30';
  const quietEnd = settings.reminderQuietEnd || '08:00';
  const dailyTime = settings.reminderDailyTime || '20:30';

  const activeWords = words.filter(
    (w) => !w.deleted && isWordInBook(w, settings.activeBookId)
  );

  let alreadyDueCount = 0;
  const upcomingItems: Array<{ at: number; word: string }> = [];

  for (const w of activeWords) {
    if (w.status === 'new') continue;
    if (w.inSessionRetry || isWordDueForStudy(w, now)) {
      alreadyDueCount++;
      continue;
    }
    if (w.nextReviewAt > now && w.nextReviewAt <= now + HORIZON_MS) {
      const deferred = deferOutOfQuietHours(w.nextReviewAt, quietStart, quietEnd);
      const effectiveAt = Math.max(now + MIN_LEAD_MS, deferred);
      if (effectiveAt <= now + HORIZON_MS + 12 * HOUR_MS) {
        upcomingItems.push({ at: effectiveAt, word: w.word });
      }
    }
  }

  upcomingItems.sort((a, b) => a.at - b.at);

  // 按 45 分钟时间窗聚合
  const clusters: Array<{ startAt: number; endAt: number; words: string[] }> = [];
  for (const item of upcomingItems) {
    const last = clusters[clusters.length - 1];
    if (last && item.at - last.startAt <= CLUSTER_WINDOW_MS) {
      last.endAt = Math.max(last.endAt, item.at);
      last.words.push(item.word);
    } else {
      clusters.push({
        startAt: item.at,
        endAt: item.at,
        words: [item.word],
      });
    }
  }

  const planned: PlannedReminder[] = [];
  let lastWindowAt = 0;

  for (const cluster of clusters) {
    if (planned.length >= WINDOW_REMINDER_IDS.length) break;
    const fireAt = deferOutOfQuietHours(cluster.endAt, quietStart, quietEnd);
    if (fireAt < now + MIN_LEAD_MS) continue;
    if (lastWindowAt > 0 && fireAt - lastWindowAt < MIN_GAP_BETWEEN_ALERTS_MS) {
      // 距离上一条不足 60 分钟时并入上一条文案计数，避免连环打扰
      const prev = planned[planned.length - 1];
      if (prev) {
        prev.wordCount += cluster.words.length;
        prev.body = formatWindowBody(prev.wordCount, cluster.words.slice(0, 2));
      }
      continue;
    }

    const id = WINDOW_REMINDER_IDS[planned.length];
    const sample = cluster.words.slice(0, 2);
    planned.push({
      id,
      kind: 'window',
      at: fireAt,
      title: '艾宾浩斯复习提醒',
      body: formatWindowBody(cluster.words.length, sample),
      wordCount: cluster.words.length,
    });
    lastWindowAt = fireAt;
  }

  // 每日固定兜底提醒（若与某条黄金复习窗口相距 < 60 分钟，则顺延至次日，避免双发）
  let dailyAt = computeNextDailyTimestamp(dailyTime, now);
  const collidesWithWindow = planned.some(
    (item) => Math.abs(item.at - dailyAt) < MIN_GAP_BETWEEN_ALERTS_MS
  );
  if (collidesWithWindow) {
    const nextDay = new Date(dailyAt);
    nextDay.setDate(nextDay.getDate() + 1);
    dailyAt = nextDay.getTime();
  }

  planned.push({
    id: DAILY_REMINDER_ID,
    kind: 'daily',
    at: dailyAt,
    title: '今日背词打卡提醒',
    body:
      alreadyDueCount > 0
        ? `当前还有 ${alreadyDueCount} 个待复习单词，趁热花 3 分钟巩固一下吧`
        : '来背一组新单词，保持你的艾宾浩斯记忆曲线节奏吧',
    wordCount: alreadyDueCount,
  });

  return planned.sort((a, b) => a.at - b.at);
}

function formatWindowBody(count: number, sampleWords: string[]): string {
  if (sampleWords.length > 0) {
    const sampleText = sampleWords.join('、');
    return count > sampleWords.length
      ? `有 ${count} 个单词进入最佳复习窗口（含 ${sampleText} 等），趁热巩固更牢`
      : `「${sampleText}」已进入最佳复习窗口，花 1 分钟巩固一下吧`;
  }
  return `有 ${count} 个单词刚进入黄金复习窗口，花 3 分钟巩固一下吧`;
}

async function ensureReminderChannel(): Promise<void> {
  if (!isNativeApp() || getNativePlatform() !== 'android' || channelCreated) {
    return;
  }
  try {
    await LocalNotifications.createChannel({
      id: REMINDER_CHANNEL_ID,
      name: '艾宾浩斯复习提醒',
      description: '在单词进入遗忘临界点与每日打卡时发送本地复习提醒',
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
