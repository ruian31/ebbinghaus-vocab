import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronRight, RotateCw, Volume2 } from 'lucide-react';
import type { AccentType, ReviewLog, WordItem } from '../../types/vocab';
import {
  buildLapsedWordsSummary,
  toggleLapsedTier,
  type LapsedTier,
} from '../../lib/learning/lapsedWords';
import { speakWord } from '../../lib/platform/speech';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';

interface LapsedWordsOverviewCardProps {
  words: WordItem[];
  logs: ReviewLog[];
  accent: AccentType;
  initialSelectedTiers?: LapsedTier[];
  restoreNonce?: number;
  onSelectedTiersChange?: (tiers: LapsedTier[]) => void;
  onOpenVocabLapsed: (categories: LapsedTier[]) => void;
  onStartPractice: (words: WordItem[]) => void;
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

export function LapsedWordsOverviewCard({
  words,
  logs,
  accent,
  initialSelectedTiers,
  restoreNonce,
  onSelectedTiersChange,
  onOpenVocabLapsed,
  onStartPractice,
}: LapsedWordsOverviewCardProps) {
  const glass = useLiquidGlassEnabled();
  const [selectedTiers, setSelectedTiers] = useState<LapsedTier[]>(() =>
    initialSelectedTiers ? [...initialSelectedTiers] : []
  );

  useEffect(() => {
    if (restoreNonce === undefined) return;
    setSelectedTiers(initialSelectedTiers ? [...initialSelectedTiers] : []);
  }, [restoreNonce]);

  useEffect(() => {
    onSelectedTiersChange?.(selectedTiers);
  }, [selectedTiers, onSelectedTiersChange]);

  const summary = useMemo(
    () => buildLapsedWordsSummary(words, logs, { categories: selectedTiers }),
    [words, logs, selectedTiers]
  );

  const topItems = summary.items.slice(0, 5);
  const practiceCount = Math.min(20, summary.items.length);
  const hasSelection = selectedTiers.length > 0;
  const selectedLabelText = selectedTiers.map((t) => TIER_LABELS[t]).join(' + ');

  const cardClass = glass
    ? 'rounded-[22px] border border-black/8 dark:border-white/12 bg-white/[0.92] dark:bg-[#161b26]/[0.94] md:bg-white/60 md:dark:bg-[#141822]/66 md:backdrop-blur-xl p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.16),var(--card-shadow)]'
    : 'rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--card-shadow)]';

  return (
    <section className={cardClass}>
      {/* Clean Single-Row Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-2 min-w-0">
          <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">易忘词汇总</h3>
          <span className="text-[12px] tabular-nums text-[var(--text-muted)]">
            {summary.totalUnmastered > 0 ? `共 ${summary.totalUnmastered} 词待攻克` : '暂无待攻克词'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => onOpenVocabLapsed(selectedTiers)}
          className="inline-flex shrink-0 items-center gap-0.5 text-[12.5px] font-medium text-[var(--accent)] hover:opacity-80 transition-opacity cursor-pointer"
        >
          <span>查看全部</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Multi-Select 4-Tier Grid */}
      <div className="mt-3.5 grid grid-cols-2 sm:grid-cols-4 gap-2">
        {TIER_META.map((tier) => {
          const count = summary.categoryCounts[tier.id];
          const selected = selectedTiers.includes(tier.id);
          return (
            <button
              key={tier.id}
              type="button"
              aria-pressed={selected}
              onClick={() => setSelectedTiers((prev) => toggleLapsedTier(prev, tier.id))}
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

      {/* Selection Status & Action Bar */}
      {summary.totalUnmastered > 0 && (
        <div className="mt-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-muted)]">
            {hasSelection ? (
              <>
                <span>
                  已选 <strong className="font-medium text-[var(--text-primary)]">{selectedLabelText}</strong> · 共{' '}
                  <span className="tabular-nums font-medium text-[var(--text-primary)]">
                    {summary.items.length}
                  </span>{' '}
                  词
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedTiers([])}
                  className="text-[var(--accent)] hover:underline cursor-pointer"
                >
                  清空
                </button>
              </>
            ) : (
              <span>点击上方分类可多选组合，一起加入专项巩固</span>
            )}
          </div>

          <button
            type="button"
            disabled={practiceCount === 0}
            onClick={() => onStartPractice(summary.items.map((e) => e.word))}
            className="inline-flex h-9 w-full sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 text-[13px] font-medium text-white hover:opacity-92 active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none transition-[opacity,transform] cursor-pointer"
          >
            <RotateCw className="h-3.5 w-3.5 shrink-0" />
            <span>
              {practiceCount === 0
                ? '所选分类暂无单词'
                : hasSelection
                ? `背诵已选分类（${practiceCount} 词）`
                : `专项巩固（${practiceCount} 词）`}
            </span>
          </button>
        </div>
      )}

      {/* Compact Top 5 Preview */}
      {summary.totalUnmastered === 0 ? (
        <p className="mt-3.5 text-[12.5px] text-[var(--text-muted)]">
          当前没有待攻克的易忘词，记忆曲线保持得很稳
          {summary.totalMastered > 0 ? `（已成功克服 ${summary.totalMastered} 个历史易忘词）` : ''}。
        </p>
      ) : topItems.length === 0 ? (
        <p className="mt-3.5 border-t border-[var(--border-subtle)]/80 pt-3.5 text-[12.5px] text-[var(--text-muted)]">
          所选分类下暂时没有待攻克的单词，可以换选其他分类或点「清空」查看全部。
        </p>
      ) : (
        <div className="mt-3.5 divide-y divide-[var(--border-subtle)]/75 border-t border-[var(--border-subtle)]/80">
          {topItems.map((entry) => (
            <div
              key={entry.word.id}
              className="flex items-center justify-between gap-3 py-2.5 first:pt-3 last:pb-0"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="truncate text-[14.5px] font-semibold text-[var(--text-primary)]">
                    {entry.word.word}
                  </span>
                  {entry.forgotCount > 0 ? (
                    <span
                      className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium leading-none tabular-nums ${
                        entry.isStubborn
                          ? 'bg-rose-500/16 text-rose-700 dark:text-rose-300'
                          : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      忘 {entry.forgotCount} 次
                    </span>
                  ) : (
                    <span className="shrink-0 rounded-md bg-amber-500/14 px-1.5 py-0.5 text-[10.5px] font-medium leading-none tabular-nums text-amber-700 dark:text-amber-300">
                      模糊
                    </span>
                  )}
                  {entry.isStalled && (
                    <span className="shrink-0 rounded-md bg-indigo-500/12 px-1.5 py-0.5 text-[10.5px] font-medium leading-none tabular-nums text-indigo-600 dark:text-indigo-400">
                      {entry.studiedDays}天
                    </span>
                  )}
                </div>
                <p className="mt-0.5 truncate text-[12.5px] text-[var(--text-secondary)]">
                  {entry.word.pos ? `${entry.word.pos} ` : ''}
                  {entry.word.meaning}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <span className="text-[11.5px] tabular-nums text-[var(--text-muted)]">
                  {entry.retention}%
                </span>
                <button
                  type="button"
                  onClick={() => speakWord(entry.word.word, accent)}
                  aria-label={`朗读 ${entry.word.word}`}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-black/[0.06] hover:text-[var(--accent)] active:scale-90 transition-[background-color,color,transform] dark:hover:bg-white/[0.08] cursor-pointer"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
