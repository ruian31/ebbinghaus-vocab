import { motion } from 'motion/react';
import { CheckCircle2, ListChecks, PlusCircle, RotateCw, Share2, Undo2 } from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import { SPRING_FLUID } from '../../lib/ui/motion';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';

interface SessionCompleteProps {
  completedCount: number;
  remainingNewAvailable: number;
  upcomingReviewCount: number;
  backlogCount: number;
  dailyNewCap?: number;
  newWordsCappedForRamp?: boolean;
  canUndo?: boolean;
  lastUndoWord?: string;
  onUndo?: () => void;
  onOpenDailyReview?: () => void;
  onOpenCheckinPoster?: () => void;
  onLoadMoreNew: () => void;
  onLoadMoreDueReviews: () => void;
  onLoadAheadReviews: () => void;
}

export function SessionComplete({
  completedCount,
  remainingNewAvailable,
  upcomingReviewCount,
  backlogCount,
  dailyNewCap,
  newWordsCappedForRamp = false,
  canUndo = false,
  lastUndoWord,
  onUndo,
  onOpenDailyReview,
  onOpenCheckinPoster,
  onLoadMoreNew,
  onLoadMoreDueReviews,
  onLoadAheadReviews,
}: SessionCompleteProps) {
  const glass = useLiquidGlassEnabled();
  const showRampHint = newWordsCappedForRamp && backlogCount === 0 && Boolean(dailyNewCap);

  const hasReviewBacklog = backlogCount > 0;
  const hasMoreNew = remainingNewAvailable > 0;
  const hasAheadReviews = !hasReviewBacklog && upcomingReviewCount > 0;

  const hasUtilities =
    (completedCount > 0 && Boolean(onOpenDailyReview || onOpenCheckinPoster)) ||
    Boolean(canUndo && onUndo);

  const utilityRow = hasUtilities ? (
    <div className="mt-7 border-t border-[var(--border-subtle)]/70 pt-4">
      <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
        {completedCount > 0 && onOpenDailyReview && (
          <button
            type="button"
            onClick={onOpenDailyReview}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)] active:scale-[0.97] transition cursor-pointer"
          >
            <ListChecks className="h-3.5 w-3.5 shrink-0 opacity-80" />
            <span>今日清单</span>
          </button>
        )}

        {completedCount > 0 && onOpenCheckinPoster && (
          <button
            type="button"
            onClick={onOpenCheckinPoster}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)] active:scale-[0.97] transition cursor-pointer"
          >
            <Share2 className="h-3.5 w-3.5 shrink-0 opacity-80" />
            <span>打卡海报</span>
          </button>
        )}

        {canUndo && onUndo && (
          <button
            type="button"
            onClick={onUndo}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)] active:scale-[0.97] transition cursor-pointer"
          >
            <Undo2 className="h-3.5 w-3.5 shrink-0 opacity-80" />
            <span>{lastUndoWord ? `撤销「${lastUndoWord}」` : '撤销上一词'}</span>
          </button>
        )}
      </div>
    </div>
  ) : null;

  const headerBlock = (
    <>
      <div className="mx-auto mb-3.5 flex h-11 w-11 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
        <CheckCircle2 className="h-5.5 w-5.5" />
      </div>
      <h2 className="text-[19px] font-semibold tracking-tight text-[var(--text-primary)]">
        今日计划已完成
      </h2>
      <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
        今日已巩固{' '}
        <span className="font-semibold tabular-nums text-[var(--text-primary)]">
          {completedCount}
        </span>{' '}
        词
        {hasReviewBacklog && (
          <span className="text-[var(--text-muted)]"> · 另有 {backlogCount} 个待复习</span>
        )}
      </p>
      {showRampHint && (
        <p className="mt-1 text-[12px] text-[var(--text-muted)]">
          每日新词默认上限 {dailyNewCap} 词，可随时加练
        </p>
      )}
    </>
  );

  if (!glass) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={SPRING_FLUID}
        className="w-full rounded-[20px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-7 pt-9 pb-6 text-center shadow-[var(--card-shadow)]"
      >
        {headerBlock}

        {(hasReviewBacklog || hasMoreNew || hasAheadReviews) && (
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            {hasReviewBacklog && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={onLoadMoreDueReviews}
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4.5 py-2.5 text-[14px] font-medium text-white hover:opacity-92 transition-opacity cursor-pointer"
              >
                <RotateCw className="h-4 w-4 shrink-0" />
                <span className="text-trim">继续复习 {Math.min(20, backlogCount)} 词</span>
              </motion.button>
            )}

            {hasMoreNew && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={onLoadMoreNew}
                className={`inline-flex items-center gap-2 rounded-xl px-4.5 py-2.5 text-[14px] font-medium transition-colors cursor-pointer ${
                  hasReviewBacklog
                    ? 'border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
                    : 'bg-[var(--accent)] text-white hover:opacity-92'
                }`}
              >
                <PlusCircle className="h-4 w-4 shrink-0" />
                <span className="text-trim">加练 10 新词</span>
              </motion.button>
            )}

            {hasAheadReviews && !hasMoreNew && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={onLoadAheadReviews}
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4.5 py-2.5 text-[14px] font-medium text-white hover:opacity-92 transition-opacity cursor-pointer"
              >
                <RotateCw className="h-4 w-4 shrink-0" />
                <span className="text-trim">
                  提前复习 {Math.min(15, upcomingReviewCount)} 词
                </span>
              </motion.button>
            )}

            {hasAheadReviews && hasMoreNew && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={onLoadAheadReviews}
                className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] px-4.5 py-2.5 text-[14px] font-medium hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
              >
                <RotateCw className="h-4 w-4 shrink-0" />
                <span className="text-trim">
                  提前复习 {Math.min(15, upcomingReviewCount)} 词
                </span>
              </motion.button>
            )}
          </div>
        )}

        {utilityRow}
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 16, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={SPRING_FLUID}
    >
      <GlassCard tint={0.82} blur={8} className="w-full rounded-[24px] px-7 pt-9 pb-6 text-center">
        {headerBlock}

        {(hasReviewBacklog || hasMoreNew || hasAheadReviews) && (
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            {hasReviewBacklog && (
              <GlassButton
                size="md"
                material="tinted"
                icon={<RotateCw />}
                iconPosition="start"
                onClick={onLoadMoreDueReviews}
                className="bg-blue-600 text-white"
              >
                继续复习 {Math.min(20, backlogCount)} 词
              </GlassButton>
            )}

            {hasMoreNew && (
              <GlassButton
                size="md"
                material={hasReviewBacklog ? 'clear' : 'tinted'}
                icon={<PlusCircle />}
                iconPosition="start"
                onClick={onLoadMoreNew}
                className={hasReviewBacklog ? '' : 'bg-blue-600 text-white'}
              >
                加练 10 新词
              </GlassButton>
            )}

            {hasAheadReviews && (
              <GlassButton
                size="md"
                material={hasMoreNew ? 'clear' : 'tinted'}
                icon={<RotateCw />}
                iconPosition="start"
                onClick={onLoadAheadReviews}
                className={hasMoreNew ? '' : 'bg-blue-600 text-white'}
              >
                提前复习 {Math.min(15, upcomingReviewCount)} 词
              </GlassButton>
            )}
          </div>
        )}

        {utilityRow}
      </GlassCard>
    </motion.div>
  );
}
