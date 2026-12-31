import type { WordItem } from '../../types/vocab';
import {
  clamp,
  estimateRetention,
  formatIntervalHours,
  HOUR_MS,
  isWordDirectlyMastered,
  isWordDueForStudy,
} from './ebbinghaus';

export type MemoryCurveZone = 'safe' | 'mid' | 'danger';
export type MemoryCurveMode = 'empty' | 'dots' | 'clusters';
export type MemoryCurveBatchSelection = number | 'all';

export interface MemoryCurveBatchOption {
  value: MemoryCurveBatchSelection;
  count: number;
  label: string;
}

/** 少于或等于该词量时「一词一点」直观展示；超过后自动聚合为沿线数字气泡 */
export const MEMORY_CURVE_CLUSTER_THRESHOLD = 20;

/** 遗忘曲线词单单轮练习可选档位（按最易忘优先截取） */
export const MEMORY_CURVE_BATCH_PRESETS = [10, 20, 30, 50] as const;
export const DEFAULT_MEMORY_CURVE_BATCH: MemoryCurveBatchSelection = 20;

/**
 * 根据当前筛选列表的总词数生成紧凑的单轮练习数量档位：
 * - 总数 <= 10 时返回空数组（仅单一结果，界面无需显示选择器）
 * - 总数 > 10 时返回所有严格小于总数的预设档位，末尾追加「全部」
 */
export function buildMemoryCurveBatchOptions(totalCount: number): MemoryCurveBatchOption[] {
  const safeTotal = Math.max(0, Math.floor(totalCount));
  if (safeTotal <= MEMORY_CURVE_BATCH_PRESETS[0]) {
    return [];
  }

  const options: MemoryCurveBatchOption[] = MEMORY_CURVE_BATCH_PRESETS.filter(
    (preset) => preset < safeTotal
  ).map((preset) => ({
    value: preset,
    count: preset,
    label: String(preset),
  }));

  options.push({
    value: 'all',
    count: safeTotal,
    label: '全部',
  });

  return options;
}

/**
 * 将用户偏好档位解析到当前列表的有效选项与实际词数：
 * - 当偏好值大于等于当前总数或不在当前档位中时，自动回落到「全部」
 */
export function resolveMemoryCurveBatchSelection(
  preferred: MemoryCurveBatchSelection,
  totalCount: number
): {
  options: MemoryCurveBatchOption[];
  selection: MemoryCurveBatchSelection;
  count: number;
} {
  const safeTotal = Math.max(0, Math.floor(totalCount));
  const options = buildMemoryCurveBatchOptions(safeTotal);
  if (safeTotal === 0) {
    return { options: [], selection: 'all', count: 0 };
  }
  if (options.length === 0) {
    return { options: [], selection: 'all', count: safeTotal };
  }
  if (preferred === 'all') {
    return { options, selection: 'all', count: safeTotal };
  }
  const matched = options.find((opt) => opt.value === preferred);
  if (matched) {
    return { options, selection: matched.value, count: matched.count };
  }
  return { options, selection: 'all', count: safeTotal };
}

const CURVE_MIN_RETENTION = 12;
const CURVE_SPAN_RETENTION = 88;
const CURVE_POWER = 1.45;

export interface MemoryCurveWordEntry {
  word: WordItem;
  retention: number;
  zone: MemoryCurveZone;
  /** 曲线上的归一化横坐标 t ∈ [0.02, 0.96] */
  curveT: number;
  /** 轻微垂直偏移（像素，用于单点模式下同保持率词防重叠） */
  jitterY: number;
  /** 面向用户的下次复习大白话提示 */
  reviewHint: string;
  isDue: boolean;
}

export interface MemoryCurveCluster {
  id: string;
  label: string;
  rangeLabel: string;
  minRetention: number;
  maxRetention: number;
  anchorRetention: number;
  anchorT: number;
  zone: MemoryCurveZone;
  words: MemoryCurveWordEntry[];
  count: number;
}

export interface MemoryCurveModel {
  mode: MemoryCurveMode;
  totalTracked: number;
  directlyMasteredCount: number;
  avgRetention: number;
  zoneCounts: Record<MemoryCurveZone, number>;
  /** 按保持率从高到低排序的全部在学记忆词条 */
  words: MemoryCurveWordEntry[];
  /** 6 个沿曲线均匀分布的清晰度聚落桶（仅保留有词与无词结构供按需渲染） */
  clusters: MemoryCurveCluster[];
  /** 默认推荐高亮项（优先聚焦快要忘了的词/气泡） */
  defaultSelection:
    | { kind: 'word'; wordId: string }
    | { kind: 'cluster'; clusterId: string }
    | null;
}

interface BucketSpec {
  id: string;
  label: string;
  rangeLabel: string;
  minRetention: number;
  maxRetention: number;
  anchorRetention: number;
  zone: MemoryCurveZone;
}

const CLUSTER_BUCKET_SPECS: readonly BucketSpec[] = [
  {
    id: 'b-90',
    label: '印象极深',
    rangeLabel: '90%+',
    minRetention: 90,
    maxRetention: 100,
    anchorRetention: 94,
    zone: 'safe',
  },
  {
    id: 'b-75',
    label: '记得较稳',
    rangeLabel: '75–89%',
    minRetention: 75,
    maxRetention: 89,
    anchorRetention: 82,
    zone: 'safe',
  },
  {
    id: 'b-60',
    label: '略有淡忘',
    rangeLabel: '60–74%',
    minRetention: 60,
    maxRetention: 74,
    anchorRetention: 67,
    zone: 'mid',
  },
  {
    id: 'b-45',
    label: '开始模糊',
    rangeLabel: '45–59%',
    minRetention: 45,
    maxRetention: 59,
    anchorRetention: 52,
    zone: 'mid',
  },
  {
    id: 'b-30',
    label: '滑向遗忘',
    rangeLabel: '30–44%',
    minRetention: 30,
    maxRetention: 44,
    anchorRetention: 37,
    zone: 'danger',
  },
  {
    id: 'b-low',
    label: '急需抢救',
    rangeLabel: '30%以下',
    minRetention: 0,
    maxRetention: 29,
    anchorRetention: 21,
    zone: 'danger',
  },
];

export function classifyMemoryZone(retention: number): MemoryCurveZone {
  if (retention >= 75) return 'safe';
  if (retention >= 45) return 'mid';
  return 'danger';
}

/**
 * 给定归一化曲线进度 t ∈ [0, 1]，返回对应的记忆清晰度（12..100）
 * 采用平滑下凹曲线 R(t) = 12 + 88 * (1 - t)^1.45，既还原先快后慢的遗忘规律，又保证沿线气泡间距均匀。
 */
export function curveTToRetention(t: number): number {
  const safeT = clamp(t, 0, 1);
  return CURVE_MIN_RETENTION + CURVE_SPAN_RETENTION * Math.pow(1 - safeT, CURVE_POWER);
}

/**
 * 给定记忆清晰度 retention，反推其在曲线上的归一化横坐标 t ∈ [0.02, 0.96]
 */
export function retentionToCurveT(retention: number): number {
  const normalized = clamp(
    (retention - CURVE_MIN_RETENTION) / CURVE_SPAN_RETENTION,
    0.002,
    0.995
  );
  const rawT = 1 - Math.pow(normalized, 1 / CURVE_POWER);
  return clamp(rawT, 0.02, 0.96);
}

/**
 * 为单个单词生成大白话复习状态提示
 */
export function formatWordReviewHint(word: WordItem, now: number = Date.now()): string {
  if (word.inSessionRetry) {
    return '本轮待巩固';
  }
  if (isWordDueForStudy(word, now)) {
    if (word.nextReviewAt > 0 && now - word.nextReviewAt >= 24 * HOUR_MS) {
      const overdueDays = Math.max(1, Math.floor((now - word.nextReviewAt) / (24 * HOUR_MS)));
      return `已逾期 ${overdueDays} 天`;
    }
    return '现在可复习';
  }
  if (word.nextReviewAt > now) {
    const remainingHours = (word.nextReviewAt - now) / HOUR_MS;
    if (remainingHours < 1) {
      return '1小时内复习';
    }
    return `${formatIntervalHours(remainingHours)}后复习`;
  }
  return '记忆较稳固';
}

/**
 * 根据当前全量词库构建自适应遗忘曲线分布模型：
 * - 0 词：empty 引导态
 * - 1..20 词：dots 单点直显模式（同清晰度词自动微调散开，避免重叠难点击）
 * - >20 词：clusters 沿线 6 档比例气泡聚落模式（无论几百上千词都保持清爽不重叠）
 */
export function buildMemoryCurveModel(
  allWords: WordItem[],
  now: number = Date.now()
): MemoryCurveModel {
  const active = allWords.filter((w) => !w.deleted);
  const directlyMasteredCount = active.filter((w) => isWordDirectlyMastered(w)).length;

  // 纳入正在艾宾浩斯循环中的已学词（排除未学新词与已「斩词」免复习词）
  const trackedRaw = active.filter(
    (w) => !isWordDirectlyMastered(w) && w.status !== 'new' && w.lastReviewedAt !== null
  );

  const zoneCounts: Record<MemoryCurveZone, number> = {
    safe: 0,
    mid: 0,
    danger: 0,
  };

  const entries: MemoryCurveWordEntry[] = trackedRaw
    .map((word) => {
      const retention = estimateRetention(word, now);
      const zone = classifyMemoryZone(retention);
      zoneCounts[zone] += 1;
      return {
        word,
        retention,
        zone,
        curveT: retentionToCurveT(retention),
        jitterY: 0,
        reviewHint: formatWordReviewHint(word, now),
        isDue: word.inSessionRetry || isWordDueForStudy(word, now),
      };
    })
    // 按清晰度从高到低排序；同清晰度下把未到期/较晚更新的排在前面，最紧急的落到最右端
    .sort((a, b) => {
      if (b.retention !== a.retention) return b.retention - a.retention;
      if (a.isDue !== b.isDue) return a.isDue ? 1 : -1;
      return a.word.word.localeCompare(b.word.word);
    });

  const totalTracked = entries.length;
  const mode: MemoryCurveMode =
    totalTracked === 0
      ? 'empty'
      : totalTracked <= MEMORY_CURVE_CLUSTER_THRESHOLD
      ? 'dots'
      : 'clusters';

  // 单点模式下，如果多个词保持率完全相同或极近（例如多个本轮巩固词均为 35%），做确定性微散开以便触控点选
  if (mode === 'dots' && entries.length > 1) {
    const groups = new Map<number, MemoryCurveWordEntry[]>();
    for (const entry of entries) {
      const key = Math.round(entry.retention / 2);
      const list = groups.get(key) ?? [];
      list.push(entry);
      groups.set(key, list);
    }

    const verticalPattern = [0, -6.5, 6.5, -11, 11];
    for (const group of groups.values()) {
      if (group.length <= 1) continue;
      const spreadStep = Math.min(0.022, 0.085 / group.length);
      const center = (group.length - 1) / 2;
      group.forEach((item, idx) => {
        const offset = (idx - center) * spreadStep;
        item.curveT = clamp(item.curveT + offset, 0.03, 0.95);
        item.jitterY = verticalPattern[idx % verticalPattern.length];
      });
    }
  }

  // 构建 6 个沿曲线聚落桶
  const clusters: MemoryCurveCluster[] = CLUSTER_BUCKET_SPECS.map((spec) => ({
    ...spec,
    anchorT: retentionToCurveT(spec.anchorRetention),
    words: [],
    count: 0,
  }));

  for (const entry of entries) {
    const bucket =
      clusters.find(
        (c) => entry.retention >= c.minRetention && entry.retention <= c.maxRetention
      ) ?? clusters[clusters.length - 1];
    bucket.words.push(entry);
    bucket.count += 1;
  }

  // 每个桶内按紧急度排序（清晰度低的排前面，方便点击「抢救这组」直接从最危急的词开始）
  for (const cluster of clusters) {
    cluster.words.sort((a, b) => {
      if (a.retention !== b.retention) return a.retention - b.retention;
      if (a.isDue !== b.isDue) return a.isDue ? -1 : 1;
      return (a.word.nextReviewAt || 0) - (b.word.nextReviewAt || 0);
    });
  }

  const avgRetention =
    totalTracked > 0
      ? Math.round(entries.reduce((sum, item) => sum + item.retention, 0) / totalTracked)
      : 0;

  let defaultSelection: MemoryCurveModel['defaultSelection'] = null;
  if (mode === 'dots') {
    // 优先选中清晰度最低（最值得立刻关注）的词
    const mostUrgent = entries[entries.length - 1];
    if (mostUrgent) {
      defaultSelection = { kind: 'word', wordId: mostUrgent.word.id };
    }
  } else if (mode === 'clusters') {
    // 优先选中「快要忘了」区域里词数最多的非空气泡，其次「开始模糊」，最后「记得很牢」
    const pickBestInZone = (zone: MemoryCurveZone): MemoryCurveCluster | undefined =>
      clusters
        .filter((c) => c.zone === zone && c.count > 0)
        .sort((a, b) => a.anchorRetention - b.anchorRetention)[0];

    const preferred =
      pickBestInZone('danger') ?? pickBestInZone('mid') ?? pickBestInZone('safe');
    if (preferred) {
      defaultSelection = { kind: 'cluster', clusterId: preferred.id };
    }
  }

  return {
    mode,
    totalTracked,
    directlyMasteredCount,
    avgRetention,
    zoneCounts,
    words: entries,
    clusters,
    defaultSelection,
  };
}
