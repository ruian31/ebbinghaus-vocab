import { memo, useCallback, useEffect, useMemo, type MutableRefObject } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Brain, CheckCircle2, ChevronRight, Flame, Layers, Share2 } from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import type { ReviewLog, UserSettings, WordItem } from '../types/vocab';
import type { DailyReviewFilter } from '../lib/learning/dailyReview';
import type { LapsedTier } from '../lib/learning/lapsedWords';
import type { StatsViewSnapshot } from '../lib/ui/navigationStack';
import { db } from '../lib/storage/db';
import { computeStats } from '../lib/learning/stats';
import { useLiquidGlassEnabled } from '../lib/ui/liquidGlassMode';
import { useIsMobile } from '../hooks/ui/useIsMobile';
import { ForgettingCurveChart } from '../components/stats/ForgettingCurveChart';
import { ForecastAndHeatmap } from '../components/stats/ForecastAndHeatmap';
import { LapsedWordsOverviewCard } from '../components/stats/LapsedWordsOverviewCard';

export interface StatsRestorePreset extends StatsViewSnapshot {
  nonce: number;
}

interface StatsPageProps {
  settings: UserSettings;
  restorePreset?: StatsRestorePreset | null;
  onConsumeRestorePreset?: () => void;
  snapshotRef?: MutableRefObject<StatsViewSnapshot | null>;
  onOpenDailyReview: (dateKey?: string, initialFilter?: DailyReviewFilter) => void;
  onOpenCheckinPoster?: () => void;
  onOpenLapsedVocab: (categories: LapsedTier[]) => void;
  onStartLapsedPractice: (words: WordItem[], label?: string, limit?: number) => void;
  onLookupWord?: (word: string, knownWord?: WordItem) => void;
}

export const StatsPage = memo(function StatsPage({
  settings,
  restorePreset,
  onConsumeRestorePreset,
  snapshotRef,
  onOpenDailyReview,
  onOpenCheckinPoster,
  onOpenLapsedVocab,
  onStartLapsedPractice,
  onLookupWord,
}: StatsPageProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const useWebGLChrome = glass && !isMobile;
  const words = useLiveQuery(() => db.words.toArray(), [], [] as WordItem[]);
  const logs = useLiveQuery(() => db.reviewLogs.toArray(), [], [] as ReviewLog[]);

  useEffect(() => {
    if (!restorePreset) return;
    onConsumeRestorePreset?.();
  }, [restorePreset, onConsumeRestorePreset]);

  const handleSelectedTiersChange = useCallback(
    (tiers: LapsedTier[]) => {
      if (snapshotRef) {
        snapshotRef.current = { selectedLapsedTiers: tiers };
      }
    },
    [snapshotRef]
  );

  const summary = useMemo(
    () => computeStats(words, logs, Date.now(), settings.dailyLimit),
    [words, logs, settings.dailyLimit]
  );

  const metrics = [
    {
      label: '平均记忆保持率',
      value: `${summary.avgRetention}%`,
      sub: `复习中 ${summary.learningWords} 词`,
      icon: Brain,
      color: 'text-blue-600 dark:text-blue-400 bg-blue-500/10',
    },
    {
      label: '连续打卡',
      value: `${summary.streakDays} 天`,
      sub: `今日已复习 ${summary.todayReviews} 次`,
      icon: Flame,
      color: 'text-amber-600 dark:text-amber-400 bg-amber-500/10',
      onClick: () => onOpenDailyReview(),
      actionHint: '查看今日复盘',
    },
    {
      label: '已掌握词数',
      value: `${summary.masteredWords}`,
      sub: `占词库 ${summary.totalWords ? Math.round((summary.masteredWords / summary.totalWords) * 100) : 0}%`,
      icon: CheckCircle2,
      color: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10',
    },
    {
      label: '词库总量',
      value: `${summary.totalWords}`,
      sub: `待学新词 ${summary.newWords} 个`,
      icon: Layers,
      color: 'text-indigo-600 dark:text-indigo-400 bg-indigo-500/10',
    },
  ];

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-5 md:px-8 md:py-7 space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[20px] font-semibold tracking-tight">数据统计</h2>
        {onOpenCheckinPoster &&
          (useWebGLChrome ? (
            <GlassButton
              size="sm"
              material="clear"
              icon={<Share2 />}
              iconPosition="start"
              onClick={onOpenCheckinPoster}
            >
              打卡海报
            </GlassButton>
          ) : (
            <button
              type="button"
              onClick={onOpenCheckinPoster}
              className={
                glass
                  ? 'inline-flex items-center gap-1.5 rounded-full border border-black/8 dark:border-white/14 bg-white/[0.92] dark:bg-white/10 px-3.5 py-2 text-[13px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.65),0_2px_8px_rgba(15,23,42,0.06)] active:scale-[0.98] transition cursor-pointer'
                  : 'inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-primary)] shadow-xs hover:border-[var(--accent)] hover:text-[var(--accent)] active:scale-[0.98] transition cursor-pointer'
              }
            >
              <Share2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <span>打卡海报</span>
            </button>
          ))}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {metrics.map((m) => {
          const Icon = m.icon;
          const cardBody = (
            <>
              <div className="flex items-center justify-between">
                <span className="text-[12px] text-[var(--text-secondary)]">{m.label}</span>
                <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${m.color}`}>
                  <Icon className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-2 text-[22px] font-bold tracking-tight text-[var(--text-primary)]">
                {m.value}
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-1 text-[11.5px] text-[var(--text-muted)]">
                <span className="truncate">{m.sub}</span>
                {m.actionHint && (
                  <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-[var(--accent)]">
                    <span>复盘</span>
                    <ChevronRight className="h-3 w-3" />
                  </span>
                )}
              </div>
            </>
          );
          const mobileGlassKpiClass =
            'rounded-[20px] border border-black/8 dark:border-white/14 bg-white/[0.92] dark:bg-[#161b26]/[0.94] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.75),var(--card-shadow)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),var(--card-shadow)]';
          if (m.onClick) {
            return (
              <button
                key={m.label}
                type="button"
                onClick={m.onClick}
                title={m.actionHint}
                className={`text-left transition-transform active:scale-[0.985] cursor-pointer ${
                  useWebGLChrome
                    ? 'block w-full'
                    : glass
                    ? `block w-full ${mobileGlassKpiClass}`
                    : 'rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-[var(--card-shadow)] hover:border-[var(--accent)]/50 transition-colors'
                }`}
              >
                {useWebGLChrome ? (
                  <GlassCard tint={0.8} blur={6} className="rounded-[20px] p-4">
                    {cardBody}
                  </GlassCard>
                ) : (
                  cardBody
                )}
              </button>
            );
          }
          return (
            <div
              key={m.label}
              className={
                useWebGLChrome
                  ? undefined
                  : glass
                  ? mobileGlassKpiClass
                  : 'rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-[var(--card-shadow)]'
              }
            >
              {useWebGLChrome ? (
                <GlassCard tint={0.8} blur={6} className="rounded-[20px] p-4">
                  {cardBody}
                </GlassCard>
              ) : (
                cardBody
              )}
            </div>
          );
        })}
      </div>

      <ForgettingCurveChart
        words={words}
        accent={settings.accent}
        onStartPractice={onStartLapsedPractice}
        onLookupWord={onLookupWord}
      />

      <ForecastAndHeatmap
        forecast7Days={summary.forecast7Days}
        logs={logs}
        onSelectHeatmapDate={onOpenDailyReview}
      />

      <LapsedWordsOverviewCard
        words={words}
        logs={logs}
        accent={settings.accent}
        initialSelectedTiers={restorePreset?.selectedLapsedTiers}
        restoreNonce={restorePreset?.nonce}
        onSelectedTiersChange={handleSelectedTiersChange}
        onOpenVocabLapsed={onOpenLapsedVocab}
        onStartPractice={onStartLapsedPractice}
      />
    </div>
  );
});
