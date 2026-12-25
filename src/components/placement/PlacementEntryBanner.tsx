import { ChevronRight, Compass, RotateCcw, Sparkles } from 'lucide-react';
import type { PlacementResult } from '../../types/vocab';

interface PlacementEntryBannerProps {
  savedResult: PlacementResult | null;
  glass: boolean;
  compact?: boolean;
  onOpenTest: (mode: 'intro' | 'result') => void;
}

export function PlacementEntryBanner({
  savedResult,
  glass,
  compact = false,
  onOpenTest,
}: PlacementEntryBannerProps) {
  if (savedResult) {
    return (
      <div
        className={`flex items-center justify-between gap-2.5 border transition-colors ${
          compact ? 'rounded-2xl px-3 py-2.5' : 'rounded-2xl px-3.5 py-2.5'
        } ${
          glass
            ? 'border-blue-500/25 bg-blue-500/[0.08] dark:border-blue-400/25 dark:bg-blue-500/[0.11]'
            : 'border-[var(--accent)]/25 bg-[var(--accent-soft)]/55'
        }`}
      >
        <button
          type="button"
          onClick={() => onOpenTest('result')}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer active:opacity-80 transition-opacity"
        >
          <span
            className={`flex shrink-0 items-center justify-center rounded-xl bg-[var(--accent)]/15 text-[var(--accent)] ${
              compact ? 'h-8 w-8' : 'h-9 w-9'
            }`}
          >
            <Sparkles className={compact ? 'h-4 w-4' : 'h-4.5 w-4.5'} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                上次评估约{' '}
                <span className="tabular-nums text-[var(--accent)]">
                  {savedResult.estimatedVocab.toLocaleString()}
                </span>{' '}
                词
              </span>
              <span className="rounded-full bg-[var(--accent)]/14 px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--accent)]">
                {savedResult.levelLabel}
              </span>
            </div>
            <p className="mt-0.5 truncate text-[11.5px] text-[var(--text-muted)]">
              点击查看专属推荐词书，或重新测一次
            </p>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenTest('intro')}
            title="重新测试"
            className={`inline-flex items-center gap-1 rounded-full border font-medium active:scale-95 transition-[background-color,transform] cursor-pointer ${
              compact ? 'h-7 px-2.5 text-[11.5px]' : 'h-7.5 px-2.5 text-[12px]'
            } ${
              glass
                ? 'border-black/10 bg-white/75 text-[var(--text-secondary)] hover:text-[var(--text-primary)] dark:border-white/14 dark:bg-white/10'
                : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <RotateCcw className="h-3 w-3 shrink-0" />
            <span>重测</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenTest('result')}
            className={`inline-flex items-center gap-0.5 rounded-full bg-[var(--accent)] font-medium text-white hover:opacity-92 active:scale-95 transition-[opacity,transform] cursor-pointer ${
              compact ? 'h-7 px-2.5 text-[11.5px]' : 'h-7.5 px-3 text-[12px]'
            }`}
          >
            <span>看推荐</span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onOpenTest('intro')}
      className={`group flex w-full items-center justify-between gap-2.5 border text-left active:scale-[0.99] transition-[background-color,border-color,transform] cursor-pointer ${
        compact ? 'rounded-2xl px-3 py-2.5' : 'rounded-2xl px-3.5 py-2.5'
      } ${
        glass
          ? 'border-blue-500/24 bg-gradient-to-r from-blue-500/[0.09] via-sky-500/[0.06] to-indigo-500/[0.08] hover:border-blue-500/40 dark:border-blue-400/24 dark:from-blue-500/[0.14] dark:via-sky-500/[0.09] dark:to-indigo-500/[0.12]'
          : 'border-[var(--accent)]/25 bg-[var(--accent-soft)]/50 hover:border-[var(--accent)]/45 hover:bg-[var(--accent-soft)]/70'
      }`}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className={`flex shrink-0 items-center justify-center rounded-xl bg-[var(--accent)]/15 text-[var(--accent)] ${
            compact ? 'h-8 w-8' : 'h-9 w-9'
          }`}
        >
          <Compass className={compact ? 'h-4 w-4' : 'h-4.5 w-4.5'} />
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
              不知道选哪本？1 分钟测水平选书
            </span>
          </div>
          <p className="mt-0.5 truncate text-[11.5px] text-[var(--text-muted)]">
            自适应 20 题起 · 精准评估词汇量，不污染学习进度
          </p>
        </div>
      </div>

      <span
        className={`inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--accent)] font-medium text-white shadow-xs group-hover:opacity-95 ${
          compact ? 'h-7 px-2.5 text-[11.5px]' : 'h-7.5 px-3 text-[12px]'
        }`}
      >
        <span>去测试</span>
        <ChevronRight className="h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" />
      </span>
    </button>
  );
}
