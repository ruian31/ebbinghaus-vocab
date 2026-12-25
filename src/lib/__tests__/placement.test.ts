import { describe, expect, it } from 'vitest';
import type { DictBookMeta } from '../../types/vocab';
import {
  PLACEMENT_MAX_QUESTIONS,
  PLACEMENT_MIN_QUESTIONS,
  buildPlacementResult,
  estimateAbility,
  estimateVocabFromTheta,
  inferFallbackBookProfile,
  isValidPlacementResult,
  pickNextPlacementQuestion,
  recommendBooks,
  shouldStopPlacement,
  type PlacementAnswerRecord,
  type PlacementBankData,
  type PlacementBookProfile,
} from '../placement';

function makeSeededRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function makeMockBank(): PlacementBankData {
  const meanings = [
    '苹果', '汽车', '学校', '河流', '朋友', '天空', '音乐', '森林', '城市', '书本',
    '经济', '实验', '结构', '政策', '机制', '趋势', '特征', '影响', '原则', '策略',
    '荒谬', '谨慎', '渗透', '阐述', '矛盾', '显著', '妥协', '脆弱', '苛刻', '辉煌',
    '裁定', '伪装', '厌恶', '温和', '敏捷', '顽固', '歧视', '蓬勃', '匮乏', '喧嚣',
  ];

  const bands = Array.from({ length: 8 }, (_, idx) => {
    const band = idx + 1;
    return {
      band,
      label: `阶梯 ${band}`,
      vocabEstimate: band * 1500,
      words: Array.from({ length: 20 }, (__, wIdx) => ({
        w: `wordb${band}n${wIdx}`,
        p: `/w${band}/`,
        s: wIdx % 2 === 0 ? 'n.' : 'v.',
        m: `${meanings[(band * 5 + wIdx) % meanings.length]}释义${band}_${wIdx}`,
      })),
    };
  });

  const bookProfiles: Record<string, PlacementBookProfile> = {
    'zhongkao-core': { targetBand: 2.3, minBand: 1.5, maxBand: 2.5, track: 'school', tier: 'core' },
    'gaokao-core': { targetBand: 3.3, minBand: 2.5, maxBand: 3.5, track: 'school', tier: 'core' },
    'cet4-core': { targetBand: 4.0, minBand: 3.0, maxBand: 4.2, track: 'college', tier: 'core' },
    'cet6-core': { targetBand: 5.0, minBand: 3.5, maxBand: 5.2, track: 'college', tier: 'core' },
    'kaoyan-core': { targetBand: 5.3, minBand: 3.5, maxBand: 5.5, track: 'college', tier: 'core' },
    'ielts-core': { targetBand: 6.0, minBand: 4.0, maxBand: 6.2, track: 'abroad', tier: 'core' },
    'toefl-core': { targetBand: 6.8, minBand: 4.5, maxBand: 7.0, track: 'abroad', tier: 'core' },
    'gre-3000': { targetBand: 8.0, minBand: 6.0, maxBand: 8.0, track: 'abroad', tier: 'core' },
    'it-coder': { targetBand: 4.7, minBand: 3.0, maxBand: 5.0, track: 'practical', tier: 'core' },
  };

  return {
    version: 'test-v1',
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

describe('placement adaptive engine', () => {
  it('converges accurately near simulated learner true ability within 20-50 questions', () => {
    const bank = makeMockBank();

    for (const trueTheta of [2.1, 4.4, 6.9]) {
      const rng = makeSeededRng(Math.round(trueTheta * 100));
      const answers: PlacementAnswerRecord[] = [];

      while (answers.length < PLACEMENT_MAX_QUESTIONS) {
        const q = pickNextPlacementQuestion(bank, answers, 'any', rng);
        expect(q).not.toBeNull();
        if (!q) break;

        // Deterministic noisy oracle: knows word if band <= trueTheta
        const outcome = q.band <= trueTheta ? 'correct' : 'unknown';
        answers.push({ word: q.word, band: q.band, outcome });

        const est = estimateAbility(answers, 'any');
        if (shouldStopPlacement(answers, est)) break;
      }

      const finalEst = estimateAbility(answers, 'any');
      expect(answers.length).toBeGreaterThanOrEqual(PLACEMENT_MIN_QUESTIONS);
      expect(answers.length).toBeLessThanOrEqual(PLACEMENT_MAX_QUESTIONS);
      expect(Math.abs(finalEst.theta - trueTheta)).toBeLessThan(1.0);
    }
  });

  it('produces 4 distinct options without repeating previously asked words', () => {
    const bank = makeMockBank();
    const rng = makeSeededRng(7);
    const answers: PlacementAnswerRecord[] = [];
    const seen = new Set<string>();

    for (let i = 0; i < 25; i++) {
      const q = pickNextPlacementQuestion(bank, answers, 'college', rng);
      expect(q).not.toBeNull();
      if (!q) break;
      expect(seen.has(q.word)).toBe(false);
      seen.add(q.word);

      expect(q.options).toHaveLength(4);
      expect(q.options.filter((o) => o.isCorrect)).toHaveLength(1);
      const uniqueMeanings = new Set(q.options.map((o) => o.meaning));
      expect(uniqueMeanings.size).toBe(4);

      answers.push({ word: q.word, band: q.band, outcome: i % 2 === 0 ? 'correct' : 'wrong' });
    }
  });

  it('maps theta monotonically to smooth vocabulary estimates', () => {
    const v1 = estimateVocabFromTheta(1.0);
    const v3 = estimateVocabFromTheta(3.0);
    const v5 = estimateVocabFromTheta(5.0);
    const v8 = estimateVocabFromTheta(8.0);
    expect(v1).toBe(500);
    expect(v3).toBe(3500);
    expect(v5).toBe(6500);
    expect(v8).toBe(14500);
    expect(v1).toBeLessThan(v3);
    expect(v3).toBeLessThan(v5);
    expect(v5).toBeLessThan(v8);
  });
});

describe('recommendBooks & extensibility', () => {
  it('recommends track-aligned Zone-of-Proximal-Development book as primary and excludes starter-core', () => {
    const bank = makeMockBank();
    const recs = recommendBooks({
      theta: 3.5,
      track: 'college',
      catalog: MOCK_CATALOG,
      bookProfiles: bank.bookProfiles,
    });

    expect(recs.length).toBeGreaterThanOrEqual(2);
    expect(recs.some((r) => r.book.id === 'starter-core')).toBe(false);
    expect(recs[0].role).toBe('primary');
    expect(recs[0].book.id).toBe('cet4-core');
    // No duplicate book IDs
    expect(new Set(recs.map((r) => r.book.id)).size).toBe(recs.length);
  });

  it('activates bridge book + target stretch when user track is far above tested level', () => {
    const bank = makeMockBank();
    const recs = recommendBooks({
      theta: 1.9,
      track: 'abroad',
      catalog: MOCK_CATALOG,
      bookProfiles: bank.bookProfiles,
    });

    expect(recs[0].role).toBe('primary');
    expect(recs[0].badge).toBe('衔接首选');
    expect(recs[0].targetBand).toBeLessThan(4.5);

    const stretch = recs.find((r) => r.role === 'stretch');
    expect(stretch).toBeDefined();
    expect(stretch?.book.id).toBe('ielts-core');
  });

  it('gracefully recommends newly added future books even without precomputed bookProfiles', () => {
    const futureBook: DictBookMeta = {
      id: 'coca-20000-core',
      name: 'COCA 托福学术核心 2000 词',
      category: '出国留学',
      description: '全新导入的海外学术词书',
      count: 2000,
      file: '/dicts/coca-20000-core.json',
    };

    const inferred = inferFallbackBookProfile(futureBook);
    expect(inferred.track).toBe('abroad');
    expect(inferred.targetBand).toBeGreaterThanOrEqual(6.5);

    const recs = recommendBooks({
      theta: 6.2,
      track: 'abroad',
      catalog: [futureBook],
      bookProfiles: {},
    });
    expect(recs).toHaveLength(1);
    expect(recs[0].book.id).toBe('coca-20000-core');
  });

  it('penalizes books already heavily mastered so user progresses naturally', () => {
    const bank = makeMockBank();
    const recs = recommendBooks({
      theta: 3.6,
      track: 'college',
      catalog: MOCK_CATALOG,
      bookProfiles: bank.bookProfiles,
      progressByBook: {
        'cet4-core': { total: 1000, learned: 950, mastered: 900 },
      },
    });

    expect(recs[0].book.id).not.toBe('cet4-core');
    expect(['cet6-core', 'kaoyan-core']).toContain(recs[0].book.id);
  });

  it('builds and validates serializable PlacementResult cleanly', () => {
    const bank = makeMockBank();
    const answers: PlacementAnswerRecord[] = Array.from({ length: 20 }, (_, i) => ({
      word: `w${i}`,
      band: (i % 4) + 2,
      outcome: i % 3 === 0 ? 'unknown' : 'correct',
    }));
    const recs = recommendBooks({
      theta: 4.1,
      track: 'college',
      catalog: MOCK_CATALOG,
      bookProfiles: bank.bookProfiles,
    });
    const result = buildPlacementResult({
      answers,
      track: 'college',
      recommendations: recs,
      testedAt: 1735000000000,
    });

    expect(isValidPlacementResult(result)).toBe(true);
    expect(result.questionCount).toBe(20);
    expect(result.bandStats.length).toBeGreaterThan(0);
    expect(result.recommendedBookIds).toEqual(recs.map((r) => r.book.id));
    expect(isValidPlacementResult({ version: 1, testedAt: 0 })).toBe(false);
  });
});
