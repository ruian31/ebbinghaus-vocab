import type { ReviewLog, ReviewRating, WordItem } from '../../types/vocab';
import {
  STUDY_DAY_CUTOFF_HOUR,
  addStudyDays,
  getDateKey,
  getStudyDayStart,
} from './ebbinghaus';

export type DailyReviewFilter = 'all' | 'lapsed' | 'new' | 'review';

export interface DailyStudiedWordItem {
  word: WordItem;
  /** 当日是否作为新词首次学习（当日最早有效记录 prevStage === 0） */
  isNewToday: boolean;
  /** 当日评分总次数 */
  reviewCountToday: number;
  /** 当日评分「忘记」(1) 的次数 */
  forgotCountToday: number;
  /** 当日评分「模糊」(2) 的次数 */
  fuzzyCountToday: number;
  /** 当日是否出现过忘记或模糊 */
  hadLapseToday: boolean;
  firstRating: ReviewRating;
  latestRating: ReviewRating;
  lowestRating: ReviewRating;
  firstReviewedAt: number;
  lastReviewedAt: number;
  /** 当前是否仍在会话内短期巩固中（仅查看今天时为 true） */
  stillInRetry: boolean;
  /** 当日是否通过一键「标熟 / 斩词」直接标记为已掌握 */
  masteredToday: boolean;
}

export interface DailyReviewSummary {
  dateKey: string;
  isToday: boolean;
  totalWords: number;
  totalActions: number;
  newWordsCount: number;
  reviewWordsCount: number;
  lapsedWordsCount: number;
  forgotWordsCount: number;
  items: DailyStudiedWordItem[];
}

export interface BuildDailyReviewOptions {
  /** 指定要聚合的学习日 YYYY-MM-DD（默认当前学习日） */
  dateKey?: string;
  now?: number;
}

/**
 * 聚合指定学习日（按凌晨 04:00 分界）背过/复习过的单词明细。
 * - 自动过滤撤销墓碑（log.deleted）与已删除单词（word.deleted）
 * - 按单词去重，保留当日首次/末次/最低评分及忘记/模糊次数
 * - 结果按最后复习时间倒序排列（刚背过的词在最前）
 */
export function buildDailyReviewSummary(
  words: WordItem[],
  logs: ReviewLog[],
  options: BuildDailyReviewOptions = {}
): DailyReviewSummary {
  const now = options.now ?? Date.now();
  const todayStart = getStudyDayStart(now);
  const todayKey = getDateKey(todayStart);
  const targetDateKey = options.dateKey || todayKey;
  const isToday = targetDateKey === todayKey;

  const wordMap = new Map<string, WordItem>();
  for (const w of words) {
    if (!w.deleted) {
      wordMap.set(w.id, w);
    }
  }

  const matchedLogs: ReviewLog[] = [];
  for (const log of logs) {
    if (log.deleted) continue;
    const key = log.reviewedAt > 0 ? getDateKey(log.reviewedAt) : log.dateKey;
    if (key !== targetDateKey) continue;
    if (!wordMap.has(log.wordId)) continue;
    matchedLogs.push(log);
  }

  matchedLogs.sort((a, b) => a.reviewedAt - b.reviewedAt || a.id.localeCompare(b.id));

  const grouped = new Map<string, ReviewLog[]>();
  for (const log of matchedLogs) {
    const bucket = grouped.get(log.wordId);
    if (bucket) {
      bucket.push(log);
    } else {
      grouped.set(log.wordId, [log]);
    }
  }

  const items: DailyStudiedWordItem[] = [];
  let newWordsCount = 0;
  let lapsedWordsCount = 0;
  let forgotWordsCount = 0;

  for (const [wordId, wordLogs] of grouped.entries()) {
    const word = wordMap.get(wordId);
    if (!word || wordLogs.length === 0) continue;

    const first = wordLogs[0];
    const last = wordLogs[wordLogs.length - 1];
    let forgotCountToday = 0;
    let fuzzyCountToday = 0;
    let lowestRating: ReviewRating = 4;
    let masteredToday = false;

    for (const l of wordLogs) {
      if (l.rating === 1) forgotCountToday++;
      else if (l.rating === 2) fuzzyCountToday++;
      if (l.rating < lowestRating) {
        lowestRating = l.rating;
      }
      if (l.action === 'master') {
        masteredToday = true;
      }
    }

    const isNewToday = first.prevStage === 0;
    const hadLapseToday = forgotCountToday > 0 || fuzzyCountToday > 0;
    if (isNewToday) newWordsCount++;
    if (hadLapseToday) lapsedWordsCount++;
    if (forgotCountToday > 0) forgotWordsCount++;

    items.push({
      word,
      isNewToday,
      reviewCountToday: wordLogs.length,
      forgotCountToday,
      fuzzyCountToday,
      hadLapseToday,
      firstRating: first.rating,
      latestRating: last.rating,
      lowestRating,
      firstReviewedAt: first.reviewedAt,
      lastReviewedAt: last.reviewedAt,
      stillInRetry: isToday && Boolean(word.inSessionRetry),
      masteredToday: masteredToday && word.status === 'mastered',
    });
  }

  items.sort((a, b) => b.lastReviewedAt - a.lastReviewedAt || a.word.word.localeCompare(b.word.word));

  const totalWords = items.length;
  return {
    dateKey: targetDateKey,
    isToday,
    totalWords,
    totalActions: matchedLogs.length,
    newWordsCount,
    reviewWordsCount: totalWords - newWordsCount,
    lapsedWordsCount,
    forgotWordsCount,
    items,
  };
}

/**
 * 按筛选标签与搜索关键词过滤当日学习清单
 */
export function filterDailyReviewItems(
  items: DailyStudiedWordItem[],
  filter: DailyReviewFilter,
  query: string = ''
): DailyStudiedWordItem[] {
  const q = query.trim().toLowerCase();
  return items.filter((item) => {
    if (filter === 'lapsed' && !item.hadLapseToday) return false;
    if (filter === 'new' && !item.isNewToday) return false;
    if (filter === 'review' && item.isNewToday) return false;
    if (!q) return true;
    return (
      item.word.word.toLowerCase().includes(q) ||
      item.word.meaning.toLowerCase().includes(q)
    );
  });
}

/**
 * 将学习日键 YYYY-MM-DD 转换为对应的本地时间戳区间 [start, end)（当日 04:00 ~ 次日 04:00），
 * 供 IndexedDB 按 reviewedAt 索引范围查询，避免全表扫描。
 */
export function getStudyDayRangeFromDateKey(
  dateKey: string
): { start: number; end: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const start = new Date(year, month - 1, day, STUDY_DAY_CUTOFF_HOUR, 0, 0, 0).getTime();
  if (Number.isNaN(start)) return null;
  return {
    start,
    end: addStudyDays(start, 1),
  };
}

/**
 * 格式化学习日标题标签（今天 / 昨天 / M月D日 / YYYY年M月D日）
 */
export function formatDailyReviewDateLabel(dateKey: string, now: number = Date.now()): string {
  const todayStart = getStudyDayStart(now);
  const todayKey = getDateKey(todayStart);
  if (dateKey === todayKey) return '今天';

  const yesterdayKey = getDateKey(addStudyDays(todayStart, -1));
  if (dateKey === yesterdayKey) return '昨天';

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return dateKey;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const currentYear = new Date(todayStart).getFullYear();
  return year === currentYear ? `${month}月${day}日` : `${year}年${month}月${day}日`;
}

/**
 * 格式化单次复习时刻为 HH:mm
 */
export function formatReviewedTime(timestamp: number): string {
  if (!timestamp || timestamp <= 0) return '';
  const d = new Date(timestamp);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}
