import { useMemo, useRef, useState } from 'react';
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
import { useGlassReady } from '../../hooks/useGlassReady';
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
  const [category, setCategory] = useState<string>('全部');
  const [query, setQuery] = useState('');
  const [previewBook, setPreviewBook] = useState<DictBookMeta | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const glassReady = useGlassReady(dialogRef);

  const categories = useMemo(() => {
    const uniq = Array.from(new Set(catalog.map((b) => b.category)));
    return ['全部', ...uniq];
  }, [catalog]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog.filter((book) => {
      if (category !== '全部' && book.category !== category) return false;
      if (!q) return true;
      return (
        book.name.toLowerCase().includes(q) ||
        book.category.toLowerCase().includes(q) ||
        book.description.toLowerCase().includes(q)
      );
    });
  }, [catalog, category, query]);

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
                    onClick={() =>
                      void handleChoose({
                        id: 'all',
                        name: '全部已选词书',
                        category: '混合学习',
                        description: '',
                        count: 0,
                        file: '',
                      })
                    }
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
                        <motion.div
                          key={book.id}
                          whileTap={{ scale: 0.985 }}
                          onClick={() => setPreviewBook(book)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setPreviewBook(book);
                            }
                          }}
                          className={`group flex flex-col justify-between rounded-2xl border p-4 backdrop-blur-md transition-all cursor-pointer ${
                            isActive
                              ? 'border-blue-500/60 bg-blue-500/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
                              : 'border-black/8 dark:border-white/12 bg-white/45 dark:bg-white/[0.045] hover:border-black/15 dark:hover:border-white/22 hover:bg-white/65 dark:hover:bg-white/[0.075] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'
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
                                  <ChevronRight className="h-3.5 w-3.5 opacity-0 -translate-x-1 group-hover:opacity-75 group-hover:translate-x-0 transition-all" />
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

                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.94 }}
                              disabled={isLoading}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleChoose(book);
                              }}
                              className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold leading-none transition-all cursor-pointer ${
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
                            </motion.button>
                          </div>
                        </motion.div>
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
