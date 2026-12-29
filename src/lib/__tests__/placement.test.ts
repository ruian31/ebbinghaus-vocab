import { describe, expect, it } from 'vitest';
import type { DictBookMeta } from '../../types/vocab';
import {
  DEFAULT_BAND_WIDTHS,
  PLACEMENT_BAND_COUNT,
  PLACEMENT_MIN_QUESTIONS_FOR_EARLY_STOP,
  PLACEMENT_SAFETY_MAX_QUESTIONS,
  buildPlacementResult,
  computeDynamicGuessC,
  computeExpectedVocabAtTheta,
  estimateAbility,
  estimateBookNewWordRatio,
  evaluatePlacementReadiness,
  inferFallbackBookProfile,
  isValidPlacementResult,
  pickNextPlacementQuestion,
  planNextBand,
  recommendBooks,
  type PlacementAnswerRecord,
  type PlacementBankData,
  type PlacementBookProfile,
} from '../placement/placement';

function makeSeededRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function makeMockBank16(): PlacementBankData {
  const meanings = [
    '苹果', '汽车', '学校', '河流', '朋友', '天空', '音乐', '森林', '城市', '书本',
    '经济', '实验', '结构', '政策', '机制', '趋势', '特征', '影响', '原则', '策略',
    '荒谬', '谨慎', '渗透', '阐述', '矛盾', '显著', '妥协', '脆弱', '苛刻', '辉煌',
    '裁定', '伪装', '厌恶', '温和', '敏捷', '顽固', '歧视', '蓬勃', '匮乏', '喧嚣',
  ];
  const poses = ['n.', 'v.', 'adj.', 'adv.'];

  let cum = 0;
  const bands = Array.from({ length: PLACEMENT_BAND_COUNT }, (_, idx) => {
    const band = idx + 1;
    const width = DEFAULT_BAND_WIDTHS[idx];
    cum += width;
    return {
      band,
      label: `频段 ${band}`,
      vocabCeil: cum,
      width,
      words: Array.from({ length: 32 }, (__, wIdx) => ({
        // 在每档内置一对形近词（conf...）用于验证形近干扰项提取
        w: wIdx === 0 ? `confir${band}a` : wIdx === 1 ? `confor${band}a` : `wordb${band}n${wIdx}`,
        p: `/w${band}/`,
        s: wIdx <= 1 ? 'v.' : poses[wIdx % poses.length],
        m: `${meanings[(band * 7 + wIdx) % meanings.length]}义项${band}_${wIdx}`,
      })),
    };
  });

  const makeHist = (peakBand: number): number[] =>
    Array.from({ length: 16 }, (_, i) => {
      const b = i + 1;
      const dist = Math.abs(b - peakBand);
      return dist <= 2 ? Math.max(10, 120 - dist * 40) : 0;
    });

  const bookProfiles: Record<string, PlacementBookProfile> = {
    'zhongkao-core': { targetBand: 3.8, minBand: 2, maxBand: 5, track: 'school', tier: 'core', bandCounts: makeHist(3) },
    'gaokao-core': { targetBand: 5.8, minBand: 4, maxBand: 7, track: 'school', tier: 'core', bandCounts: makeHist(6) },
    'cet4-core': { targetBand: 7.4, minBand: 5, maxBand: 9, track: 'college', tier: 'core', bandCounts: makeHist(7) },
    'cet6-core': { targetBand: 9.3, minBand: 7, maxBand: 11, track: 'college', tier: 'core', bandCounts: makeHist(9) },
    'kaoyan-core': { targetBand: 9.5, minBand: 7, maxBand: 11, track: 'college', tier: 'core', bandCounts: makeHist(10) },
    'ielts-core': { targetBand: 10.6, minBand: 8, maxBand: 13, track: 'abroad', tier: 'core', bandCounts: makeHist(11) },
    'toefl-core': { targetBand: 12.2, minBand: 9, maxBand: 14, track: 'abroad', tier: 'core', bandCounts: makeHist(12) },
    'gre-3000': { targetBand: 15.0, minBand: 12, maxBand: 16, track: 'abroad', tier: 'core', bandCounts: makeHist(15) },
    'it-coder': { targetBand: 8.8, minBand: 6, maxBand: 11, track: 'practical', tier: 'core', bandCounts: makeHist(9) },
  };

  return {
    version: 'test-v2',
    schemaVersion: 2,
    corpusCalibrated: true,
    bands,
    bookProfiles,
  };
}

const MOCK_CATALOG: DictBookMeta[] = [
  { id: 'starter-core', name: '精选入门', category: '精选入门', description: '', count: 36, file: '', builtIn: true },
  { id: 'zhongkao-core', name: '中考核心大纲词', category: '初中英语', description: '', count: 1418, file: '/dicts/zhongkao-core.json' },
  { id: 'gaokao-core', name: '高考真题高频核心', category: '高中英语', description: '', count: 689, file: '/dicts/gaokao-core.json' },
  { id: 'cet4-core', name: '四级精选核心', category: '大学四六级', description: '', count: 1679, file: '/dicts/cet4-core.json' },
  { id: 'cet6-core', name: '六级精选核心', category: '大学四六级', description: '', count: 1748, file: '/dicts/cet6-core.json' },
  { id: 'kaoyan-core', name: '考研英语核心词汇', category: '考研 · 专四专八', description: '', count: 3727, file: '/dicts/kaoyan-core.json' },
  { id: 'ielts-core', name: '雅思核心词汇（IELTS）', category: '出国留学', description: '', count: 3575, file: '/dicts/ielts-core.json' },
  { id: 'toefl-core', name: '托福核心词汇（TOEFL）', category: '出国留学', description: '', count: 4264, file: '/dicts/toefl-core.json' },
  { id: 'gre-3000', name: 'GRE 核心 3000 词', category: '出国留学', description: '', count: 3036, file: '/dicts/gre-3000.json' },
  { id: 'it-coder', name: '编程与计算机英语', category: '实用 · 职场编程', description: '', count: 1665, file: '/dicts/it-coder.json' },
];

describe('v2 climbing/backtracking adaptive engine', () => {
  it('starts at Band 1, injects look-ahead probes, carries credit forward, and accelerates on streaks', () => {
    const avail = Array.from({ length: 16 }, (_, i) => i + 1);
    const answers: PlacementAnswerRecord[] = [];

    // 第 1 题从 Band 1 起步
    let plan = planNextBand(answers, estimateAbility(answers), avail);
    expect(plan.band).toBe(1);
    expect(plan.phase).toBe('climbing');

    // 答对 2 题 Band 1 后，第 3 题应提前掺入 Band 2 探针
    answers.push(
      { word: 'w1', band: 1, outcome: 'correct' },
      { word: 'w2', band: 1, outcome: 'correct' }
    );
    plan = planNextBand(answers, estimateAbility(answers), avail);
    expect(plan.band).toBe(2);
    expect(plan.isLookAheadProbe).toBe(true);

    // 连续 8 题全对后，触发 accelerating 加速跳级探测
    for (let i = 0; i < 6; i++) {
      const p = planNextBand(answers, estimateAbility(answers), avail);
      answers.push({ word: `streak-${i}`, band: p.band, outcome: 'correct' });
    }
    const accelPlan = planNextBand(answers, estimateAbility(answers), avail);
    expect(accelPlan.phase).toBe('accelerating');
    expect(accelPlan.band).toBeGreaterThanOrEqual(4);
  });

  it('backtracks to verify lower bands immediately when a miss occurs on an upper band', () => {
    const avail = Array.from({ length: 16 }, (_, i) => i + 1);
    // 1 级只测了 2 题，就在 2 级探针上答错 -> 必须立即回退到 1 级验证基础
    const answers: PlacementAnswerRecord[] = [
      { word: 'a1', band: 1, outcome: 'correct' },
      { word: 'a2', band: 1, outcome: 'correct' },
      { word: 'b1', band: 2, outcome: 'wrong' },
    ];
    const plan = planNextBand(answers, estimateAbility(answers), avail);
    expect(plan.phase).toBe('backtracking');
    expect(plan.band).toBe(1);
  });

  it('produces identical ability estimates regardless of chosen learning track (zero prior bias)', () => {
    const bank = makeMockBank16();
    const answers: PlacementAnswerRecord[] = [
      { word: 'a', band: 2, outcome: 'correct' },
      { word: 'b', band: 5, outcome: 'correct' },
      { word: 'c', band: 7, outcome: 'correct' },
      { word: 'd', band: 9, outcome: 'unknown' },
      { word: 'e', band: 11, outcome: 'unknown' },
      { word: 'f', band: 8, outcome: 'wrong' },
    ];

    const estSchool = estimateAbility(answers, 'school', bank);
    const estAbroad = estimateAbility(answers, 'abroad', bank);
    const estAny = estimateAbility(answers, 'any', bank);

    expect(estSchool.theta).toBe(estAbroad.theta);
    expect(estSchool.estimatedVocab).toBe(estAbroad.estimatedVocab);
    expect(estSchool.estimatedVocab).toBe(estAny.estimatedVocab);
    expect(estSchool.vocabLow).toBeLessThanOrEqual(estSchool.estimatedVocab);
    expect(estSchool.vocabHigh).toBeGreaterThanOrEqual(estSchool.estimatedVocab);
  });

  it('raises dynamic guessing parameter c when learner guesses wrong instead of clicking unknown', () => {
    const honestAnswers: PlacementAnswerRecord[] = [
      { word: 'w1', band: 5, outcome: 'correct' },
      { word: 'w2', band: 8, outcome: 'unknown' },
      { word: 'w3', band: 9, outcome: 'unknown' },
      { word: 'w4', band: 10, outcome: 'unknown' },
      { word: 'w5', band: 11, outcome: 'unknown' },
    ];
    const guesserAnswers: PlacementAnswerRecord[] = [
      { word: 'w1', band: 5, outcome: 'correct' },
      { word: 'w2', band: 8, outcome: 'wrong' },
      { word: 'w3', band: 9, outcome: 'wrong' },
      { word: 'w4', band: 10, outcome: 'wrong' },
      { word: 'w5', band: 11, outcome: 'wrong' },
    ];

    const cHonest = computeDynamicGuessC(honestAnswers);
    const cGuesser = computeDynamicGuessC(guesserAnswers);
    expect(cHonest).toBeLessThan(0.11);
    expect(cGuesser).toBeGreaterThan(0.19);
  });

  it('never unlocks early finish before 30 rigorous verified questions and converges accurately across levels', () => {
    const bank = makeMockBank16();
    const avail = bank.bands.map((b) => b.band);

    for (const trueTheta of [3.0, 7.5, 11.5, 14.5]) {
      const rng = makeSeededRng(Math.round(trueTheta * 1000));
      const answers: PlacementAnswerRecord[] = [];
      let earlyUnlockedAt: number | null = null;

      while (answers.length < PLACEMENT_SAFETY_MAX_QUESTIONS) {
        const q = pickNextPlacementQuestion(bank, answers, 'any', rng);
        expect(q).not.toBeNull();
        if (!q) break;

        // 模拟真实概率型作答者（含轻微随机失误与偶尔蒙对）
        const pKnow = 1 / (1 + Math.exp(-0.85 * (trueTheta - q.band)));
        const u = rng();
        const outcome = u < pKnow ? 'correct' : u < pKnow + 0.1 ? 'wrong' : 'unknown';
        answers.push({ word: q.word, band: q.band, outcome });

        const est = estimateAbility(answers, 'any', bank);
        const ready = evaluatePlacementReadiness(answers, est, avail);
        if (answers.length < PLACEMENT_MIN_QUESTIONS_FOR_EARLY_STOP) {
          expect(ready.canFinishEarly).toBe(false);
        } else if (ready.canFinishEarly && earlyUnlockedAt === null) {
          earlyUnlockedAt = answers.length;
        }
        if (ready.shouldAutoFinish) break;
      }

      const finalEst = estimateAbility(answers, 'any', bank);
      const trueVocab = computeExpectedVocabAtTheta(trueTheta, DEFAULT_BAND_WIDTHS);
      expect(Math.abs(finalEst.theta - trueTheta)).toBeLessThan(1.3);
      expect(Math.abs(finalEst.estimatedVocab - trueVocab)).toBeLessThan(2200);
      expect(earlyUnlockedAt === null || earlyUnlockedAt >= PLACEMENT_MIN_QUESTIONS_FOR_EARLY_STOP).toBe(true);
    }
  });

  it('avoids recently tested words across retakes and produces 4 unique distractors', () => {
    const bank = makeMockBank16();
    const rng = makeSeededRng(123);
    const firstRunWords = new Set<string>();
    const answers1: PlacementAnswerRecord[] = [];

    for (let i = 0; i < 15; i++) {
      const q = pickNextPlacementQuestion(bank, answers1, 'any', rng);
      expect(q).not.toBeNull();
      if (!q) break;
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options.map((o) => o.meaning)).size).toBe(4);
      firstRunWords.add(q.word.toLowerCase());
      answers1.push({ word: q.word, band: q.band, outcome: i < 8 ? 'correct' : 'unknown' });
    }

    // 第二次重测传入 recentWords，前 15 题不应重复第一次出现过的词
    const answers2: PlacementAnswerRecord[] = [];
    for (let i = 0; i < 15; i++) {
      const q = pickNextPlacementQuestion(bank, answers2, 'any', makeSeededRng(456 + i), firstRunWords);
      expect(q).not.toBeNull();
      if (!q) break;
      expect(firstRunWords.has(q.word.toLowerCase())).toBe(false);
      answers2.push({ word: q.word, band: q.band, outcome: i < 8 ? 'correct' : 'unknown' });
    }
  });
});

describe('v2 histogram book recommendation & backward compatibility', () => {
  it('computes real histogram new-word ratio and picks comfort-zone book in chosen track', () => {
    const bank = makeMockBank16();
    const cet4RatioForHighSchooler = estimateBookNewWordRatio(6.0, bank.bookProfiles['cet4-core']);
    const greRatioForHighSchooler = estimateBookNewWordRatio(6.0, bank.bookProfiles['gre-3000']);
    expect(cet4RatioForHighSchooler).toBeLessThan(greRatioForHighSchooler);
    expect(greRatioForHighSchooler).toBeGreaterThan(80);

    const recs = recommendBooks({
      theta: 6.5,
      scaleMax: 16,
      track: 'college',
      catalog: MOCK_CATALOG,
      bookProfiles: bank.bookProfiles,
    });

    expect(recs.length).toBeGreaterThanOrEqual(2);
    expect(recs[0].role).toBe('primary');
    expect(recs[0].book.id).toBe('cet4-core');
    expect(recs.some((r) => r.book.id === 'starter-core')).toBe(false);
  });

  it('activates bridge book + target stretch when track new-word ratio exceeds 70%', () => {
    const bank = makeMockBank16();
    const recs = recommendBooks({
      theta: 3.5,
      scaleMax: 16,
      track: 'abroad',
      catalog: MOCK_CATALOG,
      bookProfiles: bank.bookProfiles,
    });

    expect(recs[0].role).toBe('primary');
    expect(recs[0].badge).toBe('衔接首选');
    const stretch = recs.find((r) => r.role === 'stretch');
    expect(stretch?.book.id).toBe('ielts-core');
  });

  it('gracefully recommends newly added future books and supports legacy v1 scaleMax=8 results', () => {
    const futureBook: DictBookMeta = {
      id: 'coca-toefl-2026',
      name: 'COCA 托福高频核心词',
      category: '出国留学',
      description: '全新导入词书',
      count: 2200,
      file: '/dicts/coca-toefl-2026.json',
    };
    const inferred = inferFallbackBookProfile(futureBook);
    expect(inferred.track).toBe('abroad');
    expect(inferred.targetBand).toBeGreaterThanOrEqual(11);

    // 旧版 v1 结果（scaleMax 未填，theta=4.0 相当于四级水平）仍可无缝换算推荐
    const bank = makeMockBank16();
    const legacyRecs = recommendBooks({
      theta: 4.0,
      scaleMax: 8,
      track: 'college',
      catalog: MOCK_CATALOG,
      bookProfiles: bank.bookProfiles,
    });
    expect(legacyRecs.length).toBeGreaterThanOrEqual(2);
    expect(['cet4-core', 'cet6-core']).toContain(legacyRecs[0].book.id);

    const built = buildPlacementResult({
      answers: Array.from({ length: 32 }, (_, i) => ({
        word: `w${i}`,
        band: (i % 8) + 3,
        outcome: i % 3 === 0 ? 'unknown' : 'correct',
      })),
      track: 'college',
      recommendations: legacyRecs,
      bank,
    });
    expect(isValidPlacementResult(built)).toBe(true);
    expect(built.scaleMax).toBe(16);
    expect(built.vocabLow).toBeLessThanOrEqual(built.estimatedVocab);
    expect(built.vocabHigh).toBeGreaterThanOrEqual(built.estimatedVocab);
  });
});
