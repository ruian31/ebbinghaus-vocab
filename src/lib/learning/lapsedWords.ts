import type { ReviewLog, WordItem } from '../../types/vocab';
import { DAY_MS, addStudyDays, estimateRetention, getStudyDayStart } from './ebbinghaus';

export type LapsedTimeRange = 'all' | 'today' | '7d' | '30d';
export type LapsedSortMode = 'severity' | 'recent' | 'retention' | 'duration';
/**
 * 科学分级维度（结合本应用 ease 触底机制、Anki Leech 理论与长时记忆滞留周期）：
 * - stubborn：顽固词（累计忘记 >= 5 次，典型记忆黑洞，建议换助记/拆词根）
 * - frequent：反复易忘（累计忘记 2~4 次，ease 已跌至 0.70 下限，需专项巩固）
 * - stalled：久学未熟（已学 >= 7 个学习日仍停留在第 1~2 阶段，迟迟未进入长时记忆）
 * - occasional：偶发卡壳（仅模糊或仅忘过 1 次，正常遗忘波动）
 */
export type LapsedTier = 'stubborn' | 'frequent' | 'stalled' | 'occasional';
export type LapsedCategory = 'all' | LapsedTier;
export type LapsedSeverityTier = 'stubborn' | 'frequent' | 'occasional';

export const ALL_LAPSED_TIERS: readonly LapsedTier[] = [
  'stubborn',
  'frequent',
  'stalled',
  'occasional',
];

export const LAPSED_THRESHOLDS = {
  /** ease 从 1.0 每次忘记 -0.15，2 次即触底 0.70 */
  FREQUENT_MIN_FORGOT: 2,
  /** 高频顽固词（Leech）遗忘次数门槛 */
  STUBBORN_MIN_FORGOT: 5,
  /** 久学未熟：标准间隔 7 天本应推进至第 4~5 阶，仍停留在 <= 2 阶即判定滞留 */
  STALLED_MIN_DAYS: 7,
  STALLED_MAX_STAGE: 2,
} as const;

export interface LapsedWordEntry {
  word: WordItem;
  /** 综合遗忘次数（取 word.lapseCount 与有效 rating=1 日志数的较大值） */
  forgotCount: number;
  /** 历史「模糊」(rating=2) 次数 */
  fuzzyCount: number;
  /** 首次学习时间戳（最早有效日志，无日志时退回 lastReviewedAt / createdAt） */
  firstStudiedAt: number;
  /** 背龄：从首次学习到当前学习日的天数（至少 1 天） */
  studiedDays: number;
  /** 最近一次点「忘记」或「模糊」的时间戳（无日志时退回 lastReviewedAt） */
  lastLapsedAt: number;
  /** 当前估算记忆保持率（0..100） */
  retention: number;
  /** 按遗忘次数划分的严重程度档位 */
  severityTier: LapsedSeverityTier;
  /** 是否属于高频顽固词（未掌握且累计忘记 >= 5 次） */
  isStubborn: boolean;
  /** 是否属于久学未熟滞留词（未掌握、背龄 >= 7 天且 stage <= 2） */
  isStalled: boolean;
}

export interface LapsedCategoryCounts {
  all: number;
  stubborn: number;
  frequent: number;
  stalled: number;
  occasional: number;
}

export interface LapsedWordsSummary {
  /** 未掌握的易忘词总数 */
  totalUnmastered: number;
  /** 已克服（已掌握但历史忘过）词数 */
  totalMastered: number;
  /** 高频顽固词数（未掌握且忘记 >= 5 次） */
  stubbornCount: number;
  /** 反复易忘词数（未掌握且忘记 2~4 次） */
  frequentCount: number;
  /** 久学未熟词数（未掌握、背龄 >= 7 天且仍停留在第 1~2 阶段） */
  stalledCount: number;
  /** 偶发卡壳词数（未掌握、仅模糊或忘记 1 次） */
  occasionalCount: number;
  /** 今日忘过/模糊词数（未掌握） */
  todayCount: number;
  /** 近 7 天忘过/模糊词数（未掌握） */
  recent7dCount: number;
  /** 当前「含已克服」设置下各分类词数（供分类标签展示） */
  categoryCounts: LapsedCategoryCounts;
  /** 当前筛选条件下的最终排序结果 */
  items: LapsedWordEntry[];
}

export interface BuildLapsedWordsOptions {
  /** 多选分类（为空数组或未传表示「全部」；选多个时取并集自动去重） */
  categories?: LapsedTier[];
  /** 兼容单选传参；若同时传入 categories 则以 categories 为准 */
  category?: LapsedCategory;
  timeRange?: LapsedTimeRange;
  includeMastered?: boolean;
  sortBy?: LapsedSortMode;
  query?: string;
  now?: number;
}

interface WordLogStats {
  forgotCount: number;
  fuzzyCount: number;
  lastLapsedAt: number;
  firstStudiedAt: number;
}

export function classifySeverityTier(forgotCount: number): LapsedSeverityTier {
  if (forgotCount >= LAPSED_THRESHOLDS.STUBBORN_MIN_FORGOT) return 'stubborn';
  if (forgotCount >= LAPSED_THRESHOLDS.FREQUENT_MIN_FORGOT) return 'frequent';
  return 'occasional';
}

export function matchesLapsedCategory(
  entry: LapsedWordEntry,
  category: LapsedCategory
): boolean {
  if (category === 'all') return true;
  if (category === 'stalled') return entry.isStalled;
  return entry.severityTier === category;
}

/**
 * 切换单个分类的选中态（支持多选；全部 4 类都选中时自动归约为 [] 即「全部」）
 */
export function toggleLapsedTier(selected: LapsedTier[], tier: LapsedTier): LapsedTier[] {
  const exists = selected.includes(tier);
  const next = exists ? selected.filter((t) => t !== tier) : [...selected, tier];
  if (next.length >= ALL_LAPSED_TIERS.length) {
    return [];
  }
  return next;
}

export function matchesLapsedCategories(
  entry: LapsedWordEntry,
  categories: readonly LapsedTier[]
): boolean {
  if (categories.length === 0) return true;
  return categories.some((cat) => matchesLapsedCategory(entry, cat));
}

/**
 * 汇总、科学分级并排序易忘词（错词本）：
 * - 结合 WordItem.lapseCount / inSessionRetry / stage 与全量非墓碑 ReviewLog
 * - 计算每词的遗忘严重度档位（偶发卡壳 / 反复易忘 / 顽固词）及背龄滞留状态（久学未熟）
 * - 默认过滤已掌握词（可通过 includeMastered 切换），支持分类、时间窗、搜索与多维排序
 */
export function buildLapsedWordsSummary(
  words: WordItem[],
  logs: ReviewLog[],
  options: BuildLapsedWordsOptions = {}
): LapsedWordsSummary {
  const now = options.now ?? Date.now();
  const activeCategories: LapsedTier[] = Array.isArray(options.categories)
    ? options.categories
    : options.category && options.category !== 'all'
    ? [options.category]
    : [];
  const timeRange = options.timeRange ?? 'all';
  const includeMastered = options.includeMastered ?? false;
  const sortBy = options.sortBy ?? 'severity';
  const q = (options.query ?? '').trim().toLowerCase();

  const todayStart = getStudyDayStart(now);
  const last7dStart = addStudyDays(todayStart, -6);
  const last30dStart = addStudyDays(todayStart, -29);

  const logStatsByWord = new Map<string, WordLogStats>();
  for (const log of logs) {
    if (log.deleted) continue;
    let stat = logStatsByWord.get(log.wordId);
    if (!stat) {
      stat = {
        forgotCount: 0,
        fuzzyCount: 0,
        lastLapsedAt: 0,
        firstStudiedAt: 0,
      };
      logStatsByWord.set(log.wordId, stat);
    }
    if (log.reviewedAt > 0 && (stat.firstStudiedAt === 0 || log.reviewedAt < stat.firstStudiedAt)) {
      stat.firstStudiedAt = log.reviewedAt;
    }
    if (log.rating === 1) {
      stat.forgotCount += 1;
      if (log.reviewedAt > stat.lastLapsedAt) stat.lastLapsedAt = log.reviewedAt;
    } else if (log.rating === 2) {
      stat.fuzzyCount += 1;
      if (log.reviewedAt > stat.lastLapsedAt) stat.lastLapsedAt = log.reviewedAt;
    }
  }

  const allEntries: LapsedWordEntry[] = [];
  let totalUnmastered = 0;
  let totalMastered = 0;
  let stubbornCount = 0;
  let frequentCount = 0;
  let stalledCount = 0;
  let occasionalCount = 0;
  let todayCount = 0;
  let recent7dCount = 0;

  for (const word of words) {
    if (word.deleted) continue;
    const logStat = logStatsByWord.get(word.id);
    const forgotCount = Math.max(word.lapseCount || 0, logStat?.forgotCount || 0);
    const fuzzyCount = logStat?.fuzzyCount || 0;
    const isLapsed = forgotCount > 0 || fuzzyCount > 0 || Boolean(word.inSessionRetry);
    if (!isLapsed) continue;

    const lastLapsedAt =
      logStat && logStat.lastLapsedAt > 0
        ? logStat.lastLapsedAt
        : word.lastReviewedAt || word.updatedAt || 0;
    const firstStudiedAt =
      logStat && logStat.firstStudiedAt > 0
        ? logStat.firstStudiedAt
        : word.lastReviewedAt || word.createdAt || now;
    const firstDayStart = getStudyDayStart(firstStudiedAt);
    const studiedDays = Math.max(1, Math.round((todayStart - firstDayStart) / DAY_MS) + 1);

    const retention = estimateRetention(word, now);
    const isMastered = word.status === 'mastered';
    const severityTier = classifySeverityTier(forgotCount);
    const isStubborn = !isMastered && severityTier === 'stubborn';
    const isStalled =
      !isMastered &&
      studiedDays >= LAPSED_THRESHOLDS.STALLED_MIN_DAYS &&
      word.stage <= LAPSED_THRESHOLDS.STALLED_MAX_STAGE;

    if (isMastered) {
      totalMastered += 1;
    } else {
      totalUnmastered += 1;
      if (severityTier === 'stubborn') stubbornCount += 1;
      else if (severityTier === 'frequent') frequentCount += 1;
      else occasionalCount += 1;
      if (isStalled) stalledCount += 1;
      if (lastLapsedAt >= todayStart || word.inSessionRetry) todayCount += 1;
      if (lastLapsedAt >= last7dStart || word.inSessionRetry) recent7dCount += 1;
    }

    allEntries.push({
      word,
      forgotCount,
      fuzzyCount,
      firstStudiedAt,
      studiedDays,
      lastLapsedAt,
      retention,
      severityTier,
      isStubborn,
      isStalled,
    });
  }

  const scopePool = includeMastered
    ? allEntries
    : allEntries.filter((entry) => entry.word.status !== 'mastered');

  const categoryCounts: LapsedCategoryCounts = {
    all: scopePool.length,
    stubborn: 0,
    frequent: 0,
    stalled: 0,
    occasional: 0,
  };
  for (const entry of scopePool) {
    categoryCounts[entry.severityTier] += 1;
    if (entry.isStalled) categoryCounts.stalled += 1;
  }

  const filtered = scopePool.filter((entry) => {
    if (!matchesLapsedCategories(entry, activeCategories)) return false;

    if (timeRange === 'today') {
      if (!entry.word.inSessionRetry && entry.lastLapsedAt < todayStart) return false;
    } else if (timeRange === '7d') {
      if (!entry.word.inSessionRetry && entry.lastLapsedAt < last7dStart) return false;
    } else if (timeRange === '30d') {
      if (!entry.word.inSessionRetry && entry.lastLapsedAt < last30dStart) return false;
    }

    if (q) {
      return (
        entry.word.word.toLowerCase().includes(q) ||
        entry.word.meaning.toLowerCase().includes(q)
      );
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (sortBy === 'recent') {
      return (
        b.lastLapsedAt - a.lastLapsedAt ||
        b.forgotCount - a.forgotCount ||
        a.retention - b.retention
      );
    }
    if (sortBy === 'retention') {
      return (
        a.retention - b.retention ||
        b.forgotCount - a.forgotCount ||
        b.lastLapsedAt - a.lastLapsedAt
      );
    }
    if (sortBy === 'duration') {
      return (
        b.studiedDays - a.studiedDays ||
        a.word.stage - b.word.stage ||
        b.forgotCount - a.forgotCount
      );
    }
    // 默认综合顽固度：待巩固优先 -> 忘记次数降序 -> 久学未熟优先 -> 模糊次数降序 -> 保持率升序 -> 最近忘过降序
    if (a.word.inSessionRetry !== b.word.inSessionRetry) {
      return a.word.inSessionRetry ? -1 : 1;
    }
    if (b.forgotCount !== a.forgotCount) {
      return b.forgotCount - a.forgotCount;
    }
    if (a.isStalled !== b.isStalled) {
      return a.isStalled ? -1 : 1;
    }
    if (b.fuzzyCount !== a.fuzzyCount) {
      return b.fuzzyCount - a.fuzzyCount;
    }
    if (a.retention !== b.retention) {
      return a.retention - b.retention;
    }
    return b.lastLapsedAt - a.lastLapsedAt;
  });

  return {
    totalUnmastered,
    totalMastered,
    stubbornCount,
    frequentCount,
    stalledCount,
    occasionalCount,
    todayCount,
    recent7dCount,
    categoryCounts,
    items: filtered,
  };
}

/**
 * 格式化「上次忘过/模糊」的相对时间文案（按凌晨 04:00 学习日计算天数差）
 */
export function formatLastLapsedLabel(timestamp: number, now: number = Date.now()): string {
  if (!timestamp || timestamp <= 0) return '';
  const todayStart = getStudyDayStart(now);
  const targetStart = getStudyDayStart(timestamp);
  const diffDays = Math.round((todayStart - targetStart) / DAY_MS);
  if (diffDays <= 0) return '今天忘过';
  if (diffDays === 1) return '昨天忘过';
  if (diffDays < 30) return `${diffDays} 天前忘过`;
  const months = Math.max(1, Math.floor(diffDays / 30));
  return `${months} 个月前忘过`;
}
