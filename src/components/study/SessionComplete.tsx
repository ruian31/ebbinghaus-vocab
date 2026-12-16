import { motion } from 'motion/react';
import { CheckCircle2, PlusCircle, RotateCw } from 'lucide-react';
import { SPRING_FLUID } from '../../lib/motion';

interface SessionCompleteProps {
  completedCount: number;
  remainingNewAvailable: number;
  upcomingReviewCount: number;
  backlogCount: number;
  onLoadMoreNew: () => void;
  onLoadMoreDueReviews: () => void;
  onLoadAheadReviews: () => void;
}

export function SessionComplete({
  completedCount,
  remainingNewAvailable,
  upcomingReviewCount,
  backlogCount,
  onLoadMoreNew,
  onLoadMoreDueReviews,
  onLoadAheadReviews,
}: SessionCompleteProps) {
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
      {backlogCount > 0 && (
        <p className="mt-1.5 text-[12.5px] text-[var(--text-muted)]">
          另有 {backlogCount} 个积压复习词已自动留待后续几天按每日上限消化，今日新词已自动暂缓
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
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-2.5 text-[14px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
          >
            <RotateCw className="h-4 w-4 shrink-0" />
            <span className="text-trim">
              提前复习快到期词（{Math.min(15, upcomingReviewCount)}）
            </span>
          </motion.button>
        )}
      </div>
    </motion.div>
  );
}
