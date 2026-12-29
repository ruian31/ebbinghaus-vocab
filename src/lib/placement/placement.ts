import type {
  DictBookMeta,
  PlacementBandStat,
  PlacementResult,
  PlacementTrackId,
} from '../../types/vocab';
import { STARTER_BOOK_ID } from '../dicts/dictLoader';

export interface PlacementBankWord {
  w: string;
  p: string;
  s: string;
  m: string;
}

export interface PlacementBandPool {
  band: number;
  label: string;
  /** 新版 16 频段字段 */
  vocabCeil?: number;
  width?: number;
  /** 兼容旧版 8 档字段 */
  vocabEstimate?: number;
  words: PlacementBankWord[];
}

export interface PlacementBookProfile {
  targetBand: number;
  minBand: number;
  maxBand: number;
  track: Exclude<PlacementTrackId, 'any'>;
  tier: 'core' | 'standard' | 'full';
  /** 词书在 16 个词频段中的真实词数直方图（用于精准计算预估生词率） */
  bandCounts?: number[];
}

export interface PlacementBankData {
  version: string;
  schemaVersion?: number;
  corpusCalibrated?: boolean;
  bands: PlacementBandPool[];
  bookProfiles: Record<string, PlacementBookProfile>;
}

export interface PlacementTrackOption {
  id: PlacementTrackId;
  title: string;
  subtitle: string;
  examples: string;
  startBand: number;
}

export const PLACEMENT_TRACKS: PlacementTrackOption[] = [
  {
    id: 'any',
    title: '不确定 / 全阶段摸底',
    subtitle: '不限目标，直接测出当前词汇水位',
    examples: '智能匹配最顺手的词书',
    startBand: 1,
  },
  {
    id: 'school',
    title: '中小学同步',
    subtitle: '小学 · 初中 · 高中教材与中高考',
    examples: '人教同步 / 中考 / 高考 3500',
    startBand: 1,
  },
  {
    id: 'college',
    title: '大学四六级 / 考研',
    subtitle: '高校考级、研究生入学与英语专业',
    examples: 'CET-4 / CET-6 / 考研 / 专四专八',
    startBand: 1,
  },
  {
    id: 'abroad',
    title: '出国留学',
    subtitle: '海外标化与学术英语高频词库',
    examples: '雅思 / 托福 / SAT / GRE',
    startBand: 1,
  },
  {
    id: 'general',
    title: '新概念 / 通用进阶',
    subtitle: '循序渐进提升阅读与综合英语力',
    examples: '新概念 1–4 / 剑桥 KET · PET',
    startBand: 1,
  },
  {
    id: 'practical',
    title: '职场 / 编程实用',
    subtitle: '技术文档、外企办公与高频实用词',
    examples: '牛津核心 / 编程英语 / BEC 商务',
    startBand: 1,
  },
];

export const PLACEMENT_BAND_COUNT = 16;
export const PLACEMENT_MIN_QUESTIONS_FOR_EARLY_STOP = 30;
export const PLACEMENT_EARLY_STOP_SE = 0.72;
export const PLACEMENT_AUTO_STOP_MIN_QUESTIONS = 45;
export const PLACEMENT_AUTO_STOP_SE = 0.48;
export const PLACEMENT_SAFETY_MAX_QUESTIONS = 80;

export const DEFAULT_BAND_WIDTHS: number[] = [
  500, 500, 600, 700, 800, 900, 1000, 1000,
  1200, 1300, 1500, 1500, 1700, 1800, 2500, 2500,
];

export type PlacementAnswerOutcome = 'correct' | 'wrong' | 'unknown';

export interface PlacementAnswerRecord {
  word: string;
  band: number;
  outcome: PlacementAnswerOutcome;
}

export interface PlacementOptionItem {
  id: string;
  meaning: string;
  isCorrect: boolean;
}

export type PlacementPhase = 'climbing' | 'accelerating' | 'backtracking' | 'refining';

export interface PlacementQuestion {
  index: number;
  word: string;
  phonetic: string;
  pos: string;
  band: number;
  bandLabel: string;
  phase: PlacementPhase;
  isLookAheadProbe: boolean;
  correctMeaning: string;
  options: PlacementOptionItem[];
}

export interface AbilityEstimate {
  /** 16 频段标尺下的连续能力均值 θ ∈ [0.5, 16.5] */
  theta: number;
  /** 后验标准误（单位：频段） */
  se: number;
  /** 16 频段期望掌握词数积分估值 */
  estimatedVocab: number;
  /** 95% 置信区间下界 */
  vocabLow: number;
  /** 95% 置信区间上界 */
  vocabHigh: number;
  /** 动态估算的有效猜题系数 c ∈ [0.06, 0.25] */
  effectiveGuessC: number;
  /** 精度进度百分比（0..100） */
  confidencePercent: number;
}

export interface PlacementReadiness {
  canFinishEarly: boolean;
  shouldAutoFinish: boolean;
  frontierVerified: boolean;
  phase: PlacementPhase;
  statusHint: string;
}

export type RecommendationRole = 'primary' | 'foundation' | 'stretch' | 'alternative';

export interface BookRecommendation {
  book: DictBookMeta;
  role: RecommendationRole;
  badge: string;
  reason: string;
  targetBand: number;
  estimatedNewRatio: number;
}

export interface BookProgressHint {
  total: number;
  learned: number;
  mastered: number;
}

const THETA_MIN = 0.5;
const THETA_MAX = 16.5;
const THETA_STEP = 0.1;
const THETA_GRID: number[] = Array.from(
  { length: Math.round((THETA_MAX - THETA_MIN) / THETA_STEP) + 1 },
  (_, i) => Math.round((THETA_MIN + i * THETA_STEP) * 10) / 10
);

/** 16 频段 IRT 斜率（单频段间隔约 0.85，跨 3~4 频段从 85% 平滑过渡至 15%） */
const IRT_SLOPE = 0.85;
const BASE_GUESS_C = 0.06;
const MAX_GUESS_C = 0.25;

const LEVEL_TIERS_16: Array<{ maxTheta: number; label: string; summary: string }> = [
  { maxTheta: 2.3, label: '小学入门级', summary: '已掌握基础启蒙与日常词汇，适合从小学或新概念起步稳步积累' },
  { maxTheta: 4.3, label: '初中基础级', summary: '具备完整日常与初中课堂词汇，适合攻克中考核心或新概念一二册' },
  { maxTheta: 6.3, label: '高中核心级', summary: '基础通用词汇扎实，正适合冲刺高考 3500 或顺畅衔接大学四级' },
  { maxTheta: 8.2, label: '大学四级水平', summary: '核心词汇量稳固，适合攻克四级进阶、六级或实用职场词库' },
  { maxTheta: 9.9, label: '六级 · 考研水平', summary: '中高级阅读与书面词汇扎实，适合备战六级、考研或职场进阶' },
  { maxTheta: 11.5, label: '专四 · 雅思水平', summary: '词汇广度突出，已具备攻克雅思、专四与原版阅读的良好基础' },
  { maxTheta: 13.4, label: '托福 · SAT 水平', summary: '高阶学术词汇扎实，适合冲刺托福、SAT 或深度原版阅读' },
  { maxTheta: 14.9, label: '专八高阶水平', summary: '词汇储备已达专业高阶梯队，适合进一步拓展专八或 GRE 词汇' },
  { maxTheta: 99, label: 'GRE 顶尖高阶', summary: '词汇量处于高阶顶尖梯队，可直接挑战 GRE 或母语级深度词库' },
];

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function sigmoid(x: number): number {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

function roundVocab(raw: number): number {
  if (raw < 1000) return Math.max(100, Math.round(raw / 50) * 50);
  return Math.round(raw / 100) * 100;
}

export function getTrackLabel(track: PlacementTrackId): string {
  return PLACEMENT_TRACKS.find((t) => t.id === track)?.title ?? '全阶段摸底';
}

export function normalizeThetaTo16(theta: number, scaleMax?: 8 | 16): number {
  if (scaleMax === 16) return clamp(theta, THETA_MIN, THETA_MAX);
  // 旧版 v1 的 8 档标尺 [0.5, 8.5] 平滑映射到 16 档标尺 [0.5, 16.5]
  return clamp(theta * 2 - 0.5, THETA_MIN, THETA_MAX);
}

function resolveBandWidths(bank?: PlacementBankData | null): number[] {
  if (bank && bank.bands.length === PLACEMENT_BAND_COUNT) {
    const widths = bank.bands.map((b, i) =>
      typeof b.width === 'number' && b.width > 0 ? b.width : DEFAULT_BAND_WIDTHS[i]
    );
    return widths;
  }
  return DEFAULT_BAND_WIDTHS;
}

/**
 * 计算给定能力值 θ 在 16 频段下的期望总词汇量：V(θ) = Σ W_b · σ(a · (θ - b))
 */
export function computeExpectedVocabAtTheta(
  theta: number,
  bandWidths: number[] = DEFAULT_BAND_WIDTHS
): number {
  let total = 0;
  for (let b = 1; b <= bandWidths.length; b++) {
    total += bandWidths[b - 1] * sigmoid(IRT_SLOPE * (theta - b));
  }
  return total;
}

/**
 * 动态猜题校正：
 * - 用户诚实点击「不认识」越多，有效猜题系数 c 越低（~0.06），避免误伤真实水平
 * - 用户几乎不点「不认识」且频繁选错干扰项（盲猜特征），自动将 c 拉向四选一理论值 0.25，抑制蒙对虚高
 */
export function computeDynamicGuessC(answers: PlacementAnswerRecord[]): number {
  let wrongCount = 0;
  let unknownCount = 0;
  for (const a of answers) {
    if (a.outcome === 'wrong') wrongCount++;
    else if (a.outcome === 'unknown') unknownCount++;
  }
  const misses = wrongCount + unknownCount;
  if (misses === 0) return 0.09;

  // 贝叶斯平滑拉普拉斯估计，防止前 1~2 次失误引起剧烈抖动
  const guessTendency = (wrongCount + 0.4) / (misses + 1.6);
  return Math.round(clamp(BASE_GUESS_C + (MAX_GUESS_C - BASE_GUESS_C) * guessTendency, BASE_GUESS_C, MAX_GUESS_C) * 1000) / 1000;
}

/**
 * 无方向偏置的 16 频段网格贝叶斯 EAP 能力估计 + 真实词汇量积分 + 95% 置信区间：
 * - 完全不引入学习方向先验，同一用户选任何方向测出的词汇量与区间保持一致
 */
export function estimateAbility(
  answers: PlacementAnswerRecord[],
  _track: PlacementTrackId = 'any',
  bank?: PlacementBankData | null
): AbilityEstimate {
  const bandWidths = resolveBandWidths(bank);
  const effectiveGuessC = computeDynamicGuessC(answers);

  const logWeights = new Float64Array(THETA_GRID.length);
  let maxLogW = -Infinity;

  for (let i = 0; i < THETA_GRID.length; i++) {
    const theta = THETA_GRID[i];
    // 极弱平坦正则先验（SD = 12），仅防止 0 题时除零，绝不偏移真实作答信号
    const z = (theta - 8.5) / 12;
    let logW = -0.5 * z * z;

    for (let j = 0; j < answers.length; j++) {
      const ans = answers[j];
      const pKnow = sigmoid(IRT_SLOPE * (theta - ans.band));
      if (ans.outcome === 'correct') {
        const pCorrect = effectiveGuessC + (1 - effectiveGuessC) * pKnow;
        logW += Math.log(Math.max(1e-6, pCorrect));
      } else if (ans.outcome === 'unknown') {
        logW += Math.log(Math.max(1e-6, 1 - pKnow));
      } else {
        const pWrong = (1 - effectiveGuessC) * (1 - pKnow);
        logW += Math.log(Math.max(1e-6, pWrong));
      }
    }

    logWeights[i] = logW;
    if (logW > maxLogW) maxLogW = logW;
  }

  const weights = new Float64Array(THETA_GRID.length);
  let sumW = 0;
  for (let i = 0; i < THETA_GRID.length; i++) {
    const w = Math.exp(logWeights[i] - maxLogW);
    weights[i] = w;
    sumW += w;
  }

  let meanTheta = 8.5;
  let meanVocab = 0;
  if (sumW > 0) {
    meanTheta = 0;
    for (let i = 0; i < THETA_GRID.length; i++) {
      const prob = weights[i] / sumW;
      weights[i] = prob;
      meanTheta += prob * THETA_GRID[i];
      meanVocab += prob * computeExpectedVocabAtTheta(THETA_GRID[i], bandWidths);
    }
  } else {
    meanVocab = computeExpectedVocabAtTheta(meanTheta, bandWidths);
  }

  let variance = 0;
  let cdf = 0;
  let lowTheta = THETA_GRID[0];
  let highTheta = THETA_GRID[THETA_GRID.length - 1];
  let foundLow = false;
  let foundHigh = false;

  for (let i = 0; i < THETA_GRID.length; i++) {
    const prob = weights[i];
    const d = THETA_GRID[i] - meanTheta;
    variance += prob * d * d;
    cdf += prob;
    if (!foundLow && cdf >= 0.025) {
      lowTheta = THETA_GRID[i];
      foundLow = true;
    }
    if (!foundHigh && cdf >= 0.975) {
      highTheta = THETA_GRID[i];
      foundHigh = true;
    }
  }

  const se = Math.sqrt(Math.max(0.04, variance));
  const estimatedVocab = roundVocab(meanVocab);
  const vocabLow = Math.min(
    estimatedVocab,
    roundVocab(computeExpectedVocabAtTheta(lowTheta, bandWidths))
  );
  const vocabHigh = Math.max(
    estimatedVocab,
    roundVocab(computeExpectedVocabAtTheta(highTheta, bandWidths))
  );

  // 精度进度：结合最低题量与后验标准误收窄程度
  const qRatio = clamp(answers.length / PLACEMENT_AUTO_STOP_MIN_QUESTIONS, 0, 1);
  const seRatio = clamp((2.6 - se) / (2.6 - PLACEMENT_AUTO_STOP_SE), 0, 1);
  const confidencePercent = Math.round(clamp(qRatio * 0.35 + seRatio * 0.65, 0, 1) * 100);

  return {
    theta: Math.round(meanTheta * 100) / 100,
    se: Math.round(se * 100) / 100,
    estimatedVocab,
    vocabLow,
    vocabHigh,
    effectiveGuessC,
    confidencePercent,
  };
}

export function estimateVocabFromTheta(
  theta: number,
  bank?: PlacementBankData | null
): number {
  return roundVocab(computeExpectedVocabAtTheta(clamp(theta, THETA_MIN, THETA_MAX), resolveBandWidths(bank)));
}

export function getLevelMetaFromTheta(theta: number): { label: string; summary: string } {
  for (const tier of LEVEL_TIERS_16) {
    if (theta < tier.maxTheta) {
      return { label: tier.label, summary: tier.summary };
    }
  }
  return LEVEL_TIERS_16[LEVEL_TIERS_16.length - 1];
}

interface BandTally {
  total: number;
  correct: number;
  misses: number;
  acc: number;
}

function summarizeByBand(answers: PlacementAnswerRecord[]): Map<number, BandTally> {
  const map = new Map<number, BandTally>();
  for (const a of answers) {
    const prev = map.get(a.band) || { total: 0, correct: 0, misses: 0, acc: 0 };
    prev.total += 1;
    if (a.outcome === 'correct') prev.correct += 1;
    else prev.misses += 1;
    prev.acc = prev.correct / prev.total;
    map.set(a.band, prev);
  }
  return map;
}

function getTrailingCorrectStreak(answers: PlacementAnswerRecord[]): number {
  let streak = 0;
  for (let i = answers.length - 1; i >= 0; i--) {
    if (answers[i].outcome === 'correct') streak++;
    else break;
  }
  return streak;
}

/**
 * 2PL/3PL IRT 单项费舍尔信息量（用于边界精测阶段挑最能压缩误差的频段）
 */
function fisherInformationAtBand(theta: number, band: number, c: number): number {
  const pKnow = sigmoid(IRT_SLOPE * (theta - band));
  const p = c + (1 - c) * pKnow;
  const dp = (1 - c) * IRT_SLOPE * pKnow * (1 - pKnow);
  return (dp * dp) / Math.max(1e-6, p * (1 - p));
}

/**
 * 双向自适应爬坡调度器（前置探针抵扣 + 连胜加速 + 遇错回退 + MFI 边界精测）：
 * 1. 爬坡阶段（尚未出现失误）：从 Band 1 起步，每级按基础配额测词并前置掺入下一级（b+1）探针；
 *    - 前面掺入并答对的高一级探针直接计入该级已验证题数（自动抵扣后续补测题量）
 *    - 连续全对通关触发加速：缩短当前级补测额度并加大探针跨度（b+2 / b+3），高水平用户快速到达边界
 * 2. 回退阶段（一旦在某级答错/不认识）：
 *    - 立即回退检查当前估算边界下方（尤其是被加速跳过或答得偏少的邻近低级），确保地基稳固不虚高
 *    - 例如在 2 级答错而 1 级尚未充分验证时，先退回 1 级补测确认
 * 3. 精测阶段（地基稳固后）：
 *    - 用最大费舍尔信息量（MFI）在真实边界及上下邻档持续收窄后验误差 SE
 */
export function planNextBand(
  answers: PlacementAnswerRecord[],
  estimate: AbilityEstimate,
  availableBands: number[]
): { band: number; phase: PlacementPhase; isLookAheadProbe: boolean } {
  const availSet = new Set(availableBands);
  const pickNearestAvailable = (target: number): number => {
    const clamped = clamp(Math.round(target), 1, PLACEMENT_BAND_COUNT);
    if (availSet.has(clamped)) return clamped;
    return [...availableBands].sort((a, b) => Math.abs(a - clamped) - Math.abs(b - clamped))[0] ?? 1;
  };

  if (answers.length === 0) {
    return { band: pickNearestAvailable(1), phase: 'climbing', isLookAheadProbe: false };
  }

  const tallies = summarizeByBand(answers);
  const totalMisses = answers.filter((a) => a.outcome !== 'correct').length;
  const streak = getTrailingCorrectStreak(answers);
  const lastAnswer = answers[answers.length - 1];

  // ── 1. 纯连胜爬坡期（含前置探针抵扣与连胜加速）──
  if (totalMisses === 0) {
    const accelerating = streak >= 6;
    // 连胜越长，当前级所需补测题数越精简（前期已掺入答对的探针直接抵扣）
    const baseQuota = (b: number): number => {
      if (b === 1) return 4;
      if (streak >= 10) return 2;
      if (streak >= 6) return 3;
      return 4;
    };

    // 找出当前尚未达到通关额度的最低阶梯（若更高阶梯已被连续探针全对击穿，允许跳升加速）
    let highestAcedBand = 1;
    for (const [b, t] of tallies.entries()) {
      if (t.total >= 2 && t.misses === 0 && b > highestAcedBand) {
        highestAcedBand = b;
      }
    }

    let currentBand = 1;
    for (let b = 1; b <= PLACEMENT_BAND_COUNT; b++) {
      const t = tallies.get(b);
      const count = t?.total ?? 0;
      // 若高于 b 至少 2 档已经连续答对 ≥ 2 题且零失误，视为加速跨越低级（后续一旦撞错会自动回退补查）
      const bypassedByAcceleration = accelerating && highestAcedBand >= b + 2;
      if (count >= baseQuota(b) || bypassedByAcceleration) {
        currentBand = Math.min(PLACEMENT_BAND_COUNT, b + 1);
      } else {
        currentBand = b;
        break;
      }
    }

    const currCount = tallies.get(currentBand)?.total ?? 0;
    const currQuota = baseQuota(currentBand);

    // 在完成当前阶梯的过程中，按节奏掺入高一阶梯/跨阶梯的前置探针题
    const shouldInjectProbe =
      currentBand < PLACEMENT_BAND_COUNT &&
      currCount >= 2 &&
      (currCount % 2 === 0 || currCount === currQuota - 1);

    if (shouldInjectProbe) {
      const jump = streak >= 11 ? 3 : streak >= 6 ? 2 : 1;
      const probeBand = Math.min(PLACEMENT_BAND_COUNT, currentBand + jump);
      return {
        band: pickNearestAvailable(probeBand),
        phase: accelerating ? 'accelerating' : 'climbing',
        isLookAheadProbe: true,
      };
    }

    return {
      band: pickNearestAvailable(currentBand),
      phase: accelerating ? 'accelerating' : 'climbing',
      isLookAheadProbe: false,
    };
  }

  // ── 2. 遇错回退检查（Backtracking）──
  // 2a. 刚刚答错某阶梯 b（b >= 2），若下一档 b-1 还没测够 4 题，立即退回 b-1 核实基础
  if (lastAnswer.outcome !== 'correct' && lastAnswer.band >= 2) {
    const lowerBand = lastAnswer.band - 1;
    const lowerTally = tallies.get(lowerBand);
    if ((lowerTally?.total ?? 0) < 4) {
      return {
        band: pickNearestAvailable(lowerBand),
        phase: 'backtracking',
        isLookAheadProbe: false,
      };
    }
  }

  // 2b. 检查估算水位 frontier 下方紧邻 1~2 个阶梯是否存在被加速跳过或样本不足（< 3 题）的空洞
  const frontier = clamp(Math.round(estimate.theta), 1, PLACEMENT_BAND_COUNT);
  for (let delta = 1; delta <= 2; delta++) {
    const checkBand = frontier - delta;
    if (checkBand < 1) break;
    const t = tallies.get(checkBand);
    const needed = delta === 1 ? 4 : 3;
    if ((t?.total ?? 0) < needed && availSet.has(checkBand)) {
      return {
        band: checkBand,
        phase: 'backtracking',
        isLookAheadProbe: false,
      };
    }
  }

  // 2c. 若用户连 Band 1~2 都频繁出错（theta <= 2.3），把 Band 1 补测扎实，避免下界虚高
  if (estimate.theta <= 2.3) {
    const b1 = tallies.get(1)?.total ?? 0;
    const b2 = tallies.get(2)?.total ?? 0;
    if (b1 < 6 && availSet.has(1)) {
      return { band: 1, phase: 'backtracking', isLookAheadProbe: false };
    }
    if (b2 < 5 && availSet.has(2)) {
      return { band: 2, phase: 'backtracking', isLookAheadProbe: false };
    }
  }

  // ── 3. 边界精测期（最大费舍尔信息量 MFI + 邻档均衡）──
  let bestBand = pickNearestAvailable(frontier);
  let bestScore = -Infinity;

  for (const b of availableBands) {
    if (Math.abs(b - estimate.theta) > 3.5) continue;
    const info = fisherInformationAtBand(estimate.theta, b, estimate.effectiveGuessC);
    const askedCount = tallies.get(b)?.total ?? 0;
    // 温和的样本均衡权重，避免把所有题都死磕在同一个档位，同时确保上下邻档充分采样
    const balanceFactor = 1 / (1 + askedCount * 0.14);
    // 若刚好在边界上方 1 档还没测过，给一点探索加成验证天花板
    const upperConfirmBonus = b === frontier + 1 && askedCount < 3 ? 1.25 : 1.0;
    const score = info * balanceFactor * upperConfirmBonus;
    if (score > bestScore) {
      bestScore = score;
      bestBand = b;
    }
  }

  return {
    band: bestBand,
    phase: 'refining',
    isLookAheadProbe: false,
  };
}

/**
 * 严谨评估当前测验的完成度：
 * - canFinishEarly：至少 30 题 + 后验误差 SE 达标 + 边界上下阶梯均已校验，才允许用户主动点「查看结果」
 * - shouldAutoFinish：满 45 题且高精度收敛（或达到安全上限 80 题）自动生成报告
 */
export function evaluatePlacementReadiness(
  answers: PlacementAnswerRecord[],
  estimate: AbilityEstimate,
  availableBands: number[] = Array.from({ length: PLACEMENT_BAND_COUNT }, (_, i) => i + 1)
): PlacementReadiness {
  const count = answers.length;
  const tallies = summarizeByBand(answers);
  const totalMisses = answers.filter((a) => a.outcome !== 'correct').length;
  const frontier = clamp(Math.round(estimate.theta), 1, PLACEMENT_BAND_COUNT);

  const atFloor = estimate.theta <= 1.6;
  const atCeiling = estimate.theta >= 15.2;

  const lowerBand = Math.max(1, frontier - 1);
  const upperBand = Math.min(PLACEMENT_BAND_COUNT, frontier + 1);
  const lowerVerified = atFloor || (tallies.get(lowerBand)?.total ?? 0) >= 3;
  const centerVerified = (tallies.get(frontier)?.total ?? 0) >= 3;
  const upperVerified = atCeiling || (tallies.get(upperBand)?.total ?? 0) >= 2;
  const hasRealCeilingSignal = totalMisses >= 2 || atCeiling;

  const frontierVerified = lowerVerified && centerVerified && upperVerified && hasRealCeilingSignal;

  const nextPlan = planNextBand(answers, estimate, availableBands);

  const canFinishEarly =
    count >= PLACEMENT_MIN_QUESTIONS_FOR_EARLY_STOP &&
    estimate.se <= PLACEMENT_EARLY_STOP_SE &&
    frontierVerified;

  const shouldAutoFinish =
    count >= PLACEMENT_SAFETY_MAX_QUESTIONS ||
    (count >= PLACEMENT_AUTO_STOP_MIN_QUESTIONS &&
      estimate.se <= PLACEMENT_AUTO_STOP_SE &&
      frontierVerified) ||
    (count >= 42 && (atFloor || atCeiling) && estimate.se <= 0.58 && centerVerified);

  let statusHint: string;
  if (canFinishEarly) {
    statusHint = `已达高精度（±${Math.round((estimate.vocabHigh - estimate.vocabLow) / 2).toLocaleString()} 词），可随时查看结果或继续精测`;
  } else if (nextPlan.phase === 'accelerating') {
    statusHint = '连胜加速爬坡中，正在快速定位你的词汇上限…';
  } else if (nextPlan.phase === 'backtracking') {
    statusHint = '正在回退校验邻近基础档位，确保评估严谨不虚高…';
  } else if (nextPlan.phase === 'climbing') {
    statusHint = '正在逐级探测，并提前掺入高一阶梯探针词…';
  } else if (count < PLACEMENT_MIN_QUESTIONS_FOR_EARLY_STOP) {
    statusHint = `正在精测边界区间（还需至少 ${PLACEMENT_MIN_QUESTIONS_FOR_EARLY_STOP - count} 题解锁提前结算）`;
  } else {
    statusHint = '正在继续收窄置信区间，即将达到严谨标准…';
  }

  return {
    canFinishEarly,
    shouldAutoFinish,
    frontierVerified,
    phase: nextPlan.phase,
    statusHint,
  };
}

export function shouldStopPlacement(
  answers: PlacementAnswerRecord[],
  estimate: AbilityEstimate
): boolean {
  return evaluatePlacementReadiness(answers, estimate).shouldAutoFinish;
}

function getCjkBigrams(text: string): Set<string> {
  const chars = text.replace(/[^\u4e00-\u9fff]/g, '');
  const set = new Set<string>();
  for (let i = 0; i < chars.length; i++) {
    set.add(chars[i]);
    if (i + 1 < chars.length) {
      set.add(chars.slice(i, i + 2));
    }
  }
  return set;
}

function meaningsTooSimilar(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.includes(b) || b.includes(a)) return true;
  const setA = getCjkBigrams(a);
  const setB = getCjkBigrams(b);
  let sharedBigrams = 0;
  let sharedSingle = 0;
  for (const token of setA) {
    if (!setB.has(token)) continue;
    if (token.length === 2) sharedBigrams++;
    else sharedSingle++;
  }
  if (sharedBigrams >= 1) return true;
  const minLen = Math.min(
    a.replace(/[^\u4e00-\u9fff]/g, '').length,
    b.replace(/[^\u4e00-\u9fff]/g, '').length
  );
  return minLen > 0 && minLen <= 2 && sharedSingle >= 1;
}

function levenshteinBounded(a: string, b: string, maxDist = 3): number {
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  const prev = new Int32Array(b.length + 1);
  const curr = new Int32Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > maxDist) return maxDist + 1;
    prev.set(curr);
  }
  return prev[b.length];
}

function commonPrefixLength(a: string, b: string): number {
  const len = Math.min(a.length, b.length);
  let i = 0;
  while (i < len && a[i] === b[i]) i++;
  return i;
}

function commonSuffixLength(a: string, b: string): number {
  const len = Math.min(a.length, b.length);
  let i = 0;
  while (i < len && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return i;
}

/**
 * 计算形近/同词根迷惑度（用于优先选入 1 个高辨析度干扰项，如 confirm vs conform）
 */
function computeMorphConfusability(targetWord: string, candWord: string): number {
  const a = targetWord.toLowerCase();
  const b = candWord.toLowerCase();
  if (a === b) return 0;

  const pref = commonPrefixLength(a, b);
  const suf = commonSuffixLength(a, b);
  const ed = levenshteinBounded(a, b, 3);

  let score = 0;
  if (ed <= 1 && Math.min(a.length, b.length) >= 4) score += 20;
  else if (ed === 2 && Math.min(a.length, b.length) >= 5) score += 14;
  else if (ed === 3 && pref >= 2) score += 8;

  if (pref >= 4) score += 12;
  else if (pref === 3) score += 8;

  if (suf >= 3 && pref >= 1) score += 4;
  return score;
}

function shuffleWithRng<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * 抽取下一道自适应测试题：
 * - 遵循双向爬坡/加速/回退/MFI 调度
 * - 跨次避重：优先排除 recentWords（最近几次重测已出过的词）
 * - 高区分度干扰项：严格同词性 + 释义长度/标点风格对齐 + 优先混入 1 个形近/同词根词
 */
export function pickNextPlacementQuestion(
  bank: PlacementBankData,
  answers: PlacementAnswerRecord[],
  track: PlacementTrackId,
  rng: () => number = Math.random,
  recentWords?: ReadonlySet<string>
): PlacementQuestion | null {
  if (!bank.bands || bank.bands.length === 0) return null;

  const askedSet = new Set(answers.map((a) => a.word.toLowerCase()));
  const poolByBand = new Map<number, PlacementBandPool>();
  const availableBands: number[] = [];

  for (const b of bank.bands) {
    poolByBand.set(b.band, b);
    if (b.words.some((w) => !askedSet.has(w.w.toLowerCase()))) {
      availableBands.push(b.band);
    }
  }
  if (availableBands.length === 0) return null;

  const estimate = estimateAbility(answers, track, bank);
  const plan = planNextBand(answers, estimate, availableBands);
  const chosenPool = poolByBand.get(plan.band);
  if (!chosenPool) return null;

  const remainingAll = chosenPool.words.filter((w) => !askedSet.has(w.w.toLowerCase()));
  if (remainingAll.length === 0) return null;

  // 优先避开最近几次测试出现过的词（重测体验不撞词）；若本档全被测过再放开
  const freshWords =
    recentWords && recentWords.size > 0
      ? remainingAll.filter((w) => !recentWords.has(w.w.toLowerCase()))
      : remainingAll;
  const candidateTargets = freshWords.length > 0 ? freshWords : remainingAll;
  const targetWord = candidateTargets[Math.floor(rng() * candidateTargets.length)];

  // 构建同词性优先、频段邻近、长度风格对齐的干扰项候选池
  const samePosNearby: PlacementBankWord[] = [];
  const samePosAll: PlacementBankWord[] = [];
  const otherPosNearby: PlacementBankWord[] = [];

  for (const pool of bank.bands) {
    const dist = Math.abs(pool.band - chosenPool.band);
    for (const w of pool.words) {
      if (w.w.toLowerCase() === targetWord.w.toLowerCase()) continue;
      const samePos = Boolean(targetWord.s && w.s === targetWord.s);
      if (samePos) {
        if (dist <= 2) samePosNearby.push(w);
        else samePosAll.push(w);
      } else if (dist <= 2) {
        otherPosNearby.push(w);
      }
    }
  }

  const distractors: string[] = [];
  const usedWords = new Set<string>([targetWord.w.toLowerCase()]);
  const targetLen = targetWord.m.length;
  const targetHasSemicolon = /[；;]/.test(targetWord.m);

  const tryAddDistractor = (cand: PlacementBankWord): boolean => {
    const lw = cand.w.toLowerCase();
    if (!cand.m || usedWords.has(lw)) return false;
    if (meaningsTooSimilar(cand.m, targetWord.m)) return false;
    if (distractors.some((d) => meaningsTooSimilar(d, cand.m))) return false;
    usedWords.add(lw);
    distractors.push(cand.m);
    return true;
  };

  // 1. 优先选入 1 个同词性形近/同词根干扰项（增加真实区分度，防半生不熟蒙混）
  const confusablePool = [...samePosNearby, ...samePosAll]
    .map((cand) => ({ cand, conf: computeMorphConfusability(targetWord.w, cand.w) }))
    .filter((x) => x.conf >= 8)
    .sort((a, b) => b.conf - a.conf)
    .slice(0, 6);

  if (confusablePool.length > 0) {
    const shuffledConf = shuffleWithRng(confusablePool, rng);
    for (const { cand } of shuffledConf) {
      if (tryAddDistractor(cand)) break;
    }
  }

  // 2. 其余干扰项：优先同词性 + 释义长度/分号风格接近的邻档词
  const styleMatchedNearby = shuffleWithRng(
    samePosNearby.filter(
      (c) =>
        Math.abs(c.m.length - targetLen) <= 4 &&
        /[；;]/.test(c.m) === targetHasSemicolon
    ),
    rng
  );
  const lenMatchedNearby = shuffleWithRng(
    samePosNearby.filter((c) => Math.abs(c.m.length - targetLen) <= 5),
    rng
  );
  const restSamePos = [
    ...shuffleWithRng(samePosNearby, rng),
    ...shuffleWithRng(samePosAll, rng),
  ];
  const fallbackOther = shuffleWithRng(otherPosNearby, rng);

  for (const group of [styleMatchedNearby, lenMatchedNearby, restSamePos, fallbackOther]) {
    if (distractors.length >= 3) break;
    for (const cand of group) {
      if (distractors.length >= 3) break;
      tryAddDistractor(cand);
    }
  }

  // 极端小词库兜底确保 4 选项完整
  if (distractors.length < 3) {
    for (const pool of bank.bands) {
      for (const cand of pool.words) {
        if (distractors.length >= 3) break;
        if (cand.m && cand.m !== targetWord.m && !distractors.includes(cand.m)) {
          distractors.push(cand.m);
        }
      }
    }
  }

  const rawOptions: PlacementOptionItem[] = [
    { id: 'correct', meaning: targetWord.m, isCorrect: true },
    ...distractors.slice(0, 3).map((m, idx) => ({
      id: `d-${idx}`,
      meaning: m,
      isCorrect: false,
    })),
  ];

  return {
    index: answers.length,
    word: targetWord.w,
    phonetic: targetWord.p || '',
    pos: targetWord.s || '',
    band: chosenPool.band,
    bandLabel: chosenPool.label,
    phase: plan.phase,
    isLookAheadProbe: plan.isLookAheadProbe,
    correctMeaning: targetWord.m,
    options: shuffleWithRng(rawOptions, rng),
  };
}

/**
 * 将 16 频段作答统计按 8 个直观阶段聚合展示（小学/初中/高中/四级/六级/雅思/托福/GRE），兼顾细粒度算法与简洁可读的报告视图
 */
export function buildBandStats(answers: PlacementAnswerRecord[]): PlacementBandStat[] {
  const byStage = new Map<number, { correct: number; total: number }>();
  for (const ans of answers) {
    // 1..16 -> 1..8（每 2 个细频段合并为 1 个展示阶段）
    const stage = clamp(Math.ceil(ans.band / 2), 1, 8);
    const prev = byStage.get(stage) || { correct: 0, total: 0 };
    prev.total += 1;
    if (ans.outcome === 'correct') prev.correct += 1;
    byStage.set(stage, prev);
  }
  return Array.from(byStage.entries())
    .map(([band, stat]) => ({ band, correct: stat.correct, total: stat.total }))
    .sort((a, b) => a.band - b.band);
}

/**
 * 对未来新增、尚无预计算画像的词书，基于 category / name / count 自动推断 16 频段兜底画像
 */
export function inferFallbackBookProfile(book: DictBookMeta): PlacementBookProfile {
  const hay = `${book.id} ${book.category} ${book.name} ${book.description}`.toLowerCase();

  let track: Exclude<PlacementTrackId, 'any'> = 'general';
  if (/小学|初中|高中|中考|高考|pep-|zhongkao|gaokao|grade|junior|senior/.test(hay)) {
    track = 'school';
  } else if (/雅思|托福|ielts|toefl|gre|sat|gmat|act|出国|留学|pte|duolingo/.test(hay)) {
    track = 'abroad';
  } else if (/四级|六级|四六级|考研|专四|专八|cet|kaoyan|tem-|大学英语|考博/.test(hay)) {
    track = 'college';
  } else if (/编程|计算机|程序员|商务|职场|bec|coder|it-|business|toeic|托业/.test(hay)) {
    track = 'practical';
  }

  let targetBand = 7.2;
  if (/小学|一年级|二年级|三年级|四年级|五年级|六年级|grade-[1-6]/.test(hay)) targetBand = 2.0;
  else if (/初中|初一|初二|初三|中考|ket|nce-1|第一册/.test(hay)) targetBand = 3.8;
  else if (/高中|高一|高二|高三|高考|pet|nce-2|第二册|牛津|oxford/.test(hay)) targetBand = 5.8;
  else if (/四级|cet-?4|nce-3|第三册/.test(hay)) targetBand = 7.5;
  else if (/六级|cet-?6|考研|kaoyan|商务|bec|编程|it-coder/.test(hay)) targetBand = 9.3;
  else if (/专四|tem-?4|雅思|ielts|nce-4|第四册/.test(hay)) targetBand = 10.6;
  else if (/托福|toefl|sat/.test(hay)) targetBand = 12.4;
  else if (/专八|tem-?8|gre|gmat/.test(hay)) targetBand = 14.8;

  const tier: PlacementBookProfile['tier'] =
    /core|精选|高频|减法|核心/.test(hay) && book.count <= 4500
      ? 'core'
      : book.count >= 3500 || /full|完整|大纲/.test(hay)
      ? 'full'
      : 'standard';

  return {
    targetBand,
    minBand: Math.max(1, targetBand - 2.5),
    maxBand: Math.min(16, targetBand + 1.2),
    track,
    tier,
  };
}

export function resolveBookProfile(
  book: DictBookMeta,
  bookProfiles?: Record<string, PlacementBookProfile>
): PlacementBookProfile {
  return bookProfiles?.[book.id] ?? inferFallbackBookProfile(book);
}

/**
 * 基于用户后验掌握曲线与词书真实 16 频段词分布直方图做点积，算出真实的预估生词率（%）
 */
export function estimateBookNewWordRatio(
  theta16: number,
  profile: PlacementBookProfile
): number {
  if (Array.isArray(profile.bandCounts) && profile.bandCounts.length === PLACEMENT_BAND_COUNT) {
    let totalWords = 0;
    let expectedUnknown = 0;
    for (let b = 1; b <= PLACEMENT_BAND_COUNT; b++) {
      const count = profile.bandCounts[b - 1] || 0;
      if (count <= 0) continue;
      totalWords += count;
      const pKnow = sigmoid(IRT_SLOPE * (theta16 - b));
      expectedUnknown += count * (1 - pKnow);
    }
    if (totalWords > 0) {
      return Math.round(clamp(expectedUnknown / totalWords, 0.04, 0.96) * 100);
    }
  }

  // 兜底：尚无直方图的远端新增词书按 targetBand 近似估算
  const diff = profile.targetBand - theta16;
  const raw = sigmoid(0.55 * (diff - 0.3));
  return Math.round(clamp(raw, 0.06, 0.94) * 100);
}

/**
 * 基于真实生词舒适区（目标 30%–55% 生词率，中心 42%）的智能词书推荐：
 * - 支持任意扩展的新增词书（优先使用 16 频段直方图精准点积，缺失时无缝兜底）
 * - 支持向后兼容旧版 8 档测评结果（自动通过 scaleMax 换算至 16 档）
 */
export function recommendBooks(params: {
  theta: number;
  scaleMax?: 8 | 16;
  track: PlacementTrackId;
  catalog: DictBookMeta[];
  bookProfiles?: Record<string, PlacementBookProfile>;
  progressByBook?: Record<string, BookProgressHint>;
}): BookRecommendation[] {
  const { track, catalog, bookProfiles, progressByBook } = params;
  const theta16 = normalizeThetaTo16(params.theta, params.scaleMax ?? 16);

  const candidates = catalog
    .filter((b) => b.id !== STARTER_BOOK_ID && b.id !== 'all')
    .map((book) => {
      const profile = resolveBookProfile(book, bookProfiles);
      const newRatio = estimateBookNewWordRatio(theta16, profile);
      const progress = progressByBook?.[book.id];
      const masteryRatio =
        progress && progress.total > 0 ? progress.mastered / progress.total : 0;
      return { book, profile, newRatio, masteryRatio };
    });

  if (candidates.length === 0) return [];

  const trackCandidates =
    track === 'any'
      ? candidates
      : candidates.filter((c) => c.profile.track === track);

  const hasTrackPool = trackCandidates.length > 0;
  const easiestTrackNewRatio = hasTrackPool
    ? Math.min(...trackCandidates.map((c) => c.newRatio))
    : 42;

  // 若目标方向最易上手的词书生词率仍超过 70%，启用「衔接首选 + 目标冲刺」策略
  const needsBridge = track !== 'any' && hasTrackPool && easiestTrackNewRatio > 70;

  const scoreForNewRatio = (
    item: (typeof candidates)[number],
    desiredNewRatio: number,
    preferCore: boolean
  ): number => {
    const dist = Math.abs(item.newRatio - desiredNewRatio) / 100;
    const tooEasyPenalty = item.newRatio < 18 ? 0.35 : 0;
    const coreBonus = preferCore && item.profile.tier === 'core' ? -0.05 : 0;
    const alreadyMasteredPenalty = item.masteryRatio >= 0.75 ? 0.65 : 0;
    const hugePenalty = item.book.count > 8000 && theta16 < 13.0 ? 0.18 : 0;
    return dist + tooEasyPenalty + coreBonus + alreadyMasteredPenalty + hugePenalty;
  };

  const pickedIds = new Set<string>();
  const recommendations: BookRecommendation[] = [];

  // 1. 主力推荐（最佳学习舒适区：约 42% 生词率）
  const primaryPool = !needsBridge && hasTrackPool ? trackCandidates : candidates;
  const sortedPrimary = [...primaryPool].sort(
    (a, b) => scoreForNewRatio(a, 42, true) - scoreForNewRatio(b, 42, true)
  );
  const primary = sortedPrimary[0];
  if (primary) {
    pickedIds.add(primary.book.id);
    recommendations.push({
      book: primary.book,
      role: 'primary',
      badge: needsBridge ? '衔接首选' : '最适合你',
      reason: needsBridge
        ? `当前基础距离「${getTrackLabel(track)}」生词跨度较大，先攻克本书衔接过渡最顺手（预估生词约 ${primary.newRatio}%）`
        : `生词比例落在最佳记忆舒适区（预估约 ${primary.newRatio}%），既有挑战又不会挫败`,
      targetBand: primary.profile.targetBand,
      estimatedNewRatio: primary.newRatio,
    });
  }

  // 2. 备选：目标冲刺 / 进阶挑战
  const stretchPool = (hasTrackPool ? trackCandidates : candidates).filter(
    (c) => !pickedIds.has(c.book.id)
  );

  if (needsBridge && stretchPool.length > 0) {
    const targetEntry = [...stretchPool].sort(
      (a, b) =>
        a.newRatio - b.newRatio ||
        a.profile.targetBand - b.profile.targetBand ||
        (a.profile.tier === 'core' ? -1 : 1)
    )[0];
    if (targetEntry) {
      pickedIds.add(targetEntry.book.id);
      recommendations.push({
        book: targetEntry.book,
        role: 'stretch',
        badge: '目标冲刺',
        reason: `你选择的「${getTrackLabel(track)}」目标词书（当前预估生词约 ${targetEntry.newRatio}%），打牢过渡基础后可直接冲刺`,
        targetBand: targetEntry.profile.targetBand,
        estimatedNewRatio: targetEntry.newRatio,
      });
    }
  } else {
    const primaryRatio = primary?.newRatio ?? 42;
    const harderTrack = stretchPool.filter((c) => c.newRatio > primaryRatio + 6);
    const harderFallback = candidates.filter(
      (c) => !pickedIds.has(c.book.id) && c.newRatio > primaryRatio + 6
    );
    const pool = harderTrack.length > 0 ? harderTrack : harderFallback;
    const stretch = [...pool].sort(
      (a, b) =>
        scoreForNewRatio(a, Math.min(72, primaryRatio + 18), true) -
        scoreForNewRatio(b, Math.min(72, primaryRatio + 18), true)
    )[0];
    if (stretch) {
      pickedIds.add(stretch.book.id);
      recommendations.push({
        book: stretch.book,
        role: 'stretch',
        badge: '进阶冲刺',
        reason: `想主动提速拉高词汇上限可直接挑战本书（预估生词约 ${stretch.newRatio}%）`,
        targetBand: stretch.profile.targetBand,
        estimatedNewRatio: stretch.newRatio,
      });
    }
  }

  // 3. 备选：夯实基础 / 同级备选
  const remainingTrack = (hasTrackPool ? trackCandidates : candidates).filter(
    (c) => !pickedIds.has(c.book.id)
  );
  const remainingAll = candidates.filter((c) => !pickedIds.has(c.book.id));
  const primaryRatio = primary?.newRatio ?? 42;

  const easierPool = [...remainingTrack, ...remainingAll].filter(
    (c) => c.newRatio < primaryRatio - 6 && c.newRatio >= 14
  );

  if (easierPool.length > 0) {
    const foundation = [...easierPool].sort(
      (a, b) =>
        scoreForNewRatio(a, Math.max(22, primaryRatio - 16), true) -
        scoreForNewRatio(b, Math.max(22, primaryRatio - 16), true)
    )[0];
    if (foundation && !pickedIds.has(foundation.book.id)) {
      pickedIds.add(foundation.book.id);
      recommendations.push({
        book: foundation.book,
        role: 'foundation',
        badge: '夯实基础',
        reason: `节奏更轻松（预估生词约 ${foundation.newRatio}%），适合查漏补缺、快速建立正反馈`,
        targetBand: foundation.profile.targetBand,
        estimatedNewRatio: foundation.newRatio,
      });
    }
  } else if (remainingTrack.length > 0 || remainingAll.length > 0) {
    const altPool = remainingTrack.length > 0 ? remainingTrack : remainingAll;
    const alt = [...altPool].sort(
      (a, b) => scoreForNewRatio(a, primaryRatio, false) - scoreForNewRatio(b, primaryRatio, false)
    )[0];
    if (alt && !pickedIds.has(alt.book.id)) {
      pickedIds.add(alt.book.id);
      recommendations.push({
        book: alt.book,
        role: 'alternative',
        badge: '同级备选',
        reason: `与主力推荐难度相近（预估生词约 ${alt.newRatio}%），可按词量与风格自由切换`,
        targetBand: alt.profile.targetBand,
        estimatedNewRatio: alt.newRatio,
      });
    }
  }

  return recommendations;
}

export function buildPlacementResult(params: {
  answers: PlacementAnswerRecord[];
  track: PlacementTrackId;
  recommendations: BookRecommendation[];
  bank?: PlacementBankData | null;
  testedAt?: number;
}): PlacementResult {
  const { answers, track, recommendations, bank, testedAt = Date.now() } = params;
  const estimate = estimateAbility(answers, track, bank);
  const levelMeta = getLevelMetaFromTheta(estimate.theta);

  let correctCount = 0;
  let unknownCount = 0;
  for (const a of answers) {
    if (a.outcome === 'correct') correctCount++;
    else if (a.outcome === 'unknown') unknownCount++;
  }

  return {
    version: 1,
    scaleMax: 16,
    testedAt,
    track,
    theta: estimate.theta,
    estimatedVocab: estimate.estimatedVocab,
    vocabLow: estimate.vocabLow,
    vocabHigh: estimate.vocabHigh,
    levelLabel: levelMeta.label,
    levelSummary: levelMeta.summary,
    questionCount: answers.length,
    correctCount,
    unknownCount,
    bandStats: buildBandStats(answers),
    recommendedBookIds: recommendations.map((r) => r.book.id),
  };
}

export function isValidPlacementResult(value: unknown): value is PlacementResult {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<PlacementResult>;
  const validTrack =
    v.track === 'any' ||
    v.track === 'school' ||
    v.track === 'college' ||
    v.track === 'abroad' ||
    v.track === 'general' ||
    v.track === 'practical';

  return (
    v.version === 1 &&
    validTrack &&
    typeof v.testedAt === 'number' &&
    Number.isFinite(v.testedAt) &&
    v.testedAt > 0 &&
    typeof v.theta === 'number' &&
    Number.isFinite(v.theta) &&
    typeof v.estimatedVocab === 'number' &&
    Number.isFinite(v.estimatedVocab) &&
    typeof v.levelLabel === 'string' &&
    v.levelLabel.length > 0 &&
    typeof v.questionCount === 'number' &&
    v.questionCount > 0 &&
    Array.isArray(v.bandStats) &&
    Array.isArray(v.recommendedBookIds)
  );
}
