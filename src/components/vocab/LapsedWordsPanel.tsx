import { motion } from 'motion/react';
import { ArrowDownWideNarrow, Check, Eye, EyeOff, RotateCw } from 'lucide-react';
import type {
  LapsedSortMode,
  LapsedTier,
  LapsedTimeRange,
  LapsedWordsSummary,
} from '../../lib/learning/lapsedWords';
import { SPRING_SNAPPY } from '../../lib/ui/motion';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';

interface LapsedWordsPanelProps {
  summary: LapsedWordsSummary;
  selectedTiers: LapsedTier[];
  timeRange: LapsedTimeRange;
  sortBy: LapsedSortMode;
  includeMastered: boolean;
  maskMeaning: boolean;
  onToggleTier: (tier: LapsedTier) => void;
  onClearTiers: () => void;
  onTimeRangeChange: (next: LapsedTimeRange) => void;
  onSortByChange: (next: LapsedSortMode) => void;
  onToggleIncludeMastered: () => void;
  onToggleMaskMeaning: () => void;
  onStartPractice: () => void;
}

const TIER_META: Array<{
  id: LapsedTier;
  label: string;
  rule: string;
  selectedCard: string;
  selectedCheck: string;
  countTone: string;
}> = [
  {
    id: 'stubborn',
    label: '顽固词',
    rule: '忘 ≥ 5 次',
    selectedCard: 'border-rose-500/45 bg-rose-500/[0.08] dark:bg-rose-500/[0.13]',
    selectedCheck: 'border-rose-500 bg-rose-500 text-white',
    countTone: 'text-rose-600 dark:text-rose-400',
  },
  {
    id: 'frequent',
    label: '反复易忘',
    rule: '忘 2–4 次',
    selectedCard: 'border-amber-500/45 bg-amber-500/[0.09] dark:bg-amber-500/[0.14]',
    selectedCheck: 'border-amber-500 bg-amber-500 text-white',
    countTone: 'text-amber-600 dark:text-amber-400',
  },
  {
    id: 'stalled',
    label: '久学未熟',
    rule: '≥ 7 天低阶',
    selectedCard: 'border-indigo-500/45 bg-indigo-500/[0.08] dark:bg-indigo-500/[0.13]',
    selectedCheck: 'border-indigo-500 bg-indigo-500 text-white',
    countTone: 'text-indigo-600 dark:text-indigo-400',
  },
  {
    id: 'occasional',
    label: '偶发卡壳',
    rule: '忘 ≤ 1 次',
    selectedCard: 'border-[var(--accent)]/45 bg-[var(--accent-soft)]',
    selectedCheck: 'border-[var(--accent)] bg-[var(--accent)] text-white',
    countTone: 'text-[var(--text-primary)]',
  },
];

const TIER_LABELS: Record<LapsedTier, string> = {
  stubborn: '顽固词',
  frequent: '反复易忘',
  stalled: '久学未熟',
  occasional: '偶发卡壳',
};

const TIME_RANGES: Array<{ id: LapsedTimeRange; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'today', label: '今日' },
  { id: '7d', label: '7天' },
  { id: '30d', label: '30天' },
];

const SORT_CYCLE: Array<{ id: LapsedSortMode; label: string }> = [
  { id: 'severity', label: '顽固度' },
  { id: 'recent', label: '最近忘' },
  { id: 'duration', label: '背龄长' },
  { id: 'retention', label: '保持率' },
];

export function LapsedWordsPanel({
  summary,
  selectedTiers,
  timeRange,
  sortBy,
  includeMastered,
  maskMeaning,
  onToggleTier,
  onClearTiers,
  onTimeRangeChange,
  onSortByChange,
  onToggleIncludeMastered,
  onToggleMaskMeaning,
  onStartPractice,
}: LapsedWordsPanelProps) {
  const glass = useLiquidGlassEnabled();
  const practiceCount = Math.min(20, summary.items.length);
  const hasSelection = selectedTiers.length > 0;
  const selectedLabelText = selectedTiers.map((t) => TIER_LABELS[t]).join(' + ');
  const currentSortIdx = SORT_CYCLE.findIndex((s) => s.id === sortBy);
  const currentSort = SORT_CYCLE[currentSortIdx] ?? SORT_CYCLE[0];

  const handleCycleSort = () => {
    const next = SORT_CYCLE[(currentSortIdx + 1) % SORT_CYCLE.length];
    onSortByChange(next.id);
  };

  return (
    <section
      className={
        glass
          ? 'rounded-[22px] border border-black/8 dark:border-white/12 bg-white/94 dark:bg-[#151a24]/94 md:bg-white/60 md:dark:bg-[#141822]/66 md:backdrop-blur-xl p-4 sm:p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.16),var(--card-shadow)] space-y-3.5'
          : 'rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 shadow-[var(--card-shadow)] space-y-3.5'
      }
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-2">
            <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">易忘词汇总</h3>
            <span className="text-[12px] tabular-nums text-[var(--text-muted)]">
              {hasSelection ? (
                <>
                  已选 <strong className="font-medium text-[var(--text-primary)]">{selectedLabelText}</strong> ·{' '}
                  {summary.items.length} 词
                </>
              ) : (
                `待攻克 ${summary.totalUnmastered} 词 · 可多选下方分类组合背诵`
              )}
            </span>
            {hasSelection && (
              <button
                type="button"
                onClick={onClearTiers}
                className="text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                清空
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={practiceCount === 0}
          onClick={onStartPractice}
          className="inline-flex h-9 w-full sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 text-[13px] font-medium text-white hover:opacity-92 active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none transition-[opacity,transform] cursor-pointer"
        >
          <RotateCw className="h-3.5 w-3.5 shrink-0" />
          <span>
            {practiceCount === 0
              ? '当前无词可背'
              : hasSelection
              ? `背诵已选分类（${practiceCount} 词）`
              : `专项巩固（${practiceCount} 词）`}
          </span>
        </button>
      </div>

      {/* 4-Tier Multi-Select Grid (Consistent with StatsPage) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {TIER_META.map((tier) => {
          const count = summary.categoryCounts[tier.id];
          const selected = selectedTiers.includes(tier.id);
          return (
            <button
              key={tier.id}
              type="button"
              aria-pressed={selected}
              onClick={() => onToggleTier(tier.id)}
              className={`rounded-xl border px-3 py-2.5 text-left transition-[background-color,border-color,transform] active:scale-[0.985] cursor-pointer ${
                selected
                  ? tier.selectedCard
                  : glass
                  ? 'border-black/7 bg-white/45 hover:bg-white/70 dark:border-white/10 dark:bg-white/[0.04] dark:hover:bg-white/[0.075]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 hover:border-[var(--border-strong)] hover:bg-[var(--bg-canvas)]'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                  {tier.label}
                </span>
                <span
                  aria-hidden="true"
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    selected
                      ? tier.selectedCheck
                      : 'border-black/15 dark:border-white/20'
                  }`}
                >
                  {selected && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                </span>
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-1">
                <span className={`text-[18px] font-bold leading-none tabular-nums ${tier.countTone}`}>
                  {count}
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">{tier.rule}</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Single Unified Utility Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)]/75 pt-3">
        <div
          role="tablist"
          aria-label="遗忘时间范围"
          className="inline-flex rounded-lg bg-black/[0.045] p-0.5 select-none dark:bg-white/[0.06]"
        >
          {TIME_RANGES.map((opt) => {
            const active = timeRange === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onTimeRangeChange(opt.id)}
                className={`relative rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'text-[var(--text-primary)] dark:text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="lapsed-range-pill"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 rounded-md bg-white shadow-2xs dark:bg-white/14"
                  />
                )}
                <span className="relative z-10">{opt.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleCycleSort}
            title="点击切换排序方式"
            className="inline-flex h-7 items-center gap-1 rounded-lg bg-black/[0.045] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-black/[0.08] hover:text-[var(--text-primary)] dark:bg-white/[0.06] dark:hover:bg-white/[0.11] cursor-pointer"
          >
            <ArrowDownWideNarrow className="h-3.5 w-3.5 shrink-0" />
            <span>{currentSort.label}</span>
          </button>

          {summary.totalMastered > 0 && (
            <button
              type="button"
              onClick={onToggleIncludeMastered}
              className={`inline-flex h-7 items-center rounded-lg px-2.5 text-[11.5px] font-medium transition-colors cursor-pointer ${
                includeMastered
                  ? 'bg-emerald-500/14 text-emerald-700 dark:text-emerald-300'
                  : 'bg-black/[0.045] text-[var(--text-secondary)] hover:bg-black/[0.08] hover:text-[var(--text-primary)] dark:bg-white/[0.06] dark:hover:bg-white/[0.11]'
              }`}
            >
              含已克服 {summary.totalMastered}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleMaskMeaning}
            title={maskMeaning ? '显示中文释义' : '遮住中文释义自测'}
            className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11.5px] font-medium transition-colors cursor-pointer ${
              maskMeaning
                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                : 'bg-black/[0.045] text-[var(--text-secondary)] hover:bg-black/[0.08] hover:text-[var(--text-primary)] dark:bg-white/[0.06] dark:hover:bg-white/[0.11]'
            }`}
          >
            {maskMeaning ? (
              <>
                <Eye className="h-3.5 w-3.5 shrink-0" />
                <span>显义</span>
              </>
            ) : (
              <>
                <EyeOff className="h-3.5 w-3.5 shrink-0" />
                <span>遮义</span>
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  );
}
