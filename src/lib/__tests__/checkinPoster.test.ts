import { describe, expect, it } from 'vitest';
import type { ReviewLog, WordItem } from '../../types/vocab';
import {
  DEFAULT_POSTER_SITE_URL,
  buildCheckinPosterData,
  condensePosterMeaning,
  getPosterAchievementTitle,
  resolvePosterSiteUrl,
} from '../poster/checkinPoster';
import { getDateKey } from '../learning/ebbinghaus';
import { encodeQrMatrix } from '../poster/qrMatrix';

function makeWord(overrides: Partial<WordItem> & { id: string; word: string }): WordItem {
  const now = Date.now();
  return {
    phonetic: '/test/',
    pos: 'adj.',
    meaning: 'adj. 短暂的；瞬息的（书面）',
    example: 'Life is ephemeral.',
    exampleCn: '生命是短暂的。',
    bookIds: ['kaoyan'],
    stage: 1,
    ease: 1,
    stabilityHours: 24,
    nextReviewAt: now + 24 * 3600 * 1000,
    lastReviewedAt: now - 3600 * 1000,
    reviewCount: 1,
    lapseCount: 0,
    inSessionRetry: false,
    status: 'learning',
    createdAt: now - 72 * 3600 * 1000,
    updatedAt: now,
    ...overrides,
  };
}

function makeLog(overrides: Partial<ReviewLog> & { id: string; wordId: string; reviewedAt: number }): ReviewLog {
  return {
    rating: 3,
    prevStage: 0,
    nextStage: 1,
    dateKey: getDateKey(overrides.reviewedAt),
    ...overrides,
  };
}

describe('encodeQrMatrix', () => {
  it('selects proper QR version (V1~V4) and embeds valid finder & ECC-L mask 0 format bits', () => {
    const v1 = encodeQrMatrix('https://a.co');
    expect(v1.version).toBe(1);
    expect(v1.size).toBe(21);

    const v3 = encodeQrMatrix('https://app.ebbinghaus-vocab.workers.dev');
    expect(v3.version).toBe(3);
    expect(v3.size).toBe(29);

    // 左上、右上、左下定位符中心必须为深色模块
    expect(v3.grid[3][3]).toBe(1);
    expect(v3.grid[3][v3.size - 4]).toBe(1);
    expect(v3.grid[v3.size - 4][3]).toBe(1);
    // 固定暗模块 (size - 8, 8)
    expect(v3.grid[v3.size - 8][8]).toBe(1);

    // 验证 ISO/IEC 18004 ECC-L + Mask 0 格式信息 (0x77c4 = 111011111000100)
    const tlCoords: readonly [number, number][] = [
      [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
      [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
    ];
    let reconstructed = 0;
    for (const [r, c] of tlCoords) {
      reconstructed = (reconstructed << 1) | v3.grid[r][c];
    }
    expect(reconstructed).toBe(0x77c4);
  });

  it('safely handles empty or oversized URLs without throwing', () => {
    const fallback = encodeQrMatrix('   ');
    expect(fallback.size).toBe(29);

    const longUrl = `https://example.com/${'a'.repeat(150)}`;
    const capped = encodeQrMatrix(longUrl);
    expect(capped.version).toBe(4);
    expect(capped.size).toBe(33);
  });
});

describe('resolvePosterSiteUrl & condensePosterMeaning', () => {
  it('prefers public env URL and ignores localhost or LAN runtime origins', () => {
    expect(
      resolvePosterSiteUrl({
        envSiteUrl: 'https://vocab.example.com///',
        runtimeOrigin: 'http://localhost:5173',
      })
    ).toBe('https://vocab.example.com');

    expect(
      resolvePosterSiteUrl({
        envSiteUrl: '',
        envRemoteBaseUrl: '',
        runtimeOrigin: 'http://192.168.1.25:5173',
      })
    ).toBe(DEFAULT_POSTER_SITE_URL);

    expect(
      resolvePosterSiteUrl({
        envSiteUrl: '',
        envRemoteBaseUrl: '',
        runtimeOrigin: 'https://study.myvocab.app/',
      })
    ).toBe('https://study.myvocab.app');
  });

  it('cleans POS prefix, parentheses, and truncates overly long Chinese meanings', () => {
    expect(condensePosterMeaning('adj. 短暂的（文学）；转瞬即逝的')).toBe('短暂的');
    expect(condensePosterMeaning('vt. 使彻底改变并且焕然一新')).toBe('使彻底改变并…');
  });
});

describe('buildCheckinPosterData', () => {
  it('builds daily check-in mode with 28-day heatmap, book progress, and highlight words', () => {
    const now = new Date(2026, 11, 24, 15, 0, 0).getTime();
    const yesterday = new Date(2026, 11, 23, 21, 0, 0).getTime();

    const words: WordItem[] = [
      makeWord({
        id: 'w1',
        word: 'ephemeral',
        meaning: 'adj. 短暂的；瞬息的',
        status: 'mastered',
        bookIds: ['kaoyan'],
        lastReviewedAt: now - 10 * 60 * 1000,
      }),
      makeWord({
        id: 'w2',
        word: 'resilient',
        meaning: 'adj. 有韧性的；能迅速恢复的',
        status: 'learning',
        bookIds: ['kaoyan'],
        lastReviewedAt: now - 5 * 60 * 1000,
      }),
      makeWord({
        id: 'w3',
        word: 'ignored-other-book',
        meaning: 'n. 其他词书单词',
        status: 'new',
        bookIds: ['cet4'],
        lastReviewedAt: null,
      }),
    ];

    const logs: ReviewLog[] = [
      makeLog({ id: 'l0', wordId: 'w1', reviewedAt: yesterday, prevStage: 0, nextStage: 1 }),
      makeLog({ id: 'l1', wordId: 'w1', reviewedAt: now - 10 * 60 * 1000, prevStage: 1, nextStage: 2 }),
      makeLog({ id: 'l2', wordId: 'w2', reviewedAt: now - 5 * 60 * 1000, prevStage: 0, nextStage: 1 }),
      // 已撤销墓碑记录应被忽略
      makeLog({
        id: 'l3',
        wordId: 'w3',
        reviewedAt: now - 2 * 60 * 1000,
        prevStage: 0,
        nextStage: 1,
        deleted: true,
      }),
    ];

    const data = buildCheckinPosterData({
      words,
      logs,
      activeBookId: 'kaoyan',
      activeBookName: '考研核心词',
      now,
      siteUrl: 'https://vocab.test',
    });

    expect(data.mode).toBe('daily');
    expect(data.dateKey).toBe('2026-12-24');
    expect(data.streakDays).toBe(2);
    expect(data.todayWords).toBe(2);
    expect(data.todayNewWords).toBe(1);
    expect(data.todayReviewWords).toBe(1);
    expect(data.todayActions).toBe(2);
    // kaoyan 词书 2 词中掌握 1 词 -> 50%
    expect(data.bookProgressPct).toBe(50);
    expect(data.heatmap28).toHaveLength(28);
    expect(data.activeDays28).toBe(2);
    expect(data.highlightWords.map((w) => w.word)).toEqual(['resilient', 'ephemeral']);
    expect(data.highlightWords[0].meaning).toBe('有韧性的');
    expect(data.siteUrl).toBe('https://vocab.test');
  });

  it('switches automatically to achievement mode when no words were reviewed today', () => {
    const now = new Date(2026, 11, 24, 10, 0, 0).getTime();
    const yesterday = new Date(2026, 11, 23, 22, 0, 0).getTime();

    const words: WordItem[] = [
      makeWord({
        id: 'w1',
        word: 'lucid',
        meaning: 'adj. 清晰易懂的',
        status: 'mastered',
        lastReviewedAt: yesterday,
      }),
    ];
    const logs: ReviewLog[] = [
      makeLog({ id: 'l1', wordId: 'w1', reviewedAt: yesterday, prevStage: 0, nextStage: 1 }),
    ];

    const data = buildCheckinPosterData({
      words,
      logs,
      activeBookId: 'all',
      activeBookName: '全部词书',
      now,
    });

    expect(data.mode).toBe('achievement');
    expect(data.todayWords).toBe(0);
    expect(data.streakDays).toBe(1);
    expect(data.masteredWords).toBe(1);
    expect(data.highlightWords.map((w) => w.word)).toEqual(['lucid']);
  });

  it('assigns tiered achievement titles by streak and mastery', () => {
    expect(getPosterAchievementTitle(0, 0)).toBe('✦ 开启记忆之旅');
    expect(getPosterAchievementTitle(7, 50)).toBe('✦ 习惯养成进阶中');
    expect(getPosterAchievementTitle(14, 200)).toBe('✦ 记忆曲线掌控者');
    expect(getPosterAchievementTitle(30, 500)).toBe('✦ 长期记忆领航员');
    expect(getPosterAchievementTitle(100, 1200)).toBe('✦ 百日抗遗忘大师');
  });
});
