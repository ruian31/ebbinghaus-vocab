import { useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import type { PlacementResult } from '../../../types/vocab';
import { normalizeThetaTo16 } from '../../../lib/placement/placement';

function sigmoid(x: number): number {
  return x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x));
}

const MINI_BAR_COUNT = 12;
const UNTESTED_SILHOUETTE = [24, 32, 40, 50, 60, 70, 78, 86, 94, 100];

interface MiniBar {
  band: number;
  pct: number;
  tone: 'solid' | 'frontier' | 'stretch';
}

function computeMiniSpectrum(result: PlacementResult): MiniBar[] {
  const theta16 = normalizeThetaTo16(result.theta, result.scaleMax ?? 8);
  return Array.from({ length: MINI_BAR_COUNT }, (_, i) => {
    // 均匀采样 1..16 频段以忠实反映完整掌握曲线
    const band = 1 + (i / (MINI_BAR_COUNT - 1)) * 15;
    const pKnow = sigmoid(0.85 * (theta16 - band));
    const pct = Math.round(pKnow * 100);
    const tone: 'solid' | 'frontier' | 'stretch' =
      pct >= 68 ? 'solid' : pct >= 32 ? 'frontier' : 'stretch';
    return { band: i + 1, pct, tone };
  });
}

interface DesktopPlacementLadderWidgetProps {
  glass: boolean;
  placementResult: PlacementResult | null;
  onOpen: (mode: 'quiz' | 'result') => void;
}

/**
 * 桌面端左侧栏底部的迷你「词汇阶梯」数据微件：
 * - 已测过：展示真实估算词量 + 12 柱微缩掌握度频谱，直连「词汇阶梯诊断报告」
 * - 未测过：展示阶梯递增剪影与「测水平 · 推荐词书」，直连「自适应词汇测验」
 */
export function DesktopPlacementLadderWidget({
  glass,
  placementResult,
  onOpen,
}: DesktopPlacementLadderWidgetProps) {
  const miniBars = useMemo(
    () => (placementResult ? computeMiniSpectrum(placementResult) : null),
    [placementResult]
  );

  const cardClass = glass
    ? 'border-black/[0.08] bg-white/70 hover:border-blue-500/40 hover:bg-blue-500/[0.04] shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] dark:border-white/[0.1] dark:bg-white/[0.05] dark:hover:border-blue-400/45 dark:hover:bg-blue-400/[0.07] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent)]/55 hover:bg-[var(--accent-soft)]/25';

  if (placementResult && miniBars) {
    return (
      <div
        className={`shrink-0 border-t p-2.5 ${
          glass ? 'border-black/[0.07] dark:border-white/[0.08]' : 'border-[var(--border-subtle)]'
        }`}
      >
        <button
          type="button"
          onClick={() => onOpen('result')}
          className={`group w-full rounded-2xl border p-3 text-left active:scale-[0.985] transition-[background-color,border-color,transform] cursor-pointer space-y-2.5 ${cardClass}`}
        >
          <div className="flex items-baseline justify-between gap-1.5">
            <span className="text-[13.5px] font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
              约 {placementResult.estimatedVocab.toLocaleString()} 词
            </span>
            <span className="inline-flex items-center gap-0.5 text-[11.5px] font-medium text-[var(--accent)]">
              <span>诊断报告</span>
              <ChevronRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
            </span>
          </div>

          <div
            className="flex h-5 items-end gap-[3px]"
            role="img"
            aria-label="词汇频段掌握度微缩频谱"
          >
            {miniBars.map((bar) => (
              <span
                key={bar.band}
                className={`flex-1 rounded-t-[2px] ${
                  bar.tone === 'solid'
                    ? 'bg-emerald-500/80 dark:bg-emerald-400/80'
                    : bar.tone === 'frontier'
                    ? glass
                      ? 'bg-blue-500/85 dark:bg-blue-400/85'
                      : 'bg-[var(--accent)]/85'
                    : 'bg-black/[0.1] dark:bg-white/[0.14]'
                }`}
                style={{ height: `${Math.max(18, bar.pct)}%` }}
              />
            ))}
          </div>
        </button>
      </div>
    );
  }

  return (
    <div
      className={`shrink-0 border-t p-2.5 ${
        glass ? 'border-black/[0.07] dark:border-white/[0.08]' : 'border-[var(--border-subtle)]'
      }`}
    >
      <button
        type="button"
        onClick={() => onOpen('quiz')}
        className={`group w-full rounded-2xl border p-3 text-left active:scale-[0.985] transition-[background-color,border-color,transform] cursor-pointer space-y-2 ${cardClass}`}
      >
        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">
            词汇水平诊断
          </span>
          <ChevronRight className="h-3.5 w-3.5 text-[var(--accent)] transition-transform group-hover:translate-x-0.5" />
        </div>

        <div className="flex h-4 items-end gap-[3px]" aria-hidden="true">
          {UNTESTED_SILHOUETTE.map((h, i) => (
            <span
              key={i}
              className={`flex-1 rounded-t-[2px] ${
                i < 4
                  ? glass
                    ? 'bg-blue-500/65 dark:bg-blue-400/70'
                    : 'bg-[var(--accent)]/70'
                  : 'bg-black/[0.1] dark:bg-white/[0.14]'
              }`}
              style={{ height: `${h}%` }}
            />
          ))}
        </div>

        <div className="text-[11.5px] text-[var(--text-muted)]">测水平 · 推荐词书</div>
      </button>
    </div>
  );
}

interface MobilePlacementPillProps {
  glass: boolean;
  placementResult: PlacementResult | null;
  onOpen: (mode: 'quiz' | 'result') => void;
}

/**
 * 移动端顶栏紧凑阶梯微图标胶囊，直连词汇阶梯诊断报告 / 测验
 */
export function MobilePlacementPill({
  glass,
  placementResult,
  onOpen,
}: MobilePlacementPillProps) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen(placementResult ? 'result' : 'quiz');
      }}
      className={`inline-flex h-[30px] shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium text-[var(--text-primary)] active:scale-95 transition-[background-color,border-color,transform] cursor-pointer ${
        glass
          ? 'border-black/10 bg-white/80 dark:border-white/14 dark:bg-white/[0.08]'
          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
      }`}
    >
      {placementResult ? (
        <span className="inline-flex h-3 items-end gap-[2px] shrink-0" aria-hidden="true">
          <span className="h-[12px] w-[2.5px] rounded-[1px] bg-emerald-500/85 dark:bg-emerald-400/85" />
          <span className="h-[9px] w-[2.5px] rounded-[1px] bg-emerald-500/85 dark:bg-emerald-400/85" />
          <span className="h-[6px] w-[2.5px] rounded-[1px] bg-blue-500/85 dark:bg-blue-400/85" />
          <span className="h-[4px] w-[2.5px] rounded-[1px] bg-black/15 dark:bg-white/20" />
        </span>
      ) : (
        <span className="inline-flex h-3 items-end gap-[2px] shrink-0" aria-hidden="true">
          <span className="h-[5px] w-[2.5px] rounded-[1px] bg-blue-500/85 dark:bg-blue-400/85" />
          <span className="h-[8px] w-[2.5px] rounded-[1px] bg-blue-500/65 dark:bg-blue-400/65" />
          <span className="h-[11px] w-[2.5px] rounded-[1px] bg-blue-500/40 dark:bg-blue-400/40" />
          <span className="h-[12px] w-[2.5px] rounded-[1px] bg-black/15 dark:bg-white/20" />
        </span>
      )}
      <span className="tabular-nums">
        {placementResult
          ? `${placementResult.estimatedVocab.toLocaleString()} 词 · 报告`
          : '水平诊断'}
      </span>
    </button>
  );
}
