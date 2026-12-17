import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { ReviewLog, ReviewRating, UserSettings, WordItem } from '../types/vocab';
import { db, loadSettings, notifyLocalDataChanged } from '../lib/db';
import { isWordInBook } from '../lib/dictLoader';
import {
  appendMnemonicOnWord,
  editMnemonicAtIndexOnWord,
  selectMnemonicOnWord,
} from '../lib/mnemonics';
import {
  type ExtraQueueMode,
  type PersistedExtraQueue,
  buildAheadReviewQueue,
  buildExtraDueReviewQueue,
  buildTodayQueue,
  getDateKey,
  getMsUntilNextStudyDay,
  getStudyDayStart,
  insertBackIntoQueue,
  isWordDueForStudy,
  reconcileActiveExtraQueue,
  restorePersistedExtraQueue,
  scheduleNextReview,
} from '../lib/ebbinghaus';
import { speakWord } from '../lib/speech';

export interface StudyToast {
  id: number;
  text: string;
  tone: 'neutral' | 'warn' | 'success';
}

export interface CardDragContext {
  fromX: number;
  fromY: number;
  fromRot: number;
  velocityX: number;
}

export interface CardExitTransition {
  id: string;
  word: WordItem;
  completedCount: number;
  totalCount: number;
  rating: ReviewRating;
  outcome: 'tuck' | 'toss';
  soloCard: boolean;
  nextDeckLength: number;
  dragContext?: CardDragContext;
}

const EMPTY_WORDS: WordItem[] = [];
const EMPTY_LOGS: ReviewLog[] = [];
const EXTRA_QUEUE_STORAGE_KEY = 'ebbinghaus-extra-queue-v1';

function isValidExtraQueueMode(value: unknown): value is ExtraQueueMode {
  return value === 'extra-new' || value === 'extra-due' || value === 'ahead';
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
  // 按凌晨 04:00 学习日起始时间戳查询今日日志，自动兼容历史 dateKey
  const todayLogsQuery = useLiveQuery(
    () => db.reviewLogs.where('reviewedAt').aboveOrEqual(studyDayStart).toArray(),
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
  const [toast, setToast] = useState<StudyToast | null>(null);
  const [extraNewCount, setExtraNewCount] = useState(0);
  const queueRef = useRef<WordItem[]>([]);
  const extraNewCountRef = useRef(0);
  const extraQueueModeRef = useRef<ExtraQueueMode | null>(null);
  const prevBookIdRef = useRef<string>(settings.activeBookId);
  const prevStudyDayStartRef = useRef<number>(studyDayStart);
  const ratingInFlightRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);

  extraNewCountRef.current = extraNewCount;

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

  const showToast = useCallback((text: string, tone: StudyToast['tone'] = 'neutral') => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: Date.now(), text, tone });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 2000);
  }, []);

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

  const queueMeta = useMemo(() => {
    const effectiveSettings: UserSettings = {
      ...settings,
      dailyNewLimit: settings.dailyNewLimit + extraNewCount,
    };
    return buildTodayQueue(
      words,
      effectiveSettings,
      todayStats.newCompleted,
      todayStats.reviewCompleted,
      Date.now(),
      { ignoreBacklogNewPause: extraNewCount > 0 }
    );
  }, [words, settings, extraNewCount, todayStats.newCompleted, todayStats.reviewCompleted]);

  // 必须等 settings、词库、今日打卡日志三者全部从 IndexedDB 读齐后，才执行首次队列构建，杜绝刷新闪烁
  useEffect(() => {
    if (!initialized && allDataLoaded) {
      const persisted = loadPersistedExtraQueue();
      const restored = restorePersistedExtraQueue(
        persisted,
        words,
        settings.activeBookId,
        studyDayStart
      );

      if (restored) {
        extraQueueModeRef.current = restored.mode;
        if (restored.mode === 'extra-new') {
          const neededExtra = Math.max(
            0,
            todayStats.newCompleted + restored.queue.length - settings.dailyNewLimit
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
      prevBookIdRef.current = settings.activeBookId;
      prevStudyDayStartRef.current = studyDayStart;
      return;
    }
    if (
      initialized &&
      (prevBookIdRef.current !== settings.activeBookId ||
        prevStudyDayStartRef.current !== studyDayStart)
    ) {
      prevBookIdRef.current = settings.activeBookId;
      prevStudyDayStartRef.current = studyDayStart;
      extraQueueModeRef.current = null;
      extraNewCountRef.current = 0;
      setExtraNewCount(0);
      clearPersistedExtraQueue();
      const resetQueue = buildTodayQueue(
        words,
        settings,
        todayStats.newCompleted,
        todayStats.reviewCompleted
      ).queue;
      queueRef.current = resetQueue;
      setQueue(resetQueue);
      setRevealed(false);
      setLastExitTransition(null);
    }
  }, [
    initialized,
    allDataLoaded,
    settings,
    words,
    todayStats.newCompleted,
    todayStats.reviewCompleted,
    studyDayStart,
    queueMeta.queue,
  ]);

  // 持久化本机未完成的加练队列（支持刷新断点续背；背完/切词书/跨学习日后自动清空）
  useEffect(() => {
    if (!initialized) return;
    const mode = extraQueueModeRef.current;
    if (mode && queue.length > 0) {
      savePersistedExtraQueue({
        mode,
        bookId: settings.activeBookId,
        studyDayStart,
        items: queue.map((w) => ({ id: w.id, lastReviewedAt: w.lastReviewedAt })),
      });
    } else {
      clearPersistedExtraQueue();
    }
  }, [initialized, queue, settings.activeBookId, studyDayStart]);

  // 同步外部词库编辑与静默回填结果到当前队列
  useEffect(() => {
    if (!initialized) return;
    const map = new Map(words.map((w) => [w.id, w]));
    setQueue((prev) => {
      const next = prev
        .map((item) => map.get(item.id))
        .filter((w): w is WordItem => Boolean(w && !w.deleted));
      queueRef.current = next;
      if (next.length === 0) {
        extraQueueModeRef.current = null;
      }
      return next;
    });
  }, [words, initialized]);

  const currentWord = queue[0] ?? null;

  useEffect(() => {
    if (settings.autoSpeak && currentWord) {
      speakWord(currentWord.word, settings.accent);
    }
  }, [currentWord?.id, settings.autoSpeak, settings.accent]);

  const handleReveal = useCallback(() => {
    setRevealed(true);
  }, []);

  const handleRate = useCallback(
    async (rating: ReviewRating, dragContext?: CardDragContext) => {
      if (!currentWord || ratingInFlightRef.current) return;
      ratingInFlightRef.current = true;
      try {
        const now = Date.now();
        const prevQueue = queueRef.current;
        const completedBefore = todayStats.completedUnique;
        const totalBefore = completedBefore + prevQueue.length;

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
          prevStage: currentWord.stage,
          nextStage: result.updatedWord.stage,
          reviewedAt: now,
          dateKey: getDateKey(now),
        };

        const nextQueue = willTuck
          ? insertBackIntoQueue(prevQueue, result.updatedWord, result.requeueOffset!)
          : prevQueue.filter((w) => w.id !== currentWord.id);
        const isRoundComplete = !willTuck && nextQueue.length === 0;
        const soloCard = willTuck && prevQueue.length <= 1;
        const prevExtraMode = extraQueueModeRef.current;

        // 乐观先行推进牌堆与动画，杜绝松手瞬间的 IndexedDB 写入停顿（0ms 动量衔接）
        queueRef.current = nextQueue;
        if (nextQueue.length === 0) {
          extraQueueModeRef.current = null;
        }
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
        setQueue(nextQueue);
        setRevealed(false);
        showToast(
          result.nextIntervalLabel,
          rating === 1 ? 'warn' : rating >= 3 ? 'success' : 'neutral'
        );

        try {
          await db.transaction('rw', db.words, db.reviewLogs, async () => {
            await db.words.put(result.updatedWord);
            await db.reviewLogs.put(log);
          });
        } catch (err) {
          queueRef.current = prevQueue;
          extraQueueModeRef.current = prevExtraMode;
          setQueue(prevQueue);
          throw err;
        }

        notifyLocalDataChanged({ immediate: isRoundComplete });
      } finally {
        ratingInFlightRef.current = false;
      }
    },
    [currentWord, settings.intervalsHours, showToast, todayStats.completedUnique]
  );

  const loadMoreNewWords = useCallback(
    (count: number = 10) => {
      const extraNew = words
        .filter(
          (w) =>
            !w.deleted &&
            w.status === 'new' &&
            !w.inSessionRetry &&
            isWordInBook(w, settings.activeBookId)
        )
        .sort((a, b) => a.createdAt - b.createdAt)
        .slice(0, Math.max(1, count));
      if (extraNew.length === 0) {
        showToast('当前词书已无更多新词', 'neutral');
        return;
      }
      const nextExtraCount =
        Math.max(settings.dailyNewLimit + extraNewCountRef.current, todayStats.newCompleted) -
        settings.dailyNewLimit +
        extraNew.length;
      extraNewCountRef.current = nextExtraCount;
      setExtraNewCount(nextExtraCount);
      extraQueueModeRef.current = 'extra-new';
      queueRef.current = extraNew;
      savePersistedExtraQueue({
        mode: 'extra-new',
        bookId: settings.activeBookId,
        studyDayStart,
        items: extraNew.map((w) => ({ id: w.id, lastReviewedAt: w.lastReviewedAt })),
      });
      setQueue(extraNew);
      setRevealed(false);
      setLastExitTransition(null);
      showToast(`已载入 ${extraNew.length} 个新词`, 'success');
    },
    [
      words,
      settings.activeBookId,
      settings.dailyNewLimit,
      todayStats.newCompleted,
      studyDayStart,
      showToast,
    ]
  );

  const loadMoreDueReviews = useCallback(
    (count: number = 20) => {
      const extraDue = buildExtraDueReviewQueue(words, settings, count);
      if (extraDue.length === 0) {
        showToast('当前没有待消化的积压词', 'neutral');
        return;
      }
      extraQueueModeRef.current = 'extra-due';
      queueRef.current = extraDue;
      savePersistedExtraQueue({
        mode: 'extra-due',
        bookId: settings.activeBookId,
        studyDayStart,
        items: extraDue.map((w) => ({ id: w.id, lastReviewedAt: w.lastReviewedAt })),
      });
      setQueue(extraDue);
      setRevealed(false);
      setLastExitTransition(null);
      showToast(`已载入 ${extraDue.length} 个积压复习词`, 'success');
    },
    [words, settings, studyDayStart, showToast]
  );

  const loadAheadReviews = useCallback(
    (count: number = 15) => {
      const ahead = buildAheadReviewQueue(words, settings, count);
      if (ahead.length === 0) {
        showToast('当前没有可提前复习的单词', 'neutral');
        return;
      }
      extraQueueModeRef.current = 'ahead';
      queueRef.current = ahead;
      savePersistedExtraQueue({
        mode: 'ahead',
        bookId: settings.activeBookId,
        studyDayStart,
        items: ahead.map((w) => ({ id: w.id, lastReviewedAt: w.lastReviewedAt })),
      });
      setQueue(ahead);
      setRevealed(false);
      setLastExitTransition(null);
      showToast(`已载入 ${ahead.length} 个即将到期的词`, 'success');
    },
    [words, settings, studyDayStart, showToast]
  );

  const refreshQueue = useCallback((options?: { force?: boolean }) => {
    void (async () => {
      const currentDayStart = getStudyDayStart();
      setStudyDayStart((prev) => (prev === currentDayStart ? prev : currentDayStart));
      const [freshWords, freshLogs, freshSettings] = await Promise.all([
        db.words.toArray(),
        db.reviewLogs.where('reviewedAt').aboveOrEqual(currentDayStart).toArray(),
        loadSettings(),
      ]);

      const contextChanged =
        Boolean(options?.force) ||
        prevBookIdRef.current !== freshSettings.activeBookId ||
        prevStudyDayStartRef.current !== currentDayStart;

      prevBookIdRef.current = freshSettings.activeBookId;
      prevStudyDayStartRef.current = currentDayStart;

      const prevQueue = queueRef.current;
      const prevTopId = prevQueue[0]?.id ?? null;

      if (contextChanged) {
        extraQueueModeRef.current = null;
        extraNewCountRef.current = 0;
        setExtraNewCount(0);
        clearPersistedExtraQueue();
      } else if (extraQueueModeRef.current && prevQueue.length > 0) {
        const preserved = reconcileActiveExtraQueue(
          prevQueue,
          freshWords,
          freshSettings.activeBookId,
          extraQueueModeRef.current
        );
        if (preserved.length > 0) {
          queueRef.current = preserved;
          savePersistedExtraQueue({
            mode: extraQueueModeRef.current,
            bookId: freshSettings.activeBookId,
            studyDayStart: currentDayStart,
            items: preserved.map((w) => ({ id: w.id, lastReviewedAt: w.lastReviewedAt })),
          });
          setQueue(preserved);
          setInitialized(true);
          if (preserved[0]?.id !== prevTopId) {
            setRevealed(false);
          }
          return;
        }
        extraQueueModeRef.current = null;
        clearPersistedExtraQueue();
      }

      const newCompleted = new Set(
        freshLogs.filter((l) => l.prevStage === 0).map((l) => l.wordId)
      ).size;
      const reviewCompleted = new Set(
        freshLogs.filter((l) => l.prevStage > 0).map((l) => l.wordId)
      ).size;
      const activeExtraNewCount = contextChanged ? 0 : extraNewCountRef.current;
      const effectiveSettings: UserSettings = {
        ...freshSettings,
        dailyNewLimit: freshSettings.dailyNewLimit + activeExtraNewCount,
      };
      const rebuilt = buildTodayQueue(
        freshWords,
        effectiveSettings,
        newCompleted,
        reviewCompleted,
        Date.now(),
        { ignoreBacklogNewPause: activeExtraNewCount > 0 }
      );
      queueRef.current = rebuilt.queue;
      setQueue(rebuilt.queue);
      setInitialized(true);
      if (contextChanged || rebuilt.queue[0]?.id !== prevTopId) {
        setRevealed(false);
      }
    })();
  }, []);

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
      showToast('已追加为我的首选助记', 'success');
    },
    [words, showToast]
  );

  const handleEditMnemonicAt = useCallback(
    async (wordId: string, index: number, text: string) => {
      const target = words.find((w) => w.id === wordId);
      if (!target) return;
      const updated = editMnemonicAtIndexOnWord(target, index, text);
      await db.words.put(updated);
      notifyLocalDataChanged();
      setQueue((prev) => prev.map((w) => (w.id === wordId ? updated : w)));
      showToast(text.trim() ? '助记已更新' : '已移除本条助记', 'success');
    },
    [words, showToast]
  );

  const totalSessionPlanned = todayStats.completedUnique + queue.length;
  const completedCount = todayStats.completedUnique;
  const progressPercent =
    totalSessionPlanned > 0
      ? Math.min(100, Math.round((completedCount / totalSessionPlanned) * 100))
      : 100;

  const nowForCount = Date.now();
  const upcomingReviewCount = words.filter(
    (w) =>
      !w.deleted &&
      w.status !== 'new' &&
      !w.inSessionRetry &&
      w.nextReviewAt > 0 &&
      isWordInBook(w, settings.activeBookId) &&
      !isWordDueForStudy(w, nowForCount)
  ).length;

  const upcomingDeck = useMemo(() => queue.slice(0, 4), [queue]);

  return {
    loading: !initialized,
    currentWord,
    upcomingDeck,
    queueLength: queue.length,
    revealed,
    exitDirection,
    lastExitTransition,
    toast,
    showToast,
    completedCount,
    totalSessionPlanned,
    progressPercent,
    backlogCount: queueMeta.backlogCount,
    newWordsPausedByBacklog: queueMeta.newWordsPausedByBacklog,
    remainingNewAvailable: words.filter(
      (w) => !w.deleted && w.status === 'new' && isWordInBook(w, settings.activeBookId)
    ).length,
    upcomingReviewCount,
    handleReveal,
    handleRate,
    handleSelectMnemonicIndex,
    handleAppendMnemonic,
    handleEditMnemonicAt,
    loadMoreNewWords,
    loadMoreDueReviews,
    loadAheadReviews,
    refreshQueue,
  };
}
