import { motion } from 'motion/react';
import { CheckCircle2, ListChecks, PlusCircle, RotateCw, Undo2 } from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import { SPRING_FLUID } from '../../lib/motion';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';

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
  onLoadMoreNew,
  onLoadMoreDueReviews,
  onLoadAheadReviews,
}: SessionCompleteProps) {
  const glass = useLiquidGlassEnabled();
  const showRampHint = newWordsCappedForRamp && backlogCount === 0 && Boolean(dailyNewCap);

  if (!glass) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={SPRING_FLUID}
        className="w-full rounded-[20px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-7 py-10 text-center shadow-[var(--card-shadow)]"
      >
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-6 w-6" />
        </div>
        <h2 className="text-[20px] font-semibold text-[var(--text-primary)]">
          今日学习计划已完成
        </h2>
        <p className="mt-2 text-[14px] text-[var(--text-secondary)]">
          今天已完成 <span className="font-semibold text-[var(--text-primary)]">{completedCount}</span> 个单词的记忆巩固，保持好节奏！
        </p>
        {showRampHint && (
          <p className="mt-1.5 text-[12.5px] text-[var(--text-muted)]">
            为防止次日复习积压，每日新词默认上限 {dailyNewCap} 词，精力充沛可随时加练。
          </p>
        )}

        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          {backlogCount > 0 && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onLoadMoreDueReviews}
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-[14px] font-medium text-white hover:opacity-92 transition-opacity cursor-pointer"
            >
              <RotateCw className="h-4 w-4 shrink-0" />
              <span className="text-trim">
                多复习 {Math.min(20, backlogCount)} 个积压词（余 {backlogCount}）
              </span>
            </motion.button>
          )}

          {remainingNewAvailable > 0 && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onLoadMoreNew}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[14px] font-medium transition-colors cursor-pointer ${
                backlogCount > 0
                  ? 'border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
                  : 'bg-[var(--accent)] text-white hover:opacity-92'
              }`}
            >
              <PlusCircle className="h-4 w-4 shrink-0" />
              <span className="text-trim">再加练 10 个新词（剩余 {remainingNewAvailable}）</span>
            </motion.button>
          )}

          {backlogCount === 0 && upcomingReviewCount > 0 && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onLoadAheadReviews}
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] px-4 py-2.5 text-[14px] font-medium hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
            >
              <RotateCw className="h-4 w-4 shrink-0" />
              <span className="text-trim">
                提前复习快到期词（{Math.min(15, upcomingReviewCount)}）
              </span>
            </motion.button>
          )}

          {completedCount > 0 && onOpenDailyReview && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onOpenDailyReview}
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] px-4 py-2.5 text-[14px] font-medium hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
            >
              <ListChecks className="h-4 w-4 shrink-0" />
              <span className="text-trim">查看今日背词清单（{completedCount}）</span>
            </motion.button>
          )}
        </div>

        {canUndo && onUndo && (
          <div className="mt-5">
            <button
              type="button"
              onClick={onUndo}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <Undo2 className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">
                手滑了？撤销上一词{lastUndoWord ? `「${lastUndoWord}」` : ''}
              </span>
            </button>
          </div>
        )}
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 16, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={SPRING_FLUID}
    >
      <GlassCard tint={0.82} blur={8} className="w-full rounded-[24px] px-7 py-10 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-6 w-6" />
        </div>
        <h2 className="text-[20px] font-semibold text-[var(--text-primary)]">
          今日学习计划已完成
        </h2>
        <p className="mt-2 text-[14px] text-[var(--text-secondary)]">
          今天已完成 <span className="font-semibold text-[var(--text-primary)]">{completedCount}</span> 个单词的记忆巩固，保持好节奏！
        </p>
        {showRampHint && (
          <p className="mt-1.5 text-[12.5px] text-[var(--text-muted)]">
            为防止次日复习积压，每日新词默认上限 {dailyNewCap} 词，精力充沛可随时加练。
          </p>
        )}

        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          {backlogCount > 0 && (
            <GlassButton
              size="md"
              material="tinted"
              icon={<RotateCw />}
              iconPosition="start"
              onClick={onLoadMoreDueReviews}
              className="bg-blue-600 text-white"
            >
              多复习 {Math.min(20, backlogCount)} 个积压词（余 {backlogCount}）
            </GlassButton>
          )}

          {remainingNewAvailable > 0 && (
            <GlassButton
              size="md"
              material={backlogCount > 0 ? 'clear' : 'tinted'}
              icon={<PlusCircle />}
              iconPosition="start"
              onClick={onLoadMoreNew}
              className={backlogCount > 0 ? '' : 'bg-blue-600 text-white'}
            >
              再加练 10 个新词（剩余 {remainingNewAvailable}）
            </GlassButton>
          )}

          {backlogCount === 0 && upcomingReviewCount > 0 && (
            <GlassButton
              size="md"
              material="clear"
              icon={<RotateCw />}
              iconPosition="start"
              onClick={onLoadAheadReviews}
            >
              提前复习快到期词（{Math.min(15, upcomingReviewCount)}）
            </GlassButton>
          )}

          {completedCount > 0 && onOpenDailyReview && (
            <GlassButton
              size="md"
              material="clear"
              icon={<ListChecks />}
              iconPosition="start"
              onClick={onOpenDailyReview}
            >
              查看今日背词清单（{completedCount}）
            </GlassButton>
          )}
        </div>

        {canUndo && onUndo && (
          <div className="mt-5 flex justify-center">
            <GlassButton
              size="sm"
              material="clear"
              icon={<Undo2 />}
              iconPosition="start"
              onClick={onUndo}
            >
              手滑了？撤销上一词{lastUndoWord ? `「${lastUndoWord}」` : ''}
            </GlassButton>
          </div>
        )}
      </GlassCard>
    </motion.div>
  );
}
