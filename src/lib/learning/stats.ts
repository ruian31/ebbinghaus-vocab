import type { ReviewLog, WordItem } from '../../types/vocab';
import {
  addStudyDays,
  estimateRetention,
  getDateKey,
  getStudyDayStart,
  isWordDueForStudy,
} from './ebbinghaus';

export interface DailyForecastPoint {
  dateKey: string;
  label: string;
  count: number;
}

export interface HeatmapCell {
  dateKey: string;
  /** 本地日期号（1..31） */
  dayOfMonth: number;
  /** 本地月份（1..12） */
  month: number;
  /** 星期几（0=周日 .. 6=周六） */
  weekday: number;
  /** 是否为当前学习日 */
  isToday: boolean;
  /** 是否晚于当前学习日（仅月历中的未来日期为 true） */
  isFuture?: boolean;
  /** 当日有效评分总次数 */
  count: number;
  /** 当日去重学习单词数 */
  uniqueWords: number;
  /** 当日「忘记」(1) 次数 */
  forgotCount: number;
  /** 当日「模糊」(2) 次数 */
  fuzzyCount: number;
  /** 当日难背比例 (forgot + fuzzy) / count，0..100 */
  hardRate: number;
  level: 0 | 1 | 2 | 3 | 4;
  /** 难背等级：0=无卡壳/未学，1=轻度，2=较难，3=高难 */
  difficultyLevel: 0 | 1 | 2 | 3;
}

export interface MonthCalendarSummary {
  year: number;
  month: number;
  /** 当月 1 号前补齐空白格数（周一=0 .. 周日=6） */
  leadingBlanks: number;
  /** 当月末尾补齐空白格数 */
  trailingBlanks: number;
  days: HeatmapCell[];
  activeDays: number;
  totalReviews: number;
  totalForgot: number;
  hardestDay: HeatmapCell | null;
}

export interface StatsSummary {
  totalWords: number;
  masteredWords: number;
  learningWords: number;
  newWords: number;
  avgRetention: number;
  streakDays: number;
  todayReviews: number;
  forecast7Days: DailyForecastPoint[];
  /** 预测图是否按每日复习上限自动分摊了超限积压词 */
  hasSmoothedBacklog: boolean;
  /** 未来 7 天按每日上限消化后仍剩余的积压词数 */
  remainingBacklogAfter7Days: number;
  heatmapCells: HeatmapCell[];
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

interface DailyLogAgg {
  count: number;
  wordIds: Set<string>;
  forgotCount: number;
  fuzzyCount: number;
}

function aggregateLogsByStudyDay(
  logs: ReviewLog[],
  prefixFilter?: string
): Map<string, DailyLogAgg> {
  const aggByDate = new Map<string, DailyLogAgg>();
  for (const log of logs) {
    if (log.deleted) continue;
    const key = log.reviewedAt > 0 ? getDateKey(log.reviewedAt) : log.dateKey;
    if (prefixFilter && !key.startsWith(prefixFilter)) continue;
    let bucket = aggByDate.get(key);
    if (!bucket) {
      bucket = { count: 0, wordIds: new Set<string>(), forgotCount: 0, fuzzyCount: 0 };
      aggByDate.set(key, bucket);
    }
    bucket.count += 1;
    bucket.wordIds.add(log.wordId);
    if (log.rating === 1) bucket.forgotCount += 1;
    else if (log.rating === 2) bucket.fuzzyCount += 1;
  }
  return aggByDate;
}

function buildHeatmapCellFromAgg(
  dateKey: string,
  month: number,
  dayOfMonth: number,
  weekday: number,
  isToday: boolean,
  bucket?: DailyLogAgg,
  isFuture?: boolean
): HeatmapCell {
  const count = bucket?.count || 0;
  const uniqueWords = bucket?.wordIds.size || 0;
  const forgotCount = bucket?.forgotCount || 0;
  const fuzzyCount = bucket?.fuzzyCount || 0;
  const lapsedActions = forgotCount + fuzzyCount;
  const hardRate = count > 0 ? Math.round((lapsedActions / count) * 100) : 0;

  let level: 0 | 1 | 2 | 3 | 4 = 0;
  if (count >= 40) level = 4;
  else if (count >= 20) level = 3;
  else if (count >= 8) level = 2;
  else if (count > 0) level = 1;

  let difficultyLevel: 0 | 1 | 2 | 3 = 0;
  if (lapsedActions > 0) {
    if (forgotCount >= 6 || (forgotCount >= 3 && hardRate >= 45)) {
      difficultyLevel = 3;
    } else if (forgotCount >= 2 || (lapsedActions >= 3 && hardRate >= 30)) {
      difficultyLevel = 2;
    } else {
      difficultyLevel = 1;
    }
  }

  return {
    dateKey,
    dayOfMonth,
    month,
    weekday,
    isToday,
    ...(isFuture ? { isFuture: true } : {}),
    count,
    uniqueWords,
    forgotCount,
    fuzzyCount,
    hardRate,
    level,
    difficultyLevel,
  };
}

/**
 * 构建指定自然年月的标准日历视图数据（严格按凌晨 04:00 学习日分界归类日志，周一作为每周第一列）
 */
export function buildMonthCalendar(
  logs: ReviewLog[],
  year: number,
  month: number,
  now: number = Date.now()
): MonthCalendarSummary {
  const todayKey = getDateKey(getStudyDayStart(now));
  const monthPrefix = `${year}-${String(month).padStart(2, '0')}-`;
  const aggByDate = aggregateLogsByStudyDay(logs, monthPrefix);
  const daysInMonth = new Date(year, month, 0).getDate();

  const days: HeatmapCell[] = [];
  let activeDays = 0;
  let totalReviews = 0;
  let totalForgot = 0;
  let hardestDay: HeatmapCell | null = null;
  let bestHardScore = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(year, month - 1, d);
    const key = `${monthPrefix}${String(d).padStart(2, '0')}`;
    const cell = buildHeatmapCellFromAgg(
      key,
      month,
      d,
      dt.getDay(),
      key === todayKey,
      aggByDate.get(key),
      key > todayKey
    );
    days.push(cell);

    if (cell.count > 0) {
      activeDays++;
      totalReviews += cell.count;
      totalForgot += cell.forgotCount;
      const hardScore = cell.forgotCount * 2 + cell.fuzzyCount;
      if (
        hardScore > 0 &&
        (hardScore > bestHardScore ||
          (hardScore === bestHardScore && hardestDay && cell.dateKey > hardestDay.dateKey))
      ) {
        bestHardScore = hardScore;
        hardestDay = cell;
      }
    }
  }

  const firstWeekday = days[0]?.weekday ?? 1;
  const leadingBlanks = (firstWeekday + 6) % 7;
  const trailingBlanks = (7 - ((leadingBlanks + days.length) % 7)) % 7;

  return {
    year,
    month,
    leadingBlanks,
    trailingBlanks,
    days,
    activeDays,
    totalReviews,
    totalForgot,
    hardestDay,
  };
}

export function computeStats(
  words: WordItem[],
  logs: ReviewLog[],
  now: number = Date.now(),
  dailyLimit?: number
): StatsSummary {
  const active = words.filter((w) => !w.deleted);
  const masteredWords = active.filter((w) => w.status === 'mastered').length;
  const learningWords = active.filter((w) => w.status === 'learning').length;
  const newWords = active.filter((w) => w.status === 'new').length;

  const studied = active.filter((w) => w.status !== 'new' && w.lastReviewedAt);
  const avgRetention =
    studied.length > 0
      ? Math.round(
          studied.reduce((acc, w) => acc + estimateRetention(w, now), 0) / studied.length
        )
      : 0;

  // 按「学习日」（凌晨 04:00 分界）聚合复习次数、去重词数与忘记/模糊次数；跳过已撤销墓碑
  const aggByDate = aggregateLogsByStudyDay(logs);

  const todayStart = getStudyDayStart(now);
  const todayKey = getDateKey(todayStart);
  const todayReviews = aggByDate.get(todayKey)?.count || 0;

  // 计算连续打卡天数（今天未背也从昨天算起，避免上午清零）
  let streakDays = 0;
  let cursorStart = todayStart;
  if ((aggByDate.get(todayKey)?.count || 0) === 0) {
    cursorStart = addStudyDays(todayStart, -1);
  }
  for (let i = 0; i < 365; i++) {
    const key = getDateKey(addStudyDays(cursorStart, -i));
    if ((aggByDate.get(key)?.count || 0) > 0) {
      streakDays++;
    } else {
      break;
    }
  }

  // 未来 7 个学习日复习量预测（严格对齐 04:00 学习日；当传入 dailyLimit 时按每日学习量上限视觉平滑分摊积压词）
  const cap =
    typeof dailyLimit === 'number' && dailyLimit > 0 ? dailyLimit : Infinity;
  let carry = 0;
  let hasSmoothedBacklog = false;

  const forecast7Days: DailyForecastPoint[] = [];
  for (let d = 0; d < 7; d++) {
    const dayStart = addStudyDays(todayStart, d);
    const dayEnd = addStudyDays(todayStart, d + 1);
    const dt = new Date(dayStart);
    const label = d === 0 ? '今天' : d === 1 ? '明天' : `周${WEEKDAYS[dt.getDay()]}`;
    const rawCount = active.filter((w) => {
      if (d === 0) {
        if (w.inSessionRetry) return true;
        if (isWordDueForStudy(w, now)) return true;
        return w.status !== 'new' && w.nextReviewAt > 0 && w.nextReviewAt < dayEnd;
      }
      if (w.status === 'new' || w.inSessionRetry || w.nextReviewAt <= 0) return false;
      if (isWordDueForStudy(w, now)) return false;
      return w.nextReviewAt >= dayStart && w.nextReviewAt < dayEnd;
    }).length;

    const total = rawCount + carry;
    let displayCount = total;
    if (total > cap) {
      hasSmoothedBacklog = true;
      displayCount = cap;
      carry = total - cap;
    } else {
      carry = 0;
    }

    forecast7Days.push({
      dateKey: getDateKey(dayStart),
      label,
      count: displayCount,
    });
  }

  // 近 8 周（56 个学习日）打卡热力图（含日期元信息与难背度分级）
  const heatmapCells: HeatmapCell[] = [];
  for (let i = 55; i >= 0; i--) {
    const ts = addStudyDays(todayStart, -i);
    const dt = new Date(ts);
    const key = getDateKey(ts);
    heatmapCells.push(
      buildHeatmapCellFromAgg(
        key,
        dt.getMonth() + 1,
        dt.getDate(),
        dt.getDay(),
        i === 0,
        aggByDate.get(key)
      )
    );
  }

  return {
    totalWords: active.length,
    masteredWords,
    learningWords,
    newWords,
    avgRetention,
    streakDays,
    todayReviews,
    forecast7Days,
    hasSmoothedBacklog,
    remainingBacklogAfter7Days: carry,
    heatmapCells,
  };
}
