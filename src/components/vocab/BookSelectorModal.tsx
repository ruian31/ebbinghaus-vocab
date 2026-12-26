import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookMarked,
  Check,
  CheckSquare,
  ChevronRight,
  Compass,
  Download,
  Layers,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import type { AccentType, DictBookMeta, PlacementResult } from '../../types/vocab';
import { STARTER_BOOK_ID, parseActiveBookIds } from '../../lib/dictLoader';
import { SPRING_SNAPPY, refreshNestedGlass } from '../../lib/motion';
import { useAnchoredModal } from '../../hooks/useAnchoredModal';
import { useGlassReady } from '../../hooks/useGlassReady';
import { useIsMobile } from '../../hooks/useIsMobile';
import { useBackInterceptor } from '../../hooks/useBackInterceptor';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import { ModalBackdrop } from '../ui/ModalBackdrop';
import { BookPreviewView } from './BookPreviewView';
import { MobileBookSelectorSheet } from './MobileBookSelectorSheet';

interface BookSelectorModalProps {
  catalog: DictBookMeta[];
  activeBookId: string;
  accent: AccentType;
  installedSet: Set<string>;
  loadingBookId: string | null;
  batchProgress?: { done: number; total: number } | null;
  error: string | null;
  placementResult?: PlacementResult | null;
  onOpenPlacementTest?: (mode: 'quiz' | 'result') => void;
  onSelect: (book: DictBookMeta) => Promise<void>;
  onSelectBooks?: (books: DictBookMeta[]) => Promise<void>;
  onRemove: (bookId: string) => Promise<void>;
  onClose: () => void;
}

const ALL_BOOKS_OPTION: DictBookMeta = {
  id: 'all',
  name: '全部已选词书',
  category: '混合学习',
  description: '',
  count: 0,
  file: '',
};

export function BookSelectorModal({
  catalog,
  activeBookId,
  accent,
  installedSet,
  loadingBookId,
  batchProgress,
  error,
  placementResult = null,
  onOpenPlacementTest,
  onSelect,
  onSelectBooks,
  onRemove,
  onClose,
}: BookSelectorModalProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const useWebGLModal = glass && !isMobile;
  const [category, setCategory] = useState<string>('全部');
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [previewBook, setPreviewBook] = useState<DictBookMeta | null>(null);
  const activeBookSet = useMemo(() => {
    const parsed = parseActiveBookIds(activeBookId);
    if (!parsed) return new Set(installedSet);
    return new Set(parsed);
  }, [activeBookId, installedSet]);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(activeBookSet));
  const [submittingMulti, setSubmittingMulti] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const glassReady = useGlassReady(dialogRef, 180, undefined, useWebGLModal);
  useAnchoredModal({
    dialogRef,
    ready: useWebGLModal ? glassReady : true,
    fallbackY: useWebGLModal ? 0 : 16,
    disabled: isMobile,
    onEntered: () => {
      if (useWebGLModal) refreshNestedGlass(dialogRef.current);
    },
  });

  useBackInterceptor(true, onClose);
  useBackInterceptor(Boolean(previewBook), () => setPreviewBook(null));

  const categories = useMemo(() => {
    const uniq = Array.from(new Set(catalog.map((b) => b.category)));
    return ['全部', ...uniq];
  }, [catalog]);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return catalog.filter((book) => {
      if (category !== '全部' && book.category !== category) return false;
      if (!q) return true;
      return (
        book.name.toLowerCase().includes(q) ||
        book.category.toLowerCase().includes(q) ||
        book.description.toLowerCase().includes(q)
      );
    });
  }, [catalog, category, deferredQuery]);

  const handleCategoryChange = (cat: string) => {
    setCategory(cat);
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
  };

  const handleChoose = async (book: DictBookMeta) => {
    await onSelect(book);
    onClose();
  };

  const handleChooseBooks = async (books: DictBookMeta[]) => {
    if (books.length === 0) return;
    if (onSelectBooks) {
      await onSelectBooks(books);
    } else if (books.length === 1) {
      await onSelect(books[0]);
    }
    onClose();
  };

  const toggleDesktopMulti = () => {
    setMultiSelectMode((prev) => {
      const next = !prev;
      if (next) setSelectedIds(new Set(activeBookSet));
      return next;
    });
  };

  const toggleDesktopBook = (bookId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(bookId)) next.delete(bookId);
      else next.add(bookId);
      return next;
    });
  };

  const allCatalogSelected = useMemo(
    () => catalog.length > 0 && catalog.every((b) => selectedIds.has(b.id)),
    [catalog, selectedIds]
  );

  const allFilteredSelected = useMemo(
    () => filtered.length > 0 && filtered.every((b) => selectedIds.has(b.id)),
    [filtered, selectedIds]
  );

  const handleToggleAllCatalogDesktop = () => {
    if (allCatalogSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(catalog.map((b) => b.id)));
    }
  };

  const handleToggleFilteredDesktop = () => {
    if (filtered.length === 0) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const b of filtered) next.delete(b.id);
      } else {
        for (const b of filtered) next.add(b.id);
      }
      return next;
    });
  };

  const handleConfirmDesktopMulti = async () => {
    if (selectedIds.size === 0 || submittingMulti) return;
    const chosen = catalog.filter((b) => selectedIds.has(b.id));
    if (chosen.length === 0) return;
    setSubmittingMulti(true);
    try {
      await handleChooseBooks(chosen);
    } finally {
      setSubmittingMulti(false);
    }
  };

  // 移动端：左侧竖排分类栏 + 滚动自动联动 + 多选词书 + 可调高底部抽屉
  if (isMobile) {
    return (
      <MobileBookSelectorSheet
        glass={glass}
        catalog={catalog}
        query={query}
        activeBookId={activeBookId}
        accent={accent}
        installedSet={installedSet}
        loadingBookId={loadingBookId}
        batchProgress={batchProgress}
        error={error}
        placementResult={placementResult}
        onOpenPlacementTest={onOpenPlacementTest}
        previewBook={previewBook}
        listRef={listRef}
        onQueryChange={setQuery}
        onPreviewBook={setPreviewBook}
        onChoose={handleChoose}
        onChooseBooks={handleChooseBooks}
        onRemove={onRemove}
        onClose={onClose}
      />
    );
  }

  if (!glass) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-5">
        <ModalBackdrop onClick={onClose} />
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
          className="relative z-10 grid h-[min(680px,86vh)] w-full max-w-3xl overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl will-change-transform"
        >
          <motion.div
            animate={{
              x: previewBook ? -24 : 0,
              opacity: previewBook ? 0.25 : 1,
              scale: previewBook ? 0.985 : 1,
            }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            aria-hidden={Boolean(previewBook)}
            className={`col-start-1 row-start-1 z-10 flex h-full w-full flex-col overflow-hidden will-change-transform ${
              previewBook ? 'pointer-events-none select-none' : ''
            }`}
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
              <h3 className="flex items-center gap-2 text-[16.5px] font-semibold">
                <BookMarked className="h-4.5 w-4.5 text-[var(--accent)]" />
                选择词书（共 {catalog.length} 本）
              </h3>
              <div className="flex items-center gap-2">
                {onOpenPlacementTest && (
                  <button
                    type="button"
                    onClick={() => onOpenPlacementTest(placementResult ? 'result' : 'quiz')}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-[12.5px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/55 hover:text-[var(--accent)] active:scale-95 transition-[background-color,border-color,color,transform] cursor-pointer"
                  >
                    <Compass className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    <span className="tabular-nums">
                      {placementResult
                        ? `约 ${placementResult.estimatedVocab.toLocaleString()} 词 · 看推荐`
                        : '测词汇量选书'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="关闭"
                  className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] active:scale-90 transition-[background-color,color,transform] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="shrink-0 space-y-3 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 px-5 py-3.5">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜索年级或考试：一年级、初二、高一、四级、雅思、编程..."
                    className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] py-2 pl-9 pr-3 text-[13.5px] outline-none focus:border-[var(--accent)] transition-colors"
                  />
                </div>
                <button
                  type="button"
                  onClick={toggleDesktopMulti}
                  className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-[13px] font-medium active:scale-[0.97] transition-[background-color,color,border-color,transform] cursor-pointer ${
                    multiSelectMode
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                      : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <CheckSquare className="h-3.5 w-3.5" />
                  {multiSelectMode ? '取消多选' : '多选词书'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleChoose(ALL_BOOKS_OPTION)}
                  className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-[13px] font-medium active:scale-[0.97] transition-[background-color,color,border-color,transform] cursor-pointer ${
                    activeBookId === 'all'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  混合学习全部已选词书
                </button>
              </div>

              <div className="no-scrollbar flex gap-1.5 overflow-x-auto sm:flex-wrap pb-0.5 select-none">
                {categories.map((cat) => {
                  const active = category === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => handleCategoryChange(cat)}
                      className={`relative shrink-0 rounded-lg px-3 py-1 text-[12.5px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'text-white'
                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="book-category-pill"
                          transition={SPRING_SNAPPY}
                          className="absolute inset-0 rounded-lg bg-[var(--accent)]"
                        />
                      )}
                      <span className="relative z-10">{cat}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {error && (
              <div className="mx-5 mt-3 shrink-0 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-[12.5px] text-rose-600 dark:text-rose-400">
                {error}
              </div>
            )}

            <div ref={listRef} className="scroll-stable flex-1 overflow-y-auto p-5">
              <motion.div
                key={category}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                className="grid content-start grid-cols-1 sm:grid-cols-2 gap-3"
              >
                {filtered.length === 0 ? (
                  <div className="col-span-full py-16 text-center text-[13.5px] text-[var(--text-muted)]">
                    没有找到匹配的词书
                  </div>
                ) : (
                  filtered.map((book) => {
                    const isActive = activeBookSet.has(book.id);
                    const isChecked = selectedIds.has(book.id);
                    const isInstalled = installedSet.has(book.id);
                    const isLoading = loadingBookId === book.id;

                    return (
                      <div
                        key={book.id}
                        onClick={() => {
                          if (multiSelectMode) toggleDesktopBook(book.id);
                          else setPreviewBook(book);
                        }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            if (multiSelectMode) toggleDesktopBook(book.id);
                            else setPreviewBook(book);
                          }
                        }}
                        className={`group flex flex-col justify-between rounded-xl border p-3.5 active:scale-[0.985] transition-[background-color,border-color,transform] cursor-pointer ${
                          (multiSelectMode ? isChecked : isActive)
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]/60'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/45 hover:border-[var(--border-strong)] hover:bg-[var(--bg-canvas)]/80'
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
                                      ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                      : 'border-[var(--border-strong)] bg-[var(--bg-surface)]'
                                  }`}
                                >
                                  {isChecked && <Check className="h-3 w-3" strokeWidth={2.8} />}
                                </span>
                              )}
                              <div>
                                <span className="inline-block rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                                  {book.category}
                                </span>
                                <h4 className="mt-1 flex items-center gap-1 text-[14.5px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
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

                        <div className="mt-3 flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]/70">
                          {isInstalled && book.id !== STARTER_BOOK_ID ? (
                            <button
                              type="button"
                              disabled={isLoading}
                              onClick={(e) => {
                                e.stopPropagation();
                                void onRemove(book.id);
                              }}
                              className="inline-flex items-center gap-1 text-[12px] text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              移除未学词
                            </button>
                          ) : (
                            <span className="text-[11.5px] text-[var(--text-muted)] group-hover:text-[var(--text-secondary)] transition-colors">
                              {isInstalled ? '已离线 · 点击预览词表' : '点击预览词表'}
                            </span>
                          )}

                          <button
                            type="button"
                            disabled={isLoading}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleChoose(book);
                            }}
                            className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-[12.5px] font-medium leading-none active:scale-95 transition-[background-color,border-color,opacity,transform] cursor-pointer ${
                              isActive
                                ? 'bg-[var(--accent)] text-white'
                                : isInstalled
                                ? 'bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[var(--accent)]'
                                : 'bg-[var(--accent)] text-white hover:opacity-92'
                            }`}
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
                  })
                )}
              </motion.div>
            </div>

            {multiSelectMode && (
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3">
                <div className="flex items-center gap-3">
                  <span className="text-[13px] text-[var(--text-secondary)]">
                    已勾选 <strong className="tabular-nums text-[var(--text-primary)]">{selectedIds.size}</strong> / {catalog.length} 本
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {category !== '全部' && filtered.length > 0 && (
                    <button
                      type="button"
                      onClick={handleToggleFilteredDesktop}
                      className="rounded-xl border border-[var(--border-strong)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {allFilteredSelected ? '取消本类' : '全选本类'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleToggleAllCatalogDesktop}
                    className="rounded-xl border border-[var(--border-strong)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {allCatalogSelected ? '取消全选' : '全选全部'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set(installedSet))}
                    className="rounded-xl border border-[var(--border-strong)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    全选已离线
                  </button>
                  <button
                    type="button"
                    disabled={selectedIds.size === 0 || submittingMulti || Boolean(loadingBookId)}
                    onClick={() => void handleConfirmDesktopMulti()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-1.5 text-[13px] font-medium text-white hover:opacity-92 disabled:opacity-45 cursor-pointer"
                  >
                    {submittingMulti || loadingBookId ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span className="tabular-nums">
                          {batchProgress && batchProgress.total > 1
                            ? `加载中 ${batchProgress.done}/${batchProgress.total}`
                            : '加载中...'}
                        </span>
                      </>
                    ) : (
                      <span>
                        {selectedIds.size > 1
                          ? `联合学习 (${selectedIds.size} 本)`
                          : '开始学习'}
                      </span>
                    )}
                  </button>
                </div>
              </div>
            )}
          </motion.div>

          <AnimatePresence>
            {previewBook && (
              <BookPreviewView
                key={previewBook.id}
                book={previewBook}
                accent={accent}
                isActive={activeBookSet.has(previewBook.id)}
                isInstalled={installedSet.has(previewBook.id)}
                isLoadingAction={loadingBookId === previewBook.id}
                onBack={() => setPreviewBook(null)}
                onChoose={handleChoose}
                onClose={onClose}
              />
            )}
          </AnimatePresence>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-5">
      {/* Independent sibling blurred backdrop (skipped by WebGL snapshot so GlassCard refracts real page) */}
      <ModalBackdrop onClick={onClose} />

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 h-[min(680px,86vh)] w-full max-w-3xl will-change-transform"
      >
        <GlassCard
          tint={0.76}
          blur={12}
          className="h-full w-full rounded-[28px]"
        >
          <div data-glass-skip="" className="grid h-full w-full overflow-hidden rounded-[28px]">
            {/* Unmount catalog while previewing so recessed GlassButtons never trigger COHESION melting with preview header buttons */}
            {!previewBook && (
              <motion.div
                key="book-catalog"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="col-start-1 row-start-1 z-10 flex h-full w-full flex-col overflow-hidden"
              >
                {/* Header */}
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-black/8 dark:border-white/10 px-5 py-3.5">
                  <h3 className="flex items-center gap-2 text-[16.5px] font-semibold">
                    <BookMarked className="h-4.5 w-4.5 text-[var(--accent)]" />
                    选择词书（共 {catalog.length} 本）
                  </h3>
                  <div className="flex items-center gap-2">
                    {onOpenPlacementTest && (
                      <GlassButton
                        size="sm"
                        material="clear"
                        icon={<Compass className="text-[var(--accent)]" />}
                        iconPosition="start"
                        onClick={() => onOpenPlacementTest(placementResult ? 'result' : 'quiz')}
                      >
                        <span className="tabular-nums">
                          {placementResult
                            ? `约 ${placementResult.estimatedVocab.toLocaleString()} 词 · 看推荐`
                            : '测词汇量选书'}
                        </span>
                      </GlassButton>
                    )}
                    <GlassButton
                      size="sm"
                      material="clear"
                      icon={<X />}
                      onClick={onClose}
                      aria-label="关闭"
                      className="w-8 !px-0"
                    />
                  </div>
                </div>

                {/* Search & Category Tabs */}
                <div className="shrink-0 space-y-3 border-b border-black/8 dark:border-white/10 px-5 py-3.5">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <GlassInput
                      size="md"
                      value={query}
                      onValueChange={setQuery}
                      start={<Search />}
                      clearLabel="清空搜索"
                      placeholder="搜索年级或考试：一年级、初二、高一、四级、雅思、编程..."
                      className="w-full flex-1"
                    />
                    <GlassButton
                      size="md"
                      material={multiSelectMode ? 'tinted' : 'clear'}
                      icon={<CheckSquare />}
                      iconPosition="start"
                      onClick={toggleDesktopMulti}
                      className={multiSelectMode ? 'bg-blue-600 text-white' : ''}
                    >
                      {multiSelectMode ? '取消多选' : '多选词书'}
                    </GlassButton>
                    <GlassButton
                      size="md"
                      material={activeBookId === 'all' ? 'tinted' : 'clear'}
                      icon={<Layers />}
                      iconPosition="start"
                      onClick={() => void handleChoose(ALL_BOOKS_OPTION)}
                      className={activeBookId === 'all' ? 'bg-blue-600 text-white' : ''}
                    >
                      混合学习全部已选词书
                    </GlassButton>
                  </div>

                  {/* Category Pills (Wrapped Liquid Glass Buttons — all categories visible without clipping) */}
                  <div
                    role="tablist"
                    aria-label="词书分类"
                    className="flex flex-wrap items-center gap-2 select-none"
                  >
                    {categories.map((cat) => {
                      const active = category === cat;
                      return (
                        <GlassButton
                          key={cat}
                          role="tab"
                          aria-selected={active}
                          size="sm"
                          material={active ? 'tinted' : 'clear'}
                          onClick={() => handleCategoryChange(cat)}
                          className={active ? 'bg-blue-600 text-white' : ''}
                        >
                          {cat}
                        </GlassButton>
                      );
                    })}
                  </div>
                </div>

                {error && (
                  <div className="mx-5 mt-3 shrink-0 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-[12.5px] text-rose-600 dark:text-rose-400">
                    {error}
                  </div>
                )}

                {/* Books Grid */}
                <div ref={listRef} className="scroll-stable flex-1 overflow-y-auto p-5">
                  <motion.div
                    key={category}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                    className="grid content-start grid-cols-1 sm:grid-cols-2 gap-3"
                  >
                    {filtered.length === 0 ? (
                      <div className="col-span-full py-16 text-center text-[13.5px] text-[var(--text-muted)]">
                        没有找到匹配的词书
                      </div>
                    ) : (
                      filtered.map((book) => {
                        const isActive = activeBookSet.has(book.id);
                        const isChecked = selectedIds.has(book.id);
                        const isInstalled = installedSet.has(book.id);
                        const isLoading = loadingBookId === book.id;

                        return (
                          <div
                            key={book.id}
                            onClick={() => {
                              if (multiSelectMode) toggleDesktopBook(book.id);
                              else setPreviewBook(book);
                            }}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                if (multiSelectMode) toggleDesktopBook(book.id);
                                else setPreviewBook(book);
                              }
                            }}
                            className={`group flex flex-col justify-between rounded-2xl border p-4 active:scale-[0.985] transition-[background-color,border-color,transform] cursor-pointer ${
                              (multiSelectMode ? isChecked : isActive)
                                ? 'border-blue-500/60 bg-blue-500/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
                                : 'border-black/8 dark:border-white/12 bg-white/55 dark:bg-white/[0.05] hover:border-black/15 dark:hover:border-white/22 hover:bg-white/75 dark:hover:bg-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'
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
                                          ? 'border-blue-600 bg-blue-600 text-white'
                                          : 'border-black/20 dark:border-white/25'
                                      }`}
                                    >
                                      {isChecked && <Check className="h-3 w-3" strokeWidth={2.8} />}
                                    </span>
                                  )}
                                  <div>
                                    <span className="inline-block rounded-full bg-black/[0.06] dark:bg-white/[0.08] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                                      {book.category}
                                    </span>
                                    <h4 className="mt-1.5 flex items-center gap-1 text-[14.5px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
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

                            <div className="mt-3 flex items-center justify-between gap-2 pt-2.5 border-t border-black/6 dark:border-white/10">
                              {isInstalled && book.id !== STARTER_BOOK_ID ? (
                                <button
                                  type="button"
                                  disabled={isLoading}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void onRemove(book.id);
                                  }}
                                  className="inline-flex items-center gap-1 text-[12px] text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  移除未学词
                                </button>
                              ) : (
                                <span className="text-[11.5px] text-[var(--text-muted)] group-hover:text-[var(--text-secondary)] transition-colors">
                                  {isInstalled ? '已离线 · 点击预览词表' : '点击预览词表'}
                                </span>
                              )}

                              <button
                                type="button"
                                disabled={isLoading}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleChoose(book);
                                }}
                                className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold leading-none active:scale-95 transition-[background-color,opacity,transform] cursor-pointer ${
                                  isActive
                                    ? 'bg-blue-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_4px_12px_rgba(37,99,235,0.3)]'
                                    : isInstalled
                                    ? 'border border-black/10 dark:border-white/18 bg-white/70 dark:bg-white/10 text-[var(--text-primary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] hover:bg-white dark:hover:bg-white/16'
                                    : 'bg-blue-600/90 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_4px_12px_rgba(37,99,235,0.24)] hover:bg-blue-600'
                                }`}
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
                      })
                    )}
                  </motion.div>
                </div>

                {multiSelectMode && (
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-black/8 dark:border-white/10 px-5 py-3">
                    <span className="text-[13px] text-[var(--text-secondary)]">
                      已勾选 <strong className="tabular-nums text-[var(--text-primary)]">{selectedIds.size}</strong> / {catalog.length} 本
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {category !== '全部' && filtered.length > 0 && (
                        <GlassButton
                          size="sm"
                          material="clear"
                          onClick={handleToggleFilteredDesktop}
                        >
                          {allFilteredSelected ? '取消本类' : '全选本类'}
                        </GlassButton>
                      )}
                      <GlassButton
                        size="sm"
                        material="clear"
                        onClick={handleToggleAllCatalogDesktop}
                      >
                        {allCatalogSelected ? '取消全选' : '全选全部'}
                      </GlassButton>
                      <GlassButton
                        size="sm"
                        material="clear"
                        onClick={() => setSelectedIds(new Set(installedSet))}
                      >
                        全选已离线
                      </GlassButton>
                      <GlassButton
                        size="md"
                        material="tinted"
                        disabled={selectedIds.size === 0 || submittingMulti || Boolean(loadingBookId)}
                        onClick={() => void handleConfirmDesktopMulti()}
                        className="bg-blue-600 text-white"
                      >
                        {submittingMulti || loadingBookId
                          ? batchProgress && batchProgress.total > 1
                            ? `加载中 ${batchProgress.done}/${batchProgress.total}`
                            : '加载中...'
                          : selectedIds.size > 1
                          ? `联合学习 (${selectedIds.size} 本)`
                          : '开始学习'}
                      </GlassButton>
                    </div>
                  </div>
                )}
              </motion.div>
            )}

            {/* Preview Overlay View */}
            <AnimatePresence>
              {previewBook && (
                <BookPreviewView
                  key={previewBook.id}
                  book={previewBook}
                  accent={accent}
                  isActive={activeBookSet.has(previewBook.id)}
                  isInstalled={installedSet.has(previewBook.id)}
                  isLoadingAction={loadingBookId === previewBook.id}
                  onBack={() => setPreviewBook(null)}
                  onChoose={handleChoose}
                  onClose={onClose}
                />
              )}
            </AnimatePresence>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
