import { memo, useState } from 'react';
import { BookMarked } from 'lucide-react';
import type { DictBookMeta } from '../../types/vocab';
import { CUSTOM_BOOK_ID, resolveBookLabel } from '../../lib/dicts/globalSearch';

interface BookBadgeListProps {
  bookIds: string[];
  catalogMap: Map<string, DictBookMeta>;
  activeBookSet: Set<string>;
  installedSet: Set<string>;
  maxVisible?: number;
  compact?: boolean;
  showPrefixIcon?: boolean;
}

export const BookBadgeList = memo(function BookBadgeList({
  bookIds,
  catalogMap,
  activeBookSet,
  installedSet,
  maxVisible = 3,
  compact = false,
  showPrefixIcon = false,
}: BookBadgeListProps) {
  const [expanded, setExpanded] = useState(false);

  if (bookIds.length === 0) return null;

  const visibleIds = expanded ? bookIds : bookIds.slice(0, maxVisible);
  const hiddenCount = Math.max(0, bookIds.length - visibleIds.length);

  return (
    <div className="flex flex-wrap items-center gap-1">
      {showPrefixIcon && (
        <BookMarked className="mr-0.5 h-3 w-3 shrink-0 text-[var(--text-muted)]" />
      )}
      {visibleIds.map((bookId) => {
        const isActive = activeBookSet.has(bookId);
        const isInstalled = installedSet.has(bookId);
        const isCustom = bookId === CUSTOM_BOOK_ID;
        const label = resolveBookLabel(bookId, catalogMap);

        const toneClass = isActive
          ? 'border-[var(--accent)]/35 bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
          : isInstalled
          ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          : isCustom
          ? 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300'
          : 'border-black/8 dark:border-white/10 bg-black/[0.035] dark:bg-white/[0.06] text-[var(--text-secondary)]';

        return (
          <span
            key={bookId}
            title={
              isActive
                ? `${label}（当前词书）`
                : isInstalled
                ? `${label}（已安装）`
                : isCustom
                ? '用户自定义生词'
                : `${label}（未安装，可直接加入词库学习）`
            }
            className={`inline-flex max-w-[160px] items-center truncate rounded-md border leading-none ${
              compact ? 'px-1.5 py-0.5 text-[10.5px]' : 'px-1.5 py-0.5 text-[11px]'
            } ${toneClass}`}
          >
            <span className="truncate">{label}</span>
          </span>
        );
      })}
      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setExpanded(true);
          }}
          title={`展开查看全部 ${bookIds.length} 本所属词书`}
          className="inline-flex items-center rounded-md border border-black/8 dark:border-white/10 bg-black/[0.03] dark:bg-white/[0.05] px-1.5 py-0.5 text-[10.5px] leading-none text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          +{hiddenCount} 本
        </button>
      )}
    </div>
  );
});
