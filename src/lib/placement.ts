import type {
  DictBookMeta,
  PlacementBandStat,
  PlacementResult,
  PlacementTrackId,
} from '../types/vocab';
import { STARTER_BOOK_ID } from './dictLoader';

export interface PlacementBankWord {
  w: string;
  p: string;
  s: string;
  m: string;
}

export interface PlacementBandPool {
  band: number;
  label: string;
  vocabEstimate: number;
  words: PlacementBankWord[];
}

export interface PlacementBookProfile {
  targetBand: number;
  minBand: number;
  maxBand: number;
  track: Exclude<PlacementTrackId, 'any'>;
  tier: 'core' | 'standard' | 'full';
}

export interface PlacementBankData {
  version: string;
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
    startBand: 3.5,
  },
  {
    id: 'school',
    title: '中小学同步',
    subtitle: '小学 · 初中 · 高中教材与中高考',
    examples: '人教同步 / 中考 / 高考 3500',
    startBand: 2.0,
  },
  {
    id: 'college',
    title: '大学四六级 / 考研',
    subtitle: '高校考级、研究生入学与英语专业',
    examples: 'CET-4 / CET-6 / 考研 / 专四专八',
    startBand: 4.0,
  },
  {
    id: 'abroad',
    title: '出国留学',
    subtitle: '海外标化与学术英语高频词库',
    examples: '雅思 / 托福 / SAT / GRE',
    startBand: 5.0,
  },
  {
    id: 'general',
    title: '新概念 / 通用进阶',
    subtitle: '循序渐进提升阅读与综合英语力',
    examples: '新概念 1–4 / 剑桥 KET · PET',
    startBand: 3.0,
  },
  {
    id: 'practical',
    title: '职场 / 编程实用',
    subtitle: '技术文档、外企办公与高频实用词',
    examples: '牛津核心 / 编程英语 / BEC 商务',
    startBand: 4.0,
  },
];

export const PLACEMENT_MIN_QUESTIONS = 20;
export const PLACEMENT_MAX_QUESTIONS = 50;
export const PLACEMENT_TARGET_SE = 0.34;
export const PLACEMENT_SOFT_CAP_QUESTIONS = 35;
export const PLACEMENT_SOFT_CAP_SE = 0.44;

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

export interface PlacementQuestion {
  index: number;
  word: string;
  phonetic: string;
  pos: string;
  band: number;
  bandLabel: string;
  correctMeaning: string;
  options: PlacementOptionItem[];
}

export interface AbilityEstimate {
  theta: number;
  se: number;
  confidencePercent: number;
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
const THETA_MAX = 8.5;
const THETA_STEP = 0.1;
const THETA_GRID: number[] = Array.from(
  { length: Math.round((THETA_MAX - THETA_MIN) / THETA_STEP) + 1 },
  (_, i) => Math.round((THETA_MIN + i * THETA_STEP) * 10) / 10
);

const IRT_SLOPE = 1.35;
const GUESS_PARAM_CORRECT = 0.12;
const PRIOR_SD = 2.2;

const VOCAB_ANCHORS: Array<[number, number]> = [
  [0.5, 200],
  [1.0, 500],
  [2.0, 1600],
  [3.0, 3500],
  [4.0, 4800],
  [5.0, 6500],
  [6.0, 8500],
  [7.0, 11000],
  [8.0, 14500],
  [8.5, 16500],
];

const LEVEL_TIERS: Array<{ maxTheta: number; label: string; summary: string }> = [
  { maxTheta: 1.45, label: '小学入门级', summary: '已掌握最基础日常词汇，适合从入门同步词库稳步打底' },
  { maxTheta: 2.45, label: '初中基础级', summary: '具备基础生活与课堂词汇，适合夯实初中或新概念入门词表' },
  { maxTheta: 3.45, label: '高中核心级', summary: '核心基础词汇较扎实，正适合冲刺高考 3500 或衔接大学四级' },
  { maxTheta: 4.45, label: '大学四级水平', summary: '通用核心词汇稳固，可以顺畅过渡到四级核心、六级或实用词库' },
  { maxTheta: 5.45, label: '六级 · 考研水平', summary: '中高级学术与书面词汇良好，适合备战六级、考研或职场进阶' },
  { maxTheta: 6.45, label: '专四 · 雅思水平', summary: '词汇广度突出，已具备攻克雅思、专四及原版阅读的良好基础' },
  { maxTheta: 7.45, label: '托福 · SAT 水平', summary: '高阶学术词汇扎实，适合冲刺托福、SAT 或进一步拓展专业表达' },
  { maxTheta: 99, label: '专八 · GRE 高阶', summary: '词汇量处于高阶梯队，可直接挑战专八或 GRE 深度学术词库' },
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

export function getTrackStartBand(track: PlacementTrackId): number {
  return PLACEMENT_TRACKS.find((t) => t.id === track)?.startBand ?? 3.5;
}

export function getTrackLabel(track: PlacementTrackId): string {
  return PLACEMENT_TRACKS.find((t) => t.id === track)?.title ?? '全阶段摸底';
}

/**
 * 基于网格贝叶斯 EAP（Expected A Posteriori）实时估计用户词汇水平 θ ∈ [0.5, 8.5] 及标准误 SE：
 * - 100% 确定性、无震荡发散，能准确处理全对/全错及显式「不认识」（零盲猜）信号
 */
export function estimateAbility(
  answers: PlacementAnswerRecord[],
  track: PlacementTrackId
): AbilityEstimate {
  const priorMean = getTrackStartBand(track);
  const logWeights = new Float64Array(THETA_GRID.length);
  let maxLogW = -Infinity;

  for (let i = 0; i < THETA_GRID.length; i++) {
    const theta = THETA_GRID[i];
    const diffPrior = (theta - priorMean) / PRIOR_SD;
    let logW = -0.5 * diffPrior * diffPrior;

    for (let j = 0; j < answers.length; j++) {
      const ans = answers[j];
      const pKnow = sigmoid(IRT_SLOPE * (theta - ans.band));
      if (ans.outcome === 'correct') {
        const pCorrect = GUESS_PARAM_CORRECT + (1 - GUESS_PARAM_CORRECT) * pKnow;
        logW += Math.log(Math.max(1e-6, pCorrect));
      } else if (ans.outcome === 'unknown') {
        // 显式点击「不认识」：无猜题噪音的干净负信号
        logW += Math.log(Math.max(1e-6, 1 - pKnow));
      } else {
        // 选错干扰项：明确未掌握
        const pWrong = (1 - GUESS_PARAM_CORRECT) * (1 - pKnow);
        logW += Math.log(Math.max(1e-6, pWrong));
      }
    }

    logWeights[i] = logW;
    if (logW > maxLogW) maxLogW = logW;
  }

  let sumW = 0;
  let mean = 0;
  for (let i = 0; i < THETA_GRID.length; i++) {
    const w = Math.exp(logWeights[i] - maxLogW);
    sumW += w;
    mean += w * THETA_GRID[i];
  }
  const theta = sumW > 0 ? mean / sumW : priorMean;

  let variance = 0;
  for (let i = 0; i < THETA_GRID.length; i++) {
    const w = Math.exp(logWeights[i] - maxLogW) / (sumW || 1);
    const d = THETA_GRID[i] - theta;
    variance += w * d * d;
  }
  const se = Math.sqrt(Math.max(0.01, variance));

  const minQRatio = clamp(answers.length / PLACEMENT_MIN_QUESTIONS, 0, 1);
  const seProgress = clamp((1.5 - se) / (1.5 - PLACEMENT_TARGET_SE), 0, 1);
  const confidencePercent = Math.round(clamp(minQRatio * 0.45 + seProgress * 0.55, 0, 1) * 100);

  return {
    theta: Math.round(theta * 100) / 100,
    se: Math.round(se * 100) / 100,
    confidencePercent,
  };
}

/**
 * 判断自适应测试是否可以收敛结束（20~50 题区间）
 */
export function shouldStopPlacement(
  answers: PlacementAnswerRecord[],
  estimate: AbilityEstimate
): boolean {
  const count = answers.length;
  if (count >= PLACEMENT_MAX_QUESTIONS) return true;
  if (count < PLACEMENT_MIN_QUESTIONS) return false;

  const distinctBands = new Set(answers.map((a) => a.band)).size;
  const atBoundary = estimate.theta <= 1.25 || estimate.theta >= 7.85;

  if (estimate.se <= PLACEMENT_TARGET_SE && (distinctBands >= 3 || atBoundary)) {
    return true;
  }
  if (count >= PLACEMENT_SOFT_CAP_QUESTIONS && estimate.se <= PLACEMENT_SOFT_CAP_SE) {
    return true;
  }
  return false;
}

/**
 * 将连续能力值 θ 映射为平滑估算词汇量（取整至 50 或 100，读起来更自然）
 */
export function estimateVocabFromTheta(theta: number): number {
  const t = clamp(theta, THETA_MIN, THETA_MAX);
  let raw = VOCAB_ANCHORS[0][1];

  for (let i = 0; i < VOCAB_ANCHORS.length - 1; i++) {
    const [x0, y0] = VOCAB_ANCHORS[i];
    const [x1, y1] = VOCAB_ANCHORS[i + 1];
    if (t >= x0 && t <= x1) {
      const ratio = (t - x0) / (x1 - x0);
      raw = y0 + ratio * (y1 - y0);
      break;
    }
  }

  if (raw < 1000) return Math.round(raw / 50) * 50;
  return Math.round(raw / 100) * 100;
}

export function getLevelMetaFromTheta(theta: number): { label: string; summary: string } {
  for (const tier of LEVEL_TIERS) {
    if (theta < tier.maxTheta) {
      return { label: tier.label, summary: tier.summary };
    }
  }
  return LEVEL_TIERS[LEVEL_TIERS.length - 1];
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
  const minLen = Math.min(a.replace(/[^\u4e00-\u9fff]/g, '').length, b.replace(/[^\u4e00-\u9fff]/g, '').length);
  return minLen > 0 && minLen <= 2 && sharedSingle >= 1;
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
 * 自适应挑选下一道四选一题目：
 * - 围绕当前估算能力 θ 轻微交替上下探测（既验证稳固下界，也探查挑战上界）
 * - 干扰项优先从同/相邻难度段、同词性池抽取，并做中文语义去重防歧义
 */
export function pickNextPlacementQuestion(
  bank: PlacementBankData,
  answers: PlacementAnswerRecord[],
  track: PlacementTrackId,
  rng: () => number = Math.random
): PlacementQuestion | null {
  if (!bank.bands || bank.bands.length === 0) return null;

  const askedSet = new Set(answers.map((a) => a.word.toLowerCase()));
  const bandMap = new Map<number, PlacementBandPool>();
  for (const b of bank.bands) {
    bandMap.set(b.band, b);
  }

  const estimate = estimateAbility(answers, track);
  const stepIndex = answers.length;

  // 在能力边界附近交替探测（0, +0.6, -0.5, +0.3, -0.3），快速收敛并铺开各阶梯样本
  const probeOffsets = [0, 0.7, -0.6, 0.4, -0.4];
  let targetFloat = estimate.theta;
  if (stepIndex === 0) {
    targetFloat = getTrackStartBand(track);
  } else {
    const last = answers[answers.length - 1];
    // 前 6 题快速大步升降找到大致区间，之后精细探测边界
    if (stepIndex < 6) {
      const quickDelta = last.outcome === 'correct' ? 1.0 : -1.0;
      targetFloat = clamp(estimate.theta + quickDelta * 0.55, 1, 8);
    } else {
      const offset = probeOffsets[stepIndex % probeOffsets.length];
      targetFloat = clamp(estimate.theta + offset, 1, 8);
    }
  }

  const preferredBand = clamp(Math.round(targetFloat), 1, 8);

  // 按距离目标难度段从近到远寻找尚有未测词的档位
  const orderedBands = [...bank.bands].sort(
    (a, b) => Math.abs(a.band - preferredBand) - Math.abs(b.band - preferredBand)
  );

  let chosenPool: PlacementBandPool | null = null;
  let availableWords: PlacementBankWord[] = [];

  for (const pool of orderedBands) {
    const remaining = pool.words.filter((w) => !askedSet.has(w.w.toLowerCase()));
    if (remaining.length > 0) {
      chosenPool = pool;
      availableWords = remaining;
      break;
    }
  }

  if (!chosenPool || availableWords.length === 0) return null;

  const targetWord = availableWords[Math.floor(rng() * availableWords.length)];

  // 收集候选干扰项池（优先同段与相邻段）
  const sameAndNeighborWords: PlacementBankWord[] = [];
  const otherWords: PlacementBankWord[] = [];
  for (const pool of bank.bands) {
    const dist = Math.abs(pool.band - chosenPool.band);
    for (const w of pool.words) {
      if (w.w.toLowerCase() === targetWord.w.toLowerCase()) continue;
      if (dist <= 1) sameAndNeighborWords.push(w);
      else otherWords.push(w);
    }
  }

  const samePosCandidates = targetWord.s
    ? shuffleWithRng(
        sameAndNeighborWords.filter((w) => w.s === targetWord.s),
        rng
      )
    : [];
  const restNearbyCandidates = shuffleWithRng(
    sameAndNeighborWords.filter((w) => !targetWord.s || w.s !== targetWord.s),
    rng
  );
  const fallbackCandidates = shuffleWithRng(otherWords, rng);

  const distractorPool = [...samePosCandidates, ...restNearbyCandidates, ...fallbackCandidates];
  const distractors: string[] = [];

  for (const cand of distractorPool) {
    if (distractors.length >= 3) break;
    if (!cand.m) continue;
    if (meaningsTooSimilar(cand.m, targetWord.m)) continue;
    if (distractors.some((d) => meaningsTooSimilar(d, cand.m))) continue;
    distractors.push(cand.m);
  }

  // 极端小词库兜底，避免选项不足 4 个
  if (distractors.length < 3) {
    for (const cand of distractorPool) {
      if (distractors.length >= 3) break;
      if (cand.m && cand.m !== targetWord.m && !distractors.includes(cand.m)) {
        distractors.push(cand.m);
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
    index: stepIndex,
    word: targetWord.w,
    phonetic: targetWord.p || '',
    pos: targetWord.s || '',
    band: chosenPool.band,
    bandLabel: chosenPool.label,
    correctMeaning: targetWord.m,
    options: shuffleWithRng(rawOptions, rng),
  };
}

/**
 * 汇总各难度段正确率统计
 */
export function buildBandStats(answers: PlacementAnswerRecord[]): PlacementBandStat[] {
  const byBand = new Map<number, { correct: number; total: number }>();
  for (const ans of answers) {
    const prev = byBand.get(ans.band) || { correct: 0, total: 0 };
    prev.total += 1;
    if (ans.outcome === 'correct') prev.correct += 1;
    byBand.set(ans.band, prev);
  }
  return Array.from(byBand.entries())
    .map(([band, stat]) => ({ band, correct: stat.correct, total: stat.total }))
    .sort((a, b) => a.band - b.band);
}

/**
 * 对未来新增、尚无预计算画像的词书，基于 category / name / count 自动推断兜底难度与轨道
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

  let targetBand = 3.8;
  if (/小学|一年级|二年级|三年级|四年级|五年级|六年级|grade-[1-6]/.test(hay)) targetBand = 1.2;
  else if (/初中|初一|初二|初三|中考|ket|nce-1|第一册/.test(hay)) targetBand = 2.2;
  else if (/高中|高一|高二|高三|高考|pet|nce-2|第二册|牛津|oxford/.test(hay)) targetBand = 3.2;
  else if (/四级|cet-?4|nce-3|第三册/.test(hay)) targetBand = 4.1;
  else if (/六级|cet-?6|考研|kaoyan|商务|bec|编程|it-coder/.test(hay)) targetBand = 5.1;
  else if (/专四|tem-?4|雅思|ielts|nce-4|第四册/.test(hay)) targetBand = 6.0;
  else if (/托福|toefl|sat/.test(hay)) targetBand = 6.9;
  else if (/专八|tem-?8|gre|gmat/.test(hay)) targetBand = 7.9;

  const tier: PlacementBookProfile['tier'] =
    /core|精选|高频|减法|核心/.test(hay) && book.count <= 4500
      ? 'core'
      : book.count >= 3500 || /full|完整|大纲/.test(hay)
      ? 'full'
      : 'standard';

  return {
    targetBand,
    minBand: Math.max(1, targetBand - 1.2),
    maxBand: Math.min(8, targetBand + 0.5),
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
 * 估算用户面对某本目标难度为 targetBand 的词书时的大致生词比例（用于展示直观参考）
 */
function estimateBookNewWordRatio(theta: number, targetBand: number): number {
  const diff = targetBand - theta;
  const raw = sigmoid(0.95 * (diff - 0.15));
  return Math.round(clamp(raw, 0.08, 0.92) * 100);
}

/**
 * 智能词书推荐算法：
 * - 返回 1 本主力推荐 + 1~2 本备选（夯实基础/同级精简/进阶冲刺）
 * - 支持任意扩展的新增词书（优先读取 placement-bank.json 自动画像，缺失时无缝兜底）
 * - 当用户所选方向与实测水平跨度过大时，自动主推「衔接过渡书」并在冲刺位给出目标方向词书
 */
export function recommendBooks(params: {
  theta: number;
  track: PlacementTrackId;
  catalog: DictBookMeta[];
  bookProfiles?: Record<string, PlacementBookProfile>;
  progressByBook?: Record<string, BookProgressHint>;
}): BookRecommendation[] {
  const { theta, track, catalog, bookProfiles, progressByBook } = params;

  const candidates = catalog
    .filter((b) => b.id !== STARTER_BOOK_ID && b.id !== 'all')
    .map((book) => {
      const profile = resolveBookProfile(book, bookProfiles);
      const progress = progressByBook?.[book.id];
      const masteryRatio =
        progress && progress.total > 0 ? progress.mastered / progress.total : 0;
      return { book, profile, masteryRatio };
    });

  if (candidates.length === 0) return [];

  // 「跳一跳够得着」的舒适区目标难度（略高于当前水平 0.65 档，生词率约 35%~55%）
  const idealBand = clamp(theta + 0.65, 1.0, 8.1);

  const trackCandidates =
    track === 'any'
      ? candidates
      : candidates.filter((c) => c.profile.track === track);

  const hasTrackPool = trackCandidates.length > 0;
  const easiestTrackBand = hasTrackPool
    ? Math.min(...trackCandidates.map((c) => c.profile.targetBand))
    : idealBand;

  // 若目标方向最基础的词书仍远高于当前实测舒适区（差值 > 1.6 档），启用「先衔接、后冲刺」策略
  const needsBridge = track !== 'any' && hasTrackPool && easiestTrackBand - idealBand > 1.6;

  const scoreForTarget = (
    item: (typeof candidates)[number],
    desiredBand: number,
    preferCore: boolean
  ): number => {
    const dist = Math.abs(item.profile.targetBand - desiredBand);
    // 宁可略难 0.2 也尽量别比当前水平太简单（容易枯燥）
    const tooEasyPenalty = item.profile.targetBand < theta - 0.25 ? 0.55 : 0;
    const coreBonus = preferCore && item.profile.tier === 'core' ? -0.18 : 0;
    // 对已掌握超过 75% 的书轻微降权，鼓励用户自然进阶
    const alreadyMasteredPenalty = item.masteryRatio >= 0.75 ? 1.1 : 0;
    // 避免除非处于最高段，否则优先推适中体量而不是 12000 词巨型词库
    const hugePenalty = item.book.count > 8000 && theta < 6.8 ? 0.45 : 0;
    return dist + tooEasyPenalty + coreBonus + alreadyMasteredPenalty + hugePenalty;
  };

  const pickedIds = new Set<string>();
  const recommendations: BookRecommendation[] = [];

  // 1. 主力推荐
  const primaryPool = !needsBridge && hasTrackPool ? trackCandidates : candidates;
  const sortedPrimary = [...primaryPool].sort(
    (a, b) => scoreForTarget(a, idealBand, true) - scoreForTarget(b, idealBand, true)
  );
  const primary = sortedPrimary[0];
  if (primary) {
    pickedIds.add(primary.book.id);
    const newRatio = estimateBookNewWordRatio(theta, primary.profile.targetBand);
    recommendations.push({
      book: primary.book,
      role: 'primary',
      badge: needsBridge ? '衔接首选' : '最适合你',
      reason: needsBridge
        ? `当前基础距离「${getTrackLabel(track)}」跨度较大，先攻克本书衔接过渡最顺手（预估生词约 ${newRatio}%）`
        : `难度刚好高于你当前水位半阶，生词量适中（预估约 ${newRatio}%），记忆效率最高`,
      targetBand: primary.profile.targetBand,
      estimatedNewRatio: newRatio,
    });
  }

  // 2. 备选：目标冲刺 / 进阶挑战
  const stretchPool = (hasTrackPool ? trackCandidates : candidates).filter(
    (c) => !pickedIds.has(c.book.id)
  );

  if (needsBridge && stretchPool.length > 0) {
    // 选目标方向里最容易上手的一本作为冲刺目标
    const targetEntry = [...stretchPool].sort(
      (a, b) =>
        a.profile.targetBand - b.profile.targetBand ||
        (a.profile.tier === 'core' ? -1 : 1)
    )[0];
    if (targetEntry) {
      pickedIds.add(targetEntry.book.id);
      const newRatio = estimateBookNewWordRatio(theta, targetEntry.profile.targetBand);
      recommendations.push({
        book: targetEntry.book,
        role: 'stretch',
        badge: '目标冲刺',
        reason: `你选择的「${getTrackLabel(track)}」目标词书，打牢过渡基础后可直接开启冲刺`,
        targetBand: targetEntry.profile.targetBand,
        estimatedNewRatio: newRatio,
      });
    }
  } else {
    const stretchDesired = clamp((primary?.profile.targetBand ?? idealBand) + 1.0, 1.5, 8.2);
    const harderCandidates = stretchPool.filter(
      (c) => c.profile.targetBand > (primary?.profile.targetBand ?? idealBand) + 0.25
    );
    const fallbackHarder = candidates.filter(
      (c) =>
        !pickedIds.has(c.book.id) &&
        c.profile.targetBand > (primary?.profile.targetBand ?? idealBand) + 0.25
    );
    const pool = harderCandidates.length > 0 ? harderCandidates : fallbackHarder;
    const stretch = [...pool].sort(
      (a, b) => scoreForTarget(a, stretchDesired, true) - scoreForTarget(b, stretchDesired, true)
    )[0];
    if (stretch) {
      pickedIds.add(stretch.book.id);
      const newRatio = estimateBookNewWordRatio(theta, stretch.profile.targetBand);
      recommendations.push({
        book: stretch.book,
        role: 'stretch',
        badge: '进阶冲刺',
        reason: `如果想主动提速拉高词汇上限，可直接挑战本书（预估生词约 ${newRatio}%）`,
        targetBand: stretch.profile.targetBand,
        estimatedNewRatio: newRatio,
      });
    }
  }

  // 3. 备选：夯实基础 / 同级备选
  const remainingTrack = (hasTrackPool ? trackCandidates : candidates).filter(
    (c) => !pickedIds.has(c.book.id)
  );
  const remainingAll = candidates.filter((c) => !pickedIds.has(c.book.id));

  const primaryBand = primary?.profile.targetBand ?? idealBand;
  const easierPool = [...remainingTrack, ...remainingAll].filter(
    (c) => c.profile.targetBand < primaryBand - 0.2 && c.profile.targetBand >= Math.max(0.8, theta - 1.1)
  );

  if (easierPool.length > 0) {
    const desiredFoundation = clamp(theta - 0.1, 1.0, 7.5);
    const foundation = [...easierPool].sort(
      (a, b) => scoreForTarget(a, desiredFoundation, true) - scoreForTarget(b, desiredFoundation, true)
    )[0];
    if (foundation && !pickedIds.has(foundation.book.id)) {
      pickedIds.add(foundation.book.id);
      const newRatio = estimateBookNewWordRatio(theta, foundation.profile.targetBand);
      recommendations.push({
        book: foundation.book,
        role: 'foundation',
        badge: '夯实基础',
        reason: `节奏更轻松（预估生词约 ${newRatio}%），适合查漏补缺、快速建立背词正反馈`,
        targetBand: foundation.profile.targetBand,
        estimatedNewRatio: newRatio,
      });
    }
  } else if (remainingTrack.length > 0 || remainingAll.length > 0) {
    // 找不到更简单的一本时，给出一本同级备选（如完整版/减法版或相近方向）
    const altPool = remainingTrack.length > 0 ? remainingTrack : remainingAll;
    const alt = [...altPool].sort(
      (a, b) => scoreForTarget(a, idealBand, false) - scoreForTarget(b, idealBand, false)
    )[0];
    if (alt && !pickedIds.has(alt.book.id)) {
      pickedIds.add(alt.book.id);
      const newRatio = estimateBookNewWordRatio(theta, alt.profile.targetBand);
      recommendations.push({
        book: alt.book,
        role: 'alternative',
        badge: '同级备选',
        reason: `与主力推荐难度相近（预估生词约 ${newRatio}%），可按词量与偏好自由切换`,
        targetBand: alt.profile.targetBand,
        estimatedNewRatio: newRatio,
      });
    }
  }

  return recommendations;
}

/**
 * 将一次完整的自适应测验结果封装为可持久化 & 跨端云同步的 PlacementResult
 */
export function buildPlacementResult(params: {
  answers: PlacementAnswerRecord[];
  track: PlacementTrackId;
  recommendations: BookRecommendation[];
  testedAt?: number;
}): PlacementResult {
  const { answers, track, recommendations, testedAt = Date.now() } = params;
  const estimate = estimateAbility(answers, track);
  const estimatedVocab = estimateVocabFromTheta(estimate.theta);
  const levelMeta = getLevelMetaFromTheta(estimate.theta);

  let correctCount = 0;
  let unknownCount = 0;
  for (const a of answers) {
    if (a.outcome === 'correct') correctCount++;
    else if (a.outcome === 'unknown') unknownCount++;
  }

  return {
    version: 1,
    testedAt,
    track,
    theta: estimate.theta,
    estimatedVocab,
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
