import { motion } from 'motion/react';
import { ArrowRight, BookMarked, Compass, Sparkles } from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import type { PlacementResult } from '../../types/vocab';
import { SPRING_FLUID } from '../../lib/ui/motion';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';

interface EmptyBookWelcomeProps {
  bookCount: number;
  placementResult?: PlacementResult | null;
  onOpenPlacementTest: (mode: 'quiz' | 'result') => void;
  onOpenBookSelector: () => void;
  onTryStarterBook: () => void;
}

export function EmptyBookWelcome({
  bookCount,
  placementResult = null,
  onOpenPlacementTest,
  onOpenBookSelector,
  onTryStarterBook,
}: EmptyBookWelcomeProps) {
  const glass = useLiquidGlassEnabled();
  const countLabel = bookCount > 0 ? `${bookCount} 本` : '多本';

  const primaryLabel = placementResult ? '查看推荐词书' : '测词汇量选书';
  const primaryMode: 'quiz' | 'result' = placementResult ? 'result' : 'quiz';

  const headerBlock = (
    <>
      <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent)]/12 text-[var(--accent)]">
        <Compass className="h-6 w-6" />
      </div>
      <h2 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
        选择你的词书
      </h2>
      <p className="mx-auto mt-1.5 text-[13.5px] text-[var(--text-secondary)]">
        {placementResult
          ? `上次评估约 ${placementResult.estimatedVocab.toLocaleString()} 词 · ${placementResult.levelLabel}`
          : `共 ${countLabel}免费词库，先测水平或直接挑选`}
      </p>
    </>
  );

  const starterFallback = (
    <div className="mt-5 border-t border-[var(--border-subtle)]/70 pt-3.5">
      <button
        type="button"
        onClick={onTryStarterBook}
        className="group inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[12.5px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)] active:scale-[0.98] transition cursor-pointer"
      >
        <span>先试背 36 词入门</span>
        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
      </button>
    </div>
  );

  if (!glass) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={SPRING_FLUID}
        className="w-full rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-9 sm:px-8 sm:py-10 text-center shadow-[var(--shadow-card)]"
      >
        {headerBlock}

        <div className="mx-auto mt-6 flex max-w-[300px] flex-col gap-2.5">
          <button
            type="button"
            onClick={() => onOpenPlacementTest(primaryMode)}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-[14px] font-semibold text-white hover:opacity-92 active:scale-[0.98] transition cursor-pointer"
          >
            {placementResult ? (
              <Sparkles className="h-4 w-4 shrink-0" />
            ) : (
              <Compass className="h-4 w-4 shrink-0" />
            )}
            <span>{primaryLabel}</span>
          </button>

          <button
            type="button"
            onClick={onOpenBookSelector}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 text-[14px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] active:scale-[0.98] transition cursor-pointer"
          >
            <BookMarked className="h-4 w-4 shrink-0" />
            <span>自己挑词书</span>
          </button>
        </div>

        {starterFallback}
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 16, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={SPRING_FLUID}
      className="w-full"
    >
      <GlassCard tint={0.78} blur={12} className="w-full rounded-[32px]">
        <div className="px-6 py-9 sm:px-8 sm:py-10 text-center">
          {headerBlock}

          <div className="mx-auto mt-6 flex max-w-[300px] flex-col gap-2.5">
            <GlassButton
              size="lg"
              material="tinted"
              icon={placementResult ? <Sparkles /> : <Compass />}
              iconPosition="start"
              onClick={() => onOpenPlacementTest(primaryMode)}
              className="w-full bg-blue-600 text-white"
            >
              {primaryLabel}
            </GlassButton>

            <GlassButton
              size="lg"
              material="clear"
              icon={<BookMarked />}
              iconPosition="start"
              onClick={onOpenBookSelector}
              className="w-full"
            >
              自己挑词书
            </GlassButton>
          </div>

          {starterFallback}
        </div>
      </GlassCard>
    </motion.div>
  );
}
