import { motion } from 'motion/react';
import type { DailyForecastPoint, HeatmapCell } from '../../lib/stats';
import { SPRING_FLUID } from '../../lib/motion';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';

interface ForecastAndHeatmapProps {
  forecast7Days: DailyForecastPoint[];
  heatmapCells: HeatmapCell[];
}

const HEATMAP_COLORS = [
  'bg-[var(--bg-subtle)]',
  'bg-blue-200 dark:bg-blue-900/60',
  'bg-blue-400 dark:bg-blue-700',
  'bg-blue-500 dark:bg-blue-500',
  'bg-blue-600 dark:bg-blue-400',
];

export function ForecastAndHeatmap({
  forecast7Days,
  heatmapCells,
}: ForecastAndHeatmapProps) {
  const glass = useLiquidGlassEnabled();
  const maxCount = Math.max(1, ...forecast7Days.map((d) => d.count));
  const cardClass = glass
    ? 'rounded-[22px] border border-black/8 dark:border-white/12 bg-white/60 dark:bg-[#141822]/66 backdrop-blur-xl p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.16),var(--card-shadow)]'
    : 'rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--card-shadow)]';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* 7-Day Forecast Bar Chart */}
      <div className={cardClass}>
        <h3 className="mb-4 text-[15px] font-semibold text-[var(--text-primary)]">
          未来 7 天复习量预测
        </h3>

        <div className="flex h-[140px] items-end justify-between gap-2.5 pt-4">
          {forecast7Days.map((day, idx) => {
            const pct = Math.max(6, Math.round((day.count / maxCount) * 100));
            return (
              <div key={day.dateKey} className="flex flex-1 flex-col items-center gap-1.5 h-full justify-end">
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                  {day.count}
                </span>
                <div className="relative flex w-full max-w-[30px] flex-1 items-end rounded-t-lg bg-[var(--bg-subtle)]/60 overflow-hidden">
                  <motion.div
                    initial={{ height: 0 }}
                    animate={{ height: `${pct}%` }}
                    transition={{ ...SPRING_FLUID, delay: idx * 0.04 }}
                    className={`w-full rounded-t-lg ${
                      idx === 0 ? 'bg-[var(--accent)]' : 'bg-blue-400/75 dark:bg-blue-500/70'
                    }`}
                  />
                </div>
                <span className="text-[11px] text-[var(--text-muted)]">{day.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* 8-Week Heatmap */}
      <div className={cardClass}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
            近 8 周学习热力图
          </h3>
          <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
            <span>少</span>
            {HEATMAP_COLORS.map((cls, i) => (
              <span key={i} className={`h-2.5 w-2.5 rounded-[3px] ${cls}`} />
            ))}
            <span>多</span>
          </div>
        </div>

        <div className="grid grid-cols-14 gap-1.5">
          {heatmapCells.map((cell) => (
            <div
              key={cell.dateKey}
              title={`${cell.dateKey}：复习 ${cell.count} 次`}
              className={`aspect-square w-full rounded-[4px] transition-transform hover:scale-115 ${HEATMAP_COLORS[cell.level]}`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
