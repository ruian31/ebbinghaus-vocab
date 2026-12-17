import type { ReviewLog, WordItem } from '../types/vocab';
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
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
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

export function computeStats(
  words: WordItem[],
  logs: ReviewLog[],
  now: number = Date.now(),
  dailyReviewLimit?: number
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

  // 按「学习日」（凌晨 04:00 分界）聚合复习次数；跳过已撤销的日志墓碑，优先从 reviewedAt 推导
  const countByDate = new Map<string, number>();
  for (const log of logs) {
    if (log.deleted) continue;
    const key = log.reviewedAt > 0 ? getDateKey(log.reviewedAt) : log.dateKey;
    countByDate.set(key, (countByDate.get(key) || 0) + 1);
  }

  const todayStart = getStudyDayStart(now);
  const todayKey = getDateKey(todayStart);
  const todayReviews = countByDate.get(todayKey) || 0;

  // 计算连续打卡天数（今天未背也从昨天算起，避免上午清零）
  let streakDays = 0;
  let cursorStart = todayStart;
  if ((countByDate.get(todayKey) || 0) === 0) {
    cursorStart = addStudyDays(todayStart, -1);
  }
  for (let i = 0; i < 365; i++) {
    const key = getDateKey(addStudyDays(cursorStart, -i));
    if ((countByDate.get(key) || 0) > 0) {
      streakDays++;
    } else {
      break;
    }
  }

  // 未来 7 个学习日复习量预测（严格对齐 04:00 学习日；当传入 dailyReviewLimit 时按每日上限视觉平滑分摊积压词）
  const cap =
    typeof dailyReviewLimit === 'number' && dailyReviewLimit > 0 ? dailyReviewLimit : Infinity;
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

  // 近 8 周（56 个学习日）打卡热力图
  const heatmapCells: HeatmapCell[] = [];
  for (let i = 55; i >= 0; i--) {
    const ts = addStudyDays(todayStart, -i);
    const key = getDateKey(ts);
    const count = countByDate.get(key) || 0;
    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (count >= 40) level = 4;
    else if (count >= 20) level = 3;
    else if (count >= 8) level = 2;
    else if (count > 0) level = 1;
    heatmapCells.push({ dateKey: key, count, level });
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
