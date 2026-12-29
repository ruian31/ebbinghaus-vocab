import { useId, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronRight } from 'lucide-react';
import type { AccentType, WordItem } from '../../types/vocab';
import {
  buildMemoryCurveModel,
  curveTToRetention,
  retentionToCurveT,
  type MemoryCurveCluster,
  type MemoryCurveWordEntry,
  type MemoryCurveZone,
} from '../../lib/memoryCurve';
import { clamp } from '../../lib/ebbinghaus';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import {
  MemoryCurveSheet,
  type MemoryCurveSheetRequest,
} from './MemoryCurveSheet';

interface ForgettingCurveChartProps {
  words: WordItem[];
  accent: AccentType;
  onStartPractice?: (words: WordItem[], label?: string) => void;
  onLookupWord?: (word: string, knownWord?: WordItem) => void;
}

const SVG_W = 540;
const SVG_H = 220;
const PAD_L = 32;
const PAD_R = 32;
const PAD_T = 28;
const PAD_B = 40;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

const ZONE_META: Record<
  MemoryCurveZone,
  {
    label: string;
    fillHex: string;
    textClass: string;
  }
> = {
  safe: {
    label: '记得很牢',
    fillHex: '#059669',
    textClass: 'text-emerald-600 dark:text-emerald-400',
  },
  mid: {
    label: '开始模糊',
    fillHex: '#2563EB',
    textClass: 'text-blue-600 dark:text-blue-400',
  },
  danger: {
    label: '快要忘了',
    fillHex: '#EA580C',
    textClass: 'text-amber-600 dark:text-amber-400',
  },
};

function xOfT(t: number): number {
  return PAD_L + t * PLOT_W;
}

function yOfRetention(retention: number): number {
  const safeR = clamp(retention, 10, 100);
  return PAD_T + ((100 - safeR) / 90) * PLOT_H;
}

function buildBaselineCurvePaths(): { linePath: string; areaPath: string } {
  const steps = 40;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push([xOfT(t), yOfRetention(curveTToRetention(t))]);
  }
  const linePath = pts
    .map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(' ');
  const bottomY = (PAD_T + PLOT_H).toFixed(1);
  const areaPath = `${linePath} L ${(PAD_L + PLOT_W).toFixed(1)} ${bottomY} L ${PAD_L} ${bottomY} Z`;
  return { linePath, areaPath };
}

const BASELINE_PATHS = buildBaselineCurvePaths();
const X_SAFE_END = xOfT(retentionToCurveT(75));
const X_MID_END = xOfT(retentionToCurveT(45));

export function ForgettingCurveChart({
  words,
  accent,
  onStartPractice,
  onLookupWord,
}: ForgettingCurveChartProps) {
  const glass = useLiquidGlassEnabled();
  const uid = useId().replace(/:/g, '');
  const strokeGradId = `mc-stroke-${uid}`;
  const fillGradId = `mc-fill-${uid}`;

  const model = useMemo(() => buildMemoryCurveModel(words, Date.now()), [words]);

  // 仅用于桌面端悬停轻预览，不撑高卡片；点击任意圆点/气泡/分区直接滑出抽屉
  const [hoveredWordId, setHoveredWordId] = useState<string | null>(null);
  const [hoveredClusterId, setHoveredClusterId] = useState<string | null>(null);
  const [sheetRequest, setSheetRequest] = useState<MemoryCurveSheetRequest | null>(null);

  const hoveredWordEntry: MemoryCurveWordEntry | null = useMemo(() => {
    if (model.mode !== 'dots' || !hoveredWordId) return null;
    return model.words.find((w) => w.word.id === hoveredWordId) ?? null;
  }, [model, hoveredWordId]);

  const hoveredCluster: MemoryCurveCluster | null = useMemo(() => {
    if (model.mode !== 'clusters' || !hoveredClusterId) return null;
    return model.clusters.find((c) => c.id === hoveredClusterId && c.count > 0) ?? null;
  }, [model, hoveredClusterId]);

  const maxClusterCount = useMemo(
    () => Math.max(1, ...model.clusters.map((c) => c.count)),
    [model.clusters]
  );

  const openZoneSheet = (zone: MemoryCurveZone) => {
    if (model.mode === 'empty' || model.zoneCounts[zone] === 0) return;
    setSheetRequest({ filter: zone });
  };

  const cardClass = glass
    ? 'rounded-[22px] border border-black/8 dark:border-white/12 bg-white/[0.92] dark:bg-[#161b26]/[0.94] md:bg-white/60 md:dark:bg-[#141822]/66 md:backdrop-blur-xl p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.16),var(--card-shadow)]'
    : 'rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--card-shadow)]';

  const subtitle =
    model.mode === 'empty'
      ? model.directlyMasteredCount > 0
        ? `已学单词均已标熟掌握（共 ${model.directlyMasteredCount} 词）`
        : '背完第 1 个词后，它会实时落在这条曲线上'
      : model.mode === 'dots'
      ? `当前 ${model.totalTracked} 个在学词 · 越靠右下越容易忘，点圆点展开词单`
      : `当前 ${model.totalTracked} 个在学词 · 气泡越大词越多，点气泡展开词单`;

  // 底部一行极简状态文案（悬停预览 / 默认提示）
  const footerSummary = hoveredWordEntry
    ? `${hoveredWordEntry.word.word} · ${hoveredWordEntry.word.meaning}（${hoveredWordEntry.retention}% · ${hoveredWordEntry.reviewHint}）`
    : hoveredCluster
    ? `${hoveredCluster.label}（清晰度 ${hoveredCluster.rangeLabel}）· 共 ${hoveredCluster.count} 词`
    : model.zoneCounts.danger > 0
    ? `有 ${model.zoneCounts.danger} 个词滑到遗忘边缘，点图形查看并抢救`
    : `点击任意${model.mode === 'dots' ? '圆点' : '气泡'}或分区，展开对应单词清单`;

  return (
    <>
      <section className={cardClass}>
        {/* Header */}
        <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-2">
              <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                艾宾浩斯遗忘曲线
              </h3>
              {model.directlyMasteredCount > 0 && model.mode !== 'empty' && (
                <span className="text-[11.5px] text-[var(--text-muted)]">
                  另已掌握 {model.directlyMasteredCount} 词
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">{subtitle}</p>
          </div>

          {model.mode !== 'empty' && (
            <button
              type="button"
              onClick={() =>
                setSheetRequest({
                  filter: model.zoneCounts.danger > 0 ? 'danger' : 'all',
                })
              }
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium tabular-nums transition-opacity hover:opacity-85 active:scale-95 cursor-pointer ${
                model.zoneCounts.danger > 0
                  ? 'bg-amber-500/14 text-amber-700 dark:text-amber-300'
                  : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  model.zoneCounts.danger > 0 ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
              />
              {model.zoneCounts.danger > 0
                ? `${model.zoneCounts.danger} 词快要忘了`
                : '记忆状态稳固'}
            </button>
          )}
        </div>

        {/* Main Curve SVG */}
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="w-full h-auto overflow-visible select-none"
          role="img"
          aria-label="个人艾宾浩斯遗忘曲线分布图"
          onMouseLeave={() => {
            setHoveredWordId(null);
            setHoveredClusterId(null);
          }}
        >
          <defs>
            <linearGradient id={strokeGradId} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#10B981" />
              <stop offset="46%" stopColor="#2563EB" />
              <stop offset="100%" stopColor="#EA580C" />
            </linearGradient>
            <linearGradient id={fillGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2563EB" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#2563EB" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Danger-zone soft backdrop */}
          {model.zoneCounts.danger > 0 && (
            <rect
              x={X_MID_END}
              y={PAD_T}
              width={PAD_L + PLOT_W - X_MID_END}
              height={PLOT_H}
              rx="10"
              fill="#EA580C"
              fillOpacity="0.06"
            />
          )}

          {/* Vertical zone dividers */}
          <line
            x1={X_SAFE_END}
            y1={PAD_T}
            x2={X_SAFE_END}
            y2={PAD_T + PLOT_H}
            stroke="currentColor"
            className="text-[var(--border-subtle)]"
            strokeDasharray="3 4"
          />
          <line
            x1={X_MID_END}
            y1={PAD_T}
            x2={X_MID_END}
            y2={PAD_T + PLOT_H}
            stroke="currentColor"
            className="text-[var(--border-subtle)]"
            strokeDasharray="3 4"
          />

          {/* Baseline curve */}
          {model.mode === 'empty' ? (
            <>
              <path
                d={BASELINE_PATHS.linePath}
                fill="none"
                stroke="currentColor"
                className="text-[var(--text-muted)]"
                strokeOpacity="0.45"
                strokeWidth="2.2"
                strokeDasharray="5 5"
                strokeLinecap="round"
              />
              <text
                x={SVG_W / 2}
                y={PAD_T + PLOT_H * 0.56}
                textAnchor="middle"
                className="fill-[var(--text-muted)] text-[12.5px]"
              >
                完成首个单词学习后，实时展示你的记忆位置
              </text>
            </>
          ) : (
            <>
              <path d={BASELINE_PATHS.areaPath} fill={`url(#${fillGradId})`} />
              <motion.path
                d={BASELINE_PATHS.linePath}
                fill="none"
                stroke={`url(#${strokeGradId})`}
                strokeWidth="2.6"
                strokeLinecap="round"
                initial={{ pathLength: 0.2, opacity: 0.6 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              />
            </>
          )}

          {/* Mode 1: Individual word dots (1..20 words) */}
          {model.mode === 'dots' &&
            model.words.map((entry, idx) => {
              const cx = xOfT(entry.curveT);
              const cy = clamp(
                yOfRetention(entry.retention) + entry.jitterY,
                PAD_T + 8,
                PAD_T + PLOT_H - 8
              );
              const isHovered = hoveredWordId === entry.word.id;
              const color = ZONE_META[entry.zone].fillHex;
              return (
                <g
                  key={entry.word.id}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredWordId(entry.word.id)}
                  onClick={() =>
                    setSheetRequest({
                      filter: entry.zone,
                      focusWordId: entry.word.id,
                    })
                  }
                >
                  {isHovered && (
                    <circle cx={cx} cy={cy} r="11" fill={color} fillOpacity="0.22" />
                  )}
                  <motion.circle
                    cx={cx}
                    cy={cy}
                    r={isHovered ? 7 : 5.2}
                    fill={color}
                    stroke="var(--bg-surface)"
                    strokeWidth={isHovered ? 2.4 : 1.8}
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ delay: Math.min(0.28, idx * 0.02), duration: 0.22 }}
                  />
                  {/* Generous invisible hit area for mobile fingers */}
                  <circle cx={cx} cy={cy} r="15" fill="transparent" />
                </g>
              );
            })}

          {/* Floating word pill on hover in single-dot mode */}
          {model.mode === 'dots' && hoveredWordEntry && (() => {
            const cx = xOfT(hoveredWordEntry.curveT);
            const cy = clamp(
              yOfRetention(hoveredWordEntry.retention) + hoveredWordEntry.jitterY,
              PAD_T + 8,
              PAD_T + PLOT_H - 8
            );
            const displayWord =
              hoveredWordEntry.word.word.length > 16
                ? `${hoveredWordEntry.word.word.slice(0, 15)}…`
                : hoveredWordEntry.word.word;
            const pillW = clamp(displayWord.length * 8 + 24, 72, 152);
            const pillX = clamp(cx, pillW / 2 + 6, SVG_W - pillW / 2 - 6);
            const pillY = cy > PAD_T + 34 ? cy - 22 : cy + 25;
            return (
              <g pointerEvents="none">
                <rect
                  x={pillX - pillW / 2}
                  y={pillY - 11.5}
                  width={pillW}
                  height="22"
                  rx="11"
                  className="fill-[var(--text-primary)]"
                />
                <text
                  x={pillX}
                  y={pillY + 3.5}
                  textAnchor="middle"
                  className="fill-[var(--bg-surface)] text-[11.5px] font-semibold"
                >
                  {displayWord}
                </text>
              </g>
            );
          })()}

          {/* Mode 2: Proportional cluster bubbles (>20 words) */}
          {model.mode === 'clusters' &&
            model.clusters.map((cluster, idx) => {
              if (cluster.count === 0) return null;
              const cx = xOfT(cluster.anchorT);
              const cy = yOfRetention(cluster.anchorRetention);
              const radius = 13 + Math.sqrt(cluster.count / maxClusterCount) * 8;
              const isHovered = hoveredClusterId === cluster.id;
              const color = ZONE_META[cluster.zone].fillHex;
              const countText = cluster.count > 999 ? '999+' : String(cluster.count);

              return (
                <g
                  key={cluster.id}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredClusterId(cluster.id)}
                  onClick={() =>
                    setSheetRequest({
                      filter: cluster.zone,
                      clusterId: cluster.id,
                    })
                  }
                >
                  {isHovered && (
                    <circle cx={cx} cy={cy} r={radius + 5.5} fill={color} fillOpacity="0.22" />
                  )}
                  <motion.circle
                    cx={cx}
                    cy={cy}
                    r={radius}
                    fill={color}
                    fillOpacity={isHovered ? 0.98 : 0.86}
                    stroke="var(--bg-surface)"
                    strokeWidth={isHovered ? 2.5 : 1.8}
                    initial={{ scale: 0.4, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ delay: idx * 0.04, duration: 0.25 }}
                  />
                  <text
                    x={cx}
                    y={cy + 4}
                    textAnchor="middle"
                    fill="#FFFFFF"
                    className="text-[11.5px] font-bold tabular-nums"
                    pointerEvents="none"
                  >
                    {countText}
                  </text>
                </g>
              );
            })}

          {/* Bottom Zone Labels (clicking opens drawer filtered to that zone) */}
          {(
            [
              {
                zone: 'safe' as const,
                x: (PAD_L + X_SAFE_END) / 2,
                active:
                  hoveredWordEntry?.zone === 'safe' || hoveredCluster?.zone === 'safe',
              },
              {
                zone: 'mid' as const,
                x: (X_SAFE_END + X_MID_END) / 2,
                active:
                  hoveredWordEntry?.zone === 'mid' || hoveredCluster?.zone === 'mid',
              },
              {
                zone: 'danger' as const,
                x: (X_MID_END + PAD_L + PLOT_W) / 2,
                active:
                  hoveredWordEntry?.zone === 'danger' ||
                  hoveredCluster?.zone === 'danger' ||
                  (!hoveredWordEntry && !hoveredCluster && model.zoneCounts.danger > 0),
              },
            ] as const
          ).map((item) => {
            const count = model.zoneCounts[item.zone];
            const clickable = model.mode !== 'empty' && count > 0;
            return (
              <text
                key={item.zone}
                x={item.x}
                y={SVG_H - 11}
                textAnchor="middle"
                onClick={clickable ? () => openZoneSheet(item.zone) : undefined}
                className={`text-[12px] ${
                  clickable ? 'cursor-pointer' : ''
                } ${
                  item.active
                    ? `font-semibold ${ZONE_META[item.zone].textClass}`
                    : 'fill-[var(--text-muted)]'
                }`}
                fill={item.active ? ZONE_META[item.zone].fillHex : undefined}
              >
                {model.mode === 'empty'
                  ? ZONE_META[item.zone].label
                  : `${ZONE_META[item.zone].label} ${count}`}
              </text>
            );
          })}
        </svg>

        {/* Clean single-row hairline footer matching ForecastAndHeatmap & LapsedWordsOverviewCard */}
        {model.mode !== 'empty' && (
          <div className="mt-1.5 flex items-center justify-between gap-3 border-t border-[var(--border-subtle)]/75 pt-3">
            <span className="min-w-0 truncate text-[12px] text-[var(--text-secondary)]">
              {footerSummary}
            </span>

            <button
              type="button"
              onClick={() =>
                setSheetRequest({
                  filter: model.zoneCounts.danger > 0 ? 'danger' : 'all',
                })
              }
              className={`inline-flex shrink-0 items-center gap-0.5 text-[12.5px] font-medium hover:opacity-80 transition-opacity cursor-pointer ${
                model.zoneCounts.danger > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-[var(--accent)]'
              }`}
            >
              <span>
                {model.zoneCounts.danger > 0
                  ? `抢救 ${model.zoneCounts.danger} 词`
                  : '查看词单'}
              </span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </section>

      {/* Bottom Sheet (Mobile) / Modal (Desktop) Drawer */}
      <AnimatePresence>
        {sheetRequest && (
          <MemoryCurveSheet
            model={model}
            request={sheetRequest}
            accent={accent}
            onStartPractice={onStartPractice}
            onLookupWord={onLookupWord}
            onClose={() => setSheetRequest(null)}
          />
        )}
      </AnimatePresence>
    </>
  );
}
