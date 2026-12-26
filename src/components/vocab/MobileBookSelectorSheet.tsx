import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, CheckSquare, Compass, Loader2, Search, Trash2, X } from 'lucide-react';
import type { AccentType, DictBookMeta, PlacementResult } from '../../types/vocab';
import { STARTER_BOOK_ID, parseActiveBookIds } from '../../lib/dictLoader';
import { SHEET_EXIT_TRANSITION } from '../../lib/motion';
import { useMobileResizableSheet } from '../../hooks/useMobileResizableSheet';
import { ModalBackdrop } from '../ui/ModalBackdrop';
import { BookPreviewView } from './BookPreviewView';

interface CategoryVisual {
  railLabel: string;
  dot: string;
}

const CATEGORY_VISUALS: Record<string, CategoryVisual> = {
  精选入门: { railLabel: '精选入门', dot: 'bg-amber-500' },
  小学英语: { railLabel: '小学', dot: 'bg-emerald-500' },
  初中英语: { railLabel: '初中', dot: 'bg-green-500' },
  高中英语: { railLabel: '高中', dot: 'bg-sky-500' },
  大学四六级: { railLabel: '四六级', dot: 'bg-blue-500' },
  '考研 · 专四专八': { railLabel: '考研', dot: 'bg-indigo-500' },
  出国留学: { railLabel: '出国留学', dot: 'bg-purple-500' },
  '新概念 · 剑桥': { railLabel: '新概念', dot: 'bg-rose-500' },
  '实用 · 职场编程': { railLabel: '职场编程', dot: 'bg-cyan-500' },
};

function getCategoryVisual(category: string): CategoryVisual {
  return CATEGORY_VISUALS[category] ?? { railLabel: category.slice(0, 4), dot: 'bg-blue-500' };
}

export interface MobileBookSelectorSheetProps {
  glass: boolean;
  catalog: DictBookMeta[];
  query: string;
  activeBookId: string;
  accent: AccentType;
  installedSet: Set<string>;
  loadingBookId: string | null;
  batchProgress?: { done: number; total: number } | null;
  error: string | null;
  placementResult?: PlacementResult | null;
  onOpenPlacementTest?: (mode: 'quiz' | 'result') => void;
  previewBook: DictBookMeta | null;
  listRef: RefObject<HTMLDivElement | null>;
  onQueryChange: (val: string) => void;
  onPreviewBook: (book: DictBookMeta | null) => void;
  onChoose: (book: DictBookMeta) => Promise<void>;
  onChooseBooks: (books: DictBookMeta[]) => Promise<void>;
  onRemove: (bookId: string) => Promise<void>;
  onClose: () => void;
}

/**
 * 移动端词书选择抽屉（左侧竖排分类栏 + 双向滚动自动切换 + 多选词书 + 可调高度记住偏好）：
 * - 去掉「全部」冗余标签：右侧按分类分组展示全部词书，滑动到对应区块自动高亮左侧分类，点击左侧分类平滑滚至对应区块
 * - 支持多选词书联合学习：顶部「多选」切换勾选模式，底部悬浮确认栏一键下载并联合激活所选词书
 * - 复用 useMobileResizableSheet：上下拖动自由调高（48% ~ 90%）并持久化、轻点抓手切换展开、下滑关闭
 */
export function MobileBookSelectorSheet({
  glass,
  catalog,
  query,
  activeBookId,
  accent,
  installedSet,
  loadingBookId,
  batchProgress,
  error,
  placementResult = null,
  onOpenPlacementTest,
  previewBook,
  listRef,
  onQueryChange,
  onPreviewBook,
  onChoose,
  onChooseBooks,
  onRemove,
  onClose,
}: MobileBookSelectorSheetProps) {
  const deferredQuery = useDeferredValue(query);
  const sheet = useMobileResizableSheet({
    enabled: true,
    storageKey: 'ebbinghaus-book-selector-sheet-ratio-v1',
    minRatio: 0.48,
    defaultRatio: 0.76,
    maxRatio: 0.9,
    dismissRatio: 0.32,
    onClose,
  });

  // 解析当前正在学习的词书集合（兼容单本 / 多本逗号分隔 / 'all'）
  const activeBookSet = useMemo(() => {
    const parsed = parseActiveBookIds(activeBookId);
    if (!parsed) {
      return new Set(installedSet);
    }
    return new Set(parsed);
  }, [activeBookId, installedSet]);

  const isMultiActive = useMemo(() => {
    const parsed = parseActiveBookIds(activeBookId);
    return !parsed || parsed.length > 1;
  }, [activeBookId]);

  // 多选模式状态
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(activeBookSet));
  const [submittingMulti, setSubmittingMulti] = useState(false);

  const toggleMultiMode = () => {
    setMultiSelectMode((prev) => {
      const next = !prev;
      if (next) {
        setSelectedIds(new Set(activeBookSet));
      }
      return next;
    });
  };

  const toggleBookSelection = (bookId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(bookId)) {
        next.delete(bookId);
      } else {
        next.add(bookId);
      }
      return next;
    });
  };

  const allCatalogSelected = useMemo(
    () => catalog.length > 0 && catalog.every((b) => selectedIds.has(b.id)),
    [catalog, selectedIds]
  );

  const handleToggleAllCatalog = () => {
    if (allCatalogSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(catalog.map((b) => b.id)));
    }
  };

  const handleToggleCategoryBooks = (books: DictBookMeta[]) => {
    if (books.length === 0) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allSelected = books.every((b) => next.has(b.id));
      if (allSelected) {
        for (const b of books) next.delete(b.id);
      } else {
        for (const b of books) next.add(b.id);
      }
      return next;
    });
  };

  const handleSelectAllInstalled = () => {
    setSelectedIds(new Set(installedSet));
  };

  const handleConfirmMulti = async () => {
    if (selectedIds.size === 0 || submittingMulti) return;
    const chosen = catalog.filter((b) => selectedIds.has(b.id));
    if (chosen.length === 0) return;
    setSubmittingMulti(true);
    try {
      await onChooseBooks(chosen);
    } finally {
      setSubmittingMulti(false);
    }
  };

  // 按分类分组（无「全部」标签；搜索时自动过滤并隐藏空分类）
  const sections = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const order: string[] = [];
    const map = new Map<string, DictBookMeta[]>();

    for (const book of catalog) {
      if (
        q &&
        !book.name.toLowerCase().includes(q) &&
        !book.category.toLowerCase().includes(q) &&
        !book.description.toLowerCase().includes(q)
      ) {
        continue;
      }
      if (!map.has(book.category)) {
        order.push(book.category);
        map.set(book.category, []);
      }
      map.get(book.category)!.push(book);
    }

    return order.map((cat) => ({
      category: cat,
      books: map.get(cat)!,
    }));
  }, [catalog, deferredQuery]);

  // 左侧竖栏当前高亮分类
  const [activeCategory, setActiveCategory] = useState<string>(
    () => sections[0]?.category || ''
  );

  // 搜索或分类变化时保证 activeCategory 始终落在可见分类内
  useEffect(() => {
    if (sections.length === 0) return;
    if (!sections.some((s) => s.category === activeCategory)) {
      setActiveCategory(sections[0].category);
    }
  }, [sections, activeCategory]);

  const busy = submittingMulti || Boolean(loadingBookId);
  const showPreviewRemoveFooter = Boolean(
    previewBook && installedSet.has(previewBook.id) && previewBook.id !== STARTER_BOOK_ID
  );
  const listBottomScrollPad = sheet.bottomScrollPad + (multiSelectMode ? 76 : 0);
  const previewBottomScrollPad = sheet.bottomScrollPad + (showPreviewRemoveFooter ? 68 : 0);

  // Scroll-Spy 双向联动 refs
  const railRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs = useRef<Map<string, HTMLElement>>(new Map());
  const railItemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const scrollLockUntilRef = useRef<number>(0);
  const hasMountedRef = useRef(false);

  // 左侧高亮项自动滚动进左侧竖栏可视区：
  // 严禁使用 btn.scrollIntoView()（它会连带滚动祖先容器，包括入场动画中的抽屉遮罩层导致整体上移），
  // 改为仅在 railRef 内部按相对坐标平滑滚动。
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    const railEl = railRef.current;
    const btn = railItemRefs.current.get(activeCategory);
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
  }, [activeCategory, listBottomScrollPad]);

  // 点击左侧分类 -> 右侧列表平滑滚至对应分组顶部
  const handleRailSelect = useCallback(
    (cat: string) => {
      setActiveCategory(cat);
      const listEl = listRef.current;
      const sectionEl = sectionRefs.current.get(cat);
      if (!listEl || !sectionEl) return;

      scrollLockUntilRef.current = performance.now() + 520;
      const listTop = listEl.getBoundingClientRect().top;
      const secTop = sectionEl.getBoundingClientRect().top;
      const targetTop = Math.max(0, listEl.scrollTop + (secTop - listTop));
      listEl.scrollTo({ top: targetTop, behavior: 'smooth' });
    },
    [listRef]
  );

  // 右侧列表滚动 -> 自动检测当前视口顶部对应的分类并同步左侧竖栏
  const handleListScroll = useCallback(() => {
    if (performance.now() < scrollLockUntilRef.current) return;
    const listEl = listRef.current;
    if (!listEl || sections.length === 0) return;

    // 滚动到底部时直接高亮最后一个分类（避免最后一个短分类无法触顶）
    const remaining = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight;
    if (remaining <= 16) {
      const lastCat = sections[sections.length - 1].category;
      setActiveCategory((prev) => (prev === lastCat ? prev : lastCat));
      return;
    }

    const listTop = listEl.getBoundingClientRect().top;
    let current = sections[0].category;
    for (const sec of sections) {
      const el = sectionRefs.current.get(sec.category);
      if (!el) continue;
      if (el.getBoundingClientRect().top - listTop <= 36) {
        current = sec.category;
      } else {
        break;
      }
    }
    setActiveCategory((prev) => (prev === current ? prev : current));
  }, [listRef, sections]);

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
            {/* Draggable Grab Handle + Compact Header Zone */}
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
                <div className="flex min-w-0 items-baseline gap-1.5">
                  <h3 className="text-[17px] font-bold tracking-tight text-[var(--text-primary)]">
                    选择词书
                  </h3>
                  <span className="text-[12px] tabular-nums text-[var(--text-muted)]">
                    {catalog.length} 本
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {onOpenPlacementTest && !multiSelectMode && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenPlacementTest(placementResult ? 'result' : 'quiz');
                      }}
                      className="inline-flex h-7.5 items-center gap-1 rounded-full bg-black/[0.05] px-2.5 text-[12px] font-medium text-[var(--text-primary)] active:scale-95 transition-[background-color,color,transform] dark:bg-white/[0.09] cursor-pointer"
                    >
                      <Compass className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      <span>{placementResult ? '看推荐' : '测水平'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={toggleMultiMode}
                    className={`inline-flex h-7.5 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium active:scale-95 transition-[background-color,color,transform] cursor-pointer ${
                      multiSelectMode
                        ? glass
                          ? 'bg-blue-600 text-white shadow-[0_3px_10px_rgba(37,99,235,0.28)]'
                          : 'bg-[var(--accent)] text-white'
                        : isMultiActive
                        ? 'bg-blue-500/12 text-blue-600 dark:bg-blue-400/18 dark:text-blue-300'
                        : 'bg-black/[0.05] text-[var(--text-secondary)] dark:bg-white/[0.08]'
                    }`}
                  >
                    <CheckSquare className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {multiSelectMode
                        ? '取消多选'
                        : isMultiActive
                        ? `多选 · ${activeBookSet.size}本`
                        : '多选'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="关闭"
                    className="flex h-7.5 w-7.5 items-center justify-center rounded-full bg-black/[0.05] text-[var(--text-secondary)] active:scale-90 transition-transform dark:bg-white/[0.08] cursor-pointer"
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
                  value={query}
                  onChange={(e) => onQueryChange(e.target.value)}
                  placeholder="搜索年级或考试：四级、雅思、编程..."
                  className={`h-9 w-full pl-8.5 pr-8 text-[16px] text-[var(--text-primary)] placeholder:text-[13px] placeholder:text-[var(--text-muted)] outline-none focus:ring-2 focus:ring-[var(--accent)]/30 ${
                    glass
                      ? 'rounded-full bg-black/[0.045] dark:bg-white/[0.07]'
                      : 'rounded-xl bg-[var(--bg-subtle)]/80'
                  }`}
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => onQueryChange('')}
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

            {/* Split Directory: Left Vertical Category Rail + Right Scroll-Spy Grouped List */}
            {sections.length === 0 ? (
              <div className="flex-1 py-16 text-center text-[13px] text-[var(--text-muted)]">
                没有找到匹配的词书
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 overflow-hidden border-t border-black/[0.06] dark:border-white/[0.07]">
                {/* Left Vertical Rail (No '全部' tab; auto-tracks right scroll) */}
                <div
                  ref={railRef}
                  role="tablist"
                  aria-label="词书分类"
                  style={{
                    paddingBottom: `calc(${listBottomScrollPad}px + max(0.75rem, env(safe-area-inset-bottom)))`,
                  }}
                  className="no-scrollbar relative w-[78px] shrink-0 overflow-y-auto overscroll-contain border-r border-black/[0.06] bg-black/[0.025] py-1 select-none dark:border-white/[0.07] dark:bg-white/[0.025]"
                >
                  {sections.map(({ category: cat, books }) => {
                    const active = activeCategory === cat;
                    const visual = getCategoryVisual(cat);
                    const selectedInCat = multiSelectMode
                      ? books.filter((b) => selectedIds.has(b.id)).length
                      : 0;
                    const allInCat = multiSelectMode && books.length > 0 && selectedInCat === books.length;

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
                              ? 'bg-[#fbfcfe] font-semibold text-blue-600 dark:bg-[#141923] dark:text-blue-400'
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
                        <span className="truncate max-w-full">{visual.railLabel}</span>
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

                {/* Right Grouped Book List */}
                <div
                  ref={listRef}
                  onScroll={handleListScroll}
                  style={{
                    paddingBottom: `calc(${listBottomScrollPad}px + max(1.25rem, env(safe-area-inset-bottom)))`,
                    contain: 'layout style',
                  }}
                  className="scroll-stable min-h-0 flex-1 overflow-y-auto overscroll-contain"
                >
                  {sections.map(({ category: cat, books }) => {
                    const visual = getCategoryVisual(cat);
                    const selectedInSection = multiSelectMode
                      ? books.filter((b) => selectedIds.has(b.id)).length
                      : 0;
                    const allInSectionSelected =
                      books.length > 0 && selectedInSection === books.length;

                    return (
                      <section
                        key={cat}
                        ref={(el) => {
                          if (el) sectionRefs.current.set(cat, el);
                          else sectionRefs.current.delete(cat);
                        }}
                        aria-label={cat}
                      >
                        {/* Sticky Section Header */}
                        <div
                          className={`sticky top-0 z-10 flex items-center justify-between gap-2 px-3 py-1.5 text-[11.5px] font-semibold backdrop-blur-md ${
                            glass
                              ? 'bg-[#fbfcfe]/92 text-[var(--text-secondary)] dark:bg-[#141923]/92'
                              : 'bg-[var(--bg-surface)]/95 text-[var(--text-secondary)]'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${visual.dot}`} />
                            <span className="truncate">{cat}</span>
                            {multiSelectMode && (
                              <span className="shrink-0 font-normal tabular-nums text-[var(--text-muted)]">
                                {selectedInSection}/{books.length}
                              </span>
                            )}
                          </span>
                          {multiSelectMode ? (
                            <button
                              type="button"
                              onClick={() => handleToggleCategoryBooks(books)}
                              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium active:scale-95 transition-[background-color,color,transform] cursor-pointer ${
                                allInSectionSelected
                                  ? 'bg-black/[0.06] text-[var(--text-secondary)] dark:bg-white/[0.1]'
                                  : glass
                                  ? 'bg-blue-500/12 text-blue-600 dark:bg-blue-400/18 dark:text-blue-300'
                                  : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                              }`}
                            >
                              {allInSectionSelected ? '取消全选' : '全选'}
                            </button>
                          ) : (
                            <span className="shrink-0 font-normal tabular-nums text-[var(--text-muted)]">
                              {books.length}
                            </span>
                          )}
                        </div>

                        <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                          {books.map((book) => {
                            const isActive = activeBookSet.has(book.id);
                            const isChecked = selectedIds.has(book.id);
                            const isInstalled = installedSet.has(book.id);
                            const isLoading = loadingBookId === book.id;

                            return (
                              <div
                                key={book.id}
                                onClick={() => {
                                  if (multiSelectMode) {
                                    toggleBookSelection(book.id);
                                  } else {
                                    onPreviewBook(book);
                                  }
                                }}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    if (multiSelectMode) {
                                      toggleBookSelection(book.id);
                                    } else {
                                      onPreviewBook(book);
                                    }
                                  }
                                }}
                                className={`flex items-center gap-2.5 px-3 py-2.5 transition-colors cursor-pointer ${
                                  multiSelectMode && isChecked
                                    ? 'bg-blue-500/[0.07] dark:bg-blue-400/[0.09]'
                                    : 'active:bg-black/[0.04] dark:active:bg-white/[0.05]'
                                }`}
                              >
                                {/* Circular Checkbox in Multi-Select Mode */}
                                {multiSelectMode && (
                                  <span
                                    aria-hidden="true"
                                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                                      isChecked
                                        ? glass
                                          ? 'border-blue-600 bg-blue-600 text-white'
                                          : 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                        : 'border-black/20 bg-transparent dark:border-white/25'
                                    }`}
                                  >
                                    {isChecked && <Check className="h-3 w-3" strokeWidth={2.8} />}
                                  </span>
                                )}

                                {/* Book Info */}
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <h4 className="truncate text-[13.5px] font-semibold leading-snug text-[var(--text-primary)]">
                                      {book.name}
                                    </h4>
                                  </div>
                                  <p className="mt-0.5 flex items-center gap-1 text-[11.5px] leading-snug text-[var(--text-muted)]">
                                    <span className="shrink-0 tabular-nums">
                                      {book.count.toLocaleString()}词
                                    </span>
                                    <span aria-hidden>·</span>
                                    <span className="truncate">{book.description}</span>
                                  </p>
                                </div>

                                {/* Right Action / Status */}
                                {multiSelectMode ? (
                                  <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                                    {isLoading ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" />
                                    ) : isInstalled ? (
                                      '已离线'
                                    ) : (
                                      '云端'
                                    )}
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isLoading}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void onChoose(book);
                                    }}
                                    className={`inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold leading-none active:scale-95 transition-[background-color,opacity,transform] cursor-pointer ${
                                      isActive
                                        ? glass
                                          ? 'bg-blue-600 text-white'
                                          : 'bg-[var(--accent)] text-white'
                                        : isInstalled
                                        ? 'border border-black/10 bg-white text-[var(--text-primary)] shadow-2xs dark:border-white/14 dark:bg-white/[0.1]'
                                        : glass
                                        ? 'bg-blue-500/12 text-blue-600 dark:bg-blue-400/18 dark:text-blue-300'
                                        : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                    }`}
                                  >
                                    {isLoading ? (
                                      <>
                                        <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                                        <span>导入</span>
                                      </>
                                    ) : isActive ? (
                                      <>
                                        <Check className="h-3 w-3 shrink-0" strokeWidth={2.6} />
                                        <span>在学</span>
                                      </>
                                    ) : isInstalled ? (
                                      <span>切换</span>
                                    ) : (
                                      <span>获取</span>
                                    )}
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </div>
              </div>
            )}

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
                isInstalled={installedSet.has(previewBook.id)}
                isLoadingAction={loadingBookId === previewBook.id}
                mobileBottomPad={previewBottomScrollPad}
                onBack={() => onPreviewBook(null)}
                onChoose={onChoose}
                onClose={onClose}
              />
            </div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* Viewport-Bottom Pinned Action Dock (synced with sheetY; zero gap at any sheet height) */}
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
                  onClick={handleToggleAllCatalog}
                  className="inline-flex shrink-0 items-center gap-1.5 active:opacity-75 cursor-pointer"
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                      allCatalogSelected
                        ? glass
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-[var(--accent)] bg-[var(--accent)] text-white'
                        : 'border-black/22 bg-transparent dark:border-white/28'
                    }`}
                  >
                    {allCatalogSelected && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                  </span>
                  <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                    {allCatalogSelected ? '全不选' : '全选'}
                  </span>
                </button>

                <span className="text-[12px] tabular-nums text-[var(--text-secondary)]">
                  已选 <strong className="text-[var(--text-primary)]">{selectedIds.size}</strong>
                  <span className="text-[var(--text-muted)]">/{catalog.length}</span>
                </span>

                {installedSet.size > 1 && installedSet.size < catalog.length && (
                  <button
                    type="button"
                    onClick={handleSelectAllInstalled}
                    className="shrink-0 text-[11.5px] font-medium text-[var(--accent)] active:opacity-70 cursor-pointer"
                  >
                    仅离线
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={selectedIds.size === 0 || busy}
                onClick={() => void handleConfirmMulti()}
                className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-[13px] font-semibold text-white active:scale-95 disabled:opacity-45 transition-[opacity,transform] cursor-pointer ${
                  glass
                    ? 'bg-blue-600 shadow-[0_4px_12px_rgba(37,99,235,0.28)]'
                    : 'bg-[var(--accent)]'
                }`}
              >
                {busy ? (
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
                    {selectedIds.size > 1
                      ? `联合学习 (${selectedIds.size}本)`
                      : '开始学习'}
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
