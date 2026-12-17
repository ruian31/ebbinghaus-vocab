import { motion } from 'motion/react';
import { CheckCircle2, PlusCircle, RotateCw, Undo2 } from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import { SPRING_FLUID } from '../../lib/motion';

interface SessionCompleteProps {
  completedCount: number;
  remainingNewAvailable: number;
  upcomingReviewCount: number;
  backlogCount: number;
  canUndo?: boolean;
  lastUndoWord?: string;
  onUndo?: () => void;
  onLoadMoreNew: () => void;
  onLoadMoreDueReviews: () => void;
  onLoadAheadReviews: () => void;
}

export function SessionComplete({
  completedCount,
  remainingNewAvailable,
  upcomingReviewCount,
  backlogCount,
  canUndo = false,
  lastUndoWord,
  onUndo,
  onLoadMoreNew,
  onLoadMoreDueReviews,
  onLoadAheadReviews,
}: SessionCompleteProps) {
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
