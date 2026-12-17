import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BookMarked, ChevronDown } from 'lucide-react';
import type { ReviewRating, UserSettings } from '../types/vocab';
import { estimateRetention, previewNextInterval } from '../lib/ebbinghaus';
import { speakWord } from '../lib/speech';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import type { useStudySession } from '../hooks/useStudySession';
import { FlashcardDeck } from '../components/study/FlashcardDeck';
import { RatingBar } from '../components/study/RatingBar';
import { SessionComplete } from '../components/study/SessionComplete';
import { SPRING_SNAPPY } from '../lib/motion';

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
    toast,
    showToast,
    completedCount,
    totalSessionPlanned,
    backlogCount,
    remainingNewAvailable,
    upcomingReviewCount,
    handleReveal,
    handleRate,
    handleSelectMnemonicIndex,
    handleAppendMnemonic,
    handleEditMnemonicAt,
    loadMoreNewWords,
    loadMoreDueReviews,
    loadAheadReviews,
  } = session;

  const [hoveredRating, setHoveredRating] = useState<ReviewRating | null>(null);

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

  useKeyboardShortcuts({
    enabled: isActive && Boolean(currentWord),
    revealed,
    shortcuts: settings.shortcuts,
    onReveal: handleReveal,
    onSpeak: handleSpeak,
    onRate: handleRate,
  });

  const retention = currentWord ? estimateRetention(currentWord) : 100;
  const headerStageTitle = loading
    ? '正在加载...'
    : currentWord
    ? currentWord.inSessionRetry
      ? previewNextInterval(currentWord, settings.intervalsHours)
      : currentWord.stage === 0
      ? previewNextInterval(currentWord, settings.intervalsHours)
      : `第 ${currentWord.stage} 阶段 · ${previewNextInterval(currentWord, settings.intervalsHours)}`
    : '今日计划已完成';

  return (
    <div className="flex h-full flex-col">
      {/* Desktop Top Status Header */}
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
          <span className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--bg-subtle)] px-3 font-medium text-[var(--text-secondary)]">
            <span className="text-trim">今日复习</span>
            <strong className="text-trim font-semibold tabular-nums text-[var(--text-primary)]">
              {completedCount} / {totalSessionPlanned}
            </strong>
          </span>
          {currentWord && currentWord.status !== 'new' && (
            <span className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--bg-subtle)] px-3 font-medium text-[var(--text-secondary)]">
              <span className="text-trim">估算保持率</span>
              <strong className="text-trim font-semibold tabular-nums text-[var(--text-primary)]">
                {retention}%
              </strong>
            </span>
          )}
        </div>
      </header>

      {/* Main Centered Study Stage */}
      <div className="relative flex flex-1 flex-col items-center justify-center overflow-y-auto overflow-x-clip px-4 py-5 md:px-8 md:py-10">
        {/* Mobile Active Book Quick Switch Pill */}
        <button
          type="button"
          onClick={onOpenBookSelector}
          className="md:hidden mb-4 inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-[12px] font-medium text-[var(--text-secondary)] shadow-xs"
        >
          <BookMarked className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span className="max-w-[200px] truncate">{activeBookName}</span>
          <ChevronDown className="h-3 w-3 opacity-65" />
        </button>

        {/* Subtle Floating Feedback Toast */}
        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: -10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.96 }}
              transition={SPRING_SNAPPY}
              className={`pointer-events-none absolute top-4 z-10 rounded-full border px-3.5 py-1 text-[12.5px] font-medium shadow-sm ${
                toast.tone === 'warn'
                  ? 'border-amber-500/30 bg-amber-50 text-amber-700 dark:bg-amber-950/80 dark:text-amber-300'
                  : toast.tone === 'success'
                  ? 'border-emerald-500/30 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
              }`}
            >
              {toast.text}
            </motion.div>
          )}
        </AnimatePresence>

        <div className="w-full max-w-[580px] space-y-4 md:space-y-5">
          {loading ? (
            <div className="flex h-[388px] md:h-[420px] w-full items-center justify-center text-[13.5px] text-[var(--text-muted)]">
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
                onReveal={handleReveal}
                onRate={handleRate}
                onSpeak={handleSpeak}
                onToggleAccent={handleToggleAccent}
                onSelectMnemonicIndex={handleSelectMnemonicIndex}
                onAppendMnemonic={handleAppendMnemonic}
                onEditMnemonicAt={handleEditMnemonicAt}
                onUnrevealedDragHint={() =>
                  showToast('先点击卡片翻开释义，再左右滑动', 'neutral')
                }
              />

              <RatingBar
                revealed={revealed}
                shortcuts={settings.shortcuts}
                onReveal={handleReveal}
                onRate={handleRate}
                onHoverRating={setHoveredRating}
              />
            </>
          ) : (
            <SessionComplete
              completedCount={completedCount}
              remainingNewAvailable={remainingNewAvailable}
              upcomingReviewCount={upcomingReviewCount}
              backlogCount={backlogCount}
              onLoadMoreNew={() => loadMoreNewWords(10)}
              onLoadMoreDueReviews={() => loadMoreDueReviews(20)}
              onLoadAheadReviews={() => loadAheadReviews(15)}
            />
          )}
        </div>
      </div>
    </div>
  );
}
