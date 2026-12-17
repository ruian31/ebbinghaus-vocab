import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion } from 'motion/react';
import { Brain, CheckCircle2, Flame, Layers } from 'lucide-react';
import { GlassCard } from '@/components/liquid-glass';
import type { ReviewLog, UserSettings, WordItem } from '../types/vocab';
import { db } from '../lib/db';
import { computeStats } from '../lib/stats';
import { SPRING_FLUID } from '../lib/motion';
import { useLiquidGlassEnabled } from '../lib/liquidGlassMode';
import { ForgettingCurveChart } from '../components/stats/ForgettingCurveChart';
import { ForecastAndHeatmap } from '../components/stats/ForecastAndHeatmap';

interface StatsPageProps {
  settings: UserSettings;
}

export function StatsPage({ settings }: StatsPageProps) {
  const glass = useLiquidGlassEnabled();
  const words = useLiveQuery(() => db.words.toArray(), [], [] as WordItem[]);
  const logs = useLiveQuery(() => db.reviewLogs.toArray(), [], [] as ReviewLog[]);

  const summary = useMemo(
    () => computeStats(words, logs, Date.now(), settings.dailyReviewLimit),
    [words, logs, settings.dailyReviewLimit]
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
      <div>
        <h2 className="text-[20px] font-semibold tracking-tight">数据统计</h2>
      </div>

      {/* Staggered KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {metrics.map((m, idx) => {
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
              <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">{m.sub}</div>
            </>
          );
          return (
            <motion.div
              key={m.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...SPRING_FLUID, delay: idx * 0.04 }}
              className={
                glass
                  ? undefined
                  : 'rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-[var(--card-shadow)]'
              }
            >
              {glass ? (
                <GlassCard tint={0.8} blur={6} className="rounded-[20px] p-4">
                  {cardBody}
                </GlassCard>
              ) : (
                cardBody
              )}
            </motion.div>
          );
        })}
      </div>

      <ForgettingCurveChart intervalsHours={settings.intervalsHours} />

      <ForecastAndHeatmap
        forecast7Days={summary.forecast7Days}
        heatmapCells={summary.heatmapCells}
      />
    </div>
  );
}
