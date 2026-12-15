import type {
  IntervalPresetId,
  ReviewRating,
  UserSettings,
  WordItem,
} from '../types/vocab';
import { DEFAULT_SHORTCUTS } from './shortcuts';

export const HOUR_MS = 3600 * 1000;
export const DAY_MS = 24 * HOUR_MS;

/**
 * 三套可切换的艾宾浩斯跨天基准间隔（单位：小时）
 * 短期巩固（原 5m / 30m）由会话内微循环处理，避免“背完 5 分钟退出”导致节点失效。
 */
export const INTERVAL_PRESETS: Record<
  Exclude<IntervalPresetId, 'custom'>,
  { label: string; desc: string; hours: number[] }
> = {
  standard: {
    label: '标准艾宾浩斯',
    desc: '12小时 · 1天 · 2天 · 4天 · 7天 · 15天 · 30天',
    hours: [12, 24, 48, 96, 168, 360, 720],
  },
  relaxed: {
    label: '轻松防焦虑',
    desc: '1天 · 2天 · 5天 · 10天 · 21天 · 45天',
    hours: [24, 48, 120, 240, 504, 1080],
  },
  intensive: {
    label: '考前冲刺',
    desc: '6小时 · 12小时 · 1天 · 2天 · 3天 · 5天 · 10天 · 20天',
    hours: [6, 12, 24, 48, 72, 120, 240, 480],
  },
};

const envMeta =
  typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : undefined;
const ENV_SUPABASE_URL = (envMeta?.VITE_SUPABASE_URL ?? '').trim();
const ENV_SUPABASE_KEY = (
  envMeta?.VITE_SUPABASE_PUBLISHABLE_KEY ??
  envMeta?.VITE_SUPABASE_ANON_KEY ??
  ''
).trim();
const ENV_SUPABASE_TABLE = (envMeta?.VITE_SUPABASE_TABLE ?? '').trim() || 'ebbinghaus_sync';
const ENV_SUPABASE_PROFILE_ID = (envMeta?.VITE_SUPABASE_PROFILE_ID ?? '').trim();
export const HAS_ENV_SUPABASE = Boolean(ENV_SUPABASE_URL && ENV_SUPABASE_KEY);

export const DEFAULT_SETTINGS: UserSettings = {
  dailyNewLimit: 20,
  dailyReviewLimit: 80,
  accent: 'en-US',
  autoSpeak: false,
  theme: 'light',
  intervalPreset: 'standard',
  intervalsHours: [...INTERVAL_PRESETS.standard.hours],
  activeBookId: 'starter-core',
  installedBookIds: ['starter-core'],
  shortcuts: { ...DEFAULT_SHORTCUTS },
  syncProvider: HAS_ENV_SUPABASE ? 'supabase' : 'none',
  supabaseAuthMode: 'account',
  developerMode: false,
  supabaseUrl: ENV_SUPABASE_URL,
  supabaseAnonKey: ENV_SUPABASE_KEY,
  supabaseTable: ENV_SUPABASE_TABLE,
  supabaseProfileId: ENV_SUPABASE_PROFILE_ID,
  gistToken: '',
  gistId: '',
  lastSyncedAt: null,
};

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function formatIntervalHours(hours: number): string {
  if (hours < 1) {
    return `${Math.max(1, Math.round(hours * 60))}分钟`;
  }
  if (hours < 24) {
    return `${Math.round(hours)}小时`;
  }
  const days = Math.round((hours / 24) * 10) / 10;
  return `${Number.isInteger(days) ? days : days.toFixed(1)}天`;
}

export function getDateKey(timestamp: number = Date.now()): string {
  const d = new Date(timestamp);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * 估算当前记忆保持率 R = e^(-t / S)
 * 返回 0 ~ 100 的整数百分比
 */
export function estimateRetention(word: WordItem, now: number = Date.now()): number {
  if (word.status === 'new' || !word.lastReviewedAt) {
    return 0;
  }
  if (word.inSessionRetry) {
    return 35;
  }
  const elapsedHours = Math.max(0, (now - word.lastReviewedAt) / HOUR_MS);
  const stability = Math.max(4, word.stabilityHours || 12);
  // 校准：在经过 1 个计划间隔时保持率约落在 65%~85% 区间，更符合直观感知
  const decayConstant = stability * 2.4;
  const retention = Math.exp(-elapsedHours / decayConstant);
  return Math.round(clamp(retention, 0.05, 0.99) * 100);
}

export interface ScheduleResult {
  updatedWord: WordItem;
  /** 若需在当前会话内巩固，返回建议插回队列的偏移量（如 +3 或 +5 词后） */
  requeueOffset: number | null;
  nextIntervalLabel: string;
}

/**
 * 核心调度：结合会话内微循环 + 自定义艾宾浩斯节点 + 动态难度系数 ease
 */
export function scheduleNextReview(
  word: WordItem,
  rating: ReviewRating,
  intervalsHours: number[],
  now: number = Date.now()
): ScheduleResult {
  const intervals = intervalsHours.length > 0 ? intervalsHours : INTERVAL_PRESETS.standard.hours;
  const maxStage = intervals.length;
  const currentEase = clamp(word.ease || 1.0, 0.7, 1.5);

  if (rating === 1) {
    // 忘记：重置回第 1 阶段，立即在本次会话 +3 词后重现；若退出，下次打开优先出现
    const nextEase = clamp(Number((currentEase - 0.15).toFixed(2)), 0.7, 1.5);
    const updatedWord: WordItem = {
      ...word,
      stage: 1,
      ease: nextEase,
      stabilityHours: Math.max(4, intervals[0] * 0.5),
      nextReviewAt: now,
      lastReviewedAt: now,
      reviewCount: word.reviewCount + 1,
      lapseCount: word.lapseCount + 1,
      inSessionRetry: true,
      status: 'learning',
      updatedAt: now,
    };
    return {
      updatedWord,
      requeueOffset: 3,
      nextIntervalLabel: '本轮稍后巩固',
    };
  }

  if (rating === 2) {
    // 模糊：阶段最多保持当前或回退 1 阶，本次会话 +5 词后再次确认
    const nextStage = Math.max(1, word.stage > 1 ? word.stage - 1 : 1);
    const nextEase = clamp(Number((currentEase - 0.08).toFixed(2)), 0.7, 1.5);
    const updatedWord: WordItem = {
      ...word,
      stage: nextStage,
      ease: nextEase,
      stabilityHours: Math.max(6, intervals[nextStage - 1] * 0.75),
      nextReviewAt: now,
      lastReviewedAt: now,
      reviewCount: word.reviewCount + 1,
      inSessionRetry: true,
      status: 'learning',
      updatedAt: now,
    };
    return {
      updatedWord,
      requeueOffset: 5,
      nextIntervalLabel: '本轮末尾确认',
    };
  }

  // 3 (记得) 或 4 (简单)：完成本轮巩固，进入跨天艾宾浩斯间隔
  const stepJump = rating === 4 ? 2 : 1;
  // 若该词刚刚在会话内重试过，先稳妥进入当前或下一阶段，避免跨度过大
  const baseStage = word.inSessionRetry ? Math.max(1, word.stage) : word.stage + stepJump;
  const nextStage = Math.min(maxStage + 1, Math.max(1, baseStage));
  const nextEase = clamp(
    Number((currentEase + (rating === 4 ? 0.1 : 0.03)).toFixed(2)),
    0.7,
    1.5
  );

  const isMastered = nextStage > maxStage;
  const intervalIndex = Math.min(nextStage - 1, maxStage - 1);
  const rawHours = isMastered
    ? intervals[maxStage - 1] * 1.5
    : intervals[intervalIndex];
  const scheduledHours = Math.max(1, Math.round(rawHours * nextEase));

  const updatedWord: WordItem = {
    ...word,
    stage: isMastered ? maxStage : nextStage,
    ease: nextEase,
    stabilityHours: scheduledHours,
    nextReviewAt: now + scheduledHours * HOUR_MS,
    lastReviewedAt: now,
    reviewCount: word.reviewCount + 1,
    inSessionRetry: false,
    status: isMastered ? 'mastered' : 'learning',
    updatedAt: now,
  };

  return {
    updatedWord,
    requeueOffset: null,
    nextIntervalLabel: `${formatIntervalHours(scheduledHours)}后复习`,
  };
}

/**
 * 预览当前单词点击各评分后的下次间隔提示
 */
export function previewNextInterval(
  word: WordItem,
  intervalsHours: number[]
): string {
  const intervals = intervalsHours.length > 0 ? intervalsHours : INTERVAL_PRESETS.standard.hours;
  if (word.inSessionRetry) {
    return '本轮巩固中';
  }
  if (word.status === 'new' || word.stage === 0) {
    return `新词 · ${formatIntervalHours(intervals[0])}后首轮复习`;
  }
  const idx = Math.min(word.stage, intervals.length - 1);
  const hours = Math.round(intervals[idx] * clamp(word.ease || 1, 0.7, 1.5));
  return `${formatIntervalHours(hours)}后复习`;
}

export interface TodayQueueResult {
  queue: WordItem[];
  dueTotal: number;
  overdueCount: number;
  newCount: number;
}

function belongsToActiveBook(word: WordItem, activeBookId: string): boolean {
  if (!activeBookId || activeBookId === 'all') return true;
  const ids =
    word.bookIds && word.bookIds.length > 0
      ? word.bookIds
      : [word.id.startsWith('seed-') ? 'starter-core' : 'custom'];
  return ids.includes(activeBookId);
}

/**
 * 构建今日待学队列：
 * 1) 按当前选中的词书 activeBookId 过滤（'all' 表示全部已选词书）
 * 2) 上次中途退出残留的 inSessionRetry 词优先排最前
 * 3) 已到期的复习词（按记忆保持率从低到高排序，最快要忘的先复习）
 * 4) 当日新词（受 dailyNewLimit 限制）
 */
export function buildTodayQueue(
  allWords: WordItem[],
  settings: UserSettings,
  todayNewCompletedCount: number,
  todayReviewCompletedCount: number,
  now: number = Date.now()
): TodayQueueResult {
  const active = allWords.filter(
    (w) => !w.deleted && belongsToActiveBook(w, settings.activeBookId)
  );

  const retryWords = active
    .filter((w) => w.inSessionRetry)
    .sort((a, b) => a.updatedAt - b.updatedAt);

  const dueWords = active
    .filter(
      (w) =>
        !w.inSessionRetry &&
        w.status !== 'new' &&
        w.nextReviewAt > 0 &&
        w.nextReviewAt <= now
    )
    .sort((a, b) => estimateRetention(a, now) - estimateRetention(b, now));

  const overdueThreshold = now - 24 * HOUR_MS;
  const overdueCount = dueWords.filter((w) => w.nextReviewAt < overdueThreshold).length;

  const remainingReviewSlots = Math.max(
    0,
    settings.dailyReviewLimit - todayReviewCompletedCount
  );
  const cappedDue = dueWords.slice(0, remainingReviewSlots);

  const remainingNewSlots = Math.max(0, settings.dailyNewLimit - todayNewCompletedCount);
  const newWords = active
    .filter((w) => w.status === 'new' && !w.inSessionRetry)
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(0, remainingNewSlots);

  return {
    queue: [...retryWords, ...cappedDue, ...newWords],
    dueTotal: retryWords.length + dueWords.length,
    overdueCount,
    newCount: newWords.length,
  };
}

/**
 * 防“复习雪崩”：将超出每日上限的积压到期词，按每天 dailyLimit 平滑顺延至未来几天
 */
export function postponeOverdueWords(
  allWords: WordItem[],
  dailyLimit: number,
  now: number = Date.now()
): WordItem[] {
  const safeLimit = Math.max(10, dailyLimit);
  const due = allWords
    .filter((w) => !w.deleted && w.status !== 'new' && w.nextReviewAt <= now && !w.inSessionRetry)
    .sort((a, b) => a.nextReviewAt - b.nextReviewAt);

  if (due.length <= safeLimit) {
    return [];
  }

  const overflow = due.slice(safeLimit);
  return overflow.map((word, index) => {
    const dayOffset = Math.floor(index / safeLimit) + 1;
    return {
      ...word,
      nextReviewAt: now + dayOffset * DAY_MS,
      updatedAt: now,
    };
  });
}

/**
 * 将需要会话内巩固的单词平滑插回队列指定偏移量（不超过队尾）
 */
export function insertBackIntoQueue(
  queue: WordItem[],
  word: WordItem,
  offset: number
): WordItem[] {
  const withoutCurrent = queue.filter((w) => w.id !== word.id);
  const targetIndex = Math.min(offset, withoutCurrent.length);
  const next = [...withoutCurrent];
  next.splice(targetIndex, 0, word);
  return next;
}
