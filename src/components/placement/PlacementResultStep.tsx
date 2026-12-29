import { useMemo } from 'react';
import {
  BookOpen,
  Check,
  ChevronRight,
  Download,
  Loader2,
  RotateCcw,
  X,
} from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import type { DictBookMeta, PlacementResult, PlacementTrackId } from '../../types/vocab';
import {
  PLACEMENT_BAND_COUNT,
  normalizeThetaTo16,
  type BookProgressHint,
  type BookRecommendation,
} from '../../lib/placement/placement';

const RESULT_TRACK_FILTERS: Array<{ id: PlacementTrackId; label: string }> = [
  { id: 'any', label: '全部推荐' },
  { id: 'school', label: '中小学' },
  { id: 'college', label: '四六级 / 考研' },
  { id: 'abroad', label: '出国留学' },
  { id: 'general', label: '新概念' },
  { id: 'practical', label: '职场编程' },
];

interface PlacementResultStepProps {
  glass: boolean;
  isMobile: boolean;
  useWebGLModal: boolean;
  result: PlacementResult;
  selectedTrack: PlacementTrackId;
  onSelectTrack: (track: PlacementTrackId) => void;
  recommendations: BookRecommendation[];
  activeBookSet: Set<string>;
  installedSet: Set<string>;
  loadingBookId: string | null;
  progressByBook: Record<string, BookProgressHint>;
  onChooseBook: (book: DictBookMeta) => Promise<void>;
  onPreviewBook: (book: DictBookMeta) => void;
  onRetake: () => void;
  onBrowseAll: () => void;
  onClose: () => void;
}

function sigmoid(x: number): number {
  return x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x));
}

export function PlacementResultStep({
  glass,
  isMobile,
  useWebGLModal,
  result,
  selectedTrack,
  onSelectTrack,
  recommendations,
  activeBookSet,
  installedSet,
  loadingBookId,
  progressByBook,
  onChooseBook,
  onPreviewBook,
  onRetake,
  onBrowseAll,
  onClose,
}: PlacementResultStepProps) {
  // 基于真实后验 θ 生成 16 频段掌握概率谱（兼容旧版 8 档云同步报告）
  const spectrumBars = useMemo(() => {
    const theta16 = normalizeThetaTo16(result.theta, result.scaleMax ?? 8);
    return Array.from({ length: PLACEMENT_BAND_COUNT }, (_, i) => {
      const band = i + 1;
      const pKnow = sigmoid(0.85 * (theta16 - band));
      const pct = Math.round(pKnow * 100);
      const tone: 'solid' | 'frontier' | 'stretch' =
        pct >= 68 ? 'solid' : pct >= 32 ? 'frontier' : 'stretch';
      return { band, pct, tone };
    });
  }, [result.theta, result.scaleMax]);

  const primaryRec = recommendations[0] ?? null;
  const secondaryRecs = recommendations.slice(1);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Clean Diagnostic Header (Scheme B) */}
      <div
        className={`flex shrink-0 items-center justify-between gap-2 border-b px-5 py-3.5 sm:px-6 ${
          glass
            ? 'border-black/8 dark:border-white/10'
            : 'border-[var(--border-subtle)]'
        }`}
        style={
          isMobile
            ? { paddingTop: 'calc(0.875rem + env(safe-area-inset-top, 0px))' }
            : undefined
        }
      >
        <div className="flex items-center gap-2 min-w-0">
          <h3 className="truncate text-[15.5px] font-semibold text-[var(--text-primary)]">
            词汇阶梯诊断报告
          </h3>
        </div>

        {useWebGLModal ? (
          <GlassButton
            size="sm"
            material="clear"
            icon={<X />}
            onClick={onClose}
            aria-label="关闭"
            className="w-8 !px-0"
          />
        ) : (
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full active:scale-90 transition-[background-color,color,transform] cursor-pointer ${
              glass
                ? 'bg-black/[0.05] text-[var(--text-secondary)] hover:text-[var(--text-primary)] dark:bg-white/[0.08]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="scroll-stable flex-1 overflow-y-auto px-5 py-4 sm:px-6 space-y-4">
        {/* 16-Band Diagnostic Spectrum Card (Scheme B) */}
        <div
          className={`rounded-2xl border p-4 sm:p-4.5 ${
            glass
              ? 'border-black/8 bg-white/55 dark:border-white/12 dark:bg-white/[0.045]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/65'
          }`}
        >
          <div className="flex items-end justify-between gap-3">
            <div>
              <div className="text-[12px] text-[var(--text-muted)]">
                估算词汇量
                {typeof result.vocabLow === 'number' &&
                  typeof result.vocabHigh === 'number' &&
                  result.vocabHigh > result.vocabLow && (
                    <span className="tabular-nums">
                      {' · '}区间 {result.vocabLow.toLocaleString()}–{result.vocabHigh.toLocaleString()}
                    </span>
                  )}
              </div>
              <div className="mt-1 flex flex-wrap items-baseline gap-2">
                <span className="text-[32px] sm:text-[36px] font-bold leading-none tracking-[-0.03em] tabular-nums text-[var(--text-primary)]">
                  {result.estimatedVocab.toLocaleString()}
                </span>
                <span className="rounded-full bg-[var(--accent)]/14 px-2.5 py-0.5 text-[12px] font-semibold text-[var(--accent)]">
                  {result.levelLabel}
                </span>
              </div>
            </div>

            <div className="shrink-0 text-right text-[11.5px] tabular-nums text-[var(--text-muted)]">
              <div>共测 {result.questionCount} 题</div>
            </div>
          </div>

          {/* 16-Band Mastery Spectrum Bars */}
          <div
            className="mt-4 flex h-10 items-end gap-1"
            role="img"
            aria-label="16 级词汇频段掌握度分布"
          >
            {spectrumBars.map((bar) => (
              <div
                key={bar.band}
                title={`频段 ${bar.band} · 预计掌握 ${bar.pct}%`}
                className={`flex-1 rounded-t-[4px] transition-all ${
                  bar.tone === 'solid'
                    ? 'bg-emerald-500/85 dark:bg-emerald-400/85'
                    : bar.tone === 'frontier'
                    ? 'bg-[var(--accent)]/85'
                    : 'bg-black/[0.1] dark:bg-white/[0.14]'
                }`}
                style={{ height: `${Math.max(14, bar.pct)}%` }}
              />
            ))}
          </div>

          <div className="mt-1.5 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
            <span>小学</span>
            <span>高中</span>
            <span>四六级</span>
            <span>雅思</span>
            <span>GRE</span>
          </div>
        </div>

        {/* Live Direction Filter Pills (Switch track anytime without retaking!) */}
        <div
          role="tablist"
          aria-label="按学习方向筛选推荐词书"
          className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 select-none"
        >
          {RESULT_TRACK_FILTERS.map((item) => {
            const active = selectedTrack === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectTrack(item.id)}
                className={`shrink-0 rounded-full px-3 py-1 text-[12px] font-medium active:scale-95 transition-[background-color,color,border-color,transform] cursor-pointer ${
                  active
                    ? 'bg-[var(--accent)] text-white shadow-2xs'
                    : glass
                    ? 'bg-black/[0.045] text-[var(--text-secondary)] hover:bg-black/[0.08] hover:text-[var(--text-primary)] dark:bg-white/[0.07] dark:hover:bg-white/[0.12]'
                    : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Recommended Books */}
        {recommendations.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border-subtle)] p-6 text-center text-[13px] text-[var(--text-muted)]">
            当前词库目录为空，请稍后刷新重试
          </div>
        ) : (
          <div className="space-y-2.5">
            {/* Primary Book Card */}
            {primaryRec && (() => {
              const isActive = activeBookSet.has(primaryRec.book.id);
              const isInstalled = installedSet.has(primaryRec.book.id);
              const isLoading = loadingBookId === primaryRec.book.id;
              const progress = progressByBook[primaryRec.book.id];
              const learnedPct =
                progress && progress.total > 0
                  ? Math.round((progress.learned / progress.total) * 100)
                  : 0;

              return (
                <div
                  className={`rounded-2xl border p-4 ${
                    glass
                      ? 'border-blue-500/50 bg-blue-500/[0.08] dark:border-blue-400/45 dark:bg-blue-500/[0.11]'
                      : 'border-[var(--accent)]/60 bg-[var(--accent-soft)]/55'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md bg-[var(--accent)] px-2 py-0.5 text-[11px] font-semibold text-white">
                          {primaryRec.badge}
                        </span>
                        <span className="text-[11.5px] text-[var(--text-muted)]">
                          {primaryRec.book.category}
                        </span>
                        {learnedPct > 0 && (
                          <span className="rounded-full bg-emerald-500/14 px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-emerald-700 dark:text-emerald-300">
                            已学 {learnedPct}%
                          </span>
                        )}
                      </div>
                      <h4 className="mt-1.5 text-[16px] font-semibold text-[var(--text-primary)]">
                        {primaryRec.book.name}
                      </h4>
                      <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                        {primaryRec.book.count.toLocaleString()} 词 · 预估生词约{' '}
                        <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                          {primaryRec.estimatedNewRatio}%
                        </span>
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(loadingBookId)}
                      onClick={() => void onChooseBook(primaryRec.book)}
                      className="inline-flex h-8.5 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[12.5px] font-semibold text-white shadow-[0_4px_12px_rgba(37,99,235,0.26)] hover:opacity-92 active:scale-95 transition disabled:opacity-50 cursor-pointer"
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>导入中</span>
                        </>
                      ) : isActive ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>学习中</span>
                        </>
                      ) : isInstalled ? (
                        <span>切换此书</span>
                      ) : (
                        <>
                          <Download className="h-3.5 w-3.5" />
                          <span>选用此书</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between gap-2 pt-2.5 border-t border-black/[0.06] dark:border-white/[0.09] text-[12px]">
                    <span className="truncate text-[var(--text-muted)]">{primaryRec.reason}</span>
                    <button
                      type="button"
                      onClick={() => onPreviewBook(primaryRec.book)}
                      className="inline-flex shrink-0 items-center gap-1 font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      <span>预览词表</span>
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Secondary Recommendations (Compact Clean Rows) */}
            {secondaryRecs.map((rec) => {
              const isActive = activeBookSet.has(rec.book.id);
              const isInstalled = installedSet.has(rec.book.id);
              const isLoading = loadingBookId === rec.book.id;

              return (
                <div
                  key={rec.book.id}
                  className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 ${
                    glass
                      ? 'border-black/8 bg-white/50 dark:border-white/12 dark:bg-white/[0.04]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/45'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[11.5px] font-semibold ${
                          rec.role === 'stretch'
                            ? 'text-purple-600 dark:text-purple-300'
                            : 'text-emerald-600 dark:text-emerald-300'
                        }`}
                      >
                        {rec.badge}
                      </span>
                      <span className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                        {rec.book.name}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[12px] tabular-nums text-[var(--text-muted)]">
                      {rec.book.count.toLocaleString()} 词 · 预估生词 {rec.estimatedNewRatio}%
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onPreviewBook(rec.book)}
                      className="px-2 py-1 text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      预览
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(loadingBookId)}
                      onClick={() => void onChooseBook(rec.book)}
                      className={`inline-flex h-8 items-center justify-center gap-1 rounded-full border px-3.5 text-[12px] font-medium active:scale-95 transition disabled:opacity-50 cursor-pointer ${
                        isActive
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                          : glass
                          ? 'border-black/12 bg-white/75 text-[var(--text-primary)] hover:border-[var(--accent)] dark:border-white/16 dark:bg-white/[0.09]'
                          : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent)]'
                      }`}
                    >
                      {isLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : isActive ? (
                        '学习中'
                      ) : isInstalled ? (
                        '切换'
                      ) : (
                        '选用'
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div
        className={`flex shrink-0 items-center justify-between gap-2.5 border-t px-5 py-3 sm:px-6 ${
          glass
            ? 'border-black/8 dark:border-white/10'
            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
        }`}
        style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      >
        <button
          type="button"
          onClick={onRetake}
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.08] active:scale-95 transition cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>重新测一次</span>
        </button>

        <button
          type="button"
          onClick={onBrowseAll}
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.08] active:scale-95 transition cursor-pointer"
        >
          <span>全部词书</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
