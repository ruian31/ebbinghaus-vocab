import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { RefreshCw, X } from 'lucide-react';
import { GlassCard } from '@/components/liquid-glass';
import type {
  AccentType,
  DictBookMeta,
  PlacementResult,
  PlacementTrackId,
} from '../../types/vocab';
import { db } from '../../lib/storage/db';
import { getWordBookIds, parseActiveBookIds } from '../../lib/dicts/dictLoader';
import {
  PLACEMENT_AUTO_STOP_MIN_QUESTIONS,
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
} from '../../lib/placement/placement';
import {
  loadPlacementBank,
  loadRecentPlacementWords,
  recordRecentPlacementWords,
} from '../../lib/placement/placementBank';
import { refreshNestedGlass } from '../../lib/ui/motion';
import { useAnchoredModal } from '../../hooks/ui/useAnchoredModal';
import { useBackInterceptor } from '../../hooks/ui/useBackInterceptor';
import { useGlassReady } from '../../hooks/ui/useGlassReady';
import { useIsMobile } from '../../hooks/ui/useIsMobile';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { ModalBackdrop } from '../ui/ModalBackdrop';
import { CurveLoadingMark } from '../ui/CurveLoadingMark';
import { BookPreviewView } from '../vocab/BookPreviewView';
import { PlacementQuizStep } from './PlacementQuizStep';
import { PlacementResultStep } from './PlacementResultStep';

type PlacementStage = 'quiz' | 'result';

interface PlacementTestModalProps {
  initialView: 'quiz' | 'result';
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
    initialView === 'result' && savedResult ? 'result' : 'quiz'
  );
  const [bank, setBank] = useState<PlacementBankData | null>(null);
  const [bankLoading, setBankLoading] = useState(true);
  const [bankError, setBankError] = useState<string | null>(null);
  const [progressByBook, setProgressByBook] = useState<Record<string, BookProgressHint>>({});

  const [selectedTrack, setSelectedTrack] = useState<PlacementTrackId>(
    savedResult?.track ?? 'any'
  );
  const [answers, setAnswers] = useState<PlacementAnswerRecord[]>([]);
  const [currentQuestion, setCurrentQuestion] = useState<PlacementQuestion | null>(null);
  const [sessionResult, setSessionResult] = useState<PlacementResult | null>(savedResult);
  const [previewBook, setPreviewBook] = useState<DictBookMeta | null>(null);
  const [showEarlyFinishConfirm, setShowEarlyFinishConfirm] = useState(false);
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

  // 题库就绪且处于答题阶段时，自动起第一题（零前置选方向负担）
  useEffect(() => {
    if (stage !== 'quiz' || !bank || currentQuestion || answers.length > 0) return;
    recentWordsRef.current = loadRecentPlacementWords();
    const firstQ = pickNextPlacementQuestion(
      bank,
      [],
      'any',
      Math.random,
      recentWordsRef.current
    );
    if (firstQ) {
      setCurrentQuestion(firstQ);
    }
  }, [stage, bank, currentQuestion, answers.length]);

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

  // Android 返回键分层拦截：提前结算确认 -> 词表预览 -> 关闭弹层
  useBackInterceptor(true, onClose);
  useBackInterceptor(Boolean(previewBook), () => setPreviewBook(null));
  useBackInterceptor(showEarlyFinishConfirm, () => setShowEarlyFinishConfirm(false));

  // 确认弹窗开启时按 Escape 安全回到继续精测
  useEffect(() => {
    if (!showEarlyFinishConfirm) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowEarlyFinishConfirm(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showEarlyFinishConfirm]);

  const activeBookSet = useMemo(() => {
    const parsed = parseActiveBookIds(activeBookId);
    if (!parsed) return new Set(installedSet);
    return new Set(parsed);
  }, [activeBookId, installedSet]);

  const currentEstimate = useMemo(
    () => estimateAbility(answers, 'any', bank),
    [answers, bank]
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
      track: selectedTrack,
      catalog,
      bookProfiles: bank?.bookProfiles,
      progressByBook,
    });
  }, [displayedResult, selectedTrack, catalog, bank?.bookProfiles, progressByBook]);

  const finalizeSession = useCallback(
    (finalAnswers: PlacementAnswerRecord[]) => {
      if (!bank || finalAnswers.length === 0) return;
      const finalEstimate = estimateAbility(finalAnswers, 'any', bank);
      const recs = recommendBooks({
        theta: finalEstimate.theta,
        scaleMax: 16,
        track: selectedTrack,
        catalog,
        bookProfiles: bank.bookProfiles,
        progressByBook,
      });
      const built = buildPlacementResult({
        answers: finalAnswers,
        track: selectedTrack,
        recommendations: recs,
        bank,
      });
      recordRecentPlacementWords(finalAnswers.map((a) => a.word));
      setShowEarlyFinishConfirm(false);
      setSessionResult(built);
      setCurrentQuestion(null);
      setStage('result');
      void onSaveResult(built);
    },
    [bank, selectedTrack, catalog, progressByBook, onSaveResult]
  );

  const handleRetake = useCallback(() => {
    if (!bank) {
      setStage('quiz');
      return;
    }
    recentWordsRef.current = loadRecentPlacementWords();
    const firstQ = pickNextPlacementQuestion(
      bank,
      [],
      'any',
      Math.random,
      recentWordsRef.current
    );
    setAnswers([]);
    setShowEarlyFinishConfirm(false);
    setCurrentQuestion(firstQ);
    setStage('quiz');
  }, [bank]);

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

      const nextEstimate = estimateAbility(nextAnswers, 'any', bank);
      const nextReadiness = evaluatePlacementReadiness(nextAnswers, nextEstimate, availableBands);

      if (!nextReadiness.shouldAutoFinish) {
        const nextQ = pickNextPlacementQuestion(
          bank,
          nextAnswers,
          'any',
          Math.random,
          recentWordsRef.current
        );
        if (nextQ) {
          setCurrentQuestion(nextQ);
          return;
        }
      }

      finalizeSession(nextAnswers);
    },
    [bank, currentQuestion, answers, availableBands, finalizeSession]
  );

  const handleConfirmEarlyFinish = useCallback(() => {
    if (!currentReadiness.canFinishEarly) {
      setShowEarlyFinishConfirm(false);
      return;
    }
    finalizeSession(answers);
  }, [currentReadiness.canFinishEarly, finalizeSession, answers]);

  const handleChooseRecommended = useCallback(
    async (book: DictBookMeta) => {
      await onSelectBook(book);
      onClose();
    },
    [onSelectBook, onClose]
  );

  const halfErrorSpan = Math.max(
    150,
    Math.round((currentEstimate.vocabHigh - currentEstimate.vocabLow) / 2 / 50) * 50
  );
  const approxMoreQuestions = Math.max(8, PLACEMENT_AUTO_STOP_MIN_QUESTIONS - answers.length);

  const headerTitle = stage === 'quiz' ? '自适应词汇测验' : '词汇阶梯诊断报告';

  const earlyConfirmOverlay = (
    <AnimatePresence>
      {showEarlyFinishConfirm && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => setShowEarlyFinishConfirm(false)}
          className="col-start-1 row-start-1 z-30 flex items-center justify-center bg-black/35 p-5 backdrop-blur-[3px]"
        >
          <motion.div
            role="alertdialog"
            aria-modal="true"
            aria-label="提前查看初步结果确认"
            initial={{ opacity: 0, scale: 0.94, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 6 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-[330px] rounded-2xl border p-5 shadow-2xl ${
              glass
                ? 'border-black/10 bg-[#fbfcfe]/95 dark:border-white/14 dark:bg-[#181d28]/95'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
            }`}
          >
            <h4 className="text-[15.5px] font-semibold text-[var(--text-primary)]">
              现在查看初步结果？
            </h4>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
              当前估算误差约{' '}
              <strong className="font-semibold tabular-nums text-[var(--text-primary)]">
                ±{halfErrorSpan.toLocaleString()} 词
              </strong>
              ；再继续答约{' '}
              <span className="tabular-nums font-medium text-[var(--text-primary)]">
                {approxMoreQuestions}
              </span>{' '}
              题可进一步收窄误差，推荐结果会更精准。
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleConfirmEarlyFinish}
                className={`rounded-xl border px-3.5 py-2 text-[12.5px] font-medium active:scale-95 transition cursor-pointer ${
                  glass
                    ? 'border-black/10 bg-black/[0.03] text-[var(--text-secondary)] hover:text-[var(--text-primary)] dark:border-white/14 dark:bg-white/[0.06]'
                    : 'border-[var(--border-strong)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                直接看结果
              </button>
              <button
                type="button"
                onClick={() => setShowEarlyFinishConfirm(false)}
                className="rounded-xl bg-[var(--accent)] px-4 py-2 text-[12.5px] font-semibold text-white hover:opacity-92 active:scale-95 transition cursor-pointer"
              >
                继续精测
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  const bodyContent = (
    <>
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
          <div className="min-h-0 flex-1 overflow-hidden">
            {bankLoading && stage !== 'result' ? (
              <div className="flex h-full flex-col">
                <div
                  className="flex shrink-0 items-center justify-end px-4 pt-3.5"
                  style={
                    isMobile
                      ? { paddingTop: 'calc(0.875rem + env(safe-area-inset-top, 0px))' }
                      : undefined
                  }
                >
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="关闭"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex flex-1 flex-col items-center justify-center gap-3 text-[13px] text-[var(--text-muted)]">
                  <CurveLoadingMark size="sm" loop />
                  <span>正在准备分级测验题库…</span>
                </div>
              </div>
            ) : bankError && stage !== 'result' ? (
              <div className="flex h-full flex-col">
                <div
                  className="flex shrink-0 items-center justify-end px-4 pt-3.5"
                  style={
                    isMobile
                      ? { paddingTop: 'calc(0.875rem + env(safe-area-inset-top, 0px))' }
                      : undefined
                  }
                >
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="关闭"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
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
              </div>
            ) : stage === 'quiz' && currentQuestion ? (
              <PlacementQuizStep
                glass={glass}
                isMobile={isMobile}
                useWebGLModal={useWebGLModal}
                question={currentQuestion}
                answeredCount={answers.length}
                estimate={currentEstimate}
                readiness={currentReadiness}
                accent={accent}
                autoSpeak={autoSpeak}
                hasSavedResult={Boolean(displayedResult)}
                shortcutsPaused={showEarlyFinishConfirm}
                onAnswer={handleAnswer}
                onRequestFinishEarly={() => setShowEarlyFinishConfirm(true)}
                onViewSavedResult={() => setStage('result')}
                onClose={onClose}
              />
            ) : displayedResult ? (
              <PlacementResultStep
                glass={glass}
                isMobile={isMobile}
                useWebGLModal={useWebGLModal}
                result={displayedResult}
                selectedTrack={selectedTrack}
                onSelectTrack={setSelectedTrack}
                recommendations={liveRecommendations}
                activeBookSet={activeBookSet}
                installedSet={installedSet}
                loadingBookId={loadingBookId}
                progressByBook={progressByBook}
                onChooseBook={handleChooseRecommended}
                onPreviewBook={setPreviewBook}
                onRetake={handleRetake}
                onBrowseAll={onBrowseAllBooks}
                onClose={onClose}
              />
            ) : null}
          </div>
        </motion.div>
      )}

      {earlyConfirmOverlay}

      <AnimatePresence>
        {previewBook && (
          <BookPreviewView
            key={previewBook.id}
            book={previewBook}
            accent={accent}
            isActive={activeBookSet.has(previewBook.id)}
            isInstalled={installedSet.has(previewBook.id)}
            isLoadingAction={loadingBookId === previewBook.id}
            respectTopSafeArea={isMobile}
            onBack={() => setPreviewBook(null)}
            onChoose={handleChooseRecommended}
            onClose={onClose}
          />
        )}
      </AnimatePresence>
    </>
  );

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
