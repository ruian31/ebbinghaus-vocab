import {
  BookOpen,
  Briefcase,
  ChevronRight,
  Compass,
  GraduationCap,
  History,
  Plane,
  Sparkles,
} from 'lucide-react';
import type { PlacementResult, PlacementTrackId } from '../../types/vocab';
import { PLACEMENT_TRACKS } from '../../lib/placement';

interface PlacementIntroStepProps {
  glass: boolean;
  savedResult: PlacementResult | null;
  onSelectTrack: (track: PlacementTrackId) => void;
  onViewSavedResult: () => void;
}

const TRACK_ICONS: Record<PlacementTrackId, typeof Compass> = {
  any: Compass,
  school: BookOpen,
  college: GraduationCap,
  abroad: Plane,
  general: Sparkles,
  practical: Briefcase,
};

const TRACK_ACCENTS: Record<PlacementTrackId, string> = {
  any: 'bg-blue-500/14 text-blue-600 dark:text-blue-300',
  school: 'bg-emerald-500/14 text-emerald-600 dark:text-emerald-300',
  college: 'bg-indigo-500/14 text-indigo-600 dark:text-indigo-300',
  abroad: 'bg-purple-500/14 text-purple-600 dark:text-purple-300',
  general: 'bg-rose-500/14 text-rose-600 dark:text-rose-300',
  practical: 'bg-cyan-500/14 text-cyan-600 dark:text-cyan-300',
};

export function PlacementIntroStep({
  glass,
  savedResult,
  onSelectTrack,
  onViewSavedResult,
}: PlacementIntroStepProps) {
  return (
    <div className="flex h-full flex-col overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
      <div className="mb-4">
        <p className="text-[12px] font-semibold tracking-wide text-[var(--accent)]">
          第一步 · 选择你的学习方向
        </p>
        <h4 className="mt-1 text-[18px] sm:text-[19px] font-bold tracking-tight text-[var(--text-primary)]">
          你目前主要想往哪个方向提升？
        </h4>
        <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
          选完立即开始自适应测验（约 20–30 题，1.5 分钟）。测验记录完全独立，不会影响你的词库与复习进度。
        </p>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3">
        {PLACEMENT_TRACKS.map((track) => {
          const Icon = TRACK_ICONS[track.id];
          return (
            <button
              key={track.id}
              type="button"
              onClick={() => onSelectTrack(track.id)}
              className={`group flex items-start gap-3 rounded-2xl border p-3.5 text-left active:scale-[0.985] transition-[background-color,border-color,transform] cursor-pointer ${
                glass
                  ? 'border-black/8 bg-white/60 hover:border-blue-500/45 hover:bg-white/85 dark:border-white/12 dark:bg-white/[0.05] dark:hover:border-blue-400/45 dark:hover:bg-white/[0.09]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 hover:border-[var(--accent)]/60 hover:bg-[var(--bg-canvas)]'
              }`}
            >
              <span
                className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${TRACK_ACCENTS[track.id]}`}
              >
                <Icon className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[14px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                    {track.title}
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent)] group-hover:opacity-100" />
                </div>
                <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                  {track.subtitle}
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {track.examples}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {savedResult && (
        <div className="mt-4 pt-3 border-t border-[var(--border-subtle)]/70">
          <button
            type="button"
            onClick={onViewSavedResult}
            className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-[12.5px] active:scale-[0.99] transition-[background-color,border-color,transform] cursor-pointer ${
              glass
                ? 'border-black/8 bg-black/[0.03] hover:bg-black/[0.06] dark:border-white/10 dark:bg-white/[0.04] dark:hover:bg-white/[0.08]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 hover:border-[var(--border-strong)]'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0 text-[var(--text-secondary)]">
              <History className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span className="truncate">
                查看上次评估报告：约{' '}
                <strong className="font-semibold tabular-nums text-[var(--text-primary)]">
                  {savedResult.estimatedVocab.toLocaleString()}
                </strong>{' '}
                词 · {savedResult.levelLabel}
              </span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
          </button>
        </div>
      )}
    </div>
  );
}
