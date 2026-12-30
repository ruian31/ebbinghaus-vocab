import type { ReactNode } from 'react';
import { Check, ChevronRight, Loader2, Plus } from 'lucide-react';
import type { DictBookMeta } from '../../../types/vocab';
import { formatSelectedUnitsChip, getBookUnitsBadgeText } from '../../../lib/dicts/bookUnits';

/**
 * 词书精简元数据文案：
 * - 带分册/单元的同步教材：展示「词数 · 分册/单元」，去掉与书名重复的长简介
 * - 常规考试/通用词书：展示「词数 · 简短描述」
 */
export function formatBookMetaLine(book: DictBookMeta): string {
  const unitsBadge = getBookUnitsBadgeText(book);
  const countText = `${book.count.toLocaleString()} 词`;
  if (unitsBadge) {
    return `${countText} · ${unitsBadge}`;
  }
  return book.description ? `${countText} · ${book.description}` : countText;
}

interface BookListGroupProps {
  glass: boolean;
  children: ReactNode;
}

/**
 * iOS / macOS 风格内嵌分组容器（桌面端与移动端共用）
 */
export function BookListGroup({ glass, children }: BookListGroupProps) {
  return (
    <div
      className={`overflow-hidden rounded-2xl border divide-y ${
        glass
          ? 'border-black/[0.07] bg-white/70 divide-black/[0.05] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] dark:border-white/[0.1] dark:bg-white/[0.04] dark:divide-white/[0.06] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] divide-[var(--border-subtle)]/75'
      }`}
    >
      {children}
    </div>
  );
}

interface BookListItemProps {
  book: DictBookMeta;
  glass: boolean;
  compact?: boolean;
  multiSelectMode: boolean;
  isActive: boolean;
  activeUnitIds?: string[];
  isChecked: boolean;
  isInstalled: boolean;
  isLoading: boolean;
  onRowClick: () => void;
  onChoose: () => void;
}

/**
 * 极简词书列表行（桌面端与移动端共用）：
 * - 仅「在学」使用主题强调色，避免未下载词书大面积蓝色抢焦点
 * - 移除未学词与详细简介统一收进点击后的详情/分单元子页
 */
export function BookListItem({
  book,
  glass,
  compact = false,
  multiSelectMode,
  isActive,
  activeUnitIds = [],
  isChecked,
  isInstalled,
  isLoading,
  onRowClick,
  onChoose,
}: BookListItemProps) {
  const highlighted = multiSelectMode ? isChecked : isActive;
  const selectedUnitChip = isActive ? formatSelectedUnitsChip(book, activeUnitIds) : null;
  const metaLine = formatBookMetaLine(book);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onRowClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onRowClick();
        }
      }}
      className={`group flex items-center justify-between gap-3 transition-colors cursor-pointer ${
        compact ? 'px-3.5 py-2.5' : 'px-4 py-3'
      } ${
        highlighted
          ? glass
            ? 'bg-blue-500/[0.06] hover:bg-blue-500/[0.085] dark:bg-blue-400/[0.09] dark:hover:bg-blue-400/[0.12]'
            : 'bg-[var(--accent-soft)]/50 hover:bg-[var(--accent-soft)]/70'
          : glass
          ? 'hover:bg-black/[0.025] active:bg-black/[0.045] dark:hover:bg-white/[0.035] dark:active:bg-white/[0.06]'
          : 'hover:bg-[var(--bg-canvas)]/70 active:bg-[var(--bg-subtle)]/70'
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <h4
            className={`truncate font-semibold tracking-[-0.01em] text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors ${
              compact ? 'text-[13.5px] leading-snug' : 'text-[14px] leading-snug'
            }`}
          >
            {book.name}
          </h4>
          {selectedUnitChip && (
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium leading-none ${
                glass
                  ? 'bg-blue-500/12 text-blue-600 dark:bg-blue-400/18 dark:text-blue-300'
                  : 'bg-[var(--accent-soft)] text-[var(--accent)]'
              }`}
            >
              {selectedUnitChip}
            </span>
          )}
        </div>
        <p className="mt-0.5 truncate text-[12px] leading-snug text-[var(--text-muted)] tabular-nums">
          {metaLine}
        </p>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {multiSelectMode ? (
          <span className="flex items-center gap-2">
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
            ) : !compact ? (
              <span className="text-[11.5px] text-[var(--text-muted)]">
                {isInstalled ? '已离线' : '云端'}
              </span>
            ) : null}
            <span
              aria-hidden="true"
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                isChecked
                  ? glass
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-[var(--accent)] bg-[var(--accent)] text-white'
                  : glass
                  ? 'border-black/20 bg-transparent dark:border-white/25'
                  : 'border-[var(--border-strong)] bg-transparent'
              }`}
            >
              {isChecked && <Check className="h-3 w-3" strokeWidth={2.8} />}
            </span>
          </span>
        ) : (
          <>
            <button
              type="button"
              disabled={isLoading}
              onClick={(e) => {
                e.stopPropagation();
                onChoose();
              }}
              className={`inline-flex shrink-0 items-center justify-center gap-1 rounded-full font-medium leading-none active:scale-95 transition-[background-color,border-color,color,opacity,transform] cursor-pointer disabled:opacity-60 ${
                compact ? 'h-7 px-2.5 text-[12px]' : 'h-[30px] px-3 text-[12px]'
              } ${
                isLoading
                  ? glass
                    ? 'bg-black/[0.05] text-[var(--text-muted)] dark:bg-white/[0.08]'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                  : isActive
                  ? glass
                    ? 'bg-blue-500/14 font-semibold text-blue-600 dark:bg-blue-400/20 dark:text-blue-300'
                    : 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                  : isInstalled
                  ? glass
                    ? 'border border-black/10 bg-white/80 text-[var(--text-primary)] hover:border-blue-500/45 hover:text-blue-600 dark:border-white/14 dark:bg-white/[0.08] dark:hover:border-blue-400/50 dark:hover:text-blue-300'
                    : 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
                  : glass
                  ? 'bg-black/[0.05] text-[var(--text-secondary)] hover:bg-black/[0.08] hover:text-[var(--text-primary)] dark:bg-white/[0.07] dark:hover:bg-white/[0.12]'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                  <span>{compact ? '导入' : '导入中'}</span>
                </>
              ) : isActive ? (
                <>
                  <Check className="h-3 w-3 shrink-0" strokeWidth={2.6} />
                  <span>在学</span>
                </>
              ) : isInstalled ? (
                <span>切换</span>
              ) : (
                <>
                  <Plus className="h-3 w-3 shrink-0" strokeWidth={2.2} />
                  <span>获取</span>
                </>
              )}
            </button>
            {!compact && (
              <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)] opacity-0 -translate-x-0.5 group-hover:opacity-70 group-hover:translate-x-0 transition-[opacity,transform]" />
            )}
          </>
        )}
      </div>
    </div>
  );
}
