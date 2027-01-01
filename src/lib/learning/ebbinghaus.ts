import type {
  ActiveBookUnitsMap,
  IntervalPresetId,
  ReviewRating,
  UserSettings,
  WordItem,
} from '../../types/vocab';
import { DEFAULT_SHORTCUTS } from '../ui/shortcuts';
import { DEFAULT_AI_CONFIG } from '../ai';
import { buildStudyScopeKey, extractBookUnitIdsFromWord } from '../dicts/bookUnits';

export const HOUR_MS = 3600 * 1000;
export const DAY_MS = 24 * HOUR_MS;
/** 每日凌晨 4:00 作为新「学习日」分界，兼顾熬夜背词与次日早起随时复习 */
export const STUDY_DAY_CUTOFF_HOUR = 4;

/**
 * 获取时间戳所属「学习日」的起始时刻（本地时间当天 04:00，若在 00:00~03:59 则归属前一日 04:00）
 */
export function getStudyDayStart(timestamp: number = Date.now()): number {
  const d = new Date(timestamp);
  if (d.getHours() < STUDY_DAY_CUTOFF_HOUR) {
    d.setDate(d.getDate() - 1);
  }
  d.setHours(STUDY_DAY_CUTOFF_HOUR, 0, 0, 0);
  return d.getTime();
}

/**
 * 基于某个学习日起始时间戳按自然日偏移 N 天，始终对齐到凌晨 04:00（避免夏令时偏移误差）
 */
export function addStudyDays(studyDayStart: number, days: number): number {
  const d = new Date(studyDayStart);
  d.setDate(d.getDate() + days);
  d.setHours(STUDY_DAY_CUTOFF_HOUR, 0, 0, 0);
  return d.getTime();
}

/**
 * 计算距离下一个「学习日」分界（次日凌晨 04:00）的剩余毫秒数
 */
export function getMsUntilNextStudyDay(now: number = Date.now()): number {
  const nextStart = addStudyDays(getStudyDayStart(now), 1);
  return Math.max(1000, nextStart - now);
}

/**
 * 计算下次复习时间（按学习日对齐）：
 * - 若间隔跨过凌晨 4:00 进入未来的新学习日（含昨晚 22:00 背的 12h 词，以及所有 ≥1 天词），
 *   对齐到目标学习日的 04:00，用户第二天任何时间上线都能立刻复习，无需苦等固定钟点。
 * - 若落在同一学习日内（如早 8:00 背的 12h 词 → 今晚 20:00），保留真实小时，避免短时间内重复弹出。
 */
export function computeNextReviewAt(now: number, scheduledHours: number): number {
  const rawNext = now + scheduledHours * HOUR_MS;
  const nowDayStart = getStudyDayStart(now);
  const rawNextDayStart = getStudyDayStart(rawNext);
  if (rawNextDayStart > nowDayStart) {
    return rawNextDayStart;
  }
  return rawNext;
}

/**
 * 判断复习词在当前上线时刻是否已就绪可复习（兼容历史已写入的精确时间戳记录）
 */
export function isWordDueForStudy(word: WordItem, now: number = Date.now()): boolean {
  if (word.deleted || word.status === 'new' || word.inSessionRetry) return false;
  if (word.nextReviewAt <= 0) return false;
  if (word.nextReviewAt <= now) return true;
  if (word.lastReviewedAt !== null) {
    const todayStart = getStudyDayStart(now);
    const lastDayStart = getStudyDayStart(word.lastReviewedAt);
    const targetDayStart = getStudyDayStart(word.nextReviewAt);
    if (lastDayStart < todayStart && targetDayStart <= todayStart) {
      return true;
    }
  }
  return false;
}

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

export const DAILY_NEW_WORD_RATIO = 1 / 3;

export const DEFAULT_SETTINGS: UserSettings = {
  dailyLimit: 60,
  accent: 'en-US',
  autoSpeak: false,
  studyMode: 'recall',
  theme: 'system',
  liquidGlass: true,
  mobileRatingLayout: 'grid2x2',
  mobileRatingSticky: true,
  hapticsEnabled: true,
  reminderEnabled: false,
  reminderDailyTime: '20:30',
  intervalPreset: 'standard',
  intervalsHours: [...INTERVAL_PRESETS.standard.hours],
  activeBookId: 'starter-core',
  activeBookUnits: {},
  installedBookIds: ['starter-core'],
  bookStateUpdatedAt: 0,
  progressResetAt: 0,
  shortcuts: { ...DEFAULT_SHORTCUTS },
  syncProvider: 'none',
  supabaseAuthMode: 'account',
  developerMode: false,
  supabaseUrl: ENV_SUPABASE_URL,
  supabaseAnonKey: ENV_SUPABASE_KEY,
  supabaseTable: ENV_SUPABASE_TABLE,
  supabaseProfileId: ENV_SUPABASE_PROFILE_ID,
  gistToken: '',
  gistId: '',
  lastSyncedAt: null,
  aiConfig: { ...DEFAULT_AI_CONFIG },
  aiSyncEnabled: false,
  aiSyncPassphrase: '',
  pendingRemoteEncryptedAiConfig: null,
};

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * 计算每日新词保护上限（约占每日总学习量的 1/3，至少 1 词且不超过每日总量）：
 * 匹配标准艾宾浩斯稳态复习倍增规律，避免首日一次性涌入过多新词导致次日复习爆仓。
 */
export function getDailyNewWordCap(dailyLimit: number): number {
  const safeLimit = Math.max(1, Math.round(dailyLimit || DEFAULT_SETTINGS.dailyLimit));
  return clamp(Math.round(safeLimit * DAILY_NEW_WORD_RATIO), 1, safeLimit);
}

/** 自定义节奏允许 h、d 或省略单位（天）。有误时整组拒绝，避免静默减少复习轮次。 */
export function parseReviewIntervals(input: string): number[] | null {
  const hours: number[] = [];
  for (const token of input.split(/[,，\s]+/)) {
    if (!token) continue;
    const match = /^(\d+(?:\.\d*)?|\.\d+)([hd]?)$/i.exec(token);
    if (!match) return null;
    const interval = Number(match[1]) * (match[2].toLowerCase() === 'h' ? 1 : 24);
    if (!Number.isFinite(interval) || interval < 1) return null;
    hours.push(interval);
  }
  return hours.length ? hours.sort((a, b) => a - b) : null;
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

/**
 * 获取时间戳所属「学习日」的日期键 (YYYY-MM-DD)，统一按凌晨 04:00 分界：
 * 例如 12 月 16 日 01:30 仍归属 2026-12-15，与 getStudyDayStart 口径完全一致。
 */
export function getDateKey(timestamp: number = Date.now()): string {
  const d = new Date(getStudyDayStart(timestamp));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * 判断单词是否通过「标熟 / 斩词」直接标记为已掌握（不安排后续复习计划）
 */
export function isWordDirectlyMastered(word: WordItem): boolean {
  return word.status === 'mastered' && word.nextReviewAt <= 0 && !word.inSessionRetry;
}

/**
 * 估算当前记忆保持率 R = e^(-t / S)
 * 返回 0 ~ 100 的整数百分比
 */
export function estimateRetention(word: WordItem, now: number = Date.now()): number {
  if (isWordDirectlyMastered(word)) {
    return 99;
  }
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

export const FORGOT_RETRY_STEPS = 3;
export const FUZZY_RETRY_STEPS = 2;

export function getRetryProgress(word: WordItem): {
  remaining: number;
  target: number;
  done: number;
} {
  if (!word.inSessionRetry) {
    return { remaining: 0, target: 0, done: 0 };
  }
  const remaining = Math.max(1, word.retryRemaining ?? 1);
  const target = Math.max(remaining, word.retryTarget ?? remaining);
  return {
    remaining,
    target,
    done: Math.max(0, target - remaining),
  };
}

/**
 * 预测本次评分后该词是否会插回本轮牌堆（与 scheduleNextReview 的 requeueOffset !== null 保持严格一致）
 */
export function willRatingRequeue(word: WordItem, rating: ReviewRating): boolean {
  if (rating === 1 || rating === 2) return true;
  if (rating === 3 && word.inSessionRetry) {
    return getRetryProgress(word).remaining > 1;
  }
  return false;
}

/**
 * 核心调度：结合会话内阶梯巩固（忘记 3 次 / 模糊 2 次）+ 自定义艾宾浩斯节点 + 动态难度系数 ease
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
    // 忘记：重置回第 1 阶段，要求本轮连续确认 3 次（+3 -> +6 -> +12/队尾）才毕业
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
      retryRemaining: FORGOT_RETRY_STEPS,
      retryTarget: FORGOT_RETRY_STEPS,
      status: 'learning',
      updatedAt: now,
    };
    return {
      updatedWord,
      requeueOffset: 3,
      nextIntervalLabel: `本轮巩固 · 需连续确认 ${FORGOT_RETRY_STEPS} 次`,
    };
  }

  if (rating === 2) {
    // 模糊：阶段最多保持当前或回退 1 阶，要求本轮至少确认 2 次（+4 -> +10/队尾）才毕业
    const nextStage = Math.max(1, word.stage > 1 ? word.stage - 1 : 1);
    const nextEase = clamp(Number((currentEase - 0.08).toFixed(2)), 0.7, 1.5);
    const prevRetry = getRetryProgress(word);
    const nextRemaining = Math.max(FUZZY_RETRY_STEPS, prevRetry.remaining);
    const nextTarget = word.inSessionRetry
      ? Math.max(prevRetry.target, nextRemaining)
      : FUZZY_RETRY_STEPS;
    const updatedWord: WordItem = {
      ...word,
      stage: nextStage,
      ease: nextEase,
      stabilityHours: Math.max(6, intervals[nextStage - 1] * 0.75),
      nextReviewAt: now,
      lastReviewedAt: now,
      reviewCount: word.reviewCount + 1,
      inSessionRetry: true,
      retryRemaining: nextRemaining,
      retryTarget: nextTarget,
      status: 'learning',
      updatedAt: now,
    };
    return {
      updatedWord,
      requeueOffset: 4,
      nextIntervalLabel: word.inSessionRetry
        ? `本轮巩固 · 还需确认 ${nextRemaining} 次`
        : `本轮巩固 · 需确认 ${nextRemaining} 次`,
    };
  }

  // 3 (记得) 且处于本轮阶梯巩固中：先推进巩固次数并逐步拉远队列间隔，全部确认完再进入跨天间隔
  // 4 (简单) 保留为快速直通通道（手滑点错或确认已彻底掌握时可直接毕业）
  if (rating === 3 && word.inSessionRetry) {
    const prevRetry = getRetryProgress(word);
    const nextRemaining = prevRetry.remaining - 1;
    if (nextRemaining > 0) {
      const done = prevRetry.target - nextRemaining;
      const requeueOffset =
        nextRemaining >= 2 ? 6 : prevRetry.target >= FORGOT_RETRY_STEPS ? 12 : 10;
      const updatedWord: WordItem = {
        ...word,
        stage: Math.max(1, word.stage),
        ease: currentEase,
        nextReviewAt: now,
        lastReviewedAt: now,
        reviewCount: word.reviewCount + 1,
        inSessionRetry: true,
        retryRemaining: nextRemaining,
        retryTarget: prevRetry.target,
        status: 'learning',
        updatedAt: now,
      };
      return {
        updatedWord,
        requeueOffset,
        nextIntervalLabel: `本轮巩固 ${done}/${prevRetry.target} · 稍后再确认`,
      };
    }
  }

  // 3 (记得，已完成本轮巩固或常规词) 或 4 (简单)：进入跨天艾宾浩斯间隔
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

  const nextReviewAt = computeNextReviewAt(now, scheduledHours);
  const crossedToTomorrow =
    scheduledHours < 24 && getStudyDayStart(nextReviewAt) > getStudyDayStart(now);

  const updatedWord: WordItem = {
    ...word,
    stage: isMastered ? maxStage : nextStage,
    ease: nextEase,
    stabilityHours: scheduledHours,
    nextReviewAt,
    lastReviewedAt: now,
    reviewCount: word.reviewCount + 1,
    inSessionRetry: false,
    retryRemaining: 0,
    retryTarget: 0,
    status: isMastered ? 'mastered' : 'learning',
    updatedAt: now,
  };

  return {
    updatedWord,
    requeueOffset: null,
    nextIntervalLabel: crossedToTomorrow
      ? '明天上线可复习'
      : `${formatIntervalHours(scheduledHours)}后复习`,
  };
}

/**
 * 一键「标熟 / 斩词」：直接标记单词为已掌握，清除短期巩固并将 nextReviewAt 置 0（后续不再安排复习）
 */
export function markWordAsMastered(
  word: WordItem,
  intervalsHours: number[],
  now: number = Date.now()
): WordItem {
  const intervals = intervalsHours.length > 0 ? intervalsHours : INTERVAL_PRESETS.standard.hours;
  const maxStage = intervals.length;
  const maxInterval = intervals[maxStage - 1] ?? 720;
  const nextUpdatedAt = Math.max(now, word.updatedAt + 1);

  return {
    ...word,
    stage: Math.max(maxStage, word.stage),
    ease: clamp(Math.max(word.ease || 1.0, 1.3), 0.7, 1.5),
    stabilityHours: Math.max(word.stabilityHours || 0, Math.round(maxInterval * 2)),
    nextReviewAt: 0,
    lastReviewedAt: now,
    reviewCount: word.reviewCount + 1,
    inSessionRetry: false,
    retryRemaining: 0,
    retryTarget: 0,
    status: 'mastered',
    updatedAt: nextUpdatedAt,
  };
}

/**
 * 取消已掌握状态：将单词重新放回「未学习」状态，供用户在词库管理中重新加入学习计划
 */
export function unmarkWordMastered(
  word: WordItem,
  now: number = Date.now()
): WordItem {
  const nextUpdatedAt = Math.max(now, word.updatedAt + 1);

  return {
    ...word,
    stage: 0,
    ease: 1.0,
    stabilityHours: 12,
    nextReviewAt: 0,
    lastReviewedAt: null,
    inSessionRetry: false,
    retryRemaining: 0,
    retryTarget: 0,
    status: 'new',
    updatedAt: nextUpdatedAt,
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
    const { done, target, remaining } = getRetryProgress(word);
    return target > 1
      ? `本轮巩固 ${done}/${target} · 还需确认 ${remaining} 次`
      : '本轮巩固中';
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
  /** 超出今日学习量上限、将留待后续几天按上限自动消化的积压词数 */
  backlogCount: number;
  /** 是否因存在积压复习词而自动暂缓了今日新词 */
  newWordsPausedByBacklog: boolean;
  /** 今日新词保护上限（约占每日总学习量的 1/3） */
  dailyNewCap: number;
  /** 今日是否因新词保护上限而未填满每日学习量（如首期爬坡期） */
  newWordsCappedForRamp: boolean;
  newCount: number;
}

export interface BuildTodayQueueOptions {
  /** 用户主动点击“再加练新词”时，跳过积压自动暂缓新词限制 */
  ignoreBacklogNewPause?: boolean;
  /** 当日额外追加的新词数量（来自“再加练新词”按钮） */
  extraNewCount?: number;
}

export type ExtraQueueMode = 'extra-new' | 'extra-due' | 'ahead' | 'lapsed';

export interface QueueWordRef {
  id: string;
  lastReviewedAt: number | null;
}

export interface PersistedExtraQueue {
  mode: ExtraQueueMode;
  bookId: string;
  studyDayStart: number;
  items: QueueWordRef[];
}

function belongsToActiveBook(
  word: WordItem,
  activeBookId: string,
  activeBookUnits?: ActiveBookUnitsMap
): boolean {
  const raw = (activeBookId || '').trim();
  if (raw === 'none') return false;
  if (!raw || raw === 'all') return true;
  const ids =
    word.bookIds && word.bookIds.length > 0
      ? word.bookIds
      : [word.id.startsWith('seed-') ? 'starter-core' : 'custom'];

  const matchBook = (bookId: string): boolean => {
    if (!ids.includes(bookId)) return false;
    const unitScope = activeBookUnits?.[bookId];
    if (!unitScope || unitScope.length === 0) return true;
    const wordUnits = extractBookUnitIdsFromWord(word.unitIds, bookId);
    if (wordUnits.length === 0) return false;
    return wordUnits.some((uId) => unitScope.includes(uId));
  };

  if (!raw.includes(',')) {
    return matchBook(raw);
  }
  const selected = raw
    .split(',')
    .map((id) => id.trim())
    .filter((id) => Boolean(id) && id !== 'none');
  if (selected.length === 0 || selected.includes('all')) return true;
  return selected.some(matchBook);
}

function sortDueWordsForRescue(words: WordItem[], now: number): WordItem[] {
  return [...words].sort((a, b) => {
    const retDiff = estimateRetention(b, now) - estimateRetention(a, now);
    if (retDiff !== 0) return retDiff;
    if (b.stage !== a.stage) return b.stage - a.stage;
    return b.nextReviewAt - a.nextReviewAt;
  });
}

/**
 * 构建今日待学队列（单一每日学习量 + 旧词优先 + 1/3 新词防爆仓上限）：
 * 1) 按当前选中的词书 activeBookId 过滤（'all' 表示全部已选词书）
 * 2) 上次中途退出残留的 inSessionRetry 词优先排最前
 * 3) 已到期的复习词绝对优先占今日总名额：
 *    - 正常情况：按记忆保持率从低到高排序（最快要忘的先复习）
 *    - 出现超限积压（dueWords > 今日剩余学习名额）：自动切为「抢救模式」，
 *      按保持率从高到低优先复习还来得及记住的词，并自动暂缓今日新词（止血），
 *      超出上限的词自然留待次日及后续几天按每日学习量分批消化。
 * 4) 剩余名额自动补新词，并受约 1/3 的每日新词上限保护，让前 3 天平滑爬坡到稳态。
 */
export function buildTodayQueue(
  allWords: WordItem[],
  settings: UserSettings,
  todayCompletedCount: number,
  todayNewCompletedCount: number,
  now: number = Date.now(),
  options?: BuildTodayQueueOptions
): TodayQueueResult {
  const active = allWords.filter(
    (w) => !w.deleted && belongsToActiveBook(w, settings.activeBookId, settings.activeBookUnits)
  );

  const retryWords = active
    .filter((w) => w.inSessionRetry)
    .sort((a, b) => a.updatedAt - b.updatedAt);

  const todayStart = getStudyDayStart(now);
  // 跨日遗留的巩固词尚未计入 todayCompletedCount，需占用今日名额；当日已评分触发的巩固词已计入，避免重复扣减
  const carryoverRetryCount = retryWords.filter(
    (w) => !w.lastReviewedAt || w.lastReviewedAt < todayStart
  ).length;

  const baseDailyLimit = Math.max(1, Math.round(settings.dailyLimit || DEFAULT_SETTINGS.dailyLimit));
  const dailyNewCap = getDailyNewWordCap(baseDailyLimit);
  const extraNewAllowance = Math.max(0, Math.round(options?.extraNewCount || 0));

  const remainingDailySlots = Math.max(
    0,
    baseDailyLimit - todayCompletedCount - carryoverRetryCount
  );

  const rawDueWords = active.filter((w) => isWordDueForStudy(w, now));
  const backlogCount = Math.max(0, rawDueWords.length - remainingDailySlots);
  const hasBacklog = backlogCount > 0;

  const sortedDueWords = hasBacklog
    ? sortDueWordsForRescue(rawDueWords, now)
    : [...rawDueWords].sort((a, b) => estimateRetention(a, now) - estimateRetention(b, now));

  const cappedDue = sortedDueWords.slice(0, remainingDailySlots);
  const slotsAfterDue = Math.max(0, remainingDailySlots - cappedDue.length);

  const newWordsPausedByBacklog = hasBacklog && !options?.ignoreBacklogNewPause;
  const remainingNewCap = Math.max(
    0,
    dailyNewCap + extraNewAllowance - todayNewCompletedCount
  );
  const remainingNewSlots = newWordsPausedByBacklog
    ? 0
    : options?.ignoreBacklogNewPause
    ? remainingNewCap
    : Math.min(slotsAfterDue + extraNewAllowance, remainingNewCap);

  const availableNewPool = active
    .filter((w) => w.status === 'new' && !w.inSessionRetry)
    .sort((a, b) => a.createdAt - b.createdAt);

  const newWords =
    remainingNewSlots > 0 ? availableNewPool.slice(0, remainingNewSlots) : [];

  const newWordsCappedForRamp =
    !hasBacklog &&
    extraNewAllowance === 0 &&
    slotsAfterDue > remainingNewCap &&
    availableNewPool.length > newWords.length;

  return {
    queue: [...retryWords, ...cappedDue, ...newWords],
    dueTotal: retryWords.length + rawDueWords.length,
    backlogCount,
    newWordsPausedByBacklog,
    dailyNewCap,
    newWordsCappedForRamp,
    newCount: newWords.length,
  };
}

/**
 * 构建「多复习一批积压词」队列：完成今日复习上限后，精力充沛时可自选继续消化积压到期词
 */
export function buildExtraDueReviewQueue(
  allWords: WordItem[],
  settings: UserSettings,
  limit: number = 20,
  now: number = Date.now()
): WordItem[] {
  const due = allWords.filter(
    (w) =>
      !w.deleted &&
      belongsToActiveBook(w, settings.activeBookId, settings.activeBookUnits) &&
      isWordDueForStudy(w, now)
  );
  return sortDueWordsForRescue(due, now).slice(0, Math.max(1, limit));
}

/**
 * 构建「提前复习」队列：拉取当前词书中尚未到期、但距离下次复习最近的已学单词
 */
export function buildAheadReviewQueue(
  allWords: WordItem[],
  settings: UserSettings,
  limit: number = 15,
  now: number = Date.now()
): WordItem[] {
  return allWords
    .filter(
      (w) =>
        !w.deleted &&
        belongsToActiveBook(w, settings.activeBookId, settings.activeBookUnits) &&
        w.status !== 'new' &&
        !w.inSessionRetry &&
        w.nextReviewAt > 0 &&
        !isWordDueForStudy(w, now)
    )
    .sort((a, b) => a.nextReviewAt - b.nextReviewAt)
    .slice(0, Math.max(1, limit));
}

/**
 * 后台同步刷新队列时，保留用户主动通过「加练新词 / 多复习积压词 / 提前复习」载入的队列：
 * - 更新每个词条的最新字段
 * - 过滤掉已删除、不再属于当前词书，或已在其他设备完成复习/学习的词条
 * - 避免云同步回调把用户刚载入的加练队列冲回“今日已完成”页
 */
export function reconcileActiveExtraQueue(
  currentQueue: QueueWordRef[],
  freshWords: WordItem[],
  activeBookId: string,
  mode: ExtraQueueMode,
  now: number = Date.now(),
  activeBookUnits?: ActiveBookUnitsMap
): WordItem[] {
  if (currentQueue.length === 0) return [];
  const byId = new Map(freshWords.map((w) => [w.id, w]));
  const next: WordItem[] = [];

  for (const item of currentQueue) {
    const fresh = byId.get(item.id);
    if (!fresh || fresh.deleted || !belongsToActiveBook(fresh, activeBookId, activeBookUnits)) {
      continue;
    }

    if (mode === 'extra-new') {
      if (fresh.status === 'new' || fresh.inSessionRetry) {
        next.push(fresh);
      }
      continue;
    }

    if (mode === 'extra-due') {
      if (fresh.inSessionRetry || isWordDueForStudy(fresh, now)) {
        next.push(fresh);
      }
      continue;
    }

    // ahead / lapsed：仅当该词未被标熟斩词且未被其他设备更近一次复习推进时继续保留在本轮专项队列中
    if (isWordDirectlyMastered(fresh)) {
      continue;
    }
    if (
      fresh.inSessionRetry ||
      fresh.lastReviewedAt === item.lastReviewedAt ||
      (fresh.lastReviewedAt !== null &&
        item.lastReviewedAt !== null &&
        fresh.lastReviewedAt <= item.lastReviewedAt)
    ) {
      next.push(fresh);
    }
  }

  return next;
}

/**
 * 刷新页面后恢复本机尚未背完的加练队列（校验学习日与当前词书一致，并过滤已删除/已完成的词）
 */
export function restorePersistedExtraQueue(
  snapshot: PersistedExtraQueue | null | undefined,
  allWords: WordItem[],
  activeBookId: string,
  studyDayStart: number,
  now: number = Date.now(),
  activeBookUnits?: ActiveBookUnitsMap
): { mode: ExtraQueueMode; queue: WordItem[] } | null {
  const expectedScope = buildStudyScopeKey(activeBookId, activeBookUnits);
  if (
    !snapshot ||
    snapshot.bookId !== expectedScope ||
    snapshot.studyDayStart !== studyDayStart ||
    !Array.isArray(snapshot.items) ||
    snapshot.items.length === 0
  ) {
    return null;
  }

  const restored = reconcileActiveExtraQueue(
    snapshot.items,
    allWords,
    activeBookId,
    snapshot.mode,
    now,
    activeBookUnits
  );
  if (restored.length === 0) return null;

  return {
    mode: snapshot.mode,
    queue: restored,
  };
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

/**
 * 撤销一次评分时，将单词的学习进度字段精确回滚到评分前快照，
 * 同时保留最新词条中可能已修改的非进度字段（如助记、词书归属等），
 * 并刷新 updatedAt 确保跨端 Last-Write-Wins 同步时撤销结果胜过误评记录。
 */
export function restoreWordProgressFromSnapshot(
  prevSnapshot: WordItem,
  latestWord: WordItem | undefined,
  ratedUpdatedAt: number,
  now: number = Date.now()
): WordItem {
  const base = latestWord ?? prevSnapshot;
  const minUpdatedAt = Math.max(
    now,
    prevSnapshot.updatedAt + 1,
    ratedUpdatedAt + 1,
    base.updatedAt + 1
  );

  return {
    ...base,
    stage: prevSnapshot.stage,
    ease: prevSnapshot.ease,
    stabilityHours: prevSnapshot.stabilityHours,
    nextReviewAt: prevSnapshot.nextReviewAt,
    lastReviewedAt: prevSnapshot.lastReviewedAt,
    reviewCount: prevSnapshot.reviewCount,
    lapseCount: prevSnapshot.lapseCount,
    inSessionRetry: prevSnapshot.inSessionRetry,
    retryRemaining: prevSnapshot.retryRemaining,
    retryTarget: prevSnapshot.retryTarget,
    status: prevSnapshot.status,
    updatedAt: minUpdatedAt,
  };
}

/**
 * 计算今日学习会话进度（已学完 / 今日计划总数 / 百分比）：
 * - 仍在待学队列中的词（含「忘记/模糊」后留在本轮巩固的词）不重复计入已完成数，
 *   避免评「忘记/模糊」时总数虚增、再次答对毕业时总数回落。
 * - 配合乐观日志状态可保证每次评分与撤销时，分母（今日计划总数）保持稳定不抖动。
 */
export function computeSessionProgress(
  todayUniqueWordIds: ReadonlySet<string>,
  queue: ReadonlyArray<Pick<WordItem, 'id'>>
): {
  completedCount: number;
  totalSessionPlanned: number;
  progressPercent: number;
} {
  const queueIds = new Set<string>();
  for (const item of queue) {
    queueIds.add(item.id);
  }
  let completedCount = 0;
  for (const id of todayUniqueWordIds) {
    if (!queueIds.has(id)) {
      completedCount++;
    }
  }
  const totalSessionPlanned = completedCount + queueIds.size;
  const progressPercent =
    totalSessionPlanned > 0
      ? Math.min(100, Math.round((completedCount / totalSessionPlanned) * 100))
      : 100;
  return { completedCount, totalSessionPlanned, progressPercent };
}
