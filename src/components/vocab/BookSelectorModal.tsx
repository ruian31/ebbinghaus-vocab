import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookMarked,
  Check,
  ChevronRight,
  Download,
  Layers,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import type { AccentType, DictBookMeta } from '../../types/vocab';
import { STARTER_BOOK_ID } from '../../lib/dictLoader';
import { SPRING_MODAL, SPRING_SNAPPY } from '../../lib/motion';
import { useGlassReady } from '../../hooks/useGlassReady';
import { useIsMobile } from '../../hooks/useIsMobile';
import { useBackInterceptor } from '../../hooks/useBackInterceptor';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import { BookPreviewView } from './BookPreviewView';

interface BookSelectorModalProps {
  catalog: DictBookMeta[];
  activeBookId: string;
  accent: AccentType;
  installedSet: Set<string>;
  loadingBookId: string | null;
  error: string | null;
  onSelect: (book: DictBookMeta) => Promise<void>;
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
  error,
  onSelect,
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
  const listRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const glassReady = useGlassReady(dialogRef, 180, undefined, useWebGLModal);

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

  // 移动端：纯 GPU 合成弹窗，禁绝 WebGL2 GlassCard / 十余个 GlassButton 的 DOM 快照与 backdrop-blur 重绘
  if (isMobile) {
    return (
      <motion.div
        data-glass-skip=""
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.14 }}
        onClick={onClose}
        className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 p-3"
      >
        <motion.div
          role="dialog"
          aria-modal="true"
          initial={{ opacity: 0, y: 16, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.985 }}
          transition={{ duration: 0.17, ease: [0.22, 1, 0.36, 1] }}
          onClick={(e) => e.stopPropagation()}
          className={`grid h-[min(680px,86dvh)] w-full max-w-3xl overflow-hidden will-change-transform ${
            glass
              ? 'rounded-[24px] border border-black/10 bg-[#fbfcfe] shadow-[0_18px_48px_rgba(15,23,42,0.22)] dark:border-white/14 dark:bg-[#151a24] dark:shadow-[0_18px_52px_rgba(0,0,0,0.58)]'
              : 'rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl'
          }`}
        >
          {!previewBook && (
            <div className="col-start-1 row-start-1 z-10 flex h-full w-full flex-col overflow-hidden">
              <div
                className={`flex shrink-0 items-center justify-between border-b px-4 py-3.5 ${
                  glass
                    ? 'border-black/8 dark:border-white/10'
                    : 'border-[var(--border-subtle)]'
                }`}
              >
                <h3 className="flex items-center gap-2 text-[16px] font-semibold">
                  <BookMarked className="h-4.5 w-4.5 text-[var(--accent)]" />
                  选择词书（共 {catalog.length} 本）
                </h3>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="关闭"
                  className={
                    glass
                      ? 'flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.05] text-[var(--text-secondary)] active:scale-90 transition-transform dark:bg-white/[0.08] cursor-pointer'
                      : 'rounded-lg p-1.5 text-[var(--text-muted)] active:scale-90 transition-transform cursor-pointer'
                  }
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div
                className={`shrink-0 space-y-2.5 border-b px-4 py-3 ${
                  glass
                    ? 'border-black/8 dark:border-white/10'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50'
                }`}
              >
                <div className="flex flex-col gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="搜索年级或考试：四级、雅思、编程..."
                      className={
                        glass
                          ? 'h-10 w-full rounded-full border border-black/10 bg-black/[0.035] pl-10 pr-9 text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)] dark:border-white/12 dark:bg-white/[0.06]'
                          : 'w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] py-2 pl-9 pr-9 text-[16px] outline-none focus:border-[var(--accent)]'
                      }
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={() => setQuery('')}
                        aria-label="清空搜索"
                        className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-black/[0.08] text-[var(--text-secondary)] active:scale-90 transition-transform dark:bg-white/[0.12] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleChoose(ALL_BOOKS_OPTION)}
                    className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 px-3.5 text-[13px] font-medium active:scale-[0.98] transition-[background-color,color,transform] cursor-pointer ${
                      glass ? 'rounded-full' : 'rounded-xl border'
                    } ${
                      activeBookId === 'all'
                        ? glass
                          ? 'bg-blue-600 text-white shadow-[0_4px_12px_rgba(37,99,235,0.28)]'
                          : 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : glass
                        ? 'border border-black/10 bg-black/[0.04] text-[var(--text-primary)] dark:border-white/12 dark:bg-white/[0.07]'
                        : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    混合学习全部已选词书
                  </button>
                </div>

                <div
                  role="tablist"
                  aria-label="词书分类"
                  className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5 select-none"
                >
                  {categories.map((cat) => {
                    const active = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => handleCategoryChange(cat)}
                        className={`shrink-0 px-3 py-1 text-[12.5px] font-medium active:scale-95 transition-[background-color,color,transform] cursor-pointer ${
                          glass ? 'rounded-full' : 'rounded-lg'
                        } ${
                          active
                            ? glass
                              ? 'bg-blue-600 text-white'
                              : 'bg-[var(--accent)] text-white'
                            : glass
                            ? 'bg-black/[0.05] text-[var(--text-secondary)] dark:bg-white/[0.08]'
                            : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>

              {error && (
                <div className="mx-4 mt-2.5 shrink-0 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-[12.5px] text-rose-600 dark:text-rose-400">
                  {error}
                </div>
              )}

              <div
                ref={listRef}
                style={{ contain: 'layout style' }}
                className="scroll-stable flex-1 overflow-y-auto overscroll-contain p-4"
              >
                <div className="grid content-start grid-cols-1 gap-2.5">
                  {filtered.length === 0 ? (
                    <div className="py-14 text-center text-[13.5px] text-[var(--text-muted)]">
                      没有找到匹配的词书
                    </div>
                  ) : (
                    filtered.map((book) => {
                      const isActive = activeBookId === book.id;
                      const isInstalled = installedSet.has(book.id);
                      const isLoading = loadingBookId === book.id;

                      return (
                        <div
                          key={book.id}
                          onClick={() => setPreviewBook(book)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setPreviewBook(book);
                            }
                          }}
                          className={`group flex flex-col justify-between border p-3.5 active:scale-[0.99] transition-[background-color,border-color,transform] cursor-pointer ${
                            glass ? 'rounded-2xl' : 'rounded-xl'
                          } ${
                            isActive
                              ? glass
                                ? 'border-blue-500/55 bg-blue-500/[0.08]'
                                : 'border-[var(--accent)] bg-[var(--accent-soft)]/60'
                              : glass
                              ? 'border-black/8 bg-black/[0.025] dark:border-white/10 dark:bg-white/[0.04]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/45'
                          }`}
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <span
                                  className={`inline-block px-2 py-0.5 text-[10.5px] font-medium ${
                                    glass
                                      ? 'rounded-full bg-black/[0.06] text-[var(--text-secondary)] dark:bg-white/[0.08]'
                                      : 'rounded bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                                  }`}
                                >
                                  {book.category}
                                </span>
                                <h4 className="mt-1 flex items-center gap-1 text-[14.5px] font-semibold text-[var(--text-primary)]">
                                  <span>{book.name}</span>
                                  <ChevronRight className="h-3.5 w-3.5 opacity-45" />
                                </h4>
                              </div>
                              <span className="shrink-0 text-[12px] font-medium tabular-nums text-[var(--text-secondary)]">
                                {book.count.toLocaleString()} 词
                              </span>
                            </div>
                            <p className="mt-1 text-[12px] text-[var(--text-muted)] line-clamp-2">
                              {book.description}
                            </p>
                          </div>

                          <div
                            className={`mt-3 flex items-center justify-between gap-2 pt-2.5 border-t ${
                              glass
                                ? 'border-black/6 dark:border-white/10'
                                : 'border-[var(--border-subtle)]/70'
                            }`}
                          >
                            {isInstalled && book.id !== STARTER_BOOK_ID ? (
                              <button
                                type="button"
                                disabled={isLoading}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void onRemove(book.id);
                                }}
                                className="inline-flex items-center gap-1 text-[12px] text-[var(--text-muted)] active:text-rose-500 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                移除未学词
                              </button>
                            ) : (
                              <span className="text-[11.5px] text-[var(--text-muted)]">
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
                              className={`inline-flex h-8 items-center justify-center gap-1.5 px-3.5 text-[12.5px] font-semibold leading-none active:scale-95 transition-[background-color,opacity,transform] cursor-pointer ${
                                glass ? 'rounded-full' : 'rounded-lg'
                              } ${
                                isActive
                                  ? 'bg-blue-600 text-white'
                                  : isInstalled
                                  ? glass
                                    ? 'border border-black/10 bg-white text-[var(--text-primary)] dark:border-white/16 dark:bg-white/10'
                                    : 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                                  : 'bg-blue-600 text-white'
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
                </div>
              </div>
            </div>
          )}

          <AnimatePresence>
            {previewBook && (
              <BookPreviewView
                key={previewBook.id}
                book={previewBook}
                accent={accent}
                isActive={activeBookId === previewBook.id}
                isInstalled={installedSet.has(previewBook.id)}
                isLoadingAction={loadingBookId === previewBook.id}
                onBack={() => setPreviewBook(null)}
                onChoose={handleChoose}
                onClose={onClose}
              />
            )}
          </AnimatePresence>
        </motion.div>
      </motion.div>
    );
  }

  if (!glass) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.15 }}
        onClick={onClose}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-3 md:p-5"
      >
        <motion.div
          role="dialog"
          aria-modal="true"
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 6 }}
          transition={SPRING_MODAL}
          onClick={(e) => e.stopPropagation()}
          className="grid h-[min(680px,86vh)] w-full max-w-3xl overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl"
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
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
              <h3 className="flex items-center gap-2 text-[16.5px] font-semibold">
                <BookMarked className="h-4.5 w-4.5 text-[var(--accent)]" />
                选择词书（共 {catalog.length} 本）
              </h3>
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭"
                className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] active:scale-90 transition-[background-color,color,transform] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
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
                    const isActive = activeBookId === book.id;
                    const isInstalled = installedSet.has(book.id);
                    const isLoading = loadingBookId === book.id;

                    return (
                      <div
                        key={book.id}
                        onClick={() => setPreviewBook(book)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setPreviewBook(book);
                          }
                        }}
                        className={`group flex flex-col justify-between rounded-xl border p-3.5 active:scale-[0.985] transition-[background-color,border-color,transform] cursor-pointer ${
                          isActive
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]/60'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/45 hover:border-[var(--border-strong)] hover:bg-[var(--bg-canvas)]/80'
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="inline-block rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                                {book.category}
                              </span>
                              <h4 className="mt-1 flex items-center gap-1 text-[14.5px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                                <span>{book.name}</span>
                                <ChevronRight className="h-3.5 w-3.5 opacity-0 -translate-x-1 group-hover:opacity-75 group-hover:translate-x-0 transition-[opacity,transform]" />
                              </h4>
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
          </motion.div>

          <AnimatePresence>
            {previewBook && (
              <BookPreviewView
                key={previewBook.id}
                book={previewBook}
                accent={accent}
                isActive={activeBookId === previewBook.id}
                isInstalled={installedSet.has(previewBook.id)}
                isLoadingAction={loadingBookId === previewBook.id}
                onBack={() => setPreviewBook(null)}
                onChoose={handleChoose}
                onClose={onClose}
              />
            )}
          </AnimatePresence>
        </motion.div>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-5"
    >
      {/* Dim backdrop skipped by WebGL glass snapshot so the GlassCard refracts the real page */}
      <div
        aria-hidden
        data-glass-skip=""
        className="pointer-events-none fixed inset-0 bg-black/38 backdrop-blur-[2px]"
      />

      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        initial={{ opacity: 0 }}
        animate={glassReady ? { opacity: 1 } : { opacity: 0 }}
        exit={{ opacity: 0, scale: 0.97 }}
        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 h-[min(680px,86vh)] w-full max-w-3xl"
      >
        <GlassCard
          tint={0.76}
          blur={12}
          className="h-full w-full rounded-[28px]"
        >
          <div className="grid h-full w-full overflow-hidden rounded-[28px]">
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
                <div className="flex shrink-0 items-center justify-between border-b border-black/8 dark:border-white/10 px-5 py-4">
                  <h3 className="flex items-center gap-2 text-[16.5px] font-semibold">
                    <BookMarked className="h-4.5 w-4.5 text-[var(--accent)]" />
                    选择词书（共 {catalog.length} 本）
                  </h3>
                  <GlassButton
                    size="sm"
                    material="clear"
                    icon={<X />}
                    onClick={onClose}
                    aria-label="关闭"
                    className="w-8 !px-0"
                  />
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
                        const isActive = activeBookId === book.id;
                        const isInstalled = installedSet.has(book.id);
                        const isLoading = loadingBookId === book.id;

                        return (
                          <div
                            key={book.id}
                            onClick={() => setPreviewBook(book)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setPreviewBook(book);
                              }
                            }}
                            className={`group flex flex-col justify-between rounded-2xl border p-4 active:scale-[0.985] transition-[background-color,border-color,transform] cursor-pointer ${
                              isActive
                                ? 'border-blue-500/60 bg-blue-500/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
                                : 'border-black/8 dark:border-white/12 bg-white/55 dark:bg-white/[0.05] hover:border-black/15 dark:hover:border-white/22 hover:bg-white/75 dark:hover:bg-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'
                            }`}
                          >
                            <div>
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <span className="inline-block rounded-full bg-black/[0.06] dark:bg-white/[0.08] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                                    {book.category}
                                  </span>
                                  <h4 className="mt-1.5 flex items-center gap-1 text-[14.5px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                                    <span>{book.name}</span>
                                    <ChevronRight className="h-3.5 w-3.5 opacity-0 -translate-x-1 group-hover:opacity-75 group-hover:translate-x-0 transition-[opacity,transform]" />
                                  </h4>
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
              </motion.div>
            )}

            {/* Preview Overlay View */}
            <AnimatePresence>
              {previewBook && (
                <BookPreviewView
                  key={previewBook.id}
                  book={previewBook}
                  accent={accent}
                  isActive={activeBookId === previewBook.id}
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
      </motion.div>
    </motion.div>
  );
}
