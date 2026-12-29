import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { ReviewLog, ReviewRating, UserSettings, WordItem } from '../../types/vocab';
import { db, loadSettings, notifyLocalDataChanged } from '../../lib/storage/db';
import { isWordInBook } from '../../lib/dicts/dictLoader';
import { buildStudyScopeKey } from '../../lib/dicts/bookUnits';
import {
  appendMnemonicOnWord,
  appendMnemonicsOnWord,
  editMnemonicAtIndexOnWord,
  selectMnemonicOnWord,
} from '../../lib/learning/mnemonics';
import {
  type ExtraQueueMode,
  type PersistedExtraQueue,
  buildAheadReviewQueue,
  buildExtraDueReviewQueue,
  buildTodayQueue,
  computeSessionProgress,
  getDailyNewWordCap,
  getDateKey,
  getMsUntilNextStudyDay,
  getStudyDayStart,
  insertBackIntoQueue,
  isWordDirectlyMastered,
  isWordDueForStudy,
  markWordAsMastered,
  reconcileActiveExtraQueue,
  restorePersistedExtraQueue,
  restoreWordProgressFromSnapshot,
  scheduleNextReview,
} from '../../lib/learning/ebbinghaus';
import { speakWord, stopSpeaking } from '../../lib/platform/speech';
import {
  triggerHapticImpact,
  triggerHapticNotification,
  triggerRatingHaptic,
} from '../../lib/platform/native';

export interface CardDragContext {
  fromX: number;
  fromY: number;
  fromRot: number;
  velocityX: number;
}

export type StudyActionKind = 'rate' | 'master';

export interface CardExitTransition {
  id: string;
  word: WordItem;
  completedCount: number;
  totalCount: number;
  rating: ReviewRating;
  action?: StudyActionKind;
  wasRevealed?: boolean;
  outcome: 'tuck' | 'toss';
  soloCard: boolean;
  nextDeckLength: number;
  dragContext?: CardDragContext;
}

export interface UndoPreview {
  word: string;
  rating: ReviewRating;
  action: StudyActionKind;
  logId?: string;
}

export interface MasterWordResult {
  word: string;
  logId: string;
}

interface StudyUndoEntry {
  prevWord: WordItem;
  ratedUpdatedAt: number;
  log: ReviewLog;
  prevQueue: WordItem[];
  prevExtraMode: ExtraQueueMode | null;
  prevRevealed: boolean;
  rating: ReviewRating;
  action: StudyActionKind;
}

const EMPTY_WORDS: WordItem[] = [];
const EMPTY_LOGS: ReviewLog[] = [];
const EXTRA_QUEUE_STORAGE_KEY = 'ebbinghaus-extra-queue-v1';
const MAX_UNDO_HISTORY = 20;

function isValidExtraQueueMode(value: unknown): value is ExtraQueueMode {
  return (
    value === 'extra-new' ||
    value === 'extra-due' ||
    value === 'ahead' ||
    value === 'lapsed'
  );
}

function loadPersistedExtraQueue(): PersistedExtraQueue | null {
  try {
    const raw = localStorage.getItem(EXTRA_QUEUE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedExtraQueue> | null;
    if (
      !parsed ||
      !isValidExtraQueueMode(parsed.mode) ||
      typeof parsed.bookId !== 'string' ||
      typeof parsed.studyDayStart !== 'number' ||
      !Array.isArray(parsed.items)
    ) {
      return null;
    }
    const items = parsed.items
      .filter(
        (item): item is { id: string; lastReviewedAt: number | null } =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          (item.lastReviewedAt === null || typeof item.lastReviewedAt === 'number')
      );
    if (items.length === 0) return null;
    return {
      mode: parsed.mode,
      bookId: parsed.bookId,
      studyDayStart: parsed.studyDayStart,
      items,
    };
  } catch {
    return null;
  }
}

function savePersistedExtraQueue(snapshot: PersistedExtraQueue): void {
  try {
    localStorage.setItem(EXTRA_QUEUE_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage errors
  }
}

function clearPersistedExtraQueue(): void {
  try {
    localStorage.removeItem(EXTRA_QUEUE_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function useStudySession(settings: UserSettings, dataReady: boolean = true) {
  const [studyDayStart, setStudyDayStart] = useState<number>(() => getStudyDayStart());
  const wordsQuery = useLiveQuery(() => db.words.toArray(), []);
  // 按凌晨 04:00 学习日起始时间戳查询今日有效日志（跳过已撤销墓碑），自动兼容历史 dateKey
  const todayLogsQuery = useLiveQuery(
    () =>
      db.reviewLogs
        .where('reviewedAt')
        .aboveOrEqual(studyDayStart)
        .filter((l) => !l.deleted)
        .toArray(),
    [studyDayStart]
  );

  const words = wordsQuery ?? EMPTY_WORDS;
  const todayLogs = todayLogsQuery ?? EMPTY_LOGS;
  const allDataLoaded = dataReady && wordsQuery !== undefined && todayLogsQuery !== undefined;

  const [queue, setQueue] = useState<WordItem[]>([]);
  const [initialized, setInitialized] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [exitDirection, setExitDirection] = useState<-1 | 1>(1);
  const [lastExitTransition, setLastExitTransition] = useState<CardExitTransition | null>(null);
  const [undoStack, setUndoStack] = useState<StudyUndoEntry[]>([]);
  const [lastUndoEventId, setLastUndoEventId] = useState(0);
  const [extraNewCount, setExtraNewCount] = useState(0);
  const [optimisticLogDelta, setOptimisticLogDelta] = useState<{
    added: ReviewLog[];
    deletedIds: string[];
  }>({ added: [], deletedIds: [] });
  const undoEventSeqRef = useRef(0);
  const queueRef = useRef<WordItem[]>([]);
  const wordsRef = useRef<WordItem[]>(EMPTY_WORDS);
  const undoStackRef = useRef<StudyUndoEntry[]>([]);
  const revealedRef = useRef(false);
  const extraNewCountRef = useRef(0);
  const extraQueueModeRef = useRef<ExtraQueueMode | null>(null);
  const studyScopeKey = useMemo(
    () => buildStudyScopeKey(settings.activeBookId, settings.activeBookUnits),
    [settings.activeBookId, settings.activeBookUnits]
  );
  const prevScopeKeyRef = useRef<string>(studyScopeKey);
  const prevStudyDayStartRef = useRef<number>(studyDayStart);
  const prevDailyLimitRef = useRef<number>(settings.dailyLimit);
  const settingsRef = useRef<UserSettings>(settings);
  settingsRef.current = settings;
  const ratingInFlightRef = useRef(false);

  wordsRef.current = words;
  undoStackRef.current = undoStack;
  revealedRef.current = revealed;
  extraNewCountRef.current = extraNewCount;

  const clearUndoHistory = useCallback(() => {
    undoStackRef.current = [];
    setUndoStack([]);
  }, []);

  const consumeExitTransition = useCallback((transitionId?: string) => {
    setLastExitTransition((prev) => {
      if (!prev) return null;
      if (transitionId && prev.id !== transitionId) return prev;
      return null;
    });
  }, []);

  const consumeUndoEvent = useCallback((eventId?: number) => {
    setLastUndoEventId((prev) => {
      if (!prev) return 0;
      if (eventId !== undefined && prev !== eventId) return prev;
      return 0;
    });
  }, []);

  const clearTransientTransitions = useCallback(() => {
    setLastExitTransition(null);
    setLastUndoEventId(0);
  }, []);

  // 跨过凌晨 04:00 学习日分界或从后台切回时，自动更新 studyDayStart 并清空当日追加新词配额
  useEffect(() => {
    const syncStudyDay = () => {
      const currentStart = getStudyDayStart();
      setStudyDayStart((prev) => (prev === currentStart ? prev : currentStart));
    };

    const timerId = window.setTimeout(syncStudyDay, getMsUntilNextStudyDay() + 500);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncStudyDay();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [studyDayStart]);

  const todayStats = useMemo(() => {
    const uniqueWordIds = new Set(todayLogs.map((l) => l.wordId));
    const newCompleted = new Set(
      todayLogs.filter((l) => l.prevStage === 0).map((l) => l.wordId)
    ).size;
    const reviewCompleted = new Set(
      todayLogs.filter((l) => l.prevStage > 0).map((l) => l.wordId)
    ).size;
    return {
      completedUnique: uniqueWordIds.size,
      totalActions: todayLogs.length,
      newCompleted,
      reviewCompleted,
    };
  }, [todayLogs]);

  // Dexie useLiveQuery 追上本地写入后，自动清理已落盘的乐观日志增量
  useEffect(() => {
    setOptimisticLogDelta((prev) => {
      if (prev.added.length === 0 && prev.deletedIds.length === 0) return prev;
      const liveIds = new Set(todayLogs.map((l) => l.id));
      const nextAdded = prev.added.filter((l) => !liveIds.has(l.id));
      const nextDeleted = prev.deletedIds.filter((id) => liveIds.has(id));
      if (
        nextAdded.length === prev.added.length &&
        nextDeleted.length === prev.deletedIds.length
      ) {
        return prev;
      }
      return { added: nextAdded, deletedIds: nextDeleted };
    });
  }, [todayLogs]);

  useEffect(() => {
    setOptimisticLogDelta({ added: [], deletedIds: [] });
  }, [studyDayStart]);

  const effectiveTodayUniqueIds = useMemo(() => {
    const deletedSet = new Set(optimisticLogDelta.deletedIds);
    const ids = new Set<string>();
    for (const log of todayLogs) {
      if (!deletedSet.has(log.id)) {
        ids.add(log.wordId);
      }
    }
    for (const log of optimisticLogDelta.added) {
      if (!deletedSet.has(log.id)) {
        ids.add(log.wordId);
      }
    }
    return ids;
  }, [todayLogs, optimisticLogDelta]);

  const sessionProgress = useMemo(
    () => computeSessionProgress(effectiveTodayUniqueIds, queue),
    [effectiveTodayUniqueIds, queue]
  );
  const { completedCount, totalSessionPlanned, progressPercent } = sessionProgress;

  // 仅在词库、当前词书或每日学习量变化时重算今日队列，避免切换主题/外观等无关设置时全量遍历词库造成动画卡顿
  const queueMeta = useMemo(
    () =>
      buildTodayQueue(
        words,
        settingsRef.current,
        todayStats.completedUnique,
        todayStats.newCompleted,
        Date.now(),
        {
          ignoreBacklogNewPause: extraNewCount > 0,
          extraNewCount,
        }
      ),
    [
      words,
      studyScopeKey,
      settings.dailyLimit,
      extraNewCount,
      todayStats.completedUnique,
      todayStats.newCompleted,
    ]
  );

  // 必须等 settings、词库、今日打卡日志三者全部从 IndexedDB 读齐后，才执行首次队列构建，杜绝刷新闪烁
  useEffect(() => {
    if (!initialized && allDataLoaded) {
      const persisted = loadPersistedExtraQueue();
      const restored = restorePersistedExtraQueue(
        persisted,
        words,
        settings.activeBookId,
        studyDayStart,
        Date.now(),
        settings.activeBookUnits
      );

      if (restored) {
        extraQueueModeRef.current = restored.mode;
        if (restored.mode === 'extra-new') {
          const dailyNewCap = getDailyNewWordCap(settings.dailyLimit);
          const neededExtra = Math.max(
            0,
            todayStats.newCompleted + restored.queue.length - dailyNewCap
          );
          extraNewCountRef.current = neededExtra;
          setExtraNewCount(neededExtra);
        }
        queueRef.current = restored.queue;
        setQueue(restored.queue);
      } else {
        if (persisted) {
          clearPersistedExtraQueue();
        }
        queueRef.current = queueMeta.queue;
        setQueue(queueMeta.queue);
      }

      setInitialized(true);
      prevScopeKeyRef.current = studyScopeKey;
      prevStudyDayStartRef.current = studyDayStart;
      prevDailyLimitRef.current = settings.dailyLimit;
      return;
    }
    if (
      initialized &&
      (prevScopeKeyRef.current !== studyScopeKey ||
        prevStudyDayStartRef.current !== studyDayStart)
    ) {
      prevScopeKeyRef.current = studyScopeKey;
      prevStudyDayStartRef.current = studyDayStart;
      prevDailyLimitRef.current = settings.dailyLimit;
      extraQueueModeRef.current = null;
      extraNewCountRef.current = 0;
      setExtraNewCount(0);
      clearPersistedExtraQueue();
      const resetQueue = buildTodayQueue(
        words,
        settingsRef.current,
        todayStats.completedUnique,
        todayStats.newCompleted
      ).queue;
      queueRef.current = resetQueue;
      setQueue(resetQueue);
      setRevealed(false);
      clearTransientTransitions();
      clearUndoHistory();
      return;
    }
    if (initialized && prevDailyLimitRef.current !== settings.dailyLimit) {
      prevDailyLimitRef.current = settings.dailyLimit;
      if (!extraQueueModeRef.current) {
        const rebuiltQueue = buildTodayQueue(
          words,
          settingsRef.current,
          todayStats.completedUnique,
          todayStats.newCompleted,
          Date.now(),
          {
            ignoreBacklogNewPause: extraNewCountRef.current > 0,
            extraNewCount: extraNewCountRef.current,
          }
        ).queue;
        queueRef.current = rebuiltQueue;
        setQueue(rebuiltQueue);
        setRevealed(false);
        clearTransientTransitions();
      }
    }
  }, [
    initialized,
    allDataLoaded,
    settings.activeBookId,
    settings.activeBookUnits,
    studyScopeKey,
    settings.dailyLimit,
    words,
    todayStats.completedUnique,
    todayStats.newCompleted,
    studyDayStart,
    queueMeta.queue,
    clearUndoHistory,
    clearTransientTransitions,
  ]);

  // 持久化本机未完成的加练队列（支持刷新断点续背；背完/切词书/跨学习日后自动清空）
  useEffect(() => {
    if (!initialized) return;
    const mode = extraQueueModeRef.current;
    if (mode && queue.length > 0) {
      savePersistedExtraQueue({
        mode,
        bookId: studyScopeKey,
        studyDayStart,
        items: queue.map((w) => ({ id: w.id, lastReviewedAt: w.lastReviewedAt })),
      });
    } else {
      clearPersistedExtraQueue();
    }
  }, [initialized, queue, studyScopeKey, studyDayStart]);

  // 同步外部词库编辑、标熟斩词与静默回填结果到当前队列
  useEffect(() => {
    if (!initialized) return;
    const map = new Map(words.map((w) => [w.id, w]));
    setQueue((prev) => {
      const next = prev
        .map((item) => map.get(item.id))
        .filter((w): w is WordItem => Boolean(w && !w.deleted && !isWordDirectlyMastered(w)));
      queueRef.current = next;
      if (next.length === 0) {
        extraQueueModeRef.current = null;
      }
      return next;
    });
  }, [words, initialized]);

  const currentWord = queue[0] ?? null;
  const accentRef = useRef(settings.accent);
  accentRef.current = settings.accent;
  const studyModeRef = useRef(settings.studyMode ?? 'recall');
  studyModeRef.current = settings.studyMode ?? 'recall';

  const prevSpokenWordIdRef = useRef<string | null>(null);
  useEffect(() => {
    const nextId = currentWord?.id ?? null;
    const shouldAutoSpeak = settings.autoSpeak || studyModeRef.current === 'listen';
    if (shouldAutoSpeak && currentWord) {
      speakWord(currentWord.word, accentRef.current);
    } else if (prevSpokenWordIdRef.current !== null && prevSpokenWordIdRef.current !== nextId) {
      stopSpeaking();
    }
    prevSpokenWordIdRef.current = nextId;
  }, [currentWord?.id, settings.autoSpeak]);

  const handleReveal = useCallback(() => {
    triggerHapticImpact('light');
    setRevealed(true);
  }, []);

  const handleRate = useCallback(
    async (rating: ReviewRating, dragContext?: CardDragContext) => {
      if (!currentWord || ratingInFlightRef.current) return;
      ratingInFlightRef.current = true;
      try {
        const now = Date.now();
        const prevQueue = queueRef.current;
        const completedBefore = completedCount;
        const totalBefore = totalSessionPlanned;

        const result = scheduleNextReview(
          currentWord,
          rating,
          settings.intervalsHours,
          now
        );

        const willTuck = result.requeueOffset !== null;
        setExitDirection(willTuck ? -1 : 1);

        const log: ReviewLog = {
          id: `log-${now}-${Math.random().toString(36).slice(2, 7)}`,
          wordId: currentWord.id,
          rating,
          action: 'rate',
          prevStage: currentWord.stage,
          nextStage: result.updatedWord.stage,
          reviewedAt: now,
          dateKey: getDateKey(now),
        };

        const nextQueue = willTuck
          ? insertBackIntoQueue(prevQueue, result.updatedWord, result.requeueOffset!)
          : prevQueue.filter((w) => w.id !== currentWord.id);
        const isRoundComplete = !willTuck && nextQueue.length === 0;
        if (isRoundComplete) {
          triggerHapticNotification('success');
        } else {
          triggerRatingHaptic(rating);
        }
        const soloCard = willTuck && prevQueue.length <= 1;
        const prevExtraMode = extraQueueModeRef.current;

        // 乐观先行推进牌堆与动画，杜绝松手瞬间的 IndexedDB 写入停顿（0ms 动量衔接）
        queueRef.current = nextQueue;
        if (nextQueue.length === 0) {
          extraQueueModeRef.current = null;
          setLastExitTransition(null);
        } else {
          setLastExitTransition({
            id: `${currentWord.id}-${now}-${Math.random().toString(36).slice(2, 6)}`,
            word: currentWord,
            completedCount: completedBefore,
            totalCount: totalBefore,
            rating,
            outcome: willTuck ? 'tuck' : 'toss',
            soloCard,
            nextDeckLength: nextQueue.length,
            dragContext,
          });
        }
        setLastUndoEventId(0);
        setOptimisticLogDelta((prev) => ({
          added: [...prev.added, log],
          deletedIds: prev.deletedIds.filter((id) => id !== log.id),
        }));
        setQueue(nextQueue);
        setRevealed(false);

        try {
          await db.transaction('rw', db.words, db.reviewLogs, async () => {
            await db.words.put(result.updatedWord);
            await db.reviewLogs.put(log);
          });
        } catch (err) {
          queueRef.current = prevQueue;
          extraQueueModeRef.current = prevExtraMode;
          setOptimisticLogDelta((prev) => ({
            ...prev,
            added: prev.added.filter((l) => l.id !== log.id),
          }));
          setQueue(prevQueue);
          throw err;
        }

        const nextUndoEntry: StudyUndoEntry = {
          prevWord: currentWord,
          ratedUpdatedAt: result.updatedWord.updatedAt,
          log,
          prevQueue,
          prevExtraMode,
          prevRevealed: true,
          rating,
          action: 'rate',
        };
        const nextUndoStack = [...undoStackRef.current.slice(-(MAX_UNDO_HISTORY - 1)), nextUndoEntry];
        undoStackRef.current = nextUndoStack;
        setUndoStack(nextUndoStack);

        notifyLocalDataChanged({ immediate: isRoundComplete });
      } finally {
        ratingInFlightRef.current = false;
      }
    },
    [currentWord, settings.intervalsHours, completedCount, totalSessionPlanned]
  );

  const handleMasterWord = useCallback(async (): Promise<MasterWordResult | null> => {
    if (!currentWord || ratingInFlightRef.current) return null;
    ratingInFlightRef.current = true;
    try {
      const now = Date.now();
      const prevQueue = queueRef.current;
      const prevRevealed = revealedRef.current;
      const completedBefore = completedCount;
      const totalBefore = totalSessionPlanned;

      const masteredWord = markWordAsMastered(
        currentWord,
        settings.intervalsHours,
        now
      );

      setExitDirection(1);

      const log: ReviewLog = {
        id: `log-${now}-${Math.random().toString(36).slice(2, 7)}`,
        wordId: currentWord.id,
        rating: 4,
        action: 'master',
        prevStage: currentWord.stage,
        nextStage: masteredWord.stage,
        reviewedAt: now,
        dateKey: getDateKey(now),
      };

      const nextQueue = prevQueue.filter((w) => w.id !== currentWord.id);
      const isRoundComplete = nextQueue.length === 0;
      triggerHapticNotification('success');
      const prevExtraMode = extraQueueModeRef.current;

      // 乐观先行推进牌堆与动画，保证 0ms 响应
      queueRef.current = nextQueue;
      if (nextQueue.length === 0) {
        extraQueueModeRef.current = null;
        setLastExitTransition(null);
      } else {
        setLastExitTransition({
          id: `${currentWord.id}-${now}-${Math.random().toString(36).slice(2, 6)}`,
          word: currentWord,
          completedCount: completedBefore,
          totalCount: totalBefore,
          rating: 4,
          action: 'master',
          wasRevealed: prevRevealed,
          outcome: 'toss',
          soloCard: false,
          nextDeckLength: nextQueue.length,
        });
      }
      setLastUndoEventId(0);
      setOptimisticLogDelta((prev) => ({
        added: [...prev.added, log],
        deletedIds: prev.deletedIds.filter((id) => id !== log.id),
      }));
      setQueue(nextQueue);
      setRevealed(false);

      try {
        await db.transaction('rw', db.words, db.reviewLogs, async () => {
          await db.words.put(masteredWord);
          await db.reviewLogs.put(log);
        });
      } catch (err) {
        queueRef.current = prevQueue;
        extraQueueModeRef.current = prevExtraMode;
        setOptimisticLogDelta((prev) => ({
          ...prev,
          added: prev.added.filter((l) => l.id !== log.id),
        }));
        setQueue(prevQueue);
        setRevealed(prevRevealed);
        throw err;
      }

      const nextUndoEntry: StudyUndoEntry = {
        prevWord: currentWord,
        ratedUpdatedAt: masteredWord.updatedAt,
        log,
        prevQueue,
        prevExtraMode,
        prevRevealed,
        rating: 4,
        action: 'master',
      };
      const nextUndoStack = [...undoStackRef.current.slice(-(MAX_UNDO_HISTORY - 1)), nextUndoEntry];
      undoStackRef.current = nextUndoStack;
      setUndoStack(nextUndoStack);

      notifyLocalDataChanged({ immediate: isRoundComplete });
      return { word: currentWord.word, logId: log.id };
    } finally {
      ratingInFlightRef.current = false;
    }
  }, [currentWord, settings.intervalsHours, completedCount, totalSessionPlanned]);

  const handleUndo = useCallback(async (expectedLogId?: string): Promise<UndoPreview | null> => {
    if (ratingInFlightRef.current) return null;
    const currentStack = undoStackRef.current;
    if (currentStack.length === 0) return null;

    const targetIndex = expectedLogId
      ? currentStack.findIndex((item) => item.log.id === expectedLogId)
      : currentStack.length - 1;
    if (targetIndex < 0) {
      return null;
    }

    const entry = currentStack[targetIndex];
    const isTopEntry = targetIndex === currentStack.length - 1;

    ratingInFlightRef.current = true;
    const rawNextStack = [
      ...currentStack.slice(0, targetIndex),
      ...currentStack.slice(targetIndex + 1),
    ];
    const prevQueueBeforeUndo = queueRef.current;
    const prevExtraModeBeforeUndo = extraQueueModeRef.current;
    const prevRevealedBeforeUndo = revealedRef.current;

    try {
      const now = Date.now();
      const latestMap = new Map(wordsRef.current.map((w) => [w.id, w]));
      const latestInMemory = latestMap.get(entry.prevWord.id);
      const restoredWord = restoreWordProgressFromSnapshot(
        entry.prevWord,
        latestInMemory,
        entry.ratedUpdatedAt,
        now
      );

      let finalQueue: WordItem[];
      if (isTopEntry) {
        const restoredQueue = entry.prevQueue
          .map((item) => {
            if (item.id === restoredWord.id) return restoredWord;
            return latestMap.get(item.id) ?? item;
          })
          .filter((w) => !w.deleted);

        // 确保撤销回来的单词一定位于队首
        finalQueue =
          restoredQueue[0]?.id === restoredWord.id
            ? restoredQueue
            : [restoredWord, ...restoredQueue.filter((w) => w.id !== restoredWord.id)];
      } else {
        // 撤销非栈顶历史标熟/评分记录时，保留当前队列（避免把后续已标熟的词放回），仅将该词插回队首
        finalQueue = [
          restoredWord,
          ...prevQueueBeforeUndo.filter((w) => w.id !== restoredWord.id && !w.deleted),
        ];
      }

      // 若撤销的是非栈顶记录，同步把它补入更晚撤销快照的 prevQueue，防止后续继续撤销栈顶时丢失该词
      const nextStack = isTopEntry
        ? rawNextStack
        : rawNextStack.map((item, idx) =>
            idx >= targetIndex && !item.prevQueue.some((w) => w.id === restoredWord.id)
              ? { ...item, prevQueue: [restoredWord, ...item.prevQueue] }
              : item
          );

      // 乐观回滚队列、取消未结束的退出动画；普通评分展开释义便于改评，标熟则恢复标熟前的翻卡态
      queueRef.current = finalQueue;
      triggerHapticImpact('light');
      if (isTopEntry) {
        extraQueueModeRef.current = entry.prevExtraMode;
      }
      undoStackRef.current = nextStack;
      setUndoStack(nextStack);
      setLastExitTransition(null);
      setOptimisticLogDelta((prev) => ({
        added: prev.added.filter((l) => l.id !== entry.log.id),
        deletedIds: prev.deletedIds.includes(entry.log.id)
          ? prev.deletedIds
          : [...prev.deletedIds, entry.log.id],
      }));
      setQueue(finalQueue);
      setRevealed(entry.action === 'master' ? entry.prevRevealed : true);
      undoEventSeqRef.current += 1;
      setLastUndoEventId(undoEventSeqRef.current);

      try {
        await db.transaction('rw', db.words, db.reviewLogs, async () => {
          const latestOnDisk = await db.words.get(entry.prevWord.id);
          const wordToWrite = restoreWordProgressFromSnapshot(
            entry.prevWord,
            latestOnDisk,
            entry.ratedUpdatedAt,
            now
          );
          await db.words.put(wordToWrite);
          await db.reviewLogs.put({
            ...entry.log,
            deleted: true,
          });
        });
      } catch (err) {
        queueRef.current = prevQueueBeforeUndo;
        extraQueueModeRef.current = prevExtraModeBeforeUndo;
        undoStackRef.current = currentStack;
        setUndoStack(currentStack);
        setOptimisticLogDelta((prev) => ({
          ...prev,
          deletedIds: prev.deletedIds.filter((id) => id !== entry.log.id),
        }));
        setQueue(prevQueueBeforeUndo);
        setRevealed(prevRevealedBeforeUndo);
        throw err;
      }

      notifyLocalDataChanged();
      return {
        word: entry.prevWord.word,
        rating: entry.rating,
        action: entry.action,
        logId: entry.log.id,
      };
    } finally {
      ratingInFlightRef.current = false;
    }
  }, []);

  const loadMoreNewWords = useCallback(
    (count: number = 10) => {
      const extraNew = words
        .filter(
          (w) =>
            !w.deleted &&
            w.status === 'new' &&
            !w.inSessionRetry &&
            isWordInBook(w, settings.activeBookId, settings.activeBookUnits)
        )
        .sort((a, b) => a.createdAt - b.createdAt)
        .slice(0, Math.max(1, count));
      if (extraNew.length === 0) {
        return;
      }
      const dailyNewCap = getDailyNewWordCap(settings.dailyLimit);
      const nextExtraCount =
        Math.max(dailyNewCap + extraNewCountRef.current, todayStats.newCompleted) -
        dailyNewCap +
        extraNew.length;
      extraNewCountRef.current = nextExtraCount;
      setExtraNewCount(nextExtraCount);
      extraQueueModeRef.current = 'extra-new';
      queueRef.current = extraNew;
      savePersistedExtraQueue({
        mode: 'extra-new',
        bookId: studyScopeKey,
        studyDayStart,
        items: extraNew.map((w) => ({ id: w.id, lastReviewedAt: w.lastReviewedAt })),
      });
      setQueue(extraNew);
      setRevealed(false);
      clearTransientTransitions();
      clearUndoHistory();
    },
    [
      words,
      settings.activeBookId,
      settings.activeBookUnits,
      studyScopeKey,
      settings.dailyLimit,
      todayStats.newCompleted,
      studyDayStart,
      clearUndoHistory,
      clearTransientTransitions,
    ]
  );

  const loadMoreDueReviews = useCallback(
    (count: number = 20) => {
      const extraDue = buildExtraDueReviewQueue(words, settings, count);
      if (extraDue.length === 0) {
        return;
      }
      extraQueueModeRef.current = 'extra-due';
      queueRef.current = extraDue;
      savePersistedExtraQueue({
        mode: 'extra-due',
        bookId: studyScopeKey,
        studyDayStart,
        items: extraDue.map((w) => ({ id: w.id, lastReviewedAt: w.lastReviewedAt })),
      });
      setQueue(extraDue);
      setRevealed(false);
      clearTransientTransitions();
      clearUndoHistory();
    },
    [words, settings, studyScopeKey, studyDayStart, clearUndoHistory, clearTransientTransitions]
  );

  const loadAheadReviews = useCallback(
    (count: number = 15) => {
      const ahead = buildAheadReviewQueue(words, settings, count);
      if (ahead.length === 0) {
        return;
      }
      extraQueueModeRef.current = 'ahead';
      queueRef.current = ahead;
      savePersistedExtraQueue({
        mode: 'ahead',
        bookId: studyScopeKey,
        studyDayStart,
        items: ahead.map((w) => ({ id: w.id, lastReviewedAt: w.lastReviewedAt })),
      });
      setQueue(ahead);
      setRevealed(false);
      clearTransientTransitions();
      clearUndoHistory();
    },
    [words, settings, studyScopeKey, studyDayStart, clearUndoHistory, clearTransientTransitions]
  );

  const loadLapsedReviews = useCallback(
    (targetWords: WordItem[], limit: number = 20): number => {
      const unique: WordItem[] = [];
      const seen = new Set<string>();
      for (const w of targetWords) {
        if (!w || w.deleted || seen.has(w.id)) continue;
        seen.add(w.id);
        unique.push(w);
        if (unique.length >= Math.max(1, limit)) break;
      }
      if (unique.length === 0) {
        return 0;
      }
      extraQueueModeRef.current = 'lapsed';
      queueRef.current = unique;
      savePersistedExtraQueue({
        mode: 'lapsed',
        bookId: studyScopeKey,
        studyDayStart,
        items: unique.map((w) => ({ id: w.id, lastReviewedAt: w.lastReviewedAt })),
      });
      setQueue(unique);
      setRevealed(false);
      clearTransientTransitions();
      clearUndoHistory();
      return unique.length;
    },
    [studyScopeKey, studyDayStart, clearUndoHistory, clearTransientTransitions]
  );

  const refreshQueue = useCallback((options?: { force?: boolean }) => {
    void (async () => {
      const currentDayStart = getStudyDayStart();
      setStudyDayStart((prev) => (prev === currentDayStart ? prev : currentDayStart));
      const [freshWords, freshLogs, freshSettings] = await Promise.all([
        db.words.toArray(),
        db.reviewLogs
          .where('reviewedAt')
          .aboveOrEqual(currentDayStart)
          .filter((l) => !l.deleted)
          .toArray(),
        loadSettings(),
      ]);

      const freshScopeKey = buildStudyScopeKey(
        freshSettings.activeBookId,
        freshSettings.activeBookUnits
      );

      const contextChanged =
        Boolean(options?.force) ||
        prevScopeKeyRef.current !== freshScopeKey ||
        prevStudyDayStartRef.current !== currentDayStart;

      prevScopeKeyRef.current = freshScopeKey;
      prevStudyDayStartRef.current = currentDayStart;
      prevDailyLimitRef.current = freshSettings.dailyLimit;

      const prevQueue = queueRef.current;
      const prevTopId = prevQueue[0]?.id ?? null;

      if (contextChanged) {
        extraQueueModeRef.current = null;
        extraNewCountRef.current = 0;
        setExtraNewCount(0);
        clearPersistedExtraQueue();
        clearUndoHistory();
      } else if (extraQueueModeRef.current && prevQueue.length > 0) {
        const preserved = reconcileActiveExtraQueue(
          prevQueue,
          freshWords,
          freshSettings.activeBookId,
          extraQueueModeRef.current,
          Date.now(),
          freshSettings.activeBookUnits
        );
        if (preserved.length > 0) {
          queueRef.current = preserved;
          savePersistedExtraQueue({
            mode: extraQueueModeRef.current,
            bookId: freshScopeKey,
            studyDayStart: currentDayStart,
            items: preserved.map((w) => ({ id: w.id, lastReviewedAt: w.lastReviewedAt })),
          });
          setQueue(preserved);
          setInitialized(true);
          if (preserved[0]?.id !== prevTopId) {
            setRevealed(false);
            clearTransientTransitions();
          }
          return;
        }
        extraQueueModeRef.current = null;
        clearPersistedExtraQueue();
      }

      const completedUnique = new Set(freshLogs.map((l) => l.wordId)).size;
      const newCompleted = new Set(
        freshLogs.filter((l) => l.prevStage === 0).map((l) => l.wordId)
      ).size;
      const activeExtraNewCount = contextChanged ? 0 : extraNewCountRef.current;
      const rebuilt = buildTodayQueue(
        freshWords,
        freshSettings,
        completedUnique,
        newCompleted,
        Date.now(),
        {
          ignoreBacklogNewPause: activeExtraNewCount > 0,
          extraNewCount: activeExtraNewCount,
        }
      );
      queueRef.current = rebuilt.queue;
      setQueue(rebuilt.queue);
      setInitialized(true);
      if (contextChanged || rebuilt.queue[0]?.id !== prevTopId) {
        setRevealed(false);
        clearTransientTransitions();
      }
    })();
  }, [clearUndoHistory, clearTransientTransitions]);

  const handleSelectMnemonicIndex = useCallback(
    async (wordId: string, nextIndex: number) => {
      const target = words.find((w) => w.id === wordId);
      if (!target) return;
      const updated = selectMnemonicOnWord(target, nextIndex);
      await db.words.put(updated);
      notifyLocalDataChanged();
      setQueue((prev) => prev.map((w) => (w.id === wordId ? updated : w)));
    },
    [words]
  );

  const handleAppendMnemonic = useCallback(
    async (wordId: string, text: string) => {
      const target = words.find((w) => w.id === wordId);
      if (!target) return;
      const updated = appendMnemonicOnWord(target, text);
      await db.words.put(updated);
      notifyLocalDataChanged();
      setQueue((prev) => prev.map((w) => (w.id === wordId ? updated : w)));
    },
    [words]
  );

  const handleAppendMnemonics = useCallback(
    async (wordId: string, texts: string[]) => {
      if (texts.length === 0) return;
      const target = words.find((w) => w.id === wordId) ?? (await db.words.get(wordId));
      if (!target) return;
      const updated = appendMnemonicsOnWord(target, texts);
      await db.words.put(updated);
      notifyLocalDataChanged();
      setQueue((prev) => prev.map((w) => (w.id === wordId ? updated : w)));
    },
    [words]
  );

  const handleEditMnemonicAt = useCallback(
    async (wordId: string, index: number, text: string) => {
      const target = words.find((w) => w.id === wordId);
      if (!target) return;
      const updated = editMnemonicAtIndexOnWord(target, index, text);
      await db.words.put(updated);
      notifyLocalDataChanged();
      setQueue((prev) => prev.map((w) => (w.id === wordId ? updated : w)));
    },
    [words]
  );

  const upcomingReviewCount = useMemo(() => {
    const nowForCount = Date.now();
    return words.filter(
      (w) =>
        !w.deleted &&
        w.status !== 'new' &&
        !w.inSessionRetry &&
        w.nextReviewAt > 0 &&
        isWordInBook(w, settings.activeBookId, settings.activeBookUnits) &&
        !isWordDueForStudy(w, nowForCount)
    ).length;
  }, [words, settings.activeBookId, settings.activeBookUnits, studyDayStart]);

  const remainingNewAvailable = useMemo(
    () =>
      words.filter(
        (w) =>
          !w.deleted &&
          w.status === 'new' &&
          isWordInBook(w, settings.activeBookId, settings.activeBookUnits)
      ).length,
    [words, settings.activeBookId, settings.activeBookUnits]
  );

  const upcomingDeck = useMemo(() => queue.slice(0, 4), [queue]);
  const lastUndoAction: UndoPreview | null = useMemo(() => {
    const top = undoStack[undoStack.length - 1];
    return top ? { word: top.prevWord.word, rating: top.rating, action: top.action } : null;
  }, [undoStack]);

  return useMemo(
    () => ({
      loading: !initialized,
      currentWord,
      upcomingDeck,
      queueLength: queue.length,
      revealed,
      exitDirection,
      lastExitTransition,
      canUndo: undoStack.length > 0,
      lastUndoAction,
      lastUndoEventId,
      completedCount,
      totalSessionPlanned,
      progressPercent,
      backlogCount: queueMeta.backlogCount,
      newWordsPausedByBacklog: queueMeta.newWordsPausedByBacklog,
      dailyNewCap: queueMeta.dailyNewCap,
      newWordsCappedForRamp: queueMeta.newWordsCappedForRamp,
      remainingNewAvailable,
      upcomingReviewCount,
      handleReveal,
      handleRate,
      handleMasterWord,
      handleUndo,
      consumeExitTransition,
      consumeUndoEvent,
      clearTransientTransitions,
      handleSelectMnemonicIndex,
      handleAppendMnemonic,
      handleAppendMnemonics,
      handleEditMnemonicAt,
      loadMoreNewWords,
      loadMoreDueReviews,
      loadAheadReviews,
      loadLapsedReviews,
      refreshQueue,
    }),
    [
      initialized,
      currentWord,
      upcomingDeck,
      queue.length,
      revealed,
      exitDirection,
      lastExitTransition,
      undoStack.length,
      lastUndoAction,
      lastUndoEventId,
      completedCount,
      totalSessionPlanned,
      progressPercent,
      queueMeta.backlogCount,
      queueMeta.newWordsPausedByBacklog,
      queueMeta.dailyNewCap,
      queueMeta.newWordsCappedForRamp,
      remainingNewAvailable,
      upcomingReviewCount,
      handleReveal,
      handleRate,
      handleMasterWord,
      handleUndo,
      consumeExitTransition,
      consumeUndoEvent,
      clearTransientTransitions,
      handleSelectMnemonicIndex,
      handleAppendMnemonic,
      handleAppendMnemonics,
      handleEditMnemonicAt,
      loadMoreNewWords,
      loadMoreDueReviews,
      loadAheadReviews,
      loadLapsedReviews,
      refreshQueue,
    ]
  );
}
