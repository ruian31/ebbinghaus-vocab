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
  buildAheadReviewQueue,
  buildExtraDueReviewQueue,
  buildTodayQueue,
  getDateKey,
  getMsUntilNextStudyDay,
  getStudyDayStart,
  insertBackIntoQueue,
  isWordDueForStudy,
  reconcileActiveExtraQueue,
  scheduleNextReview,
} from '../lib/ebbinghaus';
import { speakWord } from '../lib/speech';

export interface StudyToast {
  id: number;
  text: string;
  tone: 'neutral' | 'warn' | 'success';
}

const EMPTY_WORDS: WordItem[] = [];
const EMPTY_LOGS: ReviewLog[] = [];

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
      queueRef.current = queueMeta.queue;
      setQueue(queueMeta.queue);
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
      const resetQueue = buildTodayQueue(
        words,
        settings,
        todayStats.newCompleted,
        todayStats.reviewCompleted
      ).queue;
      queueRef.current = resetQueue;
      setQueue(resetQueue);
      setRevealed(false);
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
    async (rating: ReviewRating) => {
      if (!currentWord || ratingInFlightRef.current) return;
      ratingInFlightRef.current = true;
      try {
        const now = Date.now();
        const result = scheduleNextReview(
          currentWord,
          rating,
          settings.intervalsHours,
          now
        );

        setExitDirection(rating <= 2 ? -1 : 1);

        const log: ReviewLog = {
          id: `log-${now}-${Math.random().toString(36).slice(2, 7)}`,
          wordId: currentWord.id,
          rating,
          prevStage: currentWord.stage,
          nextStage: result.updatedWord.stage,
          reviewedAt: now,
          dateKey: getDateKey(now),
        };

        await db.transaction('rw', db.words, db.reviewLogs, async () => {
          await db.words.put(result.updatedWord);
          await db.reviewLogs.put(log);
        });

        const isRoundComplete = result.requeueOffset === null && queueRef.current.length <= 1;

        setQueue((prev) => {
          const next =
            result.requeueOffset !== null
              ? insertBackIntoQueue(prev, result.updatedWord, result.requeueOffset)
              : prev.filter((w) => w.id !== currentWord.id);
          queueRef.current = next;
          if (next.length === 0) {
            extraQueueModeRef.current = null;
          }
          return next;
        });

        setRevealed(false);
        showToast(
          result.nextIntervalLabel,
          rating === 1 ? 'warn' : rating >= 3 ? 'success' : 'neutral'
        );
        notifyLocalDataChanged({ immediate: isRoundComplete });
      } finally {
        ratingInFlightRef.current = false;
      }
    },
    [currentWord, settings.intervalsHours, showToast]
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
      setQueue(extraNew);
      setRevealed(false);
      showToast(`已载入 ${extraNew.length} 个新词`, 'success');
    },
    [words, settings.activeBookId, settings.dailyNewLimit, todayStats.newCompleted, showToast]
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
      setQueue(extraDue);
      setRevealed(false);
      showToast(`已载入 ${extraDue.length} 个积压复习词`, 'success');
    },
    [words, settings, showToast]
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
      setQueue(ahead);
      setRevealed(false);
      showToast(`已载入 ${ahead.length} 个即将到期的词`, 'success');
    },
    [words, settings, showToast]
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
      } else if (extraQueueModeRef.current && prevQueue.length > 0) {
        const preserved = reconcileActiveExtraQueue(
          prevQueue,
          freshWords,
          freshSettings.activeBookId,
          extraQueueModeRef.current
        );
        if (preserved.length > 0) {
          queueRef.current = preserved;
          setQueue(preserved);
          setInitialized(true);
          if (preserved[0]?.id !== prevTopId) {
            setRevealed(false);
          }
          return;
        }
        extraQueueModeRef.current = null;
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

  return {
    loading: !initialized,
    currentWord,
    queueLength: queue.length,
    revealed,
    exitDirection,
    toast,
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
