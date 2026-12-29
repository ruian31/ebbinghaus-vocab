import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Download,
  Layers,
  Lightbulb,
  Loader2,
  Search,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import type { AccentType, DictBookMeta, DictUnitMeta } from '../../types/vocab';
import { STARTER_BOOK_ID, fetchBookPreviewWords, type PreviewWordEntry } from '../../lib/dicts/dictLoader';
import { hasBookUnits } from '../../lib/dicts/bookUnits';
import { speakWord } from '../../lib/platform/speech';
import { useAutoLoadMore } from '../../hooks/ui/useAutoLoadMore';
import { useGlassReady } from '../../hooks/ui/useGlassReady';
import { useIsMobile } from '../../hooks/ui/useIsMobile';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { BookUnitPicker } from './book-selector/BookUnitPicker';

interface BookPreviewViewProps {
  book: DictBookMeta;
  accent: AccentType;
  isActive: boolean;
  isInstalled: boolean;
  isLoadingAction: boolean;
  activeUnitIds?: string[];
  mobileBottomPad?: number;
  respectTopSafeArea?: boolean;
  onBack: () => void;
  onChoose: (book: DictBookMeta) => Promise<void>;
  onChooseUnits?: (book: DictBookMeta, unitIds: string[]) => Promise<void>;
  onRemove?: (bookId: string) => Promise<void>;
  onClose: () => void;
}

const DESKTOP_PREVIEW_PAGE_SIZE = 60;
const MOBILE_PREVIEW_PAGE_SIZE = 30;

export function BookPreviewView({
  book,
  accent,
  isActive,
  isInstalled,
  isLoadingAction,
  activeUnitIds = [],
  mobileBottomPad = 0,
  respectTopSafeArea = false,
  onBack,
  onChoose,
  onChooseUnits,
  onRemove,
  onClose,
}: BookPreviewViewProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const useWebGLChrome = glass && !isMobile;
  const pageSize = isMobile ? MOBILE_PREVIEW_PAGE_SIZE : DESKTOP_PREVIEW_PAGE_SIZE;
  const supportsUnits = hasBookUnits(book) && Boolean(onChooseUnits);

  const [viewMode, setViewMode] = useState<'units' | 'words'>(() =>
    supportsUnits ? 'units' : 'words'
  );
  const [previewUnitFilter, setPreviewUnitFilter] = useState<DictUnitMeta | null>(null);
  const [words, setWords] = useState<PreviewWordEntry[]>([]);
  const [loading, setLoading] = useState(() => !supportsUnits);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const viewRef = useRef<HTMLDivElement | null>(null);
  const glassReady = useGlassReady(viewRef, 180, undefined, useWebGLChrome);

  useEffect(() => {
    setViewMode(supportsUnits ? 'units' : 'words');
    setPreviewUnitFilter(null);
    setQuery('');
    setVisibleCount(pageSize);
    setWords([]);
    setError(null);
  }, [book.id, supportsUnits, pageSize]);

  useEffect(() => {
    if (viewMode !== 'words') return;
    let mounted = true;
    setLoading(true);
    setError(null);

    fetchBookPreviewWords(book)
      .then((list) => {
        if (mounted) {
          setWords(list);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (mounted) {
          setError(err instanceof Error ? err.message : '加载词表失败');
          setLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [book, viewMode]);

  const handlePreviewUnit = useCallback(
    (unit: DictUnitMeta) => {
      setPreviewUnitFilter(unit);
      setQuery('');
      setVisibleCount(pageSize);
      setViewMode('words');
    },
    [pageSize]
  );

  const unitLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of book.units || []) {
      map.set(u.id, u.volume ? `${u.volume} · ${u.name}` : u.name);
    }
    return map;
  }, [book.units]);

  const filtered = useMemo(() => {
    const base = previewUnitFilter
      ? words.filter((w) => w.unitId === previewUnitFilter.id)
      : words;
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (w) => w.word.toLowerCase().includes(q) || w.meaning.toLowerCase().includes(q)
    );
  }, [words, previewUnitFilter, deferredQuery]);

  const visibleItems = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount]
  );

  const hasMore = !loading && filtered.length > visibleCount;
  const handleLoadMore = useCallback(() => {
    setVisibleCount((n) => n + pageSize);
  }, [pageSize]);
  const loadMoreRef = useAutoLoadMore({
    hasMore,
    onLoadMore: handleLoadMore,
    itemCount: visibleItems.length,
    disabled: loading,
  });

  const showMobileRemoveFooter = Boolean(
    isMobile &&
      viewMode === 'words' &&
      isInstalled &&
      book.id !== STARTER_BOOK_ID &&
      onRemove
  );

  const modeSwitcherBar = supportsUnits ? (
    <div
      className={`flex shrink-0 items-center justify-between gap-2 border-b px-4 py-2 sm:px-5 ${
        glass ? 'border-black/8 dark:border-white/10' : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/40'
      }`}
    >
      <div
        role="tablist"
        aria-label="词书浏览模式"
        className={`inline-flex items-center gap-1 rounded-full p-0.5 ${
          glass
            ? 'bg-black/[0.05] dark:bg-white/[0.08]'
            : 'border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70'
        }`}
      >
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'units'}
          onClick={() => setViewMode('units')}
          className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors cursor-pointer ${
            viewMode === 'units'
              ? glass
                ? 'bg-white text-[var(--text-primary)] shadow-2xs dark:bg-white/16 dark:text-white'
                : 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Layers className="h-3.5 w-3.5 shrink-0" />
          <span>按册 / 单元选</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'words'}
          onClick={() => {
            setViewMode('words');
            setVisibleCount(pageSize);
          }}
          className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors cursor-pointer ${
            viewMode === 'words'
              ? glass
                ? 'bg-white text-[var(--text-primary)] shadow-2xs dark:bg-white/16 dark:text-white'
                : 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <BookOpen className="h-3.5 w-3.5 shrink-0" />
          <span>词表预览</span>
        </button>
      </div>

      {isInstalled && book.id !== STARTER_BOOK_ID && onRemove && viewMode === 'units' && (
        <button
          type="button"
          disabled={isLoadingAction}
          onClick={() => void onRemove(book.id)}
          className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-500 transition-colors cursor-pointer"
        >
          <Trash2 className="h-3 w-3" />
          <span>移除未学词</span>
        </button>
      )}
    </div>
  ) : null;

  const previewUnitChipBar =
    viewMode === 'words' && previewUnitFilter ? (
      <div className="mt-2 flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium ${
            glass
              ? 'bg-blue-500/12 text-blue-600 dark:bg-blue-400/18 dark:text-blue-300'
              : 'bg-[var(--accent-soft)] text-[var(--accent)]'
          }`}
        >
          <span className="truncate">
            {previewUnitFilter.volume
              ? `${previewUnitFilter.volume} · ${previewUnitFilter.name}`
              : previewUnitFilter.name}
            {previewUnitFilter.subtitle ? ` (${previewUnitFilter.subtitle})` : ''}
          </span>
          <button
            type="button"
            onClick={() => {
              setPreviewUnitFilter(null);
              setVisibleCount(pageSize);
            }}
            aria-label="查看整本词表"
            className="ml-0.5 rounded-full p-0.5 hover:bg-black/10 dark:hover:bg-white/15 cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        </span>

        {onChooseUnits && (
          <button
            type="button"
            disabled={isLoadingAction}
            onClick={() => void onChooseUnits(book, [previewUnitFilter.id])}
            className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-3 text-[11.5px] font-semibold text-white active:scale-95 transition-transform cursor-pointer ${
              glass ? 'bg-blue-600' : 'bg-[var(--accent)]'
            }`}
          >
            <Check className="h-3 w-3" />
            <span>只学此单元</span>
          </button>
        )}
      </div>
    ) : null;

  if (!useWebGLChrome) {
    return (
      <motion.div
        initial={{ opacity: 0, x: 24 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{
          opacity: 0,
          x: 24,
          pointerEvents: 'none',
          transition: { duration: 0.16, ease: [0.32, 0, 0.67, 0] },
        }}
        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        className={`col-start-1 row-start-1 z-20 flex h-full w-full flex-col overflow-hidden will-change-transform ${
          glass
            ? 'bg-[#fbfcfe] dark:bg-[#151a24]'
            : 'bg-[var(--bg-surface)]'
        }`}
      >
        <div
          className={`flex shrink-0 items-center justify-between gap-2.5 border-b px-4 py-3.5 sm:px-5 sm:py-4 ${
            glass
              ? 'border-black/8 dark:border-white/10'
              : 'border-[var(--border-subtle)]'
          }`}
          style={
            isMobile && respectTopSafeArea
              ? { paddingTop: 'calc(0.875rem + env(safe-area-inset-top, 0px))' }
              : undefined
          }
        >
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className={`inline-flex h-8 shrink-0 items-center justify-center gap-1 px-2.5 text-[12.5px] font-medium leading-none active:scale-95 transition-[background-color,color,transform] cursor-pointer ${
                glass
                  ? 'rounded-full bg-black/[0.06] text-[var(--text-primary)] dark:bg-white/[0.1]'
                  : 'rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">返回</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="truncate text-[15.5px] font-semibold text-[var(--text-primary)]">
                  {book.name}
                </h3>
                <span
                  className={`shrink-0 px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${
                    glass
                      ? 'rounded-full bg-black/[0.06] text-[var(--text-secondary)] dark:bg-white/[0.08]'
                      : 'rounded bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                  }`}
                >
                  {book.count.toLocaleString()} 词
                </span>
              </div>
              <p className="truncate text-[12px] text-[var(--text-muted)]">{book.description}</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {(!supportsUnits || viewMode === 'words') && (
              <button
                type="button"
                disabled={isLoadingAction}
                onClick={() => void onChoose(book)}
                className={`inline-flex h-8 items-center gap-1.5 px-3 text-[12.5px] font-medium active:scale-95 transition-[background-color,opacity,transform] cursor-pointer ${
                  glass ? 'rounded-full' : 'rounded-xl'
                } ${
                  isActive && activeUnitIds.length === 0
                    ? 'bg-[var(--accent)] text-white'
                    : isInstalled
                    ? glass
                      ? 'border border-black/10 bg-white text-[var(--text-primary)] dark:border-white/16 dark:bg-white/10'
                      : 'border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--accent)]'
                    : 'bg-[var(--accent)] text-white hover:opacity-92'
                }`}
              >
                {isLoadingAction ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    导入中...
                  </>
                ) : isActive && activeUnitIds.length === 0 ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    学习中
                  </>
                ) : isInstalled ? (
                  supportsUnits ? '学整本' : '切换'
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    {supportsUnits ? '选整本' : '选用'}
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className={
                glass
                  ? 'flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.05] text-[var(--text-secondary)] active:scale-90 transition-transform dark:bg-white/[0.08] cursor-pointer'
                  : 'rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] active:scale-90 transition-transform cursor-pointer'
              }
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {modeSwitcherBar}

        {supportsUnits && viewMode === 'units' && onChooseUnits ? (
          <BookUnitPicker
            book={book}
            initialSelectedUnitIds={activeUnitIds}
            isActiveBook={isActive}
            isInstalled={isInstalled}
            isLoadingAction={isLoadingAction}
            glass={glass}
            isMobile={isMobile}
            useWebGLChrome={false}
            mobileBottomPad={mobileBottomPad}
            onPreviewUnit={handlePreviewUnit}
            onChooseUnits={onChooseUnits}
            onChooseWholeBook={onChoose}
          />
        ) : (
          <>
            <div
              className={`shrink-0 border-b px-4 py-2.5 sm:px-5 sm:py-3 ${
                glass
                  ? 'border-black/8 dark:border-white/10'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50'
              }`}
            >
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setVisibleCount(pageSize);
                  }}
                  placeholder={`在「${book.name}」中搜索单词或中文释义...`}
                  className={
                    glass
                      ? 'h-9.5 w-full rounded-full border border-black/10 bg-black/[0.035] pl-10 pr-9 text-[16px] sm:text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)] dark:border-white/12 dark:bg-white/[0.06]'
                      : 'w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] py-2 pl-9 pr-9 text-[16px] sm:text-[13.5px] outline-none focus:border-[var(--accent)] transition-colors'
                  }
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setVisibleCount(pageSize);
                    }}
                    aria-label="清空搜索"
                    className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-black/[0.08] text-[var(--text-secondary)] active:scale-90 transition-transform dark:bg-white/[0.12] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {previewUnitChipBar}
            </div>

        <div
          style={{
            contain: 'layout style',
            ...(isMobile && mobileBottomPad > 0
              ? {
                  paddingBottom: `calc(${mobileBottomPad}px + max(1rem, env(safe-area-inset-bottom)))`,
                }
              : isMobile && !showMobileRemoveFooter
              ? {
                  paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))',
                }
              : undefined),
          }}
          className="scroll-stable flex-1 overflow-y-auto overscroll-contain px-4 py-3 sm:px-5"
        >
          {loading ? (
            <div className="flex h-full items-center justify-center gap-2 text-[13.5px] text-[var(--text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              正在加载词表预览...
            </div>
          ) : error ? (
            <div className="py-16 text-center text-[13.5px] text-rose-500">{error}</div>
          ) : visibleItems.length === 0 ? (
            <div className="py-16 text-center text-[13.5px] text-[var(--text-muted)]">
              没有找到匹配的单词
            </div>
          ) : (
            <div
              className={`divide-y overflow-hidden border ${
                glass
                  ? 'rounded-2xl border-black/8 bg-black/[0.02] divide-black/6 dark:border-white/10 dark:bg-white/[0.03] dark:divide-white/8'
                  : 'rounded-xl border-[var(--border-subtle)] bg-[var(--bg-canvas)]/35 divide-[var(--border-subtle)]'
              }`}
            >
              {visibleItems.map((item, idx) => (
                <div
                  key={`${item.word}-${idx}`}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 sm:px-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="w-7 shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                        {idx + 1}
                      </span>
                      <span className="text-[14.5px] font-semibold text-[var(--text-primary)]">
                        {item.word}
                      </span>
                      {item.phonetic && (
                        <span className="font-mono text-[12px] text-[var(--text-muted)]">
                          {item.phonetic}
                        </span>
                      )}
                      {!previewUnitFilter && item.unitId && unitLabelMap.has(item.unitId) && (
                        <span className="rounded bg-black/[0.045] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)] dark:bg-white/[0.07]">
                          {unitLabelMap.get(item.unitId)}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 pl-9 truncate text-[12.5px] text-[var(--text-secondary)]">
                      {item.meaning}
                    </p>
                    {item.mnemonics.length > 0 && (
                      <p className="mt-0.5 flex items-center gap-1 pl-9 text-[11.5px] text-amber-600/90 dark:text-amber-400/85">
                        <Lightbulb className="h-3 w-3 shrink-0" />
                        <span className="truncate">{item.mnemonics[0]}</span>
                        {item.mnemonics.length > 1 && (
                          <span className="shrink-0 rounded bg-amber-500/12 px-1 py-0.2 text-[10px] font-mono">
                            +{item.mnemonics.length - 1}
                          </span>
                        )}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => speakWord(item.word, accent)}
                    aria-label={`朗读 ${item.word}`}
                    className={`flex h-8 w-8 shrink-0 items-center justify-center active:scale-90 transition-[background-color,color,transform] cursor-pointer ${
                      glass
                        ? 'rounded-full bg-black/[0.045] text-[var(--text-secondary)] dark:bg-white/[0.08]'
                        : 'rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)]'
                    }`}
                  >
                    <Volume2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {hasMore ? (
            <div ref={loadMoreRef} className="flex justify-center py-3.5">
              <button
                type="button"
                onClick={handleLoadMore}
                className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-secondary)] transition-colors cursor-pointer"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]/80" />
                <span className="tabular-nums">
                  正在加载更多（已显示 {visibleItems.length} / {filtered.length} 词）
                </span>
              </button>
            </div>
          ) : (
            !loading &&
            filtered.length > pageSize && (
              <p className="py-3 text-center text-[12px] tabular-nums text-[var(--text-muted)]">
                已显示全部 {filtered.length} 词
              </p>
            )
          )}
        </div>

        {showMobileRemoveFooter && onRemove && (
          <div
            className={`flex shrink-0 items-center justify-between gap-2 border-t px-4 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${
              glass
                ? 'border-black/8 dark:border-white/10'
                : 'border-[var(--border-subtle)]'
            }`}
          >
            <span className="text-[12px] text-[var(--text-muted)]">已离线缓存至本地</span>
            <button
              type="button"
              disabled={isLoadingAction}
              onClick={() => void onRemove(book.id)}
              className="inline-flex h-8 items-center gap-1 rounded-full bg-rose-500/10 px-3 text-[12px] font-medium text-rose-600 active:scale-95 transition-transform dark:bg-rose-500/15 dark:text-rose-400 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>移除未学词</span>
            </button>
          </div>
        )}
          </>
        )}
      </motion.div>
    );
  }

  return (
    <motion.div
      ref={viewRef}
      initial={{ opacity: 0 }}
      animate={glassReady ? { opacity: 1 } : { opacity: 0 }}
      exit={{
        opacity: 0,
        pointerEvents: 'none',
        transition: { duration: 0.14, ease: [0.32, 0, 0.67, 0] },
      }}
      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
      className="col-start-1 row-start-1 z-20 flex h-full w-full flex-col overflow-hidden bg-white dark:bg-[#191d27]"
    >
      {/* Top Preview Header */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-black/8 dark:border-white/10 px-5 py-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <GlassButton
            size="sm"
            material="tinted"
            icon={<ArrowLeft />}
            iconPosition="start"
            onClick={onBack}
            className="bg-neutral-200/90 text-neutral-900 dark:bg-[#252c3c] dark:text-white"
          >
            返回
          </GlassButton>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-[16px] font-semibold text-[var(--text-primary)]">
                {book.name}
              </h3>
              <span className="shrink-0 rounded-full bg-black/[0.06] dark:bg-white/[0.08] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                {book.count.toLocaleString()} 词
              </span>
            </div>
            <p className="truncate text-[12px] text-[var(--text-muted)]">{book.description}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          {(!supportsUnits || viewMode === 'words') && (
            <GlassButton
              size="sm"
              material={(isActive && activeUnitIds.length === 0) || !isInstalled ? 'tinted' : 'clear'}
              disabled={isLoadingAction}
              icon={
                isLoadingAction ? (
                  <Loader2 className="animate-spin" />
                ) : isActive && activeUnitIds.length === 0 ? (
                  <Check />
                ) : !isInstalled ? (
                  <Download />
                ) : undefined
              }
              iconPosition="start"
              onClick={() => void onChoose(book)}
              className={(isActive && activeUnitIds.length === 0) || !isInstalled ? 'bg-blue-600 text-white' : ''}
            >
              {isLoadingAction
                ? '导入中...'
                : isActive && activeUnitIds.length === 0
                ? '当前学习中'
                : isInstalled
                ? supportsUnits
                  ? '学习整本'
                  : '切换此书'
                : supportsUnits
                ? '选用整本'
                : '选用此书'}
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

      {modeSwitcherBar}

      {supportsUnits && viewMode === 'units' && onChooseUnits ? (
        <BookUnitPicker
          book={book}
          initialSelectedUnitIds={activeUnitIds}
          isActiveBook={isActive}
          isInstalled={isInstalled}
          isLoadingAction={isLoadingAction}
          glass={glass}
          isMobile={false}
          useWebGLChrome={true}
          onPreviewUnit={handlePreviewUnit}
          onChooseUnits={onChooseUnits}
          onChooseWholeBook={onChoose}
        />
      ) : (
        <>
          {/* Inline Search Bar */}
          <div className="shrink-0 border-b border-black/8 dark:border-white/10 px-5 py-3">
            <GlassInput
              size="md"
              value={query}
              onValueChange={(val) => {
                setQuery(val);
                setVisibleCount(pageSize);
              }}
              start={<Search />}
              clearLabel="清空搜索"
              placeholder={`在「${book.name}」中搜索单词或中文释义...`}
              className="w-full"
            />
            {previewUnitChipBar}
          </div>

      {/* Word Preview List */}
      <div className="scroll-stable flex-1 overflow-y-auto px-5 py-3">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-[13.5px] text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
            正在加载词表预览...
          </div>
        ) : error ? (
          <div className="py-16 text-center text-[13.5px] text-rose-500">{error}</div>
        ) : visibleItems.length === 0 ? (
          <div className="py-16 text-center text-[13.5px] text-[var(--text-muted)]">
            没有找到匹配的单词
          </div>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16 }}
            className="overflow-hidden rounded-2xl border border-black/8 dark:border-white/12 bg-black/[0.02] dark:bg-white/[0.03] divide-y divide-black/6 dark:divide-white/8 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
          >
            {visibleItems.map((item, idx) => (
              <div
                key={`${item.word}-${idx}`}
                className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-black/[0.03] dark:hover:bg-white/[0.045] transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="w-7 shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                      {idx + 1}
                    </span>
                    <span className="text-[14.5px] font-semibold text-[var(--text-primary)]">
                      {item.word}
                    </span>
                    {item.phonetic && (
                      <span className="font-mono text-[12px] text-[var(--text-muted)]">
                        {item.phonetic}
                      </span>
                    )}
                    {!previewUnitFilter && item.unitId && unitLabelMap.has(item.unitId) && (
                      <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)] dark:bg-white/[0.08]">
                        {unitLabelMap.get(item.unitId)}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 pl-9 truncate text-[12.5px] text-[var(--text-secondary)]">
                    {item.meaning}
                  </p>
                  {item.mnemonics.length > 0 && (
                    <p className="mt-0.5 flex items-center gap-1 pl-9 text-[11.5px] text-amber-600/90 dark:text-amber-400/85">
                      <Lightbulb className="h-3 w-3 shrink-0" />
                      <span className="truncate">{item.mnemonics[0]}</span>
                      {item.mnemonics.length > 1 && (
                        <span className="shrink-0 rounded-full border border-amber-500/25 bg-amber-500/12 px-1.5 py-0.2 text-[10px] font-mono">
                          +{item.mnemonics.length - 1}
                        </span>
                      )}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => speakWord(item.word, accent)}
                  aria-label={`朗读 ${item.word}`}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-black/8 dark:border-white/12 bg-white/55 dark:bg-white/[0.05] text-[var(--text-secondary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] hover:bg-black/8 dark:hover:bg-white/12 hover:text-[var(--accent)] active:scale-90 transition-[background-color,color,transform] cursor-pointer"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </motion.div>
        )}

        {hasMore ? (
          <div ref={loadMoreRef} className="flex justify-center py-3.5">
            <button
              type="button"
              onClick={handleLoadMore}
              className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-secondary)] transition-colors cursor-pointer"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]/80" />
              <span className="tabular-nums">
                正在加载更多（已显示 {visibleItems.length} / {filtered.length} 词）
              </span>
            </button>
          </div>
        ) : (
          !loading &&
          filtered.length > pageSize && (
            <p className="py-3 text-center text-[12px] tabular-nums text-[var(--text-muted)]">
              已显示全部 {filtered.length} 词
            </p>
          )
        )}
      </div>
        </>
      )}
    </motion.div>
  );
}
