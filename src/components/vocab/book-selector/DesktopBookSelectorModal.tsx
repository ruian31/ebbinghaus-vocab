import { useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BookMarked, Layers, Loader2, Search, X } from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import type {
  AccentType,
  ActiveBookUnitsMap,
  DictBookMeta,
  PlacementResult,
} from '../../../types/vocab';
import { getBookSelectedUnitIds } from '../../../lib/dicts/bookUnits';
import { refreshNestedGlass } from '../../../lib/ui/motion';
import { useAnchoredModal } from '../../../hooks/ui/useAnchoredModal';
import { useGlassReady } from '../../../hooks/ui/useGlassReady';
import { ModalBackdrop } from '../../ui/ModalBackdrop';
import { BookPreviewView } from '../BookPreviewView';
import { BookListGroup, BookListItem } from './BookListItem';
import { DesktopPlacementLadderWidget } from './PlacementLadderWidget';
import {
  MY_BOOKS_NAV_ID,
  getCategoryShortLabel,
  type BookSelectorController,
} from './types';

interface DesktopBookSelectorModalProps {
  glass: boolean;
  catalog: DictBookMeta[];
  activeBookUnits?: ActiveBookUnitsMap;
  accent: AccentType;
  installedSet: Set<string>;
  loadingBookId: string | null;
  batchProgress?: { done: number; total: number } | null;
  error: string | null;
  placementResult: PlacementResult | null;
  controller: BookSelectorController;
  onOpenPlacementTest?: (mode: 'quiz' | 'result') => void;
  onRemove: (bookId: string) => Promise<void>;
  onClose: () => void;
}

export function DesktopBookSelectorModal({
  glass,
  catalog,
  activeBookUnits,
  accent,
  installedSet,
  loadingBookId,
  batchProgress,
  error,
  placementResult,
  controller,
  onOpenPlacementTest,
  onRemove,
  onClose,
}: DesktopBookSelectorModalProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const glassReady = useGlassReady(dialogRef, 180, undefined, glass);

  useAnchoredModal({
    dialogRef,
    ready: glass ? glassReady : true,
    fallbackY: glass ? 0 : 16,
    disabled: false,
    onEntered: () => {
      if (glass) refreshNestedGlass(dialogRef.current);
    },
  });

  const handleNavChange = (navId: string) => {
    controller.setActiveNav(navId);
    if (controller.query) {
      controller.setQuery('');
    }
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
  };

  const isSearching = Boolean(controller.normalizedQuery);
  const isMyBooks = !isSearching && controller.activeNav === MY_BOOKS_NAV_ID;
  const firstCategory = controller.catalogCategories[0];

  const confirmMultiLabel = controller.busy
    ? batchProgress && batchProgress.total > 1
      ? `加载中 ${batchProgress.done}/${batchProgress.total}`
      : '加载中...'
    : controller.selectedIds.size > 1
    ? `联合学习 (${controller.selectedIds.size} 本)`
    : '开始学习';

  const dividerClass = glass
    ? 'border-black/[0.07] dark:border-white/[0.08]'
    : 'border-[var(--border-subtle)]';

  const sectionHeading = isSearching
    ? '搜索结果'
    : isMyBooks
    ? '我的词书'
    : controller.activeNav;

  const sectionCountText = isSearching
    ? `${controller.searchResults.length} 本`
    : isMyBooks
    ? `${controller.installedBooks.length} 本已离线`
    : `${controller.visibleBooks.length} 本`;

  const multiToggleButton = (
    <button
      type="button"
      onClick={controller.toggleMultiMode}
      className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium active:scale-95 transition-[background-color,color,transform] cursor-pointer ${
        controller.multiSelectMode
          ? glass
            ? 'bg-blue-600 text-white'
            : 'bg-[var(--accent)] text-white'
          : controller.isMultiActive
          ? glass
            ? 'bg-blue-500/12 text-blue-600 dark:bg-blue-400/18 dark:text-blue-300'
            : 'bg-[var(--accent-soft)] text-[var(--accent)]'
          : glass
          ? 'bg-black/[0.05] text-[var(--text-secondary)] hover:bg-black/[0.08] hover:text-[var(--text-primary)] dark:bg-white/[0.07] dark:hover:bg-white/[0.12]'
          : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
      }`}
    >
      <Layers className="h-3.5 w-3.5 shrink-0" />
      <span>
        {controller.multiSelectMode
          ? '退出联学'
          : controller.isMultiActive
          ? `多书联学 · ${controller.activeBookSet.size}本`
          : '多书联学'}
      </span>
    </button>
  );

  const catalogBody = (
    <>
      {/* 1 行极简平衡顶栏：左标题 · 右搜索 + 关闭 */}
      <div
        className={`flex shrink-0 items-center justify-between gap-4 border-b ${dividerClass} px-5 py-3`}
      >
        <div className="flex items-center gap-2 shrink-0">
          <BookMarked className="h-4 w-4 text-[var(--accent)]" />
          <h3 className="text-[15.5px] font-semibold tracking-tight text-[var(--text-primary)]">
            选择词书
          </h3>
          <span className="text-[12px] tabular-nums text-[var(--text-muted)]">
            {catalog.length} 本
          </span>
        </div>

        <div className="flex flex-1 items-center justify-end gap-2.5">
          {glass ? (
            <GlassInput
              size="sm"
              value={controller.query}
              onValueChange={controller.setQuery}
              start={<Search />}
              clearLabel="清空搜索"
              placeholder="搜索年级、考试或教材..."
              className="w-full max-w-[260px]"
            />
          ) : (
            <div className="relative w-full max-w-[260px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={controller.query}
                onChange={(e) => controller.setQuery(e.target.value)}
                placeholder="搜索年级、考试或教材..."
                className="h-[34px] w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] pl-9 pr-8 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)] transition-colors"
              />
              {controller.query && (
                <button
                  type="button"
                  onClick={() => controller.setQuery('')}
                  aria-label="清空搜索"
                  className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          )}

          {glass ? (
            <GlassButton
              size="sm"
              material="clear"
              icon={<X />}
              onClick={onClose}
              aria-label="关闭"
              className="w-8 shrink-0 !px-0"
            />
          ) : (
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] active:scale-90 transition-[background-color,color,transform] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* 主体：左侧精简目录栏 + 右侧内嵌分组词书列表 */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Navigation Sidebar */}
        <aside
          aria-label="词书目录导航"
          className={`flex w-[198px] shrink-0 flex-col min-h-0 border-r ${dividerClass} ${
            glass
              ? 'bg-black/[0.02] dark:bg-white/[0.02]'
              : 'bg-[var(--bg-canvas)]/55'
          }`}
        >
          <div
            role="tablist"
            aria-orientation="vertical"
            className="no-scrollbar flex-1 overflow-y-auto p-2.5 space-y-0.5 select-none"
          >
            {/* 我的词书 */}
            <button
              type="button"
              role="tab"
              aria-selected={isMyBooks}
              onClick={() => handleNavChange(MY_BOOKS_NAV_ID)}
              className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[12.5px] transition-colors cursor-pointer ${
                isMyBooks
                  ? glass
                    ? 'bg-blue-500/12 font-semibold text-blue-600 dark:bg-blue-400/16 dark:text-blue-300'
                    : 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                  : glass
                  ? 'font-medium text-[var(--text-secondary)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]'
                  : 'font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)]'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <BookMarked className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">我的词书</span>
              </span>
              <span className="shrink-0 text-[12px] tabular-nums opacity-70">
                {controller.installedBooks.length}
              </span>
            </button>

            <div className="px-2.5 pt-3 pb-1 text-[11.5px] font-medium text-[var(--text-muted)] opacity-75">
              全部词库
            </div>

            {controller.sections.map(({ category: cat, books }) => {
              const active = !isSearching && controller.activeNav === cat;
              const hasActiveBook = controller.activeCategories.has(cat);
              const selectedInCat = controller.multiSelectMode
                ? books.filter((b) => controller.selectedIds.has(b.id)).length
                : 0;

              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleNavChange(cat)}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[12.5px] transition-colors cursor-pointer ${
                    active
                      ? glass
                        ? 'bg-blue-500/12 font-semibold text-blue-600 dark:bg-blue-400/16 dark:text-blue-300'
                        : 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                      : glass
                      ? 'font-medium text-[var(--text-secondary)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]'
                      : 'font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span className="truncate">{getCategoryShortLabel(cat)}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {controller.multiSelectMode && selectedInCat > 0 ? (
                      <span
                        className={`rounded-full px-1.5 py-0.2 text-[10.5px] font-semibold tabular-nums ${
                          selectedInCat === books.length
                            ? glass
                              ? 'bg-blue-600 text-white'
                              : 'bg-[var(--accent)] text-white'
                            : glass
                            ? 'bg-blue-500/15 text-blue-600 dark:bg-blue-400/20 dark:text-blue-300'
                            : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        }`}
                      >
                        {selectedInCat}
                      </span>
                    ) : (
                      <>
                        {hasActiveBook && (
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              glass ? 'bg-blue-500 dark:bg-blue-400' : 'bg-[var(--accent)]'
                            }`}
                            title="含当前在学词书"
                          />
                        )}
                        <span className="text-[12px] tabular-nums opacity-65">
                          {books.length}
                        </span>
                      </>
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 左侧栏底部常驻：迷你「词汇阶梯」频谱微件，直连诊断报告 */}
          {onOpenPlacementTest && (
            <DesktopPlacementLadderWidget
              glass={glass}
              placementResult={placementResult}
              onOpen={onOpenPlacementTest}
            />
          )}
        </aside>

        {/* Right Book List Pane */}
        <main
          className={`flex min-w-0 flex-1 flex-col ${
            glass ? '' : 'bg-[var(--bg-canvas)]/35'
          }`}
        >
          {error && (
            <div className="mx-4 mt-3 shrink-0 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-[12.5px] text-rose-600 dark:text-rose-400">
              {error}
            </div>
          )}

          <div ref={listRef} className="scroll-stable flex-1 overflow-y-auto p-4">
            <motion.div
              key={isSearching ? `search:${controller.normalizedQuery}` : controller.activeNav}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-3"
            >
              {/* 内容区轻量顶栏 */}
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div className="flex items-baseline gap-2 min-w-0">
                  <h4 className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                    {sectionHeading}
                  </h4>
                  <span className="shrink-0 text-[12px] tabular-nums text-[var(--text-muted)]">
                    {sectionCountText}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {isSearching ? (
                    <button
                      type="button"
                      onClick={() => controller.setQuery('')}
                      className="text-[12px] font-medium text-[var(--accent)] hover:opacity-80 cursor-pointer"
                    >
                      清空搜索
                    </button>
                  ) : (
                    <>
                      {controller.multiSelectMode && controller.visibleBooks.length > 0 && (
                        <button
                          type="button"
                          onClick={() => controller.toggleBookGroup(controller.visibleBooks)}
                          className="text-[12px] font-medium text-[var(--accent)] hover:opacity-80 cursor-pointer"
                        >
                          {controller.allVisibleSelected ? '取消本组' : '全选本组'}
                        </button>
                      )}
                      {multiToggleButton}
                    </>
                  )}
                </div>
              </div>

              {/* 分组词书列表 */}
              {controller.visibleBooks.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                    {isSearching
                      ? `没有找到「${controller.query.trim()}」相关词书`
                      : '还没有已离线词书'}
                  </p>
                  <p className="mt-1 text-[12px] text-[var(--text-muted)]">
                    {isSearching
                      ? '试试搜：一年级、初二、四级、雅思、新概念、编程'
                      : '去左侧「全部词库」挑一本开始学习吧'}
                  </p>
                  {!isSearching && firstCategory && (
                    <button
                      type="button"
                      onClick={() => handleNavChange(firstCategory)}
                      className={`mt-4 inline-flex h-8 items-center rounded-full px-3.5 text-[12.5px] font-medium active:scale-95 transition cursor-pointer ${
                        glass
                          ? 'bg-blue-500/12 text-blue-600 dark:bg-blue-400/18 dark:text-blue-300'
                          : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      }`}
                    >
                      浏览全部词库
                    </button>
                  )}
                </div>
              ) : (
                <BookListGroup glass={glass}>
                  {controller.visibleBooks.map((book) => (
                    <BookListItem
                      key={book.id}
                      book={book}
                      glass={glass}
                      multiSelectMode={controller.multiSelectMode}
                      isActive={controller.activeBookSet.has(book.id)}
                      activeUnitIds={getBookSelectedUnitIds(book.id, activeBookUnits)}
                      isChecked={controller.selectedIds.has(book.id)}
                      isInstalled={installedSet.has(book.id)}
                      isLoading={loadingBookId === book.id}
                      onRowClick={() => {
                        if (controller.multiSelectMode) controller.toggleBookSelection(book.id);
                        else controller.setPreviewBook(book);
                      }}
                      onChoose={() => void controller.handleChoose(book)}
                    />
                  ))}
                </BookListGroup>
              )}
            </motion.div>
          </div>

          {/* 统一多书联学底部操作栏 */}
          {controller.multiSelectMode && (
            <div
              className={`flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t ${dividerClass} ${
                glass ? 'bg-white/40 dark:bg-white/[0.02]' : 'bg-[var(--bg-surface)]'
              } px-4 py-2.5`}
            >
              <div className="flex flex-wrap items-center gap-3 text-[12.5px]">
                <span className="text-[var(--text-secondary)]">
                  已选{' '}
                  <strong className="tabular-nums text-[var(--text-primary)]">
                    {controller.selectedIds.size}
                  </strong>{' '}
                  本
                </span>
                {installedSet.size > 0 && (
                  <button
                    type="button"
                    onClick={controller.selectAllInstalled}
                    className="font-medium text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    全选已离线 ({installedSet.size})
                  </button>
                )}
                <button
                  type="button"
                  onClick={controller.toggleAllCatalog}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {controller.allCatalogSelected ? '全部清空' : '全选全部'}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={controller.toggleMultiMode}
                  className={`inline-flex h-8 items-center rounded-full px-3 text-[12.5px] font-medium active:scale-95 transition cursor-pointer ${
                    glass
                      ? 'bg-black/[0.05] text-[var(--text-secondary)] hover:text-[var(--text-primary)] dark:bg-white/[0.08]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={controller.selectedIds.size === 0 || controller.busy}
                  onClick={() => void controller.handleConfirmMulti()}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-full px-4 text-[12.5px] font-semibold text-white active:scale-95 disabled:opacity-45 transition-[opacity,transform] cursor-pointer ${
                    glass
                      ? 'bg-blue-600 shadow-[0_4px_12px_rgba(37,99,235,0.28)]'
                      : 'bg-[var(--accent)]'
                  }`}
                >
                  {controller.busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span className={controller.busy ? 'tabular-nums' : undefined}>
                    {confirmMultiLabel}
                  </span>
                </button>
              </div>
            </div>
          )}
        </main>
      </div>
    </>
  );

  const previewOverlay = (
    <AnimatePresence>
      {controller.previewBook && (
        <BookPreviewView
          key={controller.previewBook.id}
          book={controller.previewBook}
          accent={accent}
          isActive={controller.activeBookSet.has(controller.previewBook.id)}
          activeUnitIds={getBookSelectedUnitIds(controller.previewBook.id, activeBookUnits)}
          isInstalled={installedSet.has(controller.previewBook.id)}
          isLoadingAction={loadingBookId === controller.previewBook.id}
          onBack={() => controller.setPreviewBook(null)}
          onChoose={controller.handleChoose}
          onChooseUnits={controller.handleChooseUnits}
          onRemove={onRemove}
          onClose={onClose}
        />
      )}
    </AnimatePresence>
  );

  if (!glass) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-5">
        <ModalBackdrop onClick={onClose} />
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="选择词书"
          onClick={(e) => e.stopPropagation()}
          className="relative z-10 grid h-[min(640px,86vh)] w-full max-w-[840px] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl will-change-transform"
        >
          <motion.div
            animate={{
              x: controller.previewBook ? -24 : 0,
              opacity: controller.previewBook ? 0.25 : 1,
              scale: controller.previewBook ? 0.985 : 1,
            }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            aria-hidden={Boolean(controller.previewBook)}
            className={`col-start-1 row-start-1 z-10 flex h-full w-full flex-col overflow-hidden will-change-transform ${
              controller.previewBook ? 'pointer-events-none select-none' : ''
            }`}
          >
            {catalogBody}
          </motion.div>
          {previewOverlay}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-5">
      <ModalBackdrop onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="选择词书"
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 h-[min(640px,86vh)] w-full max-w-[840px] will-change-transform"
      >
        <GlassCard tint={0.76} blur={12} className="h-full w-full rounded-[28px]">
          <div data-glass-skip="" className="grid h-full w-full overflow-hidden rounded-[28px]">
            {/* Unmount catalog while previewing so recessed GlassButtons never trigger COHESION melting with preview header buttons */}
            {!controller.previewBook && (
              <motion.div
                key="book-catalog"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="col-start-1 row-start-1 z-10 flex h-full w-full flex-col overflow-hidden"
              >
                {catalogBody}
              </motion.div>
            )}
            {previewOverlay}
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
