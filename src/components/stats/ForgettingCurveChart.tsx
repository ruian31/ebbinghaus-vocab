import { motion } from 'motion/react';
import { formatIntervalHours } from '../../lib/ebbinghaus';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';

interface ForgettingCurveChartProps {
  intervalsHours: number[];
}

export function ForgettingCurveChart({ intervalsHours }: ForgettingCurveChartProps) {
  const glass = useLiquidGlassEnabled();
  const labels = intervalsHours.slice(0, 6).map((h) => formatIntervalHours(h));

  return (
    <div
      className={
        glass
          ? 'rounded-[22px] border border-black/8 dark:border-white/12 bg-white/[0.92] dark:bg-[#161b26]/[0.94] md:bg-white/60 md:dark:bg-[#141822]/66 md:backdrop-blur-xl p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.16),var(--card-shadow)]'
          : 'rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--card-shadow)]'
      }
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
          艾宾浩斯遗忘与巩固曲线
        </h3>
        <div className="flex items-center gap-3 text-[12px] text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#2563EB]" />
            艾宾浩斯复习
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-slate-400/70" />
            无复习自然遗忘
          </span>
        </div>
      </div>

      <svg viewBox="0 0 560 190" className="w-full h-auto overflow-visible">
        <defs>
          <linearGradient id="eb-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2563EB" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#2563EB" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Grid lines */}
        {[20, 65, 110, 155].map((y, idx) => (
          <g key={y}>
            <line
              x1="36"
              y1={y}
              x2="545"
              y2={y}
              stroke="currentColor"
              className="text-[var(--border-subtle)]"
              strokeDasharray="3 4"
            />
            <text
              x="28"
              y={y + 4}
              textAnchor="end"
              className="fill-[var(--text-muted)] text-[10px]"
            >
              {['100%', '70%', '40%', '10%'][idx]}
            </text>
          </g>
        ))}

        {/* Natural forgetting decay curve */}
        <motion.path
          d="M 40 20 Q 110 115, 220 135 T 540 154"
          fill="none"
          stroke="currentColor"
          className="text-slate-400/60"
          strokeWidth="2"
          strokeDasharray="5 5"
          initial={{ pathLength: 0, opacity: 0.3 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
        />

        {/* Spaced repetition sawtooth reinforcement area + curve */}
        <path
          d="M 40 20 Q 75 78, 120 82 L 122 24 Q 175 64, 225 68 L 227 24 Q 290 54, 345 56 L 347 23 Q 430 44, 540 42 L 540 155 L 40 155 Z"
          fill="url(#eb-fill)"
        />
        <motion.path
          d="M 40 20 Q 75 78, 120 82 L 122 24 Q 175 64, 225 68 L 227 24 Q 290 54, 345 56 L 347 23 Q 430 44, 540 42"
          fill="none"
          stroke="#2563EB"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
        />

        {/* Review Node Dots */}
        {[
          [122, 24],
          [227, 24],
          [347, 23],
          [540, 42],
        ].map(([cx, cy], idx) => (
          <motion.circle
            key={idx}
            cx={cx}
            cy={cy}
            r="4"
            fill="#2563EB"
            stroke="var(--bg-surface)"
            strokeWidth="2"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ delay: 0.25 + idx * 0.1, duration: 0.25 }}
          />
        ))}

        {/* X Axis Labels */}
        {['首学', ...labels.slice(0, 4)].map((txt, idx) => {
          const x = [40, 122, 227, 347, 520][idx];
          return (
            <text
              key={`${txt}-${idx}`}
              x={x}
              y="176"
              textAnchor="middle"
              className="fill-[var(--text-muted)] text-[10.5px]"
            >
              {txt}
            </text>
          );
        })}
      </svg>
    </div>
  );
}
