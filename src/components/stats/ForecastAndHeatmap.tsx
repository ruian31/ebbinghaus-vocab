import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReviewLog } from '../../types/vocab';
import type { DailyReviewFilter } from '../../lib/learning/dailyReview';
import { getStudyDayStart } from '../../lib/learning/ebbinghaus';
import {
  buildMonthCalendar,
  type DailyForecastPoint,
  type HeatmapCell,
} from '../../lib/learning/stats';
import { SPRING_FLUID, SPRING_SNAPPY } from '../../lib/ui/motion';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';

type CalendarMode = 'volume' | 'difficulty';

interface ForecastAndHeatmapProps {
  forecast7Days: DailyForecastPoint[];
  logs: ReviewLog[];
  onSelectHeatmapDate?: (dateKey: string, initialFilter?: DailyReviewFilter) => void;
}

const WEEKDAY_HEADERS = ['一', '二', '三', '四', '五', '六', '日'];
const WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

const VOLUME_CELL_STYLES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-[var(--bg-subtle)]/75 text-[var(--text-secondary)]',
  1: 'bg-blue-200/85 text-blue-900 dark:bg-blue-900/60 dark:text-blue-200',
  2: 'bg-blue-400/90 text-white dark:bg-blue-700/90 dark:text-blue-50',
  3: 'bg-blue-500 text-white dark:bg-blue-500 dark:text-white',
  4: 'bg-blue-600 text-white dark:bg-blue-400 dark:text-slate-950',
};

const VOLUME_LEGEND_SWATCHES = [
  'bg-[var(--bg-subtle)]',
  'bg-blue-200 dark:bg-blue-900/60',
  'bg-blue-400 dark:bg-blue-700',
  'bg-blue-500 dark:bg-blue-500',
  'bg-blue-600 dark:bg-blue-400',
];

function getDifficultyCellStyle(cell: HeatmapCell): string {
  if (cell.count === 0) {
    return 'bg-[var(--bg-subtle)]/75 text-[var(--text-secondary)]';
  }
  if (cell.difficultyLevel === 0) {
    return 'bg-emerald-500/18 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300';
  }
  if (cell.difficultyLevel === 1) {
    return 'bg-amber-400/35 text-amber-900 dark:bg-amber-400/30 dark:text-amber-200';
  }
  if (cell.difficultyLevel === 2) {
    return 'bg-rose-400/85 text-white dark:bg-rose-500/80 dark:text-white';
  }
  return 'bg-rose-600 text-white dark:bg-rose-400 dark:text-slate-950';
}

function formatCellSummary(cell: HeatmapCell): string {
  const dateTitle = `${cell.month}月${cell.dayOfMonth}日 周${WEEKDAY_LABELS[cell.weekday]}`;
  if (cell.count === 0) {
    return `${dateTitle} · 无学习记录`;
  }
  const hardParts: string[] = [];
  if (cell.forgotCount > 0) hardParts.push(`忘过 ${cell.forgotCount} 次`);
  if (cell.fuzzyCount > 0) hardParts.push(`模糊 ${cell.fuzzyCount} 次`);
  const hardText = hardParts.length > 0 ? ` · ${hardParts.join(' / ')}` : ' · 全部顺利';
  return `${dateTitle} · ${cell.uniqueWords} 词（${cell.count} 次）${hardText}`;
}

export function ForecastAndHeatmap({
  forecast7Days,
  logs,
  onSelectHeatmapDate,
}: ForecastAndHeatmapProps) {
  const glass = useLiquidGlassEnabled();
  const currentMonthRef = useMemo(() => {
    const dt = new Date(getStudyDayStart());
    return { year: dt.getFullYear(), month: dt.getMonth() + 1 };
  }, []);

  const [viewMonth, setViewMonth] = useState(currentMonthRef);
  const [monthDir, setMonthDir] = useState<-1 | 0 | 1>(0);
  const [mode, setMode] = useState<CalendarMode>('volume');
  const [hoveredCell, setHoveredCell] = useState<HeatmapCell | null>(null);

  const isCurrentMonth =
    viewMonth.year === currentMonthRef.year && viewMonth.month === currentMonthRef.month;

  const calendar = useMemo(
    () => buildMonthCalendar(logs, viewMonth.year, viewMonth.month),
    [logs, viewMonth.year, viewMonth.month]
  );

  const maxCount = Math.max(1, ...forecast7Days.map((d) => d.count));
  const cardClass = glass
    ? 'rounded-[22px] border border-black/8 dark:border-white/12 bg-white/[0.92] dark:bg-[#161b26]/[0.94] md:bg-white/60 md:dark:bg-[#141822]/66 md:backdrop-blur-xl p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.16),var(--card-shadow)]'
    : 'rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--card-shadow)]';

  const handleShiftMonth = (delta: -1 | 1) => {
    if (delta === 1 && isCurrentMonth) return;
    setHoveredCell(null);
    setMonthDir(delta);
    setViewMonth((prev) => {
      const nextDate = new Date(prev.year, prev.month - 1 + delta, 1);
      return { year: nextDate.getFullYear(), month: nextDate.getMonth() + 1 };
    });
  };

  const handleJumpToday = () => {
    if (isCurrentMonth) return;
    setHoveredCell(null);
    setMonthDir(1);
    setViewMonth(currentMonthRef);
  };

  const handleCellClick = (cell: HeatmapCell) => {
    if (!onSelectHeatmapDate || cell.count === 0) return;
    const initialFilter: DailyReviewFilter =
      mode === 'difficulty' && cell.difficultyLevel > 0 ? 'lapsed' : 'all';
    onSelectHeatmapDate(cell.dateKey, initialFilter);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* 7-Day Forecast Bar Chart */}
      <div className={`${cardClass} flex flex-col`}>
        <h3 className="mb-4 text-[15px] font-semibold text-[var(--text-primary)]">
          未来 7 天复习量预测
        </h3>

        <div className="flex min-h-[150px] flex-1 items-end justify-between gap-2.5 pt-4">
          {forecast7Days.map((day, idx) => {
            const pct = Math.max(6, Math.round((day.count / maxCount) * 100));
            return (
              <div
                key={day.dateKey}
                className="flex h-full flex-1 flex-col items-center justify-end gap-1.5"
              >
                <span className="text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
                  {day.count}
                </span>
                <div className="relative flex w-full max-w-[30px] flex-1 items-end overflow-hidden rounded-t-lg bg-[var(--bg-subtle)]/60">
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

      {/* Standard Monthly Study Calendar */}
      <div className={cardClass}>
        {/* Top Row: Month Switcher + Volume/Difficulty Mode Toggle */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleShiftMonth(-1)}
              aria-label="上个月"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] active:scale-90 transition-[background-color,color,transform] cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <h3 className="min-w-[86px] text-center text-[15px] font-semibold tabular-nums text-[var(--text-primary)]">
              {calendar.year}年{calendar.month}月
            </h3>
            <button
              type="button"
              onClick={() => handleShiftMonth(1)}
              disabled={isCurrentMonth}
              aria-label="下个月"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] active:scale-90 transition-[background-color,color,transform] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            {!isCurrentMonth && (
              <button
                type="button"
                onClick={handleJumpToday}
                className="ml-0.5 rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:opacity-85 cursor-pointer"
              >
                本月
              </button>
            )}
          </div>

          <div
            role="tablist"
            aria-label="日历展示维度"
            className="inline-flex rounded-lg bg-[var(--bg-subtle)] p-0.5 select-none"
          >
            {(
              [
                { id: 'volume', label: '复习量' },
                { id: 'difficulty', label: '难背度' },
              ] as const
            ).map((opt) => {
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMode(opt.id)}
                  className={`relative rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors cursor-pointer ${
                    active
                      ? opt.id === 'difficulty'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="heatmap-mode-pill"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-md bg-[var(--bg-surface)] shadow-2xs"
                    />
                  )}
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Monthly Mini Stats */}
        <p className="mb-3 text-[12px] tabular-nums text-[var(--text-muted)]">
          {calendar.activeDays > 0
            ? `本月打卡 ${calendar.activeDays} 天 · 评分 ${calendar.totalReviews} 次${
                calendar.totalForgot > 0 ? ` · 忘过 ${calendar.totalForgot} 次` : ''
              }`
            : '本月暂无学习记录'}
        </p>

        {/* Weekday Headers (Mon ~ Sun) */}
        <div className="mb-1.5 grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium text-[var(--text-muted)]">
          {WEEKDAY_HEADERS.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>

        {/* Standard Calendar Grid */}
        <motion.div
          key={`${calendar.year}-${calendar.month}`}
          initial={monthDir === 0 ? false : { opacity: 0, x: monthDir * 14 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          className="grid grid-cols-7 gap-1.5"
          onMouseLeave={() => setHoveredCell(null)}
        >
          {Array.from({ length: calendar.leadingBlanks }, (_, idx) => (
            <div key={`lead-${idx}`} aria-hidden="true" className="h-9 sm:h-9.5" />
          ))}

          {calendar.days.map((cell) => {
            const colorClass =
              mode === 'volume'
                ? VOLUME_CELL_STYLES[cell.level]
                : getDifficultyCellStyle(cell);
            const futureClass = cell.isFuture ? 'opacity-40' : '';
            const todayRing = cell.isToday
              ? 'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--bg-surface)] font-bold'
              : '';
            const showCornerDot = mode === 'volume' && cell.difficultyLevel > 0;
            const tooltip = formatCellSummary(cell);

            const innerContent = (
              <>
                <span className="text-[12px] font-medium leading-none tabular-nums">
                  {cell.dayOfMonth}
                </span>
                {showCornerDot && (
                  <span
                    aria-hidden="true"
                    className={`absolute top-1 right-1 h-1.5 w-1.5 rounded-full ring-1 ring-white/80 dark:ring-black/40 ${
                      cell.difficultyLevel >= 2 ? 'bg-rose-500' : 'bg-amber-400'
                    }`}
                  />
                )}
              </>
            );

            if (cell.count > 0 && onSelectHeatmapDate) {
              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() => handleCellClick(cell)}
                  onMouseEnter={() => setHoveredCell(cell)}
                  onFocus={() => setHoveredCell(cell)}
                  title={`${tooltip}（点击查看复盘）`}
                  aria-label={`${tooltip}，点击查看当天复盘`}
                  className={`relative flex h-9 sm:h-9.5 w-full items-center justify-center rounded-[10px] transition-transform hover:scale-[1.05] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer ${colorClass} ${todayRing}`}
                >
                  {innerContent}
                </button>
              );
            }

            return (
              <div
                key={cell.dateKey}
                onMouseEnter={() => setHoveredCell(cell)}
                title={tooltip}
                className={`relative flex h-9 sm:h-9.5 w-full items-center justify-center rounded-[10px] select-none ${colorClass} ${futureClass} ${todayRing}`}
              >
                {innerContent}
              </div>
            );
          })}

          {Array.from({ length: calendar.trailingBlanks }, (_, idx) => (
            <div key={`trail-${idx}`} aria-hidden="true" className="h-9 sm:h-9.5" />
          ))}
        </motion.div>

        {/* Legend & Live Status / Hardest Day Shortcut */}
        <div className="mt-3.5 space-y-1.5 border-t border-[var(--border-subtle)]/80 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            {mode === 'volume' ? (
              <>
                <div className="flex items-center gap-1">
                  <span>少</span>
                  {VOLUME_LEGEND_SWATCHES.map((cls, i) => (
                    <span key={i} className={`h-2.5 w-2.5 rounded-[3px] ${cls}`} />
                  ))}
                  <span>多</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                    <span>有模糊</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                    <span>较难忘</span>
                  </span>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-[3px] bg-emerald-500/25" />
                  <span>顺畅</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-[3px] bg-amber-400/50" />
                  <span>稍难</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-[3px] bg-rose-400/85" />
                  <span>较难</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-[3px] bg-rose-600 dark:bg-rose-400" />
                  <span>高难</span>
                </span>
              </div>
            )}
          </div>

          <div className="min-h-[18px] text-[11.5px] text-[var(--text-secondary)]">
            {hoveredCell ? (
              <span className="tabular-nums">{formatCellSummary(hoveredCell)}</span>
            ) : mode === 'difficulty' && calendar.hardestDay && onSelectHeatmapDate ? (
              <button
                type="button"
                onClick={() => onSelectHeatmapDate(calendar.hardestDay!.dateKey, 'lapsed')}
                className="inline-flex items-center gap-1 text-left text-rose-600 hover:underline dark:text-rose-400 cursor-pointer"
              >
                <span>
                  本月最难：{calendar.hardestDay.month}月{calendar.hardestDay.dayOfMonth}日（
                  {calendar.hardestDay.forgotCount > 0
                    ? `忘过 ${calendar.hardestDay.forgotCount} 次`
                    : `模糊 ${calendar.hardestDay.fuzzyCount} 次`}
                  ，点此查看难词）
                </span>
              </button>
            ) : (
              <span className="text-[var(--text-muted)]">
                点击有记录的日期查看当天背词清单{mode === 'difficulty' ? '（直达忘过词）' : ''}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
