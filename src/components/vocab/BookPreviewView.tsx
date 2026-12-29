import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  Download,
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
import { useBackInterceptor } from '../../hooks/ui/useBackInterceptor';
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

  // 带单元的教材：默认在单元主视图；点某个单元 › 或右上角 🔍 后钻入词表子页
  const [wordSubpage, setWordSubpage] = useState<'none' | 'all' | 'unit'>(() =>
    supportsUnits ? 'none' : 'all'
  );
  const [previewUnit, setPreviewUnit] = useState<DictUnitMeta | null>(null);
  const [hasTransitioned, setHasTransitioned] = useState(false);

  const [words, setWords] = useState<PreviewWordEntry[]>([]);
  const [loading, setLoading] = useState(() => !supportsUnits);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const viewRef = useRef<HTMLDivElement | null>(null);
  const glassReady = useGlassReady(viewRef, 180, undefined, useWebGLChrome);

  const isInUnitSubpage = supportsUnits && wordSubpage !== 'none';

  useEffect(() => {
    setWordSubpage(supportsUnits ? 'none' : 'all');
    setPreviewUnit(null);
    setHasTransitioned(false);
    setQuery('');
    setVisibleCount(pageSize);
    setWords([]);
    setError(null);
  }, [book.id, supportsUnits, pageSize]);

  useEffect(() => {
    if (wordSubpage === 'none') return;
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
  }, [book, wordSubpage]);

  const handleOpenUnitWords = useCallback(
    (unit: DictUnitMeta) => {
      setPreviewUnit(unit);
      setQuery('');
      setVisibleCount(pageSize);
      setHasTransitioned(true);
      setWordSubpage('unit');
    },
    [pageSize]
  );

  const handleOpenAllWords = useCallback(() => {
    setPreviewUnit(null);
    setQuery('');
    setVisibleCount(pageSize);
    setHasTransitioned(true);
    setWordSubpage('all');
  }, [pageSize]);

  const handleBackToUnits = useCallback(() => {
    setPreviewUnit(null);
    setQuery('');
    setHasTransitioned(true);
    setWordSubpage('none');
  }, []);

  // 手机端系统返回键：在词表子页时先退回单元列表，而不是直接关掉整本书
  useBackInterceptor(isInUnitSubpage, handleBackToUnits);

  const handleHeaderBack = isInUnitSubpage ? handleBackToUnits : onBack;

  const unitLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of book.units || []) {
      map.set(u.id, u.volume ? `${u.volume} · ${u.name}` : u.name);
    }
    return map;
  }, [book.units]);

  const filtered = useMemo(() => {
    const base =
      wordSubpage === 'unit' && previewUnit
        ? words.filter((w) => w.unitId === previewUnit.id)
        : words;
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (w) => w.word.toLowerCase().includes(q) || w.meaning.toLowerCase().includes(q)
    );
  }, [words, wordSubpage, previewUnit, deferredQuery]);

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

  const canRemoveBook = Boolean(
    isInstalled && book.id !== STARTER_BOOK_ID && onRemove
  );
  const showMobileRemoveFooter = Boolean(
    isMobile && !supportsUnits && canRemoveBook
  );

  // Header 文案根据当前层级清晰变化，消除“返回去哪”的心智负担
  const headerTitle =
    wordSubpage === 'unit' && previewUnit ? previewUnit.name : book.name;
  const headerSubtitle =
    wordSubpage === 'unit' && previewUnit
      ? [
          previewUnit.volume,
          previewUnit.subtitle,
          `${previewUnit.count} 词`,
        ]
          .filter(Boolean)
          .join(' · ')
      : wordSubpage === 'all' && supportsUnits
      ? `全部词表 · ${book.count.toLocaleString()} 词`
      : `${book.count.toLocaleString()} 词 · ${book.description}`;

  const isOnlyThisUnitActive = Boolean(
    isActive &&
      previewUnit &&
      activeUnitIds.length === 1 &&
      activeUnitIds[0] === previewUnit.id
  );

  const dividerClass = glass
    ? 'border-black/8 dark:border-white/10'
    : 'border-[var(--border-subtle)]';

  // 子页词表底部唯一主操作栏（看单个 Unit -> 只学此单元；看全书词表 -> 学习整本）
  const wordSubpageFooter = isInUnitSubpage ? (
    <div
      style={
        isMobile
          ? {
              paddingBottom: `calc(${Math.max(0, mobileBottomPad)}px + max(0.75rem, env(safe-area-inset-bottom)))`,
            }
          : undefined
      }
      className={`flex shrink-0 items-center justify-between gap-3 border-t px-4 py-2.5 sm:px-5 sm:py-3 ${dividerClass} ${
        glass
          ? isMobile
            ? 'bg-[#fbfcfe] dark:bg-[#151a24]'
            : 'bg-white dark:bg-[#191d27]'
          : 'bg-[var(--bg-surface)]'
      }`}
    >
      <span className="truncate text-[13px] font-medium text-[var(--text-secondary)]">
        {wordSubpage === 'unit' && previewUnit
          ? `${previewUnit.volume ? `${previewUnit.volume} · ` : ''}${previewUnit.name} · ${previewUnit.count} 词`
          : `${book.name} · 整本 ${book.count.toLocaleString()} 词`}
      </span>

      {wordSubpage === 'unit' && previewUnit && onChooseUnits ? (
        useWebGLChrome ? (
          <GlassButton
            size="md"
            material="tinted"
            disabled={isLoadingAction}
            icon={isLoadingAction ? <Loader2 className="animate-spin" /> : <Check />}
            iconPosition="start"
            onClick={() => void onChooseUnits(book, [previewUnit.id])}
            className="shrink-0 bg-blue-600 text-white"
          >
            {isLoadingAction
              ? '准备中...'
              : isOnlyThisUnitActive
              ? '当前学习中'
              : '只学此单元'}
          </GlassButton>
        ) : (
          <button
            type="button"
            disabled={isLoadingAction}
            onClick={() => void onChooseUnits(book, [previewUnit.id])}
            className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 px-4 text-[13px] font-semibold text-white active:scale-95 disabled:opacity-50 transition-[opacity,transform] cursor-pointer ${
              glass
                ? 'rounded-full bg-blue-600 shadow-[0_4px_12px_rgba(37,99,235,0.28)]'
                : 'rounded-xl bg-[var(--accent)] hover:opacity-92'
            }`}
          >
            {isLoadingAction ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" strokeWidth={2.6} />
            )}
            <span>
              {isLoadingAction
                ? '准备中...'
                : isOnlyThisUnitActive
                ? '当前学习中'
                : '只学此单元'}
            </span>
          </button>
        )
      ) : useWebGLChrome ? (
        <GlassButton
          size="md"
          material="tinted"
          disabled={isLoadingAction}
          icon={
            isLoadingAction ? (
              <Loader2 className="animate-spin" />
            ) : !isInstalled ? (
              <Download />
            ) : (
              <Check />
            )
          }
          iconPosition="start"
          onClick={() => void onChoose(book)}
          className="shrink-0 bg-blue-600 text-white"
        >
          {isLoadingAction
            ? '导入中...'
            : isActive && activeUnitIds.length === 0
            ? '当前学习中'
            : isInstalled
            ? '学习整本'
            : '获取并学习整本'}
        </GlassButton>
      ) : (
        <button
          type="button"
          disabled={isLoadingAction}
          onClick={() => void onChoose(book)}
          className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 px-4 text-[13px] font-semibold text-white active:scale-95 disabled:opacity-50 transition-[opacity,transform] cursor-pointer ${
            glass
              ? 'rounded-full bg-blue-600 shadow-[0_4px_12px_rgba(37,99,235,0.28)]'
              : 'rounded-xl bg-[var(--accent)] hover:opacity-92'
          }`}
        >
          {isLoadingAction ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : !isInstalled ? (
            <Download className="h-3.5 w-3.5" />
          ) : (
            <Check className="h-3.5 w-3.5" strokeWidth={2.6} />
          )}
          <span>
            {isLoadingAction
              ? '导入中...'
              : isActive && activeUnitIds.length === 0
              ? '当前学习中'
              : isInstalled
              ? '学习整本'
              : '获取并学习整本'}
          </span>
        </button>
      )}
    </div>
  ) : null;

  const searchPlaceholder =
    wordSubpage === 'unit' && previewUnit
      ? `在「${previewUnit.name}」中搜索单词或释义...`
      : `在「${book.name}」中搜索单词或中文释义...`;

  const wordListScrollPadding =
    isMobile && !isInUnitSubpage
      ? mobileBottomPad > 0
        ? { paddingBottom: `calc(${mobileBottomPad}px + max(1rem, env(safe-area-inset-bottom)))` }
        : !showMobileRemoveFooter
        ? { paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }
        : undefined
      : undefined;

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
        {/* Clean Single-Row Header */}
        <div
          className={`flex shrink-0 items-center justify-between gap-2.5 border-b px-4 py-3 sm:px-5 sm:py-3.5 ${dividerClass}`}
          style={
            isMobile && respectTopSafeArea
              ? { paddingTop: 'calc(0.75rem + env(safe-area-inset-top, 0px))' }
              : undefined
          }
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={handleHeaderBack}
              aria-label={isInUnitSubpage ? '返回单元列表' : '返回词书列表'}
              className={`inline-flex h-8 shrink-0 items-center justify-center gap-1 px-2.5 text-[12.5px] font-medium leading-none active:scale-95 transition-[background-color,color,transform] cursor-pointer ${
                glass
                  ? 'rounded-full bg-black/[0.055] text-[var(--text-primary)] dark:bg-white/[0.1]'
                  : 'rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">{isInUnitSubpage ? '单元' : '返回'}</span>
            </button>
            <div className="min-w-0">
              <h3 className="truncate text-[15.5px] font-semibold leading-tight text-[var(--text-primary)]">
                {headerTitle}
              </h3>
              <p className="mt-0.5 truncate text-[12px] text-[var(--text-muted)]">
                {headerSubtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {/* 教材单元主视图：右上角仅放轻量搜索与移除图标，零视觉干扰 */}
            {supportsUnits && wordSubpage === 'none' && (
              <>
                <button
                  type="button"
                  onClick={handleOpenAllWords}
                  title="查看与搜索全书词表"
                  aria-label="查看与搜索全书词表"
                  className={
                    glass
                      ? 'inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-full bg-black/[0.05] px-2.5 text-[12px] font-medium leading-none text-[var(--text-secondary)] active:scale-95 transition-[background-color,color,transform] dark:bg-white/[0.08] cursor-pointer'
                      : 'inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-[12px] font-medium leading-none text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] active:scale-95 transition-[border-color,color,transform] cursor-pointer'
                  }
                >
                  <Search className="h-3.5 w-3.5 shrink-0" />
                  <span className="text-trim">词表</span>
                </button>
                {canRemoveBook && onRemove && (
                  <button
                    type="button"
                    disabled={isLoadingAction}
                    onClick={() => void onRemove(book.id)}
                    title="移除未学词"
                    aria-label="移除未学词"
                    className={
                      glass
                        ? 'flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.05] text-[var(--text-muted)] hover:text-rose-500 active:scale-90 transition-[color,transform] dark:bg-white/[0.08] cursor-pointer'
                        : 'rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-500 active:scale-90 transition-[background-color,color,transform] cursor-pointer'
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </>
            )}

            {/* 非单元词书：保持原有右上角主操作 */}
            {!supportsUnits && (
              <button
                type="button"
                disabled={isLoadingAction}
                onClick={() => void onChoose(book)}
                className={`inline-flex h-8 items-center gap-1.5 px-3 text-[12.5px] font-medium active:scale-95 transition-[background-color,opacity,transform] cursor-pointer ${
                  glass ? 'rounded-full' : 'rounded-xl'
                } ${
                  isActive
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
                ) : isActive ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    学习中
                  </>
                ) : isInstalled ? (
                  '切换'
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    选用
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

        {/* Body: Unit Picker Main View OR Word Preview Subpage */}
        {supportsUnits && wordSubpage === 'none' && onChooseUnits ? (
          <motion.div
            key="unit-main"
            initial={hasTransitioned ? { opacity: 0, x: -16 } : false}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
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
              onPreviewUnit={handleOpenUnitWords}
              onChooseUnits={onChooseUnits}
              onChooseWholeBook={onChoose}
            />
          </motion.div>
        ) : (
          <motion.div
            key={`word-sub-${previewUnit?.id || 'all'}`}
            initial={hasTransitioned ? { opacity: 0, x: 18 } : false}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <div
              className={`shrink-0 border-b px-4 py-2.5 sm:px-5 sm:py-3 ${dividerClass} ${
                glass ? '' : 'bg-[var(--bg-canvas)]/50'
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
                  placeholder={searchPlaceholder}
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
            </div>

            <div
              style={{
                contain: 'layout style',
                ...wordListScrollPadding,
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
                          {wordSubpage === 'all' &&
                            item.unitId &&
                            unitLabelMap.has(item.unitId) && (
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

            {wordSubpageFooter}

            {showMobileRemoveFooter && onRemove && (
              <div
                className={`flex shrink-0 items-center justify-between gap-2 border-t px-4 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${dividerClass}`}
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
          </motion.div>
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
      {/* Clean Single-Row WebGL Header */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-black/8 dark:border-white/10 px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <GlassButton
            size="sm"
            material="tinted"
            icon={<ArrowLeft />}
            iconPosition="start"
            onClick={handleHeaderBack}
            className="bg-neutral-200/90 text-neutral-900 dark:bg-[#252c3c] dark:text-white"
          >
            {isInUnitSubpage ? '单元' : '返回'}
          </GlassButton>
          <div className="min-w-0">
            <h3 className="truncate text-[16px] font-semibold text-[var(--text-primary)]">
              {headerTitle}
            </h3>
            <p className="truncate text-[12px] text-[var(--text-muted)]">{headerSubtitle}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          {supportsUnits && wordSubpage === 'none' && (
            <>
              <GlassButton
                size="sm"
                material="clear"
                icon={<Search />}
                iconPosition="start"
                onClick={handleOpenAllWords}
                title="搜索全书词表"
              >
                全书词表
              </GlassButton>
              {canRemoveBook && onRemove && (
                <GlassButton
                  size="sm"
                  material="clear"
                  icon={<Trash2 />}
                  disabled={isLoadingAction}
                  onClick={() => void onRemove(book.id)}
                  title="移除未学词"
                  aria-label="移除未学词"
                  className="w-8 !px-0"
                />
              )}
            </>
          )}

          {!supportsUnits && (
            <GlassButton
              size="sm"
              material={isActive || !isInstalled ? 'tinted' : 'clear'}
              disabled={isLoadingAction}
              icon={
                isLoadingAction ? (
                  <Loader2 className="animate-spin" />
                ) : isActive ? (
                  <Check />
                ) : !isInstalled ? (
                  <Download />
                ) : undefined
              }
              iconPosition="start"
              onClick={() => void onChoose(book)}
              className={isActive || !isInstalled ? 'bg-blue-600 text-white' : ''}
            >
              {isLoadingAction
                ? '导入中...'
                : isActive
                ? '当前学习中'
                : isInstalled
                ? '切换此书'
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

      {/* Body: Unit Picker Main View OR Word Preview Subpage */}
      {supportsUnits && wordSubpage === 'none' && onChooseUnits ? (
        <motion.div
          key="unit-main-webgl"
          initial={hasTransitioned ? { opacity: 0, x: -16 } : false}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <BookUnitPicker
            book={book}
            initialSelectedUnitIds={activeUnitIds}
            isActiveBook={isActive}
            isInstalled={isInstalled}
            isLoadingAction={isLoadingAction}
            glass={glass}
            isMobile={false}
            useWebGLChrome={true}
            onPreviewUnit={handleOpenUnitWords}
            onChooseUnits={onChooseUnits}
            onChooseWholeBook={onChoose}
          />
        </motion.div>
      ) : (
        <motion.div
          key={`word-sub-webgl-${previewUnit?.id || 'all'}`}
          initial={hasTransitioned ? { opacity: 0, x: 18 } : false}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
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
              placeholder={searchPlaceholder}
              className="w-full"
            />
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
                        {wordSubpage === 'all' &&
                          item.unitId &&
                          unitLabelMap.has(item.unitId) && (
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

          {wordSubpageFooter}
        </motion.div>
      )}
    </motion.div>
  );
}
