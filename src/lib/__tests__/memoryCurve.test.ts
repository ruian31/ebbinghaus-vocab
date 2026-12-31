import { describe, expect, it } from 'vitest';
import type { WordItem } from '../../types/vocab';
import { HOUR_MS } from '../learning/ebbinghaus';
import {
  buildMemoryCurveBatchOptions,
  buildMemoryCurveModel,
  classifyMemoryZone,
  curveTToRetention,
  formatWordReviewHint,
  MEMORY_CURVE_CLUSTER_THRESHOLD,
  resolveMemoryCurveBatchSelection,
  retentionToCurveT,
} from '../learning/memoryCurve';

const BASE_NOW = new Date(2026, 11, 29, 14, 0, 0).getTime();

function makeWord(overrides: Partial<WordItem> = {}): WordItem {
  return {
    id: 'w-1',
    word: 'resilient',
    phonetic: '/rɪˈzɪliənt/',
    pos: 'adj.',
    meaning: '有韧性的',
    example: '',
    exampleCn: '',
    stage: 1,
    ease: 1.0,
    stabilityHours: 24,
    nextReviewAt: BASE_NOW + 12 * HOUR_MS,
    lastReviewedAt: BASE_NOW - 4 * HOUR_MS,
    reviewCount: 1,
    lapseCount: 0,
    inSessionRetry: false,
    status: 'learning',
    createdAt: BASE_NOW - 24 * HOUR_MS,
    updatedAt: BASE_NOW - 4 * HOUR_MS,
    ...overrides,
  };
}

describe('memoryCurve pure model', () => {
  it('returns empty mode when no tracked words exist and counts directly mastered words separately', () => {
    const words: WordItem[] = [
      makeWord({ id: 'new-1', status: 'new', lastReviewedAt: null, nextReviewAt: 0 }),
      makeWord({
        id: 'master-1',
        status: 'mastered',
        nextReviewAt: 0,
        inSessionRetry: false,
      }),
      makeWord({ id: 'del-1', deleted: true }),
    ];

    const model = buildMemoryCurveModel(words, BASE_NOW);
    expect(model.mode).toBe('empty');
    expect(model.totalTracked).toBe(0);
    expect(model.directlyMasteredCount).toBe(1);
    expect(model.defaultSelection).toBeNull();
  });

  it('uses single-dot mode up to threshold and spreads words with identical retention', () => {
    const words: WordItem[] = [
      // 高保持率词
      makeWord({
        id: 'safe-1',
        word: 'eloquent',
        stabilityHours: 48,
        lastReviewedAt: BASE_NOW - 2 * HOUR_MS,
      }),
      // 3 个同为本轮巩固中的词（estimateRetention 均为 35）
      makeWord({
        id: 'retry-1',
        word: 'ambiguous',
        inSessionRetry: true,
        nextReviewAt: BASE_NOW,
      }),
      makeWord({
        id: 'retry-2',
        word: 'ephemeral',
        inSessionRetry: true,
        nextReviewAt: BASE_NOW,
      }),
      makeWord({
        id: 'retry-3',
        word: 'volatile',
        inSessionRetry: true,
        nextReviewAt: BASE_NOW,
      }),
    ];

    const model = buildMemoryCurveModel(words, BASE_NOW);
    expect(model.mode).toBe('dots');
    expect(model.totalTracked).toBe(4);
    expect(model.zoneCounts).toEqual({ safe: 1, mid: 0, danger: 3 });

    const retryEntries = model.words.filter((e) => e.word.inSessionRetry);
    const uniqueCurveTs = new Set(retryEntries.map((e) => Number(e.curveT.toFixed(4))));
    expect(uniqueCurveTs.size).toBe(3);

    // 默认选中清晰度最低、最需关注的词
    expect(model.defaultSelection).toEqual({
      kind: 'word',
      wordId: model.words[model.words.length - 1].word.id,
    });
  });

  it('switches automatically to cluster bubble mode above threshold and focuses danger cluster first', () => {
    const total = MEMORY_CURVE_CLUSTER_THRESHOLD + 12;
    const words: WordItem[] = [];

    for (let i = 0; i < total; i++) {
      const isDanger = i < 6;
      const isMid = i >= 6 && i < 16;
      words.push(
        makeWord({
          id: `w-${i}`,
          word: `word${String(i).padStart(2, '0')}`,
          stabilityHours: isDanger ? 8 : isMid ? 16 : 72,
          lastReviewedAt: isDanger
            ? BASE_NOW - 28 * HOUR_MS
            : isMid
            ? BASE_NOW - 18 * HOUR_MS
            : BASE_NOW - 4 * HOUR_MS,
          nextReviewAt: isDanger ? BASE_NOW - 2 * HOUR_MS : BASE_NOW + 12 * HOUR_MS,
        })
      );
    }

    const model = buildMemoryCurveModel(words, BASE_NOW);
    expect(model.mode).toBe('clusters');
    expect(model.totalTracked).toBe(total);
    expect(model.clusters).toHaveLength(6);

    const sumClusterCounts = model.clusters.reduce((acc, c) => acc + c.count, 0);
    expect(sumClusterCounts).toBe(total);

    // 默认选中快要忘了区域内的气泡
    expect(model.defaultSelection?.kind).toBe('cluster');
    const selectedCluster = model.clusters.find(
      (c) =>
        model.defaultSelection?.kind === 'cluster' &&
        c.id === model.defaultSelection.clusterId
    );
    expect(selectedCluster?.zone).toBe('danger');
    expect((selectedCluster?.count ?? 0) > 0).toBe(true);

    // 桶内按清晰度从低到高排序，确保点击抢救时先背最急的词
    if (selectedCluster && selectedCluster.words.length > 1) {
      for (let i = 1; i < selectedCluster.words.length; i++) {
        expect(selectedCluster.words[i].retention).toBeGreaterThanOrEqual(
          selectedCluster.words[i - 1].retention
        );
      }
    }
  });

  it('keeps curve mapping monotonic and invertible across retention range', () => {
    expect(classifyMemoryZone(80)).toBe('safe');
    expect(classifyMemoryZone(60)).toBe('mid');
    expect(classifyMemoryZone(35)).toBe('danger');

    const tHigh = retentionToCurveT(90);
    const tMid = retentionToCurveT(60);
    const tLow = retentionToCurveT(25);
    expect(tHigh).toBeLessThan(tMid);
    expect(tMid).toBeLessThan(tLow);

    expect(Math.round(curveTToRetention(tMid))).toBe(60);
  });

  it('formats human-friendly review hints for retry, overdue, due, and upcoming words', () => {
    expect(formatWordReviewHint(makeWord({ inSessionRetry: true }), BASE_NOW)).toBe(
      '本轮待巩固'
    );
    expect(
      formatWordReviewHint(
        makeWord({ nextReviewAt: BASE_NOW - 30 * HOUR_MS }),
        BASE_NOW
      )
    ).toBe('已逾期 1 天');
    expect(
      formatWordReviewHint(
        makeWord({ nextReviewAt: BASE_NOW - 2 * HOUR_MS }),
        BASE_NOW
      )
    ).toBe('现在可复习');
    expect(
      formatWordReviewHint(
        makeWord({ nextReviewAt: BASE_NOW + 0.5 * HOUR_MS }),
        BASE_NOW
      )
    ).toBe('1小时内复习');
    expect(
      formatWordReviewHint(
        makeWord({ nextReviewAt: BASE_NOW + 6 * HOUR_MS }),
        BASE_NOW
      )
    ).toBe('6小时后复习');
  });

  it('builds dynamic batch options and hides selector when list is small', () => {
    expect(buildMemoryCurveBatchOptions(0)).toEqual([]);
    expect(buildMemoryCurveBatchOptions(6)).toEqual([]);
    expect(buildMemoryCurveBatchOptions(10)).toEqual([]);

    expect(buildMemoryCurveBatchOptions(14)).toEqual([
      { value: 10, count: 10, label: '10' },
      { value: 'all', count: 14, label: '全部' },
    ]);

    expect(buildMemoryCurveBatchOptions(29)).toEqual([
      { value: 10, count: 10, label: '10' },
      { value: 20, count: 20, label: '20' },
      { value: 'all', count: 29, label: '全部' },
    ]);

    expect(buildMemoryCurveBatchOptions(100)).toEqual([
      { value: 10, count: 10, label: '10' },
      { value: 20, count: 20, label: '20' },
      { value: 30, count: 30, label: '30' },
      { value: 50, count: 50, label: '50' },
      { value: 'all', count: 100, label: '全部' },
    ]);
  });

  it('resolves preferred batch size with graceful fallback to all when list is shorter', () => {
    expect(resolveMemoryCurveBatchSelection(20, 6)).toEqual({
      options: [],
      selection: 'all',
      count: 6,
    });

    // 偏好 20，但当前列表只有 14 词 -> 自动落到「全部」(14)
    expect(resolveMemoryCurveBatchSelection(20, 14)).toMatchObject({
      selection: 'all',
      count: 14,
    });

    // 偏好 20，列表 29 词 -> 保持 20
    expect(resolveMemoryCurveBatchSelection(20, 29)).toMatchObject({
      selection: 20,
      count: 20,
    });

    // 偏好 30，列表 100 词 -> 保持 30；切回 29 词时自动回落到「全部」(29)
    expect(resolveMemoryCurveBatchSelection(30, 100)).toMatchObject({
      selection: 30,
      count: 30,
    });
    expect(resolveMemoryCurveBatchSelection(30, 29)).toMatchObject({
      selection: 'all',
      count: 29,
    });

    // 显式选择「全部」
    expect(resolveMemoryCurveBatchSelection('all', 100)).toMatchObject({
      selection: 'all',
      count: 100,
    });
  });
});
