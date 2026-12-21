import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BookMarked, ChevronDown, Undo2 } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import { toast } from '@/components/liquid-glass/glass-toast';
import { useLiquidGlassEnabled } from '../lib/liquidGlassMode';
import type { ReviewRating, UserSettings } from '../types/vocab';
import { previewNextInterval } from '../lib/ebbinghaus';
import { DEFAULT_SHORTCUTS, formatKeyCode } from '../lib/shortcuts';
import { speakWord } from '../lib/speech';
import { useIsMobile } from '../hooks/useIsMobile';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import type { useStudySession } from '../hooks/useStudySession';
import { FlashcardDeck } from '../components/study/FlashcardDeck';
import { RatingBar } from '../components/study/RatingBar';
import { SessionComplete } from '../components/study/SessionComplete';

const RATING_LABELS: Record<ReviewRating, string> = {
  1: '忘记',
  2: '模糊',
  3: '记得',
  4: '简单',
};

interface StudyPageProps {
  settings: UserSettings;
  onUpdateSettings: (partial: Partial<UserSettings>) => Promise<UserSettings>;
  session: ReturnType<typeof useStudySession>;
  activeBookName: string;
  onOpenBookSelector: () => void;
  isActive: boolean;
}

export function StudyPage({
  settings,
  onUpdateSettings,
  session,
  activeBookName,
  onOpenBookSelector,
  isActive,
}: StudyPageProps) {
  const {
    loading,
    currentWord,
    upcomingDeck,
    revealed,
    lastExitTransition,
    canUndo,
    lastUndoAction,
    lastUndoEventId,
    completedCount,
    totalSessionPlanned,
    backlogCount,
    dailyNewCap,
    newWordsCappedForRamp,
    remainingNewAvailable,
    upcomingReviewCount,
    handleReveal,
    handleRate,
    handleUndo,
    consumeExitTransition,
    consumeUndoEvent,
    handleSelectMnemonicIndex,
    handleAppendMnemonic,
    handleEditMnemonicAt,
    loadMoreNewWords,
    loadMoreDueReviews,
    loadAheadReviews,
  } = session;

  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const [hoveredRating, setHoveredRating] = useState<ReviewRating | null>(null);
  const [dragPillVisible, setDragPillVisible] = useState(false);

  useEffect(() => {
    setHoveredRating(null);
  }, [currentWord?.id, currentWord?.reviewCount, revealed]);

  const handleSpeak = () => {
    if (currentWord) {
      speakWord(currentWord.word, settings.accent);
    }
  };

  const handleToggleAccent = async () => {
    const nextAccent = settings.accent === 'en-US' ? 'en-GB' : 'en-US';
    await onUpdateSettings({ accent: nextAccent });
    if (currentWord) {
      speakWord(currentWord.word, nextAccent);
    }
  };

  const handleUndoWithToast = async () => {
    if (!canUndo) return;
    const prev = lastUndoAction;
    await handleUndo();
    if (glass && prev) {
      toast(`已撤销「${prev.word}」的评分`, {
        description: `原评分：${RATING_LABELS[prev.rating]}`,
      });
    }
  };

  useKeyboardShortcuts({
    enabled: isActive,
    hasCurrentWord: Boolean(currentWord),
    revealed,
    canUndo,
    shortcuts: settings.shortcuts,
    onReveal: handleReveal,
    onSpeak: handleSpeak,
    onUndo: () => {
      void handleUndoWithToast();
    },
    onRate: handleRate,
  });

  const undoKeyLabel = formatKeyCode((settings.shortcuts ?? DEFAULT_SHORTCUTS).undo);
  const undoTitle = lastUndoAction
    ? `撤销上次评分：「${lastUndoAction.word}」（原评分：${RATING_LABELS[lastUndoAction.rating]}）· ${undoKeyLabel} / Ctrl+Z`
    : `暂无可撤销的评分（${undoKeyLabel} / Ctrl+Z）`;

  const headerStageTitle = loading
    ? '正在加载...'
    : currentWord
    ? currentWord.inSessionRetry
      ? previewNextInterval(currentWord, settings.intervalsHours)
      : currentWord.stage === 0
      ? previewNextInterval(currentWord, settings.intervalsHours)
      : `第 ${currentWord.stage} 阶段 · ${previewNextInterval(currentWord, settings.intervalsHours)}`
    : '今日计划已完成';

  const mobileLayout = settings.mobileRatingLayout ?? 'grid2x2';
  const mobileSticky = settings.mobileRatingSticky ?? true;
  const useStickyMobileDock = isMobile && mobileSticky && !loading && Boolean(currentWord);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Desktop Top Status Header */}
      {glass ? (
        <header className="hidden md:flex h-[58px] shrink-0 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-white/45 dark:bg-[#10131a]/45 backdrop-blur-xl px-7">
          <div className="flex items-center gap-3 min-w-0">
            <span className="truncate text-[14.5px] font-semibold text-[var(--text-primary)]">
              {headerStageTitle}
            </span>
            <GlassButton
              size="sm"
              material="clear"
              icon={<ChevronDown />}
              iconPosition="end"
              onClick={onOpenBookSelector}
              title="点击切换学习词书"
              className="max-w-[220px]"
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <BookMarked className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate max-w-[140px]">{activeBookName}</span>
              </span>
            </GlassButton>
          </div>
          <div className="flex shrink-0 items-center gap-3 text-[12.5px]">
            <GlassButton
              size="sm"
              material="clear"
              icon={<Undo2 />}
              iconPosition="start"
              onClick={() => void handleUndoWithToast()}
              disabled={!canUndo}
              title={undoTitle}
              aria-label={undoTitle}
            >
              <span className="inline-flex items-center gap-1.5 leading-none">
                <span className="text-trim">撤销</span>
                <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded bg-black/8 dark:bg-white/12 px-1 font-mono text-[10.5px] leading-none">
                  <span className="text-trim">{undoKeyLabel}</span>
                </span>
              </span>
            </GlassButton>
            <span className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 backdrop-blur-sm px-3.5 font-medium text-[var(--text-secondary)]">
              <span className="text-trim">今日学习</span>
              <strong className="text-trim font-semibold tabular-nums text-[var(--text-primary)]">
                {completedCount} / {totalSessionPlanned}
              </strong>
            </span>
          </div>
        </header>
      ) : (
        <header className="hidden md:flex h-[58px] shrink-0 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 backdrop-blur-md px-7">
          <div className="flex items-center gap-3 min-w-0">
            <span className="truncate text-[14.5px] font-semibold text-[var(--text-primary)]">
              {headerStageTitle}
            </span>
            <button
              type="button"
              onClick={onOpenBookSelector}
              title="点击切换学习词书"
              className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-[12px] font-medium leading-none text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
            >
              <BookMarked className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim max-w-[150px] truncate py-[3px]">{activeBookName}</span>
              <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
            </button>
          </div>
          <div className="flex shrink-0 items-center gap-2.5 text-[12.5px]">
            <button
              type="button"
              onClick={() => void handleUndoWithToast()}
              disabled={!canUndo}
              title={undoTitle}
              aria-label={undoTitle}
              className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium leading-none transition-colors ${
                canUndo
                  ? 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer'
                  : 'border-[var(--border-subtle)]/70 bg-[var(--bg-subtle)]/50 text-[var(--text-muted)] opacity-50 cursor-not-allowed'
              }`}
            >
              <Undo2 className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">撤销</span>
              <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded bg-[var(--bg-subtle)] px-1 font-mono text-[10.5px] text-[var(--text-muted)]">
                <span className="text-trim">{undoKeyLabel}</span>
              </span>
            </button>
            <span className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--bg-subtle)] px-3 font-medium text-[var(--text-secondary)]">
              <span className="text-trim">今日学习</span>
              <strong className="text-trim font-semibold tabular-nums text-[var(--text-primary)]">
                {completedCount} / {totalSessionPlanned}
              </strong>
            </span>
          </div>
        </header>
      )}

      {/* Main Centered Study Stage */}
      <div
        className={`relative flex flex-1 min-h-0 flex-col items-center overflow-y-auto overflow-x-clip px-5 md:px-8 md:py-10 ${
          useStickyMobileDock ? 'py-3' : 'justify-center py-4'
        }`}
      >
        <div
          className={`flex w-full max-w-[356px] sm:max-w-[420px] md:max-w-[580px] flex-col items-center ${
            useStickyMobileDock ? 'my-auto' : ''
          }`}
        >
        {/* Mobile Active Book Quick Switch + Undo Pills */}
        {glass ? (
          <div
            className={`md:hidden mb-5 flex items-center justify-center gap-2.5 max-w-full transition-[opacity,transform] duration-150 ${
              dragPillVisible ? 'opacity-0 scale-95 pointer-events-none' : 'opacity-100 scale-100'
            }`}
          >
            <GlassButton
              size="sm"
              material="clear"
              icon={<ChevronDown />}
              iconPosition="end"
              onClick={onOpenBookSelector}
            >
              <span className="inline-flex items-center gap-1.5">
                <BookMarked className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <span className="max-w-[160px] truncate">{activeBookName}</span>
              </span>
            </GlassButton>

            <AnimatePresence>
              {canUndo && (
                <motion.div
                  key="mobile-undo-pill"
                  initial={{ opacity: 0, scale: 0.9, x: -4 }}
                  animate={{ opacity: 1, scale: 1, x: 0 }}
                  exit={{ opacity: 0, scale: 0.9, x: -4 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                >
                  <GlassButton
                    size="sm"
                    material="clear"
                    icon={<Undo2 />}
                    iconPosition="start"
                    onClick={() => void handleUndoWithToast()}
                    title={undoTitle}
                    aria-label={undoTitle}
                  >
                    撤销
                  </GlassButton>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        ) : (
          <div
            className={`md:hidden mb-5 flex items-center justify-center gap-2 max-w-full transition-[opacity,transform] duration-150 ${
              dragPillVisible ? 'opacity-0 scale-95 pointer-events-none' : 'opacity-100 scale-100'
            }`}
          >
            <button
              type="button"
              onClick={onOpenBookSelector}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-[12px] font-medium text-[var(--text-secondary)] shadow-xs"
            >
              <BookMarked className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <span className="max-w-[180px] truncate">{activeBookName}</span>
              <ChevronDown className="h-3 w-3 shrink-0 opacity-65" />
            </button>

            <AnimatePresence>
              {canUndo && (
                <motion.button
                  key="mobile-undo-pill"
                  type="button"
                  initial={{ opacity: 0, scale: 0.9, x: -4 }}
                  animate={{ opacity: 1, scale: 1, x: 0 }}
                  exit={{ opacity: 0, scale: 0.9, x: -4 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  whileTap={{ scale: 0.95 }}
                  onClick={() => void handleUndoWithToast()}
                  title={undoTitle}
                  aria-label={undoTitle}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-secondary)] shadow-xs active:border-[var(--accent)] active:text-[var(--accent)]"
                >
                  <Undo2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span>撤销</span>
                </motion.button>
              )}
            </AnimatePresence>
          </div>
        )}

        <div className="w-full max-w-[356px] sm:max-w-[420px] md:max-w-[580px] space-y-3.5 md:space-y-5">
          {loading ? (
            <div className="flex h-[326px] md:h-[420px] w-full items-center justify-center text-[13.5px] text-[var(--text-muted)]">
              正在准备今日复习计划...
            </div>
          ) : currentWord ? (
            <>
              <FlashcardDeck
                upcomingDeck={upcomingDeck}
                completedCount={completedCount}
                totalCount={totalSessionPlanned}
                revealed={revealed}
                accent={settings.accent}
                shortcuts={settings.shortcuts}
                hoveredRating={hoveredRating}
                lastExitTransition={lastExitTransition}
                lastUndoEventId={lastUndoEventId}
                onExitTransitionComplete={consumeExitTransition}
                onUndoAnimationComplete={consumeUndoEvent}
                onReveal={handleReveal}
                onRate={handleRate}
                onDragPillVisibleChange={setDragPillVisible}
                onSpeak={handleSpeak}
                onToggleAccent={handleToggleAccent}
                onSelectMnemonicIndex={handleSelectMnemonicIndex}
                onAppendMnemonic={handleAppendMnemonic}
                onEditMnemonicAt={handleEditMnemonicAt}
              />

              {!useStickyMobileDock && (
                <RatingBar
                  revealed={revealed}
                  shortcuts={settings.shortcuts}
                  mobileLayout={mobileLayout}
                  mobileSticky={false}
                  onReveal={handleReveal}
                  onRate={handleRate}
                  onHoverRating={setHoveredRating}
                />
              )}
            </>
          ) : (
            <SessionComplete
              completedCount={completedCount}
              remainingNewAvailable={remainingNewAvailable}
              upcomingReviewCount={upcomingReviewCount}
              backlogCount={backlogCount}
              dailyNewCap={dailyNewCap}
              newWordsCappedForRamp={newWordsCappedForRamp}
              canUndo={canUndo}
              lastUndoWord={lastUndoAction?.word}
              onUndo={() => void handleUndoWithToast()}
              onLoadMoreNew={() => loadMoreNewWords(10)}
              onLoadMoreDueReviews={() => loadMoreDueReviews(20)}
              onLoadAheadReviews={() => loadAheadReviews(15)}
            />
          )}
        </div>
        </div>
      </div>

      {/* Mobile Sticky Bottom Rating Dock */}
      {useStickyMobileDock && (
        <div
          className={`shrink-0 border-t border-[var(--border-subtle)] px-4 pt-2.5 pb-3 ${
            glass
              ? 'bg-[var(--bg-surface)]/72 backdrop-blur-xl'
              : 'bg-[var(--bg-surface)]/95 backdrop-blur-md'
          }`}
        >
          <div className="mx-auto w-full max-w-[580px]">
            <RatingBar
              revealed={revealed}
              shortcuts={settings.shortcuts}
              mobileLayout={mobileLayout}
              mobileSticky={true}
              onReveal={handleReveal}
              onRate={handleRate}
              onHoverRating={setHoveredRating}
            />
          </div>
        </div>
      )}
    </div>
  );
}
