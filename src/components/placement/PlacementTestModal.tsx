import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Compass, Loader2, RefreshCw, X } from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import type {
  AccentType,
  DictBookMeta,
  PlacementResult,
  PlacementTrackId,
} from '../../types/vocab';
import { db } from '../../lib/db';
import { getWordBookIds, parseActiveBookIds } from '../../lib/dictLoader';
import {
  buildPlacementResult,
  estimateAbility,
  evaluatePlacementReadiness,
  pickNextPlacementQuestion,
  recommendBooks,
  type BookProgressHint,
  type PlacementAnswerOutcome,
  type PlacementAnswerRecord,
  type PlacementBankData,
  type PlacementQuestion,
} from '../../lib/placement';
import {
  loadPlacementBank,
  loadRecentPlacementWords,
  recordRecentPlacementWords,
} from '../../lib/placementBank';
import { refreshNestedGlass } from '../../lib/motion';
import { useAnchoredModal } from '../../hooks/useAnchoredModal';
import { useBackInterceptor } from '../../hooks/useBackInterceptor';
import { useGlassReady } from '../../hooks/useGlassReady';
import { useIsMobile } from '../../hooks/useIsMobile';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import { ModalBackdrop } from '../ui/ModalBackdrop';
import { BookPreviewView } from '../vocab/BookPreviewView';
import { PlacementIntroStep } from './PlacementIntroStep';
import { PlacementQuizStep } from './PlacementQuizStep';
import { PlacementResultStep } from './PlacementResultStep';

type PlacementStage = 'intro' | 'quiz' | 'result';

interface PlacementTestModalProps {
  initialView: 'intro' | 'result';
  savedResult: PlacementResult | null;
  catalog: DictBookMeta[];
  activeBookId: string;
  installedSet: Set<string>;
  loadingBookId: string | null;
  accent: AccentType;
  autoSpeak: boolean;
  onSaveResult: (result: PlacementResult) => Promise<PlacementResult | null>;
  onSelectBook: (book: DictBookMeta) => Promise<void>;
  onBrowseAllBooks: () => void;
  onClose: () => void;
}

export function PlacementTestModal({
  initialView,
  savedResult,
  catalog,
  activeBookId,
  installedSet,
  loadingBookId,
  accent,
  autoSpeak,
  onSaveResult,
  onSelectBook,
  onBrowseAllBooks,
  onClose,
}: PlacementTestModalProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const useWebGLModal = glass && !isMobile;

  const [stage, setStage] = useState<PlacementStage>(() =>
    initialView === 'result' && savedResult ? 'result' : 'intro'
  );
  const [bank, setBank] = useState<PlacementBankData | null>(null);
  const [bankLoading, setBankLoading] = useState(true);
  const [bankError, setBankError] = useState<string | null>(null);
  const [progressByBook, setProgressByBook] = useState<Record<string, BookProgressHint>>({});

  const [track, setTrack] = useState<PlacementTrackId>(savedResult?.track ?? 'any');
  const [answers, setAnswers] = useState<PlacementAnswerRecord[]>([]);
  const [currentQuestion, setCurrentQuestion] = useState<PlacementQuestion | null>(null);
  const [sessionResult, setSessionResult] = useState<PlacementResult | null>(savedResult);
  const [previewBook, setPreviewBook] = useState<DictBookMeta | null>(null);
  const recentWordsRef = useRef<Set<string>>(new Set());

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const glassReady = useGlassReady(dialogRef, 180, undefined, useWebGLModal);
  useAnchoredModal({
    dialogRef,
    ready: useWebGLModal ? glassReady : true,
    fallbackY: useWebGLModal ? 0 : 16,
    disabled: isMobile,
    onEntered: () => {
      if (useWebGLModal) refreshNestedGlass(dialogRef.current);
    },
  });

  // 同步云端刚拉下来的最新结果（若当前停留在结果页且尚未重新开测）
  useEffect(() => {
    if (savedResult && stage !== 'quiz') {
      setSessionResult((prev) =>
        !prev || savedResult.testedAt > prev.testedAt ? savedResult : prev
      );
    }
  }, [savedResult, stage]);

  const fetchBank = useCallback(() => {
    setBankLoading(true);
    setBankError(null);
    loadPlacementBank()
      .then((data) => {
        setBank(data);
        setBankLoading(false);
      })
      .catch((err) => {
        setBankError(err instanceof Error ? err.message : '加载测验题库失败');
        setBankLoading(false);
      });
  }, []);

  useEffect(() => {
    fetchBank();
  }, [fetchBank]);

  // 统计已安装词书的本地学习进度（仅用于推荐避让与标签展示，不改动任何词条）
  useEffect(() => {
    let mounted = true;
    db.words
      .toArray()
      .then((allWords) => {
        if (!mounted) return;
        const map: Record<string, BookProgressHint> = {};
        for (const w of allWords) {
          if (w.deleted) continue;
          const bIds = getWordBookIds(w);
          for (const id of bIds) {
            const entry = map[id] || { total: 0, learned: 0, mastered: 0 };
            entry.total += 1;
            if (w.status !== 'new' || w.reviewCount > 0) entry.learned += 1;
            if (w.status === 'mastered') entry.mastered += 1;
            map[id] = entry;
          }
        }
        setProgressByBook(map);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  // Android 返回键与多层弹层拦截（先退词表预览 -> 测验中退回选方向 -> 关闭弹层）
  useBackInterceptor(true, onClose);
  useBackInterceptor(stage === 'quiz', () => setStage('intro'));
  useBackInterceptor(Boolean(previewBook), () => setPreviewBook(null));

  const activeBookSet = useMemo(() => {
    const parsed = parseActiveBookIds(activeBookId);
    if (!parsed) return new Set(installedSet);
    return new Set(parsed);
  }, [activeBookId, installedSet]);

  const currentEstimate = useMemo(
    () => estimateAbility(answers, track, bank),
    [answers, track, bank]
  );

  const availableBands = useMemo(() => {
    if (!bank) return [];
    const asked = new Set(answers.map((a) => a.word.toLowerCase()));
    return bank.bands
      .filter((b) => b.words.some((w) => !asked.has(w.w.toLowerCase())))
      .map((b) => b.band);
  }, [bank, answers]);

  const currentReadiness = useMemo(
    () => evaluatePlacementReadiness(answers, currentEstimate, availableBands),
    [answers, currentEstimate, availableBands]
  );

  const displayedResult = sessionResult ?? savedResult;

  const liveRecommendations = useMemo(() => {
    if (!displayedResult) return [];
    return recommendBooks({
      theta: displayedResult.theta,
      scaleMax: displayedResult.scaleMax ?? 8,
      track: displayedResult.track,
      catalog,
      bookProfiles: bank?.bookProfiles,
      progressByBook,
    });
  }, [displayedResult, catalog, bank?.bookProfiles, progressByBook]);

  const finalizeSession = useCallback(
    (finalAnswers: PlacementAnswerRecord[], finalTrack: PlacementTrackId) => {
      if (!bank || finalAnswers.length === 0) return;
      const finalEstimate = estimateAbility(finalAnswers, finalTrack, bank);
      const recs = recommendBooks({
        theta: finalEstimate.theta,
        scaleMax: 16,
        track: finalTrack,
        catalog,
        bookProfiles: bank.bookProfiles,
        progressByBook,
      });
      const built = buildPlacementResult({
        answers: finalAnswers,
        track: finalTrack,
        recommendations: recs,
        bank,
      });
      recordRecentPlacementWords(finalAnswers.map((a) => a.word));
      setSessionResult(built);
      setCurrentQuestion(null);
      setStage('result');
      void onSaveResult(built);
    },
    [bank, catalog, progressByBook, onSaveResult]
  );

  const handleStartTrack = useCallback(
    (selectedTrack: PlacementTrackId) => {
      if (!bank) return;
      recentWordsRef.current = loadRecentPlacementWords();
      const firstQuestion = pickNextPlacementQuestion(
        bank,
        [],
        selectedTrack,
        Math.random,
        recentWordsRef.current
      );
      if (!firstQuestion) return;
      setTrack(selectedTrack);
      setAnswers([]);
      setCurrentQuestion(firstQuestion);
      setStage('quiz');
    },
    [bank]
  );

  const handleAnswer = useCallback(
    (outcome: PlacementAnswerOutcome) => {
      if (!bank || !currentQuestion) return;
      const nextAnswers: PlacementAnswerRecord[] = [
        ...answers,
        {
          word: currentQuestion.word,
          band: currentQuestion.band,
          outcome,
        },
      ];
      setAnswers(nextAnswers);

      const nextEstimate = estimateAbility(nextAnswers, track, bank);
      const nextReadiness = evaluatePlacementReadiness(nextAnswers, nextEstimate, availableBands);

      if (!nextReadiness.shouldAutoFinish) {
        const nextQ = pickNextPlacementQuestion(
          bank,
          nextAnswers,
          track,
          Math.random,
          recentWordsRef.current
        );
        if (nextQ) {
          setCurrentQuestion(nextQ);
          return;
        }
      }

      finalizeSession(nextAnswers, track);
    },
    [bank, currentQuestion, answers, track, availableBands, finalizeSession]
  );

  const handleFinishEarly = useCallback(() => {
    if (!currentReadiness.canFinishEarly) return;
    finalizeSession(answers, track);
  }, [currentReadiness.canFinishEarly, finalizeSession, answers, track]);

  const handleChooseRecommended = useCallback(
    async (book: DictBookMeta) => {
      await onSelectBook(book);
      onClose();
    },
    [onSelectBook, onClose]
  );

  const headerTitle =
    stage === 'intro'
      ? '词汇水平测试 · 智能选书'
      : stage === 'quiz'
      ? '自适应词汇测验'
      : '词汇水平评估报告';

  const bodyContent = (
    <>
      {/* Main Content Layer */}
      {(!previewBook || !useWebGLModal) && (
        <motion.div
          animate={
            !useWebGLModal
              ? {
                  x: previewBook ? -24 : 0,
                  opacity: previewBook ? 0.25 : 1,
                  scale: previewBook ? 0.985 : 1,
                }
              : { opacity: 1 }
          }
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          aria-hidden={Boolean(previewBook)}
          className={`col-start-1 row-start-1 z-10 flex h-full w-full flex-col overflow-hidden ${
            previewBook ? 'pointer-events-none select-none' : ''
          }`}
        >
          {/* Header */}
          <div
            className={`flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3.5 sm:px-5 sm:py-4 ${
              glass
                ? 'border-black/8 dark:border-white/10'
                : 'border-[var(--border-subtle)]'
            }`}
            style={isMobile ? { paddingTop: 'max(0.85rem, env(safe-area-inset-top))' } : undefined}
          >
            <div className="flex min-w-0 items-center gap-2">
              {stage === 'quiz' && (
                <button
                  type="button"
                  onClick={() => setStage('intro')}
                  aria-label="返回重选方向"
                  title="返回重选方向"
                  className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full active:scale-90 transition-[background-color,transform] cursor-pointer ${
                    glass
                      ? 'bg-black/[0.06] text-[var(--text-secondary)] hover:text-[var(--text-primary)] dark:bg-white/[0.1]'
                      : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}
              <h3 className="flex min-w-0 items-center gap-2 truncate text-[16px] font-semibold text-[var(--text-primary)]">
                <Compass className="h-4.5 w-4.5 shrink-0 text-[var(--accent)]" />
                <span className="truncate">{headerTitle}</span>
              </h3>
            </div>

            {useWebGLModal ? (
              <GlassButton
                size="sm"
                material="clear"
                icon={<X />}
                onClick={onClose}
                aria-label="关闭"
                className="w-8 !px-0"
              />
            ) : (
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭"
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full active:scale-90 transition-[background-color,color,transform] cursor-pointer ${
                  glass
                    ? 'bg-black/[0.06] text-[var(--text-secondary)] dark:bg-white/[0.1]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Stage Area */}
          <div className="min-h-0 flex-1 overflow-hidden">
            {bankLoading && stage !== 'result' ? (
              <div className="flex h-full flex-col items-center justify-center gap-2.5 text-[13.5px] text-[var(--text-muted)]">
                <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
                <span>正在准备分级测验题库...</span>
              </div>
            ) : bankError && stage !== 'result' ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                <p className="text-[13.5px] text-rose-600 dark:text-rose-400">{bankError}</p>
                <button
                  type="button"
                  onClick={fetchBank}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[13px] font-medium text-white active:scale-95 transition-transform cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>重试加载</span>
                </button>
              </div>
            ) : stage === 'intro' ? (
              <PlacementIntroStep
                glass={glass}
                savedResult={displayedResult}
                onSelectTrack={handleStartTrack}
                onViewSavedResult={() => setStage('result')}
              />
            ) : stage === 'quiz' && currentQuestion ? (
              <PlacementQuizStep
                glass={glass}
                question={currentQuestion}
                answeredCount={answers.length}
                estimate={currentEstimate}
                readiness={currentReadiness}
                accent={accent}
                autoSpeak={autoSpeak}
                onAnswer={handleAnswer}
                onFinishEarly={handleFinishEarly}
              />
            ) : displayedResult ? (
              <PlacementResultStep
                glass={glass}
                result={displayedResult}
                recommendations={liveRecommendations}
                activeBookSet={activeBookSet}
                installedSet={installedSet}
                loadingBookId={loadingBookId}
                progressByBook={progressByBook}
                onChooseBook={handleChooseRecommended}
                onPreviewBook={setPreviewBook}
                onRetake={() => setStage('intro')}
                onBrowseAll={onBrowseAllBooks}
              />
            ) : null}
          </div>
        </motion.div>
      )}

      {/* Embedded Book Preview Overlay (Reuses BookPreviewView seamlessly) */}
      <AnimatePresence>
        {previewBook && (
          <BookPreviewView
            key={previewBook.id}
            book={previewBook}
            accent={accent}
            isActive={activeBookSet.has(previewBook.id)}
            isInstalled={installedSet.has(previewBook.id)}
            isLoadingAction={loadingBookId === previewBook.id}
            onBack={() => setPreviewBook(null)}
            onChoose={handleChooseRecommended}
            onClose={onClose}
          />
        )}
      </AnimatePresence>
    </>
  );

  // 移动端：专注全屏卡片容器（底部与顶部安全区适配，杜绝答题误滑退出）
  if (isMobile) {
    return (
      <div
        data-glass-skip=""
        className="fixed inset-0 z-[70] flex flex-col overflow-hidden"
      >
        <ModalBackdrop onClick={onClose} />
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={headerTitle}
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24, transition: { duration: 0.16, ease: [0.32, 0, 0.67, 0] } }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          onClick={(e) => e.stopPropagation()}
          className={`relative z-10 grid h-full w-full overflow-hidden ${
            glass
              ? 'bg-[#fbfcfe] dark:bg-[#141923]'
              : 'bg-[var(--bg-surface)]'
          }`}
        >
          {bodyContent}
        </motion.div>
      </div>
    );
  }

  // 桌面端轻量模式
  if (!glass) {
    return (
      <div className="fixed inset-0 z-[65] flex items-center justify-center p-3 md:p-5">
        <ModalBackdrop onClick={onClose} />
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={headerTitle}
          onClick={(e) => e.stopPropagation()}
          className="relative z-10 grid h-[min(640px,86vh)] w-full max-w-2xl overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl will-change-transform"
        >
          {bodyContent}
        </div>
      </div>
    );
  }

  // 桌面端液态玻璃模式
  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center p-3 md:p-5">
      <ModalBackdrop onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={headerTitle}
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 h-[min(640px,86vh)] w-full max-w-2xl will-change-transform"
      >
        <GlassCard tint={0.78} blur={12} className="h-full w-full rounded-[28px]">
          <div data-glass-skip="" className="grid h-full w-full overflow-hidden rounded-[28px]">
            {bodyContent}
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
