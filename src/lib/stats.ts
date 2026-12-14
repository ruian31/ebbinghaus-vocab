import type { ReviewLog, WordItem } from '../types/vocab';
import { DAY_MS, estimateRetention, getDateKey } from './ebbinghaus';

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
  heatmapCells: HeatmapCell[];
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

export function computeStats(
  words: WordItem[],
  logs: ReviewLog[],
  now: number = Date.now()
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

  // 按日聚合复习次数
  const countByDate = new Map<string, number>();
  for (const log of logs) {
    countByDate.set(log.dateKey, (countByDate.get(log.dateKey) || 0) + 1);
  }

  const todayKey = getDateKey(now);
  const todayReviews = countByDate.get(todayKey) || 0;

  // 计算连续打卡天数（今天未背也从昨天算起，避免上午清零）
  let streakDays = 0;
  let cursor = now;
  if ((countByDate.get(todayKey) || 0) === 0) {
    cursor = now - DAY_MS;
  }
  for (let i = 0; i < 365; i++) {
    const key = getDateKey(cursor - i * DAY_MS);
    if ((countByDate.get(key) || 0) > 0) {
      streakDays++;
    } else {
      break;
    }
  }

  // 未来 7 天复习量预测
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const baseMs = startOfToday.getTime();

  const forecast7Days: DailyForecastPoint[] = [];
  for (let d = 0; d < 7; d++) {
    const dayStart = baseMs + d * DAY_MS;
    const dayEnd = dayStart + DAY_MS;
    const dt = new Date(dayStart);
    const label = d === 0 ? '今天' : d === 1 ? '明天' : `周${WEEKDAYS[dt.getDay()]}`;
    const count = active.filter((w) => {
      if (w.status === 'new' || w.nextReviewAt <= 0) return false;
      if (d === 0) return w.nextReviewAt < dayEnd; // 今天包含所有已到期/逾期词
      return w.nextReviewAt >= dayStart && w.nextReviewAt < dayEnd;
    }).length;
    forecast7Days.push({
      dateKey: getDateKey(dayStart),
      label,
      count,
    });
  }

  // 近 8 周（56 天）打卡热力图
  const heatmapCells: HeatmapCell[] = [];
  for (let i = 55; i >= 0; i--) {
    const ts = baseMs - i * DAY_MS;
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
    heatmapCells,
  };
}
