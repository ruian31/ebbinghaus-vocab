import { Check, ChevronRight, Download, Layers, Loader2, Trash2 } from 'lucide-react';
import type { DictBookMeta } from '../../../types/vocab';
import { STARTER_BOOK_ID } from '../../../lib/dicts/dictLoader';
import { formatSelectedUnitsChip, getBookUnitsBadgeText } from '../../../lib/dicts/bookUnits';

interface DesktopBookCardProps {
  book: DictBookMeta;
  glass: boolean;
  multiSelectMode: boolean;
  isActive: boolean;
  activeUnitIds?: string[];
  isChecked: boolean;
  isInstalled: boolean;
  isLoading: boolean;
  onCardClick: () => void;
  onChoose: () => void;
  onRemove: () => void;
}

export function DesktopBookCard({
  book,
  glass,
  multiSelectMode,
  isActive,
  activeUnitIds = [],
  isChecked,
  isInstalled,
  isLoading,
  onCardClick,
  onChoose,
  onRemove,
}: DesktopBookCardProps) {
  const highlighted = multiSelectMode ? isChecked : isActive;
  const unitsBadge = getBookUnitsBadgeText(book);
  const selectedUnitChip = isActive ? formatSelectedUnitsChip(book, activeUnitIds) : null;

  return (
    <div
      onClick={onCardClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onCardClick();
        }
      }}
      className={`group flex flex-col justify-between border active:scale-[0.985] transition-[background-color,border-color,transform] cursor-pointer ${
        glass
          ? `rounded-2xl p-4 ${
              highlighted
                ? 'border-blue-500/60 bg-blue-500/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
                : 'border-black/8 dark:border-white/12 bg-white/55 dark:bg-white/[0.05] hover:border-black/15 dark:hover:border-white/22 hover:bg-white/75 dark:hover:bg-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'
            }`
          : `rounded-xl p-3.5 ${
              highlighted
                ? 'border-[var(--accent)] bg-[var(--accent-soft)]/60'
                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/45 hover:border-[var(--border-strong)] hover:bg-[var(--bg-canvas)]/80'
            }`
      }`}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            {multiSelectMode && (
              <span
                aria-hidden="true"
                className={`mt-1 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                  isChecked
                    ? glass
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-[var(--accent)] bg-[var(--accent)] text-white'
                    : glass
                    ? 'border-black/20 dark:border-white/25'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)]'
                }`}
              >
                {isChecked && <Check className="h-3 w-3" strokeWidth={2.8} />}
              </span>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={
                    glass
                      ? 'inline-block rounded-full bg-black/[0.06] dark:bg-white/[0.08] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]'
                      : 'inline-block rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]'
                  }
                >
                  {book.category}
                </span>
                {unitsBadge && (
                  <span
                    className={
                      glass
                        ? 'inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2 py-0.5 text-[10.5px] font-medium text-blue-600 dark:bg-blue-400/15 dark:text-blue-300'
                        : 'inline-flex items-center gap-1 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--accent)]'
                    }
                  >
                    <Layers className="h-2.5 w-2.5" />
                    {unitsBadge}
                  </span>
                )}
                {selectedUnitChip && (
                  <span className="inline-block rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                    {selectedUnitChip}
                  </span>
                )}
              </div>
              <h4
                className={`${
                  glass ? 'mt-1.5' : 'mt-1'
                } flex items-center gap-1 text-[14.5px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors`}
              >
                <span>{book.name}</span>
                {!multiSelectMode && (
                  <ChevronRight className="h-3.5 w-3.5 opacity-0 -translate-x-1 group-hover:opacity-75 group-hover:translate-x-0 transition-[opacity,transform]" />
                )}
              </h4>
            </div>
          </div>
          <span className="shrink-0 text-[12px] font-medium text-[var(--text-secondary)]">
            {book.count.toLocaleString()} 词
          </span>
        </div>
        <p className="mt-1 text-[12px] text-[var(--text-muted)] line-clamp-2">
          {book.description}
        </p>
      </div>

      <div
        className={`mt-3 flex items-center justify-between gap-2 border-t ${
          glass
            ? 'pt-2.5 border-black/6 dark:border-white/10'
            : 'pt-2 border-[var(--border-subtle)]/70'
        }`}
      >
        {isInstalled && book.id !== STARTER_BOOK_ID ? (
          <button
            type="button"
            disabled={isLoading}
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
            className="inline-flex items-center gap-1 text-[12px] text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            移除未学词
          </button>
        ) : (
          <span className="text-[11.5px] text-[var(--text-muted)] group-hover:text-[var(--text-secondary)] transition-colors">
            {unitsBadge
              ? isInstalled
                ? '已离线 · 点击分册/选单元'
                : '点击分册/选单元'
              : isInstalled
              ? '已离线 · 点击预览词表'
              : '点击预览词表'}
          </span>
        )}

        <button
          type="button"
          disabled={isLoading}
          onClick={(e) => {
            e.stopPropagation();
            onChoose();
          }}
          className={
            glass
              ? `inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold leading-none active:scale-95 transition-[background-color,opacity,transform] cursor-pointer ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_4px_12px_rgba(37,99,235,0.3)]'
                    : isInstalled
                    ? 'border border-black/10 dark:border-white/18 bg-white/70 dark:bg-white/10 text-[var(--text-primary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] hover:bg-white dark:hover:bg-white/16'
                    : 'bg-blue-600/90 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_4px_12px_rgba(37,99,235,0.24)] hover:bg-blue-600'
                }`
              : `inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-[12.5px] font-medium leading-none active:scale-95 transition-[background-color,border-color,opacity,transform] cursor-pointer ${
                  isActive
                    ? 'bg-[var(--accent)] text-white'
                    : isInstalled
                    ? 'bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[var(--accent)]'
                    : 'bg-[var(--accent)] text-white hover:opacity-92'
                }`
          }
        >
          {isLoading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              <span className="text-trim">导入中...</span>
            </>
          ) : isActive ? (
            <>
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">当前学习中</span>
            </>
          ) : isInstalled ? (
            <span className="text-trim">切换此书</span>
          ) : (
            <>
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">选用此书</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
