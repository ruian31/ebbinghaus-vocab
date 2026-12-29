import { useId, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookMarked,
  CheckSquare,
  Compass,
  Layers,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import type {
  AccentType,
  ActiveBookUnitsMap,
  DictBookMeta,
  PlacementResult,
} from '../../../types/vocab';
import { getBookSelectedUnitIds } from '../../../lib/dicts/bookUnits';
import { SPRING_SNAPPY, refreshNestedGlass } from '../../../lib/ui/motion';
import { useAnchoredModal } from '../../../hooks/ui/useAnchoredModal';
import { useGlassReady } from '../../../hooks/ui/useGlassReady';
import { ModalBackdrop } from '../../ui/ModalBackdrop';
import { BookPreviewView } from '../BookPreviewView';
import { DesktopBookCard } from './DesktopBookCard';
import { ALL_BOOKS_OPTION, type BookSelectorController } from './types';

interface DesktopBookSelectorModalProps {
  glass: boolean;
  catalog: DictBookMeta[];
  activeBookId: string;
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
  activeBookId,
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
  const [desktopEntered, setDesktopEntered] = useState(false);
  const pillScopeId = useId();
  const glassReady = useGlassReady(dialogRef, 180, undefined, glass);

  useAnchoredModal({
    dialogRef,
    ready: glass ? glassReady : true,
    fallbackY: glass ? 0 : 16,
    disabled: false,
    onEntered: () => {
      setDesktopEntered(true);
      if (glass) refreshNestedGlass(dialogRef.current);
    },
  });

  const handleCategoryChange = (cat: string) => {
    controller.setCategory(cat);
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
  };

  const placementLabel = placementResult
    ? `约 ${placementResult.estimatedVocab.toLocaleString()} 词 · 看推荐`
    : '测词汇量选书';

  const confirmMultiLabel = controller.busy
    ? batchProgress && batchProgress.total > 1
      ? `加载中 ${batchProgress.done}/${batchProgress.total}`
      : '加载中...'
    : controller.selectedIds.size > 1
    ? `联合学习 (${controller.selectedIds.size} 本)`
    : '开始学习';

  const dividerClass = glass
    ? 'border-black/8 dark:border-white/10'
    : 'border-[var(--border-subtle)]';

  const catalogBody = (
    <>
      {/* Header */}
      <div className={`flex shrink-0 items-center justify-between gap-3 border-b ${dividerClass} px-5 py-3.5`}>
        <h3 className="flex items-center gap-2 text-[16.5px] font-semibold">
          <BookMarked className="h-4.5 w-4.5 text-[var(--accent)]" />
          选择词书（共 {catalog.length} 本）
        </h3>
        <div className="flex items-center gap-2">
          {onOpenPlacementTest &&
            (glass ? (
              <GlassButton
                size="sm"
                material="clear"
                icon={<Compass className="text-[var(--accent)]" />}
                iconPosition="start"
                onClick={() => onOpenPlacementTest(placementResult ? 'result' : 'quiz')}
              >
                <span className="tabular-nums">{placementLabel}</span>
              </GlassButton>
            ) : (
              <button
                type="button"
                onClick={() => onOpenPlacementTest(placementResult ? 'result' : 'quiz')}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-[12.5px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/55 hover:text-[var(--accent)] active:scale-95 transition-[background-color,border-color,color,transform] cursor-pointer"
              >
                <Compass className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <span className="tabular-nums">{placementLabel}</span>
              </button>
            ))}

          {glass ? (
            <GlassButton
              size="sm"
              material="clear"
              icon={<X />}
              onClick={onClose}
              aria-label="关闭"
              className="w-8 !px-0"
            />
          ) : (
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] active:scale-90 transition-[background-color,color,transform] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Search & Category Tabs */}
      <div
        className={`shrink-0 space-y-3 border-b ${dividerClass} ${
          glass ? '' : 'bg-[var(--bg-canvas)]/50'
        } px-5 py-3.5`}
      >
        <div className={`flex flex-col sm:flex-row ${glass ? 'sm:items-center' : ''} gap-2.5`}>
          {glass ? (
            <>
              <GlassInput
                size="md"
                value={controller.query}
                onValueChange={controller.setQuery}
                start={<Search />}
                clearLabel="清空搜索"
                placeholder="搜索年级或考试：一年级、初二、高一、四级、雅思、编程..."
                className="w-full flex-1"
              />
              <GlassButton
                size="md"
                material={controller.multiSelectMode ? 'tinted' : 'clear'}
                icon={<CheckSquare />}
                iconPosition="start"
                onClick={controller.toggleMultiMode}
                className={controller.multiSelectMode ? 'bg-blue-600 text-white' : ''}
              >
                {controller.multiSelectMode ? '取消多选' : '多选词书'}
              </GlassButton>
              <GlassButton
                size="md"
                material={activeBookId === 'all' ? 'tinted' : 'clear'}
                icon={<Layers />}
                iconPosition="start"
                onClick={() => void controller.handleChoose(ALL_BOOKS_OPTION)}
                className={activeBookId === 'all' ? 'bg-blue-600 text-white' : ''}
              >
                混合学习全部已选词书
              </GlassButton>
            </>
          ) : (
            <>
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  value={controller.query}
                  onChange={(e) => controller.setQuery(e.target.value)}
                  placeholder="搜索年级或考试：一年级、初二、高一、四级、雅思、编程..."
                  className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] py-2 pl-9 pr-3 text-[13.5px] outline-none focus:border-[var(--accent)] transition-colors"
                />
              </div>
              <button
                type="button"
                onClick={controller.toggleMultiMode}
                className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-[13px] font-medium active:scale-[0.97] transition-[background-color,color,border-color,transform] cursor-pointer ${
                  controller.multiSelectMode
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <CheckSquare className="h-3.5 w-3.5" />
                {controller.multiSelectMode ? '取消多选' : '多选词书'}
              </button>
              <button
                type="button"
                onClick={() => void controller.handleChoose(ALL_BOOKS_OPTION)}
                className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-[13px] font-medium active:scale-[0.97] transition-[background-color,color,border-color,transform] cursor-pointer ${
                  activeBookId === 'all'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                混合学习全部已选词书
              </button>
            </>
          )}
        </div>

        {glass ? (
          <div
            role="tablist"
            aria-label="词书分类"
            className="flex flex-wrap items-center gap-2 select-none"
          >
            {controller.categories.map((cat) => {
              const active = controller.category === cat;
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
        ) : (
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto sm:flex-wrap pb-0.5 select-none">
            {controller.categories.map((cat) => {
              const active = controller.category === cat;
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
                  {active &&
                    (desktopEntered ? (
                      <motion.span
                        layoutId={`book-category-pill-${pillScopeId}`}
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-lg bg-[var(--accent)]"
                      />
                    ) : (
                      <span className="absolute inset-0 rounded-lg bg-[var(--accent)]" />
                    ))}
                  <span className="relative z-10">{cat}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {error && (
        <div className="mx-5 mt-3 shrink-0 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-[12.5px] text-rose-600 dark:text-rose-400">
          {error}
        </div>
      )}

      {/* Books Grid */}
      <div ref={listRef} className="scroll-stable flex-1 overflow-y-auto p-5">
        <motion.div
          key={controller.category}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
          className="grid content-start grid-cols-1 sm:grid-cols-2 gap-3"
        >
          {controller.filtered.length === 0 ? (
            <div className="col-span-full py-16 text-center text-[13.5px] text-[var(--text-muted)]">
              没有找到匹配的词书
            </div>
          ) : (
            controller.filtered.map((book) => (
              <DesktopBookCard
                key={book.id}
                book={book}
                glass={glass}
                multiSelectMode={controller.multiSelectMode}
                isActive={controller.activeBookSet.has(book.id)}
                activeUnitIds={getBookSelectedUnitIds(book.id, activeBookUnits)}
                isChecked={controller.selectedIds.has(book.id)}
                isInstalled={installedSet.has(book.id)}
                isLoading={loadingBookId === book.id}
                onCardClick={() => {
                  if (controller.multiSelectMode) controller.toggleBookSelection(book.id);
                  else controller.setPreviewBook(book);
                }}
                onChoose={() => void controller.handleChoose(book)}
                onRemove={() => void onRemove(book.id)}
              />
            ))
          )}
        </motion.div>
      </div>

      {/* Multi-Select Action Footer */}
      {controller.multiSelectMode && (
        <div
          className={`flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t ${dividerClass} ${
            glass ? '' : 'bg-[var(--bg-surface)]'
          } px-5 py-3`}
        >
          <span className="text-[13px] text-[var(--text-secondary)]">
            已勾选{' '}
            <strong className="tabular-nums text-[var(--text-primary)]">
              {controller.selectedIds.size}
            </strong>{' '}
            / {catalog.length} 本
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {glass ? (
              <>
                {controller.category !== '全部' && controller.filtered.length > 0 && (
                  <GlassButton
                    size="sm"
                    material="clear"
                    onClick={() => controller.toggleBookGroup(controller.filtered)}
                  >
                    {controller.allFilteredSelected ? '取消本类' : '全选本类'}
                  </GlassButton>
                )}
                <GlassButton size="sm" material="clear" onClick={controller.toggleAllCatalog}>
                  {controller.allCatalogSelected ? '取消全选' : '全选全部'}
                </GlassButton>
                <GlassButton size="sm" material="clear" onClick={controller.selectAllInstalled}>
                  全选已离线
                </GlassButton>
                <GlassButton
                  size="md"
                  material="tinted"
                  disabled={controller.selectedIds.size === 0 || controller.busy}
                  onClick={() => void controller.handleConfirmMulti()}
                  className="bg-blue-600 text-white"
                >
                  {confirmMultiLabel}
                </GlassButton>
              </>
            ) : (
              <>
                {controller.category !== '全部' && controller.filtered.length > 0 && (
                  <button
                    type="button"
                    onClick={() => controller.toggleBookGroup(controller.filtered)}
                    className="rounded-xl border border-[var(--border-strong)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {controller.allFilteredSelected ? '取消本类' : '全选本类'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={controller.toggleAllCatalog}
                  className="rounded-xl border border-[var(--border-strong)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {controller.allCatalogSelected ? '取消全选' : '全选全部'}
                </button>
                <button
                  type="button"
                  onClick={controller.selectAllInstalled}
                  className="rounded-xl border border-[var(--border-strong)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  全选已离线
                </button>
                <button
                  type="button"
                  disabled={controller.selectedIds.size === 0 || controller.busy}
                  onClick={() => void controller.handleConfirmMulti()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-1.5 text-[13px] font-medium text-white hover:opacity-92 disabled:opacity-45 cursor-pointer"
                >
                  {controller.busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span className={controller.busy ? 'tabular-nums' : undefined}>
                    {confirmMultiLabel}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
      )}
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
          onClick={(e) => e.stopPropagation()}
          className="relative z-10 grid h-[min(680px,86vh)] w-full max-w-3xl overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl will-change-transform"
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
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 h-[min(680px,86vh)] w-full max-w-3xl will-change-transform"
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
