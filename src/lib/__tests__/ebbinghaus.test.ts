import { describe, expect, it } from 'vitest';
import type { WordItem } from '../../types/vocab';
import {
  DEFAULT_SETTINGS,
  FORGOT_RETRY_STEPS,
  FUZZY_RETRY_STEPS,
  HOUR_MS,
  INTERVAL_PRESETS,
  buildAheadReviewQueue,
  buildExtraDueReviewQueue,
  buildTodayQueue,
  computeNextReviewAt,
  computeSessionProgress,
  estimateRetention,
  getDailyNewWordCap,
  getDateKey,
  getMsUntilNextStudyDay,
  getRetryProgress,
  getStudyDayStart,
  insertBackIntoQueue,
  isWordDirectlyMastered,
  isWordDueForStudy,
  markWordAsMastered,
  parseReviewIntervals,
  reconcileActiveExtraQueue,
  restorePersistedExtraQueue,
  restoreWordProgressFromSnapshot,
  scheduleNextReview,
  unmarkWordMastered,
  willRatingRequeue,
} from '../learning/ebbinghaus';

function makeWord(overrides: Partial<WordItem> = {}): WordItem {
  const now = 1_700_000_000_000;
  return {
    id: 'w-1',
    word: 'persistent',
    phonetic: '/pəˈsɪstənt/',
    pos: 'adj.',
    meaning: '坚持不懈的',
    example: 'He was persistent.',
    exampleCn: '他坚持不懈。',
    stage: 0,
    ease: 1.0,
    stabilityHours: 12,
    nextReviewAt: 0,
    lastReviewedAt: null,
    reviewCount: 0,
    lapseCount: 0,
    inSessionRetry: false,
    status: 'new',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('parseReviewIntervals', () => {
  it('按小时排序，保留重复间隔，兼容中英文逗号、空格和省略单位的天数', () => {
    expect(parseReviewIntervals(' 2，12H 1d, .5D\n1h, 1.5d ')).toEqual([1, 12, 12, 24, 36, 48]);
  });

  it('拒绝空列表、无效单位、过短间隔和不完整数字，不丢弃错误项后继续保存', () => {
    for (const input of ['  ,，', '12h 1x 3d', '1d 0.5h', '2d -1d', '1.2.3d', '9'.repeat(310)]) {
      expect(parseReviewIntervals(input)).toBeNull();
    }
  });
});

describe('Ebbinghaus adaptive scheduler', () => {
  const now = 1_700_000_000_000;
  const standard = INTERVAL_PRESETS.standard.hours;

  it('requeues word into current session on Forgot (1) with 3-step stepped consolidation', () => {
    const w = makeWord({ stage: 4, status: 'learning', ease: 1.0 });
    const forgot = scheduleNextReview(w, 1, standard, now);
    expect(forgot.requeueOffset).toBe(3);
    expect(forgot.updatedWord.inSessionRetry).toBe(true);
    expect(forgot.updatedWord.retryRemaining).toBe(FORGOT_RETRY_STEPS);
    expect(forgot.updatedWord.retryTarget).toBe(FORGOT_RETRY_STEPS);
    expect(forgot.updatedWord.stage).toBe(1);
    expect(forgot.updatedWord.lapseCount).toBe(1);
    expect(forgot.updatedWord.ease).toBeLessThan(1.0);

    // 第 1 次记得：1/3，间隔拉远到 +6
    const step1 = scheduleNextReview(forgot.updatedWord, 3, standard, now + 60_000);
    expect(step1.requeueOffset).toBe(6);
    expect(step1.updatedWord.inSessionRetry).toBe(true);
    expect(getRetryProgress(step1.updatedWord)).toEqual({ remaining: 2, target: 3, done: 1 });

    // 第 2 次记得：2/3，间隔拉远到 +12/队尾
    const step2 = scheduleNextReview(step1.updatedWord, 3, standard, now + 120_000);
    expect(step2.requeueOffset).toBe(12);
    expect(step2.updatedWord.inSessionRetry).toBe(true);
    expect(getRetryProgress(step2.updatedWord)).toEqual({ remaining: 1, target: 3, done: 2 });

    // 若中途再点忘记，进度归零重计 3 次
    const relapse = scheduleNextReview(step2.updatedWord, 1, standard, now + 150_000);
    expect(relapse.updatedWord.retryRemaining).toBe(3);
    expect(relapse.updatedWord.retryTarget).toBe(3);

    // 第 3 次记得：真正毕业进入跨天艾宾浩斯周期
    const step3 = scheduleNextReview(step2.updatedWord, 3, standard, now + 180_000);
    expect(step3.requeueOffset).toBeNull();
    expect(step3.updatedWord.inSessionRetry).toBe(false);
    expect(step3.updatedWord.retryRemaining).toBe(0);
    expect(step3.updatedWord.stage).toBe(1);
    expect(step3.updatedWord.nextReviewAt).toBeGreaterThan(now + 180_000);

    // 巩固中途点简单 (4) 支持直接毕业直通，不跳阶
    const fastPass = scheduleNextReview(step1.updatedWord, 4, standard, now + 200_000);
    expect(fastPass.requeueOffset).toBeNull();
    expect(fastPass.updatedWord.inSessionRetry).toBe(false);
    expect(fastPass.updatedWord.stage).toBe(1);
  });

  it('requeues word on Fuzzy (2) with 2-step consolidation without resetting all progress', () => {
    const w = makeWord({ stage: 4, status: 'learning', ease: 1.0 });
    const fuzzy = scheduleNextReview(w, 2, standard, now);
    expect(fuzzy.requeueOffset).toBe(4);
    expect(fuzzy.updatedWord.inSessionRetry).toBe(true);
    expect(fuzzy.updatedWord.retryRemaining).toBe(FUZZY_RETRY_STEPS);
    expect(fuzzy.updatedWord.retryTarget).toBe(FUZZY_RETRY_STEPS);
    expect(fuzzy.updatedWord.stage).toBe(3);

    // 第 1 次记得：1/2，推到 +10/队尾
    const step1 = scheduleNextReview(fuzzy.updatedWord, 3, standard, now + 60_000);
    expect(step1.requeueOffset).toBe(10);
    expect(step1.updatedWord.inSessionRetry).toBe(true);
    expect(getRetryProgress(step1.updatedWord)).toEqual({ remaining: 1, target: 2, done: 1 });

    // 第 2 次记得：毕业进入阶段 3 跨天复习
    const step2 = scheduleNextReview(step1.updatedWord, 3, standard, now + 120_000);
    expect(step2.requeueOffset).toBeNull();
    expect(step2.updatedWord.inSessionRetry).toBe(false);
    expect(step2.updatedWord.stage).toBe(3);
  });

  it('advances stage & clears inSessionRetry on Remember (3) and accelerates on Easy (4)', () => {
    const w = makeWord({ stage: 2, status: 'learning', ease: 1.0, inSessionRetry: false });
    const rem = scheduleNextReview(w, 3, standard, now);
    expect(rem.requeueOffset).toBeNull();
    expect(rem.updatedWord.inSessionRetry).toBe(false);
    expect(rem.updatedWord.stage).toBe(3);
    expect(rem.updatedWord.nextReviewAt).toBeGreaterThan(now);

    const easy = scheduleNextReview(w, 4, standard, now);
    expect(easy.updatedWord.stage).toBe(4);
    expect(easy.updatedWord.ease).toBeGreaterThan(1.0);
    expect(easy.updatedWord.nextReviewAt).toBeGreaterThan(rem.updatedWord.nextReviewAt);
  });

  it('marks word as mastered once surpassing custom intervals', () => {
    const customIntervals = [12, 24, 48];
    const w = makeWord({ stage: 3, status: 'learning', ease: 1.0 });
    const res = scheduleNextReview(w, 3, customIntervals, now);
    expect(res.updatedWord.status).toBe('mastered');
  });

  it('decays retention monotonically over elapsed time', () => {
    const w = makeWord({
      stage: 3,
      status: 'learning',
      stabilityHours: 48,
      lastReviewedAt: now - 10 * HOUR_MS,
    });
    const r10 = estimateRetention(w, now);
    const r60 = estimateRetention({ ...w, lastReviewedAt: now - 60 * HOUR_MS }, now);
    expect(r10).toBeGreaterThan(r60);
    expect(r10).toBeLessThanOrEqual(99);
    expect(r60).toBeGreaterThanOrEqual(5);
  });

  it('prioritizes unfinished inSessionRetry words at the head of today queue', () => {
    const retryWord = makeWord({ id: 'retry', bookIds: ['starter-core'], inSessionRetry: true, status: 'learning', stage: 1 });
    const dueWord = makeWord({
      id: 'due',
      bookIds: ['starter-core'],
      status: 'learning',
      stage: 2,
      nextReviewAt: now - HOUR_MS,
      lastReviewedAt: now - 20 * HOUR_MS,
    });
    const newWord = makeWord({ id: 'new', bookIds: ['starter-core'], status: 'new' });
    const otherBookWord = makeWord({ id: 'other', bookIds: ['cet4-core'], status: 'new' });

    const { queue } = buildTodayQueue(
      [newWord, dueWord, retryWord, otherBookWord],
      { ...DEFAULT_SETTINGS, activeBookId: 'starter-core' },
      0,
      0,
      now
    );
    expect(queue.map((w) => w.id)).toEqual(['retry', 'due', 'new']);

    const cet4Queue = buildTodayQueue(
      [newWord, dueWord, retryWord, otherBookWord],
      { ...DEFAULT_SETTINGS, activeBookId: 'cet4-core' },
      0,
      0,
      now
    );
    expect(cet4Queue.queue.map((w) => w.id)).toEqual(['other']);
  });

  it('inserts retry word back into queue without exceeding bounds', () => {
    const w1 = makeWord({ id: '1' });
    const w2 = makeWord({ id: '2' });
    const w3 = makeWord({ id: '3' });
    const next = insertBackIntoQueue([w1, w2, w3], w1, 5);
    expect(next.map((w) => w.id)).toEqual(['2', '3', '1']);
  });

  it('automatically caps due backlog, pauses new words, and prioritizes rescuable words without mutating timestamps', () => {
    const rescuable = makeWord({
      id: 'rescuable',
      bookIds: ['starter-core'],
      status: 'learning',
      stage: 3,
      stabilityHours: 96,
      lastReviewedAt: now - 30 * HOUR_MS,
      nextReviewAt: now - HOUR_MS,
    });
    const stale = makeWord({
      id: 'stale',
      bookIds: ['starter-core'],
      status: 'learning',
      stage: 1,
      stabilityHours: 12,
      lastReviewedAt: now - 240 * HOUR_MS,
      nextReviewAt: now - 200 * HOUR_MS,
    });
    const medium = makeWord({
      id: 'medium',
      bookIds: ['starter-core'],
      status: 'learning',
      stage: 2,
      stabilityHours: 48,
      lastReviewedAt: now - 72 * HOUR_MS,
      nextReviewAt: now - 24 * HOUR_MS,
    });
    const newWord = makeWord({ id: 'new-1', bookIds: ['starter-core'], status: 'new' });

    const result = buildTodayQueue(
      [stale, medium, rescuable, newWord],
      { ...DEFAULT_SETTINGS, activeBookId: 'starter-core', dailyLimit: 2 },
      0,
      0,
      now
    );

    expect(result.backlogCount).toBe(1);
    expect(result.newWordsPausedByBacklog).toBe(true);
    expect(result.newCount).toBe(0);
    // 积压抢救模式：高保持率词优先于彻底遗忘的旧词，且自动暂缓新词
    expect(result.queue.map((w) => w.id)).toEqual(['rescuable', 'medium']);

    const extraDue = buildExtraDueReviewQueue(
      [stale, medium, rescuable],
      { ...DEFAULT_SETTINGS, activeBookId: 'starter-core' },
      2,
      now
    );
    expect(extraDue.map((w) => w.id)).toEqual(['rescuable', 'medium']);
  });

  it('allocates unified dailyLimit with due-review priority and ~1/3 new-word cap for smooth ramp-up', () => {
    const newPool: WordItem[] = Array.from({ length: 40 }, (_, i) =>
      makeWord({
        id: `new-${i}`,
        bookIds: ['starter-core'],
        status: 'new',
        createdAt: now + i,
      })
    );
    const duePool: WordItem[] = Array.from({ length: 48 }, (_, i) =>
      makeWord({
        id: `due-${i}`,
        bookIds: ['starter-core'],
        status: 'learning',
        stage: 2,
        lastReviewedAt: now - 48 * HOUR_MS,
        nextReviewAt: now - HOUR_MS,
      })
    );

    // 每日 60 词：新词上限约 20 词（1/3）
    expect(getDailyNewWordCap(60)).toBe(20);
    expect(getDailyNewWordCap(50)).toBe(17);

    // 第 1 天无旧词：新词受 1/3 保护上限限流为 20 词，并标记爬坡提示
    const day1 = buildTodayQueue(
      newPool,
      { ...DEFAULT_SETTINGS, activeBookId: 'starter-core', dailyLimit: 60 },
      0,
      0,
      now
    );
    expect(day1.queue).toHaveLength(20);
    expect(day1.newCount).toBe(20);
    expect(day1.dailyNewCap).toBe(20);
    expect(day1.newWordsCappedForRamp).toBe(true);

    // 稳态（48 个到期旧词）：48 个旧词优先占额，剩余 12 个名额自动补新词，合计刚好 60 词
    const steady = buildTodayQueue(
      [...duePool, ...newPool],
      { ...DEFAULT_SETTINGS, activeBookId: 'starter-core', dailyLimit: 60 },
      0,
      0,
      now
    );
    expect(steady.backlogCount).toBe(0);
    expect(steady.newCount).toBe(12);
    expect(steady.queue).toHaveLength(60);
    expect(steady.newWordsCappedForRamp).toBe(false);

    // 当日已完成 20 个词（其中 10 个新词），还剩 40 个总名额与 10 个新词上限；有 15 个旧词待复习 -> 15 旧 + 10 新 = 25
    const midDay = buildTodayQueue(
      [...duePool.slice(0, 15), ...newPool],
      { ...DEFAULT_SETTINGS, activeBookId: 'starter-core', dailyLimit: 60 },
      20,
      10,
      now
    );
    expect(midDay.newCount).toBe(10);
    expect(midDay.queue).toHaveLength(25);
    expect(midDay.newWordsCappedForRamp).toBe(true);
  });

  it('unlocks overnight 12h reviews at 04:00 next morning so 22:00 study appears at 08:00 next day', () => {
    const night22 = new Date(2026, 11, 15, 22, 0, 0).getTime();
    const nextMorning08 = new Date(2026, 11, 16, 8, 0, 0).getTime();
    const nextDay04 = new Date(2026, 11, 16, 4, 0, 0).getTime();

    const apple = makeWord({ id: 'apple', word: 'apple', bookIds: ['starter-core'], status: 'new', stage: 0 });
    const res = scheduleNextReview(apple, 3, standard, night22);

    expect(res.updatedWord.nextReviewAt).toBe(nextDay04);
    expect(res.nextIntervalLabel).toBe('明天上线可复习');
    expect(isWordDueForStudy(res.updatedWord, nextMorning08)).toBe(true);

    const { queue } = buildTodayQueue(
      [res.updatedWord],
      { ...DEFAULT_SETTINGS, activeBookId: 'starter-core' },
      0,
      0,
      nextMorning08
    );
    expect(queue.map((w) => w.id)).toEqual(['apple']);
  });

  it('keeps same-day short intervals intact (08:00 + 12h waits until 20:00) and respects 04:00 late-night cutoff', () => {
    const morning08 = new Date(2026, 11, 16, 8, 0, 0).getTime();
    const morning0820 = new Date(2026, 11, 16, 8, 20, 0).getTime();
    const evening20 = new Date(2026, 11, 16, 20, 0, 0).getTime();

    expect(computeNextReviewAt(morning08, 12)).toBe(evening20);
    const w = makeWord({
      id: 'same-day',
      status: 'learning',
      stage: 1,
      lastReviewedAt: morning08,
      nextReviewAt: evening20,
    });
    expect(isWordDueForStudy(w, morning0820)).toBe(false);
    expect(isWordDueForStudy(w, evening20)).toBe(true);

    // 凌晨 1:30 归属于前一个学习日，凌晨 2:30 仍属同一学习日；过凌晨 4:00 后次日 08:00 解锁
    const late0130 = new Date(2026, 11, 16, 1, 30, 0).getTime();
    const late0230 = new Date(2026, 11, 16, 2, 30, 0).getTime();
    const next0400 = new Date(2026, 11, 16, 4, 0, 0).getTime();
    expect(getStudyDayStart(late0130)).toBe(new Date(2026, 11, 15, 4, 0, 0).getTime());
    expect(getDateKey(late0130)).toBe('2026-12-15');
    expect(getDateKey(next0400)).toBe('2026-12-16');
    expect(getMsUntilNextStudyDay(late0130)).toBe(2.5 * HOUR_MS);
    const lateNext = computeNextReviewAt(late0130, 12);
    expect(lateNext).toBe(next0400);
    expect(lateNext <= late0230).toBe(false);
    expect(lateNext <= morning08).toBe(true);
  });

  it('unlocks legacy exact-timestamp words on their target study day and builds ahead review queue by earliest due', () => {
    const yesterday22 = new Date(2026, 11, 15, 22, 0, 0).getTime();
    const today08 = new Date(2026, 11, 16, 8, 0, 0).getTime();
    const today22 = new Date(2026, 11, 16, 22, 0, 0).getTime();
    const tomorrow04 = new Date(2026, 11, 17, 4, 0, 0).getTime();
    const dayAfter04 = new Date(2026, 11, 18, 4, 0, 0).getTime();

    const legacyDueToday = makeWord({
      id: 'legacy-today',
      bookIds: ['starter-core'],
      status: 'learning',
      stage: 2,
      lastReviewedAt: yesterday22,
      nextReviewAt: today22,
    });
    const upcomingSoon = makeWord({
      id: 'soon',
      bookIds: ['starter-core'],
      status: 'learning',
      stage: 2,
      lastReviewedAt: today08,
      nextReviewAt: tomorrow04,
    });
    const upcomingLater = makeWord({
      id: 'later',
      bookIds: ['starter-core'],
      status: 'learning',
      stage: 3,
      lastReviewedAt: today08,
      nextReviewAt: dayAfter04,
    });

    expect(isWordDueForStudy(legacyDueToday, today08)).toBe(true);
    const ahead = buildAheadReviewQueue(
      [legacyDueToday, upcomingLater, upcomingSoon],
      { ...DEFAULT_SETTINGS, activeBookId: 'starter-core' },
      10,
      today08
    );
    expect(ahead.map((w) => w.id)).toEqual(['soon', 'later']);
  });

  it('reconciles active extra queues during background sync without reverting to empty completion state', () => {
    const baseNew1 = makeWord({ id: 'n1', word: 'alpha', bookIds: ['starter-core'], status: 'new' });
    const baseNew2 = makeWord({ id: 'n2', word: 'beta', bookIds: ['starter-core'], status: 'new' });
    const baseNew3 = makeWord({ id: 'n3', word: 'gamma', bookIds: ['starter-core'], status: 'new' });

    // 后台同步回来：n1 更新了助记，n2 在另一设备已被学过，n3 仍为新词
    const freshAfterSync = [
      { ...baseNew1, mnemonic: 'synced-mnemonic' },
      { ...baseNew2, status: 'learning' as const, stage: 1, nextReviewAt: now + 12 * HOUR_MS, lastReviewedAt: now },
      baseNew3,
    ];
    const preservedNew = reconcileActiveExtraQueue(
      [baseNew1, baseNew2, baseNew3],
      freshAfterSync,
      'starter-core',
      'extra-new',
      now
    );
    expect(preservedNew.map((w) => w.id)).toEqual(['n1', 'n3']);
    expect(preservedNew[0].mnemonic).toBe('synced-mnemonic');

    // 存在积压时传入 ignoreBacklogNewPause 仍允许加练新词
    const overdue1 = makeWord({
      id: 'd1',
      bookIds: ['starter-core'],
      status: 'learning',
      stage: 1,
      lastReviewedAt: now - 48 * HOUR_MS,
      nextReviewAt: now - 24 * HOUR_MS,
    });
    const overdue2 = makeWord({
      id: 'd2',
      bookIds: ['starter-core'],
      status: 'learning',
      stage: 1,
      lastReviewedAt: now - 48 * HOUR_MS,
      nextReviewAt: now - 12 * HOUR_MS,
    });
    const extraNewRes = buildTodayQueue(
      [overdue1, overdue2, baseNew1],
      { ...DEFAULT_SETTINGS, activeBookId: 'starter-core', dailyLimit: 1 },
      1,
      0,
      now,
      { ignoreBacklogNewPause: true, extraNewCount: 10 }
    );
    expect(extraNewRes.backlogCount).toBe(2);
    expect(extraNewRes.newWordsPausedByBacklog).toBe(false);
    expect(extraNewRes.queue.map((w) => w.id)).toEqual(['n1']);

    // 提前复习队列：保留未被其他设备更近复习过的词，剔除已被另一设备复习的词
    const ahead1 = makeWord({
      id: 'a1',
      bookIds: ['starter-core'],
      status: 'learning',
      stage: 2,
      lastReviewedAt: now - 5 * HOUR_MS,
      nextReviewAt: now + 20 * HOUR_MS,
    });
    const ahead2 = makeWord({
      id: 'a2',
      bookIds: ['starter-core'],
      status: 'learning',
      stage: 2,
      lastReviewedAt: now - 5 * HOUR_MS,
      nextReviewAt: now + 24 * HOUR_MS,
    });
    const preservedAhead = reconcileActiveExtraQueue(
      [ahead1, ahead2],
      [ahead1, { ...ahead2, lastReviewedAt: now, stage: 3, nextReviewAt: now + 48 * HOUR_MS }],
      'starter-core',
      'ahead',
      now
    );
    expect(preservedAhead.map((w) => w.id)).toEqual(['a1']);
  });

  it('restores persisted extra queue only for matching book & study day and filters completed words', () => {
    const dayStart = getStudyDayStart(now);
    const nextDayStart = dayStart + 24 * HOUR_MS;
    const w1 = makeWord({ id: 'e1', word: 'one', bookIds: ['starter-core'], status: 'new' });
    const w2 = makeWord({
      id: 'e2',
      word: 'two',
      bookIds: ['starter-core'],
      status: 'learning',
      stage: 1,
      inSessionRetry: true,
      lastReviewedAt: now,
    });
    const w3 = makeWord({
      id: 'e3',
      word: 'three',
      bookIds: ['starter-core'],
      status: 'learning',
      stage: 1,
      inSessionRetry: false,
      lastReviewedAt: now,
      nextReviewAt: now + 12 * HOUR_MS,
    });

    const snapshot = {
      mode: 'extra-new' as const,
      bookId: 'starter-core',
      studyDayStart: dayStart,
      items: [
        { id: 'e1', lastReviewedAt: null },
        { id: 'e2', lastReviewedAt: now },
        { id: 'e3', lastReviewedAt: null },
      ],
    };

    // 同一学习日与词书：保留未学词 e1 与会话内巩固词 e2，过滤已完成词 e3
    const restored = restorePersistedExtraQueue(snapshot, [w1, w2, w3], 'starter-core', dayStart, now);
    expect(restored?.mode).toBe('extra-new');
    expect(restored?.queue.map((w) => w.id)).toEqual(['e1', 'e2']);

    // 跨过凌晨 4:00 新学习日或切换词书后自动失效
    expect(restorePersistedExtraQueue(snapshot, [w1, w2, w3], 'starter-core', nextDayStart, now)).toBeNull();
    expect(restorePersistedExtraQueue(snapshot, [w1, w2, w3], 'cet4-core', dayStart, now)).toBeNull();
  });

  it('willRatingRequeue strictly matches scheduleNextReview requeueOffset across all states', () => {
    const cases: WordItem[] = [
      makeWord({ status: 'new', stage: 0, inSessionRetry: false }),
      makeWord({ status: 'learning', stage: 2, inSessionRetry: false }),
      makeWord({
        status: 'learning',
        stage: 1,
        inSessionRetry: true,
        retryRemaining: 3,
        retryTarget: 3,
      }),
      makeWord({
        status: 'learning',
        stage: 1,
        inSessionRetry: true,
        retryRemaining: 2,
        retryTarget: 3,
      }),
      makeWord({
        status: 'learning',
        stage: 1,
        inSessionRetry: true,
        retryRemaining: 1,
        retryTarget: 3,
      }),
    ];

    for (const word of cases) {
      for (const rating of [1, 2, 3, 4] as const) {
        const expected = scheduleNextReview(word, rating, standard, now).requeueOffset !== null;
        expect(willRatingRequeue(word, rating)).toBe(expected);
      }
    }
  });

  it('restoreWordProgressFromSnapshot rolls back accidental Easy rating while preserving edited metadata and advancing updatedAt for LWW', () => {
    const before = makeWord({
      stage: 1,
      ease: 0.95,
      stabilityHours: 24,
      nextReviewAt: now - HOUR_MS,
      lastReviewedAt: now - 24 * HOUR_MS,
      reviewCount: 2,
      lapseCount: 1,
      inSessionRetry: true,
      retryRemaining: 2,
      retryTarget: 3,
      status: 'learning',
      mnemonic: 'old mnemonic',
      updatedAt: now - 1000,
    });

    const accidental = scheduleNextReview(before, 4, standard, now).updatedWord;
    expect(accidental.reviewCount).toBe(before.reviewCount + 1);
    expect(accidental.nextReviewAt).toBeGreaterThan(now);
    expect(accidental.inSessionRetry).toBe(false);

    // 模拟中途助记被更新过
    const latestOnDisk: WordItem = {
      ...accidental,
      mnemonic: 'updated mnemonic',
      bookIds: ['starter-core', 'cet4-core'],
    };

    const restored = restoreWordProgressFromSnapshot(before, latestOnDisk, accidental.updatedAt, now);
    expect(restored.stage).toBe(before.stage);
    expect(restored.ease).toBe(before.ease);
    expect(restored.stabilityHours).toBe(before.stabilityHours);
    expect(restored.nextReviewAt).toBe(before.nextReviewAt);
    expect(restored.lastReviewedAt).toBe(before.lastReviewedAt);
    expect(restored.reviewCount).toBe(before.reviewCount);
    expect(restored.lapseCount).toBe(before.lapseCount);
    expect(restored.inSessionRetry).toBe(true);
    expect(restored.retryRemaining).toBe(2);
    expect(restored.retryTarget).toBe(3);
    expect(restored.status).toBe('learning');
    expect(restored.mnemonic).toBe('updated mnemonic');
    expect(restored.bookIds).toEqual(['starter-core', 'cet4-core']);
    // 必须严格大于误评记录时间戳，确保跨端 LWW 合并时撤销胜出
    expect(restored.updatedAt).toBeGreaterThan(accidental.updatedAt);
  });

  it('computeSessionProgress keeps total stable across pass, retry-requeue, and undo without double-counting', () => {
    // 初始：今天已完成 w1, w2；队列里还有 w3, w4, w5 -> 2 / 5
    const initial = computeSessionProgress(
      new Set(['w1', 'w2']),
      [{ id: 'w3' }, { id: 'w4' }, { id: 'w5' }]
    );
    expect(initial).toEqual({ completedCount: 2, totalSessionPlanned: 5, progressPercent: 40 });

    // 对 w3 点「忘记」：w3 写入今日日志且仍留在队列待巩固 -> 仍是 2 / 5（分母不虚增为 6）
    const afterForgot = computeSessionProgress(
      new Set(['w1', 'w2', 'w3']),
      [{ id: 'w4' }, { id: 'w5' }, { id: 'w3' }]
    );
    expect(afterForgot).toEqual({ completedCount: 2, totalSessionPlanned: 5, progressPercent: 40 });

    // 对 w4 点「记得」：w4 移出队列并乐观进入今日日志 -> 3 / 5（分母保持 5 不抖动）
    const afterRemember = computeSessionProgress(
      new Set(['w1', 'w2', 'w3', 'w4']),
      [{ id: 'w5' }, { id: 'w3' }]
    );
    expect(afterRemember).toEqual({ completedCount: 3, totalSessionPlanned: 5, progressPercent: 60 });

    // 之后 w3 巩固毕业移出队列 -> 4 / 5（分母依然保持 5）
    const afterRetryGraduated = computeSessionProgress(
      new Set(['w1', 'w2', 'w3', 'w4']),
      [{ id: 'w5' }]
    );
    expect(afterRetryGraduated).toEqual({
      completedCount: 4,
      totalSessionPlanned: 5,
      progressPercent: 80,
    });

    // 全部完成 -> 5 / 5 (100%)
    const done = computeSessionProgress(new Set(['w1', 'w2', 'w3', 'w4', 'w5']), []);
    expect(done).toEqual({ completedCount: 5, totalSessionPlanned: 5, progressPercent: 100 });
  });

  it('markWordAsMastered directly masters a word, excludes it from future queues, and supports exact undo & unmark', () => {
    const before = makeWord({
      id: 'w-easy',
      word: 'apple',
      stage: 2,
      ease: 0.9,
      stabilityHours: 48,
      nextReviewAt: now - 1000,
      lastReviewedAt: now - 24 * HOUR_MS,
      reviewCount: 3,
      lapseCount: 1,
      inSessionRetry: true,
      retryRemaining: 2,
      retryTarget: 3,
      status: 'learning',
      updatedAt: now - 5000,
    });

    const mastered = markWordAsMastered(before, standard, now);
    expect(mastered.status).toBe('mastered');
    expect(mastered.stage).toBe(standard.length);
    expect(mastered.nextReviewAt).toBe(0);
    expect(mastered.inSessionRetry).toBe(false);
    expect(mastered.retryRemaining).toBe(0);
    expect(mastered.retryTarget).toBe(0);
    expect(mastered.reviewCount).toBe(before.reviewCount + 1);
    expect(mastered.lastReviewedAt).toBe(now);
    expect(mastered.updatedAt).toBeGreaterThan(before.updatedAt);
    expect(isWordDirectlyMastered(mastered)).toBe(true);

    // 直接标熟的词不会再进入今日队列、到期判断、提前复习或专项加练恢复队列
    expect(isWordDueForStudy(mastered, now + 365 * 24 * HOUR_MS)).toBe(false);
    expect(estimateRetention(mastered, now + 365 * 24 * HOUR_MS)).toBe(99);
    expect(
      buildTodayQueue([mastered], { ...DEFAULT_SETTINGS, activeBookId: 'all' }, 0, 0, now).queue
    ).toHaveLength(0);
    expect(
      buildAheadReviewQueue([mastered], { ...DEFAULT_SETTINGS, activeBookId: 'all' }, 10, now)
    ).toHaveLength(0);
    expect(
      reconcileActiveExtraQueue(
        [{ id: mastered.id, lastReviewedAt: mastered.lastReviewedAt }],
        [mastered],
        'all',
        'lapsed',
        now
      )
    ).toHaveLength(0);

    // 撤销标熟应 100% 还原原进度快照且 updatedAt 胜过标熟写入
    const undone = restoreWordProgressFromSnapshot(before, mastered, mastered.updatedAt, now + 100);
    expect(undone.status).toBe('learning');
    expect(undone.stage).toBe(2);
    expect(undone.inSessionRetry).toBe(true);
    expect(undone.retryRemaining).toBe(2);
    expect(undone.nextReviewAt).toBe(before.nextReviewAt);
    expect(undone.reviewCount).toBe(before.reviewCount);
    expect(undone.updatedAt).toBeGreaterThan(mastered.updatedAt);
    expect(isWordDirectlyMastered(undone)).toBe(false);

    // 在词库管理中取消已掌握，应重新回到未学习状态
    const unmarked = unmarkWordMastered(mastered, now + 500);
    expect(unmarked.status).toBe('new');
    expect(unmarked.stage).toBe(0);
    expect(unmarked.nextReviewAt).toBe(0);
    expect(unmarked.lastReviewedAt).toBeNull();
    expect(unmarked.updatedAt).toBeGreaterThan(mastered.updatedAt);
  });
});
