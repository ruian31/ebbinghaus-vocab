import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Layers, Loader2, Search, Trash2, X } from 'lucide-react';
import type {
  AccentType,
  ActiveBookUnitsMap,
  DictBookMeta,
  PlacementResult,
} from '../../../types/vocab';
import { STARTER_BOOK_ID } from '../../../lib/dicts/dictLoader';
import { getBookSelectedUnitIds, hasBookUnits } from '../../../lib/dicts/bookUnits';
import { SHEET_EXIT_TRANSITION } from '../../../lib/ui/motion';
import { useMobileResizableSheet } from '../../../hooks/ui/useMobileResizableSheet';
import { ModalBackdrop } from '../../ui/ModalBackdrop';
import { BookPreviewView } from '../BookPreviewView';
import { BookListGroup, BookListItem } from './BookListItem';
import { MobilePlacementPill } from './PlacementLadderWidget';
import {
  MY_BOOKS_NAV_ID,
  getCategoryShortLabel,
  type BookSelectorController,
} from './types';

interface MobileBookSelectorSheetProps {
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

/**
 * 移动端词书选择抽屉（极简顶栏 + 左侧「我的 / 分类」栏 + iOS 内嵌分组列表 + 可调高度记住偏好）
 */
export function MobileBookSelectorSheet({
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
}: MobileBookSelectorSheetProps) {
  const sheet = useMobileResizableSheet({
    enabled: true,
    storageKey: 'ebbinghaus-book-selector-sheet-ratio-v1',
    minRatio: 0.48,
    defaultRatio: 0.76,
    maxRatio: 0.9,
    dismissRatio: 0.32,
    onClose,
  });

  const {
    sections,
    previewBook,
    multiSelectMode,
    selectedIds,
    activeBookSet,
    activeNav,
    normalizedQuery,
    visibleBooks,
    installedBooks,
    activeCategories,
  } = controller;

  const isSearching = Boolean(normalizedQuery);
  const isMyBooks = !isSearching && activeNav === MY_BOOKS_NAV_ID;
  const firstCategory = controller.catalogCategories[0];

  const showPreviewRemoveFooter = Boolean(
    previewBook &&
      !hasBookUnits(previewBook) &&
      installedSet.has(previewBook.id) &&
      previewBook.id !== STARTER_BOOK_ID
  );
  const listBottomScrollPad = sheet.bottomScrollPad + (multiSelectMode ? 76 : 0);
  const previewBottomScrollPad = sheet.bottomScrollPad + (showPreviewRemoveFooter ? 68 : 0);

  const listRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);
  const railItemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const hasMountedRef = useRef(false);

  // 切换分类时，保持左侧栏选中项可见，且右侧列表回到顶部
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    const railEl = railRef.current;
    const btn = railItemRefs.current.get(activeNav);
    if (!railEl || !btn) return;

    const itemTop = btn.offsetTop;
    const itemBottom = itemTop + btn.offsetHeight;
    const viewTop = railEl.scrollTop;
    const visibleHeight = Math.max(80, railEl.clientHeight - listBottomScrollPad);
    const viewBottom = viewTop + visibleHeight;
    if (itemTop < viewTop) {
      railEl.scrollTo({ top: Math.max(0, itemTop - 6), behavior: 'smooth' });
    } else if (itemBottom > viewBottom) {
      railEl.scrollTo({ top: itemBottom - visibleHeight + 6, behavior: 'smooth' });
    }
  }, [activeNav, listBottomScrollPad]);

  const handleRailSelect = (navId: string) => {
    controller.setActiveNav(navId);
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
  };

  const selectedInMine = multiSelectMode
    ? installedBooks.filter((b) => selectedIds.has(b.id)).length
    : 0;

  return (
    <div
      data-glass-skip=""
      className="fixed inset-0 z-[60] flex items-end justify-center overflow-clip"
    >
      <ModalBackdrop onClick={onClose} dragOpacity={sheet.dragBackdropOpacity} />

      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="选择词书"
        style={{
          y: sheet.sheetY,
          height: sheet.metrics.maxHeight + sheet.sheetBottomSkirt,
          marginBottom: -sheet.sheetBottomSkirt,
        }}
        exit={{
          y: sheet.metrics.maxHeight + sheet.sheetBottomSkirt,
          transition: SHEET_EXIT_TRANSITION,
        }}
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 grid grid-rows-[minmax(0,1fr)] w-full overflow-hidden rounded-t-[28px] border-t border-x will-change-transform ${
          glass
            ? 'border-black/10 bg-[#fbfcfe] shadow-[0_-12px_40px_rgba(15,23,42,0.2)] dark:border-white/14 dark:bg-[#141923] dark:shadow-[0_-14px_46px_rgba(0,0,0,0.58)]'
            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl'
        }`}
      >
        {!previewBook && (
          <div className="col-start-1 row-start-1 z-10 flex h-full w-full flex-col overflow-hidden">
            {/* Draggable Grab Handle + Clean Header */}
            <div
              {...sheet.dragHandlers}
              className="shrink-0 touch-none cursor-grab active:cursor-grabbing select-none"
            >
              <div
                data-sheet-handle="true"
                title="上下拖动调节高度，轻点切换展开"
                className="flex justify-center pt-2.5 pb-1"
              >
                <span
                  className={`h-1 rounded-full transition-[width,background-color] duration-200 ${
                    sheet.isNearExpanded
                      ? 'w-11 bg-black/22 dark:bg-white/30'
                      : 'w-9 bg-black/15 dark:bg-white/22'
                  }`}
                />
              </div>

              <div className="flex items-center justify-between gap-2 px-4 pt-1 pb-2.5">
                <h3 className="text-[17px] font-bold tracking-tight text-[var(--text-primary)]">
                  选择词书
                </h3>

                <div className="flex shrink-0 items-center gap-1.5">
                  {onOpenPlacementTest && !multiSelectMode && (
                    <MobilePlacementPill
                      glass={glass}
                      placementResult={placementResult}
                      onOpen={onOpenPlacementTest}
                    />
                  )}

                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="关闭"
                    className="flex h-[30px] w-[30px] items-center justify-center rounded-full bg-black/[0.05] text-[var(--text-secondary)] active:scale-90 transition-transform dark:bg-white/[0.08] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Compact Search Bar */}
            <div className="shrink-0 px-4 pb-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  value={controller.query}
                  onChange={(e) => controller.setQuery(e.target.value)}
                  placeholder="搜索年级或考试：四级、雅思、编程..."
                  className={`h-9 w-full pl-8.5 pr-8 text-[16px] text-[var(--text-primary)] placeholder:text-[13px] placeholder:text-[var(--text-muted)] outline-none focus:ring-2 focus:ring-[var(--accent)]/30 ${
                    glass
                      ? 'rounded-full bg-black/[0.045] dark:bg-white/[0.07]'
                      : 'rounded-xl bg-[var(--bg-subtle)]/80'
                  }`}
                />
                {controller.query && (
                  <button
                    type="button"
                    onClick={() => controller.setQuery('')}
                    aria-label="清空搜索"
                    className="absolute right-2 top-1/2 flex h-5.5 w-5.5 -translate-y-1/2 items-center justify-center rounded-full bg-black/[0.08] text-[var(--text-secondary)] active:scale-90 transition-transform dark:bg-white/[0.12] cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            {error && (
              <div className="mx-4 mb-2 shrink-0 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-[12px] text-rose-600 dark:text-rose-400">
                {error}
              </div>
            )}

            {/* Split Directory: Left Vertical Rail + Right Inset-Grouped List */}
            <div className="flex min-h-0 flex-1 overflow-hidden border-t border-black/[0.06] dark:border-white/[0.07]">
              {/* Left Vertical Rail (hidden while searching for full-width search results) */}
              {!isSearching && (
                <div
                  ref={railRef}
                  role="tablist"
                  aria-label="词书分类"
                  style={{
                    paddingBottom: `calc(${listBottomScrollPad}px + max(0.75rem, env(safe-area-inset-bottom)))`,
                  }}
                  className="no-scrollbar relative w-[78px] shrink-0 overflow-y-auto overscroll-contain border-r border-black/[0.06] bg-black/[0.025] py-1.5 select-none dark:border-white/[0.07] dark:bg-white/[0.025]"
                >
                  {/* 我的词书 */}
                  <button
                    ref={(el) => {
                      if (el) railItemRefs.current.set(MY_BOOKS_NAV_ID, el);
                      else railItemRefs.current.delete(MY_BOOKS_NAV_ID);
                    }}
                    type="button"
                    role="tab"
                    aria-selected={isMyBooks}
                    onClick={() => handleRailSelect(MY_BOOKS_NAV_ID)}
                    className={`relative flex w-full flex-col items-center justify-center px-1.5 py-2.5 text-[12px] leading-tight transition-colors cursor-pointer ${
                      isMyBooks
                        ? glass
                          ? 'bg-blue-500/[0.08] font-semibold text-blue-600 dark:bg-blue-400/[0.12] dark:text-blue-400'
                          : 'bg-[var(--bg-surface)] font-semibold text-[var(--accent)]'
                        : 'text-[var(--text-secondary)] active:bg-black/[0.04] dark:active:bg-white/[0.05]'
                    }`}
                  >
                    {isMyBooks && (
                      <span
                        className={`absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full ${
                          glass ? 'bg-blue-600 dark:bg-blue-400' : 'bg-[var(--accent)]'
                        }`}
                      />
                    )}
                    <span>我的</span>
                    {selectedInMine > 0 && (
                      <span
                        className={`mt-0.5 rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums ${
                          glass
                            ? 'bg-blue-500/15 text-blue-600 dark:bg-blue-400/20 dark:text-blue-300'
                            : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        }`}
                      >
                        {selectedInMine}
                      </span>
                    )}
                  </button>

                  <div className="mx-3 my-1.5 border-t border-black/[0.06] dark:border-white/[0.08]" />

                  {sections.map(({ category: cat, books }) => {
                    const active = activeNav === cat;
                    const hasActiveBook = activeCategories.has(cat);
                    const selectedInCat = multiSelectMode
                      ? books.filter((b) => selectedIds.has(b.id)).length
                      : 0;
                    const allInCat =
                      multiSelectMode && books.length > 0 && selectedInCat === books.length;

                    return (
                      <button
                        key={cat}
                        ref={(el) => {
                          if (el) railItemRefs.current.set(cat, el);
                          else railItemRefs.current.delete(cat);
                        }}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => handleRailSelect(cat)}
                        className={`relative flex w-full flex-col items-center justify-center px-1.5 py-2.5 text-[12px] leading-tight transition-colors cursor-pointer ${
                          active
                            ? glass
                              ? 'bg-blue-500/[0.08] font-semibold text-blue-600 dark:bg-blue-400/[0.12] dark:text-blue-400'
                              : 'bg-[var(--bg-surface)] font-semibold text-[var(--accent)]'
                            : 'text-[var(--text-secondary)] active:bg-black/[0.04] dark:active:bg-white/[0.05]'
                        }`}
                      >
                        {active && (
                          <span
                            className={`absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full ${
                              glass ? 'bg-blue-600 dark:bg-blue-400' : 'bg-[var(--accent)]'
                            }`}
                          />
                        )}
                        <span className="inline-flex max-w-full items-center gap-1">
                          <span className="truncate">{getCategoryShortLabel(cat)}</span>
                          {!multiSelectMode && hasActiveBook && (
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                glass ? 'bg-blue-500 dark:bg-blue-400' : 'bg-[var(--accent)]'
                              }`}
                            />
                          )}
                        </span>
                        {selectedInCat > 0 && (
                          <span
                            className={`mt-0.5 rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums ${
                              allInCat
                                ? glass
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-[var(--accent)] text-white'
                                : 'bg-blue-500/15 text-blue-600 dark:bg-blue-400/20 dark:text-blue-300'
                            }`}
                          >
                            {selectedInCat}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Right Inset-Grouped Book List */}
              <div
                ref={listRef}
                style={{
                  paddingBottom: `calc(${listBottomScrollPad}px + max(1.25rem, env(safe-area-inset-bottom)))`,
                  contain: 'layout style',
                }}
                className={`scroll-stable min-h-0 flex-1 overflow-y-auto overscroll-contain ${
                  glass
                    ? 'bg-black/[0.015] dark:bg-white/[0.01]'
                    : 'bg-[var(--bg-canvas)]/45'
                }`}
              >
                <div className="p-2.5 space-y-2">
                  {/* 上下文小标题栏（含多书联学入口） */}
                  <div className="flex items-center justify-between gap-2 px-1.5 pt-0.5 text-[12px]">
                    <span className="truncate text-[var(--text-muted)]">
                      {isSearching ? (
                        <>搜索结果 · {visibleBooks.length} 本</>
                      ) : isMyBooks ? (
                        <>已离线 · {installedBooks.length} 本</>
                      ) : (
                        <>
                          <strong className="font-medium text-[var(--text-primary)]">
                            {activeNav}
                          </strong>{' '}
                          · {visibleBooks.length}
                        </>
                      )}
                    </span>

                    <div className="flex shrink-0 items-center gap-2.5">
                      {!isSearching && multiSelectMode && visibleBooks.length > 0 && (
                        <button
                          type="button"
                          onClick={() => controller.toggleBookGroup(visibleBooks)}
                          className="font-medium text-[var(--accent)] active:opacity-70 cursor-pointer"
                        >
                          {controller.allVisibleSelected ? '取消本组' : '全选本组'}
                        </button>
                      )}
                      {!isSearching && (
                        <button
                          type="button"
                          onClick={controller.toggleMultiMode}
                          className={`inline-flex items-center gap-1 font-medium active:opacity-70 cursor-pointer ${
                            multiSelectMode || controller.isMultiActive
                              ? 'text-[var(--accent)]'
                              : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          <Layers className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {multiSelectMode
                              ? '退出'
                              : controller.isMultiActive
                              ? `联学·${activeBookSet.size}`
                              : isMyBooks
                              ? '多书联学'
                              : '联学'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {visibleBooks.length === 0 ? (
                    <div className="py-12 px-4 text-center">
                      <p className="text-[13px] font-medium text-[var(--text-primary)]">
                        {isSearching ? '没有找到匹配的词书' : '还没有已离线词书'}
                      </p>
                      {!isSearching && firstCategory && (
                        <button
                          type="button"
                          onClick={() => handleRailSelect(firstCategory)}
                          className="mt-3 inline-flex h-7.5 items-center rounded-full bg-blue-500/12 px-3 text-[12px] font-medium text-blue-600 dark:bg-blue-400/18 dark:text-blue-300 cursor-pointer"
                        >
                          去词库挑一本
                        </button>
                      )}
                    </div>
                  ) : (
                    <BookListGroup glass={glass}>
                      {visibleBooks.map((book) => (
                        <BookListItem
                          key={book.id}
                          book={book}
                          glass={glass}
                          compact
                          multiSelectMode={multiSelectMode}
                          isActive={activeBookSet.has(book.id)}
                          activeUnitIds={getBookSelectedUnitIds(book.id, activeBookUnits)}
                          isChecked={selectedIds.has(book.id)}
                          isInstalled={installedSet.has(book.id)}
                          isLoading={loadingBookId === book.id}
                          onRowClick={() => {
                            if (multiSelectMode) controller.toggleBookSelection(book.id);
                            else controller.setPreviewBook(book);
                          }}
                          onChoose={() => void controller.handleChoose(book)}
                        />
                      ))}
                    </BookListGroup>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        <AnimatePresence>
          {previewBook && (
            <div
              key={previewBook.id}
              className="col-start-1 row-start-1 z-20 flex h-full w-full overflow-hidden"
            >
              <BookPreviewView
                book={previewBook}
                accent={accent}
                isActive={activeBookSet.has(previewBook.id)}
                activeUnitIds={getBookSelectedUnitIds(previewBook.id, activeBookUnits)}
                isInstalled={installedSet.has(previewBook.id)}
                isLoadingAction={loadingBookId === previewBook.id}
                mobileBottomPad={previewBottomScrollPad}
                onBack={() => controller.setPreviewBook(null)}
                onChoose={controller.handleChoose}
                onChooseUnits={controller.handleChooseUnits}
                onRemove={onRemove}
                onClose={onClose}
              />
            </div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* Viewport-Bottom Pinned Action Dock */}
      <motion.div
        style={{ y: sheet.footerY }}
        exit={{ y: '100%', transition: SHEET_EXIT_TRANSITION }}
        onClick={(e) => e.stopPropagation()}
        className="pointer-events-none absolute inset-x-0 bottom-0 z-20 will-change-transform"
      >
        <AnimatePresence>
          {multiSelectMode && !previewBook && (
            <motion.div
              key="multi-select-dock"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%', transition: SHEET_EXIT_TRANSITION }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className={`pointer-events-auto flex items-center justify-between gap-2 border-t px-3.5 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${
                glass
                  ? 'border-black/8 bg-[#fbfcfe] dark:border-white/10 dark:bg-[#141923]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={controller.toggleAllCatalog}
                  className="inline-flex shrink-0 items-center gap-1.5 active:opacity-75 cursor-pointer"
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                      controller.allCatalogSelected
                        ? glass
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-[var(--accent)] bg-[var(--accent)] text-white'
                        : 'border-black/22 bg-transparent dark:border-white/28'
                    }`}
                  >
                    {controller.allCatalogSelected && (
                      <Check className="h-2.5 w-2.5" strokeWidth={3} />
                    )}
                  </span>
                  <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                    {controller.allCatalogSelected ? '全不选' : '全选'}
                  </span>
                </button>

                <span className="text-[12px] tabular-nums text-[var(--text-secondary)]">
                  已选 <strong className="text-[var(--text-primary)]">{selectedIds.size}</strong>
                  <span className="text-[var(--text-muted)]">/{catalog.length}</span>
                </span>

                {installedSet.size > 1 && installedSet.size < catalog.length && (
                  <button
                    type="button"
                    onClick={controller.selectAllInstalled}
                    className="shrink-0 text-[11.5px] font-medium text-[var(--accent)] active:opacity-70 cursor-pointer"
                  >
                    仅离线
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={selectedIds.size === 0 || controller.busy}
                onClick={() => void controller.handleConfirmMulti()}
                className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-[13px] font-semibold text-white active:scale-95 disabled:opacity-45 transition-[opacity,transform] cursor-pointer ${
                  glass
                    ? 'bg-blue-600 shadow-[0_4px_12px_rgba(37,99,235,0.28)]'
                    : 'bg-[var(--accent)]'
                }`}
              >
                {controller.busy ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    <span className="tabular-nums">
                      {batchProgress && batchProgress.total > 1
                        ? `加载 ${batchProgress.done}/${batchProgress.total}`
                        : '加载词书中...'}
                    </span>
                  </>
                ) : (
                  <span className="tabular-nums">
                    {selectedIds.size > 1 ? `联合学习 (${selectedIds.size}本)` : '开始学习'}
                  </span>
                )}
              </button>
            </motion.div>
          )}

          {showPreviewRemoveFooter && previewBook && (
            <motion.div
              key="preview-remove-dock"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%', transition: SHEET_EXIT_TRANSITION }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className={`pointer-events-auto flex items-center justify-between gap-2 border-t px-4 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${
                glass
                  ? 'border-black/8 bg-[#fbfcfe] dark:border-white/10 dark:bg-[#151a24]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
              }`}
            >
              <span className="text-[12px] text-[var(--text-muted)]">已离线缓存至本地</span>
              <button
                type="button"
                disabled={loadingBookId === previewBook.id}
                onClick={() => void onRemove(previewBook.id)}
                className="inline-flex h-8 items-center gap-1 rounded-full bg-rose-500/10 px-3 text-[12px] font-medium text-rose-600 active:scale-95 transition-transform dark:bg-rose-500/15 dark:text-rose-400 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>移除未学词</span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
