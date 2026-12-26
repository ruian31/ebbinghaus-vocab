import {
  BookOpen,
  Check,
  ChevronRight,
  Download,
  Loader2,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { DictBookMeta, PlacementResult } from '../../types/vocab';
import {
  getTrackLabel,
  type BookProgressHint,
  type BookRecommendation,
} from '../../lib/placement';

interface PlacementResultStepProps {
  glass: boolean;
  result: PlacementResult;
  recommendations: BookRecommendation[];
  activeBookSet: Set<string>;
  installedSet: Set<string>;
  loadingBookId: string | null;
  progressByBook: Record<string, BookProgressHint>;
  onChooseBook: (book: DictBookMeta) => Promise<void>;
  onPreviewBook: (book: DictBookMeta) => void;
  onRetake: () => void;
  onBrowseAll: () => void;
}

const BAND_SHORT_LABELS: Record<number, string> = {
  1: '小学',
  2: '初中',
  3: '高中',
  4: '四级',
  5: '六级',
  6: '雅思',
  7: '托福',
  8: 'GRE',
};

function formatTestedDate(ts: number): string {
  try {
    const d = new Date(ts);
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    if (sameDay) return `今天 ${hh}:${mm}`;
    return `${d.getMonth() + 1}月${d.getDate()}日 ${hh}:${mm}`;
  } catch {
    return '';
  }
}

export function PlacementResultStep({
  glass,
  result,
  recommendations,
  activeBookSet,
  installedSet,
  loadingBookId,
  progressByBook,
  onChooseBook,
  onPreviewBook,
  onRetake,
  onBrowseAll,
}: PlacementResultStepProps) {
  const accuracyPercent =
    result.questionCount > 0
      ? Math.round((result.correctCount / result.questionCount) * 100)
      : 0;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="scroll-stable flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 space-y-5">
        {/* Hero Score Card */}
        <div
          className={`rounded-2xl border p-4 sm:p-5 ${
            glass
              ? 'border-blue-500/25 bg-gradient-to-br from-blue-500/[0.11] via-sky-500/[0.06] to-indigo-500/[0.09] dark:border-blue-400/25 dark:from-blue-500/[0.16] dark:via-sky-500/[0.09] dark:to-indigo-500/[0.12]'
              : 'border-[var(--accent)]/25 bg-[var(--accent-soft)]/50'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-[11.5px] font-semibold text-white">
                <Sparkles className="h-3 w-3" />
                {result.levelLabel}
              </span>
              <div className="mt-2.5 flex items-baseline gap-1.5">
                <span className="text-[13px] text-[var(--text-secondary)]">估算词汇量</span>
                <span className="text-[32px] sm:text-[36px] font-bold leading-none tracking-tight tabular-nums text-[var(--text-primary)]">
                  {result.estimatedVocab.toLocaleString()}
                </span>
                <span className="text-[13.5px] font-medium text-[var(--text-secondary)]">词</span>
              </div>
              {typeof result.vocabLow === 'number' &&
                typeof result.vocabHigh === 'number' &&
                result.vocabHigh > result.vocabLow && (
                  <p className="mt-1 text-[11.5px] tabular-nums text-[var(--text-muted)]">
                    95% 置信区间：{result.vocabLow.toLocaleString()} – {result.vocabHigh.toLocaleString()} 词
                  </p>
                )}
            </div>

            <div className="text-right text-[11.5px] text-[var(--text-muted)] space-y-0.5">
              <div>方向：{getTrackLabel(result.track)}</div>
              <div className="tabular-nums">
                作答 {result.questionCount} 题 · 正确率 {accuracyPercent}%
              </div>
              <div>{formatTestedDate(result.testedAt)}</div>
            </div>
          </div>

          <p className="mt-2.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            {result.levelSummary}
          </p>

          {/* Compact Difficulty Band Mastery Strip */}
          {result.bandStats.length > 0 && (
            <div className="mt-3.5 pt-3 border-t border-black/[0.07] dark:border-white/[0.1]">
              <div className="mb-1.5 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span>各阶梯作答表现</span>
                <span>越靠右难度越高</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5 sm:flex sm:items-end sm:gap-2">
                {result.bandStats.map((stat) => {
                  const pct = stat.total > 0 ? Math.round((stat.correct / stat.total) * 100) : 0;
                  return (
                    <div
                      key={stat.band}
                      className="flex flex-1 flex-col gap-1 rounded-xl bg-white/55 px-2 py-1.5 dark:bg-white/[0.06]"
                    >
                      <div className="flex items-center justify-between text-[10.5px]">
                        <span className="font-medium text-[var(--text-secondary)]">
                          {BAND_SHORT_LABELS[stat.band] || `B${stat.band}`}
                        </span>
                        <span className="tabular-nums text-[var(--text-muted)]">
                          {stat.correct}/{stat.total}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.12]">
                        <div
                          className={`h-full rounded-full ${
                            pct >= 70
                              ? 'bg-emerald-500'
                              : pct >= 40
                              ? 'bg-blue-500'
                              : 'bg-amber-500'
                          }`}
                          style={{ width: `${Math.max(8, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Recommended Books */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-[14.5px] font-semibold text-[var(--text-primary)]">
              为你推荐的词书
            </h4>
            <span className="text-[11.5px] text-[var(--text-muted)]">
              可先预览词表再一键启用
            </span>
          </div>

          {recommendations.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border-subtle)] p-6 text-center text-[13px] text-[var(--text-muted)]">
              当前词库目录为空，请稍后刷新重试
            </div>
          ) : (
            <div className="space-y-3">
              {recommendations.map((rec) => {
                const isPrimary = rec.role === 'primary';
                const isActive = activeBookSet.has(rec.book.id);
                const isInstalled = installedSet.has(rec.book.id);
                const isLoading = loadingBookId === rec.book.id;
                const progress = progressByBook[rec.book.id];
                const learnedPct =
                  progress && progress.total > 0
                    ? Math.round((progress.learned / progress.total) * 100)
                    : 0;

                return (
                  <div
                    key={rec.book.id}
                    className={`rounded-2xl border p-4 transition-colors ${
                      isPrimary
                        ? glass
                          ? 'border-blue-500/55 bg-blue-500/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] dark:border-blue-400/50 dark:bg-blue-500/[0.12]'
                          : 'border-[var(--accent)] bg-[var(--accent-soft)]/55'
                        : glass
                        ? 'border-black/8 bg-white/60 dark:border-white/12 dark:bg-white/[0.05]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              isPrimary
                                ? 'bg-[var(--accent)] text-white'
                                : rec.role === 'stretch'
                                ? 'bg-purple-500/15 text-purple-600 dark:text-purple-300'
                                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {rec.badge}
                          </span>
                          <span className="rounded-full bg-black/[0.06] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)] dark:bg-white/[0.08]">
                            {rec.book.category}
                          </span>
                          {learnedPct > 0 && (
                            <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-emerald-700 dark:text-emerald-300">
                              已学 {learnedPct}%
                            </span>
                          )}
                        </div>

                        <h5 className="mt-1.5 text-[15.5px] font-semibold text-[var(--text-primary)]">
                          {rec.book.name}
                        </h5>
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="text-[12.5px] font-semibold tabular-nums text-[var(--text-primary)]">
                          {rec.book.count.toLocaleString()} 词
                        </div>
                        <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                          生词约 {rec.estimatedNewRatio}%
                        </div>
                      </div>
                    </div>

                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                      {rec.reason}
                    </p>

                    <div className="mt-3 flex items-center justify-between gap-2 pt-2.5 border-t border-black/[0.06] dark:border-white/[0.09]">
                      <button
                        type="button"
                        onClick={() => onPreviewBook(rec.book)}
                        className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                      >
                        <BookOpen className="h-3.5 w-3.5 shrink-0" />
                        <span>预览词表</span>
                        <ChevronRight className="h-3.5 w-3.5 opacity-60" />
                      </button>

                      <button
                        type="button"
                        disabled={Boolean(loadingBookId)}
                        onClick={() => void onChooseBook(rec.book)}
                        className={`inline-flex h-8.5 items-center justify-center gap-1.5 rounded-full px-4 text-[12.5px] font-semibold active:scale-95 transition-[background-color,opacity,transform] disabled:opacity-50 cursor-pointer ${
                          isActive
                            ? 'bg-[var(--accent)] text-white'
                            : isPrimary
                            ? 'bg-[var(--accent)] text-white shadow-[0_4px_12px_rgba(37,99,235,0.28)] hover:opacity-92'
                            : isInstalled
                            ? 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent)]'
                            : 'bg-[var(--accent)]/90 text-white hover:bg-[var(--accent)]'
                        }`}
                      >
                        {isLoading ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                            <span>导入中...</span>
                          </>
                        ) : isActive ? (
                          <>
                            <Check className="h-3.5 w-3.5 shrink-0" />
                            <span>当前学习中</span>
                          </>
                        ) : isInstalled ? (
                          <span>切换此书</span>
                        ) : (
                          <>
                            <Download className="h-3.5 w-3.5 shrink-0" />
                            <span>选用此书</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Sticky Footer Actions */}
      <div
        className={`flex shrink-0 items-center justify-between gap-2.5 border-t px-4 py-3 sm:px-6 ${
          glass
            ? 'border-black/8 dark:border-white/10'
            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
        }`}
        style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      >
        <button
          type="button"
          onClick={onRetake}
          className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-medium active:scale-95 transition-[background-color,color,transform] cursor-pointer ${
            glass
              ? 'border-black/10 bg-white/70 text-[var(--text-secondary)] hover:text-[var(--text-primary)] dark:border-white/14 dark:bg-white/[0.08]'
              : 'border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>重新测试</span>
        </button>

        <button
          type="button"
          onClick={onBrowseAll}
          className="inline-flex h-9 items-center gap-1 rounded-full px-3.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.08] active:scale-95 transition-[background-color,color,transform] cursor-pointer"
        >
          <span>浏览全部词书</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
