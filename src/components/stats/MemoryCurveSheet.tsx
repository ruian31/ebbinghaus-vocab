import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { RotateCw, Volume2, X } from 'lucide-react';
import type { AccentType, WordItem } from '../../types/vocab';
import type {
  MemoryCurveCluster,
  MemoryCurveModel,
  MemoryCurveWordEntry,
  MemoryCurveZone,
} from '../../lib/memoryCurve';
import {
  MODAL_ENTER_TRANSITION,
  MODAL_EXIT_TRANSITION,
  SHEET_EXIT_TRANSITION,
  SPRING_SNAPPY,
} from '../../lib/motion';
import { speakWord } from '../../lib/speech';
import { useBackInterceptor } from '../../hooks/useBackInterceptor';
import { useIsMobile } from '../../hooks/useIsMobile';
import { useMobileResizableSheet } from '../../hooks/useMobileResizableSheet';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import { ModalBackdrop } from '../ui/ModalBackdrop';

export type MemoryCurveSheetFilter = 'all' | MemoryCurveZone;

export interface MemoryCurveSheetRequest {
  filter: MemoryCurveSheetFilter;
  /** 若点击了具体气泡，精准限定到该清晰度区间 */
  clusterId?: string;
  /** 若点击了具体单词圆点，在列表中高亮并置顶该词 */
  focusWordId?: string;
}

interface MemoryCurveSheetProps {
  model: MemoryCurveModel;
  request: MemoryCurveSheetRequest;
  accent: AccentType;
  onStartPractice?: (words: WordItem[], label?: string) => void;
  onLookupWord?: (word: string, knownWord?: WordItem) => void;
  onClose: () => void;
}

const PAGE_SIZE = 50;

const ZONE_BADGE_STYLE: Record<MemoryCurveZone, string> = {
  safe: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  mid: 'bg-blue-500/12 text-blue-700 dark:text-blue-300',
  danger: 'bg-amber-500/14 text-amber-700 dark:text-amber-300',
};

const ZONE_DOT_STYLE: Record<MemoryCurveZone, string> = {
  safe: 'bg-emerald-500',
  mid: 'bg-blue-500',
  danger: 'bg-amber-500',
};

export function MemoryCurveSheet({
  model,
  request,
  accent,
  onStartPractice,
  onLookupWord,
  onClose,
}: MemoryCurveSheetProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const mobileGlass = glass && isMobile;

  const [filter, setFilter] = useState<MemoryCurveSheetFilter>(request.filter);
  const [activeClusterId, setActiveClusterId] = useState<string | null>(
    request.clusterId ?? null
  );
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useBackInterceptor(true, onClose);

  // Desktop Escape key dismiss
  useEffect(() => {
    if (isMobile) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobile, onClose]);

  const mobileSheet = useMobileResizableSheet({
    enabled: isMobile,
    storageKey: 'ebbinghaus-memory-curve-sheet-ratio-v1',
    minRatio: 0.48,
    defaultRatio: 0.68,
    maxRatio: 0.9,
    dismissRatio: 0.32,
    onClose,
  });

  const activeCluster: MemoryCurveCluster | null = useMemo(() => {
    if (!activeClusterId) return null;
    return model.clusters.find((c) => c.id === activeClusterId && c.count > 0) ?? null;
  }, [model.clusters, activeClusterId]);

  const filteredEntries: MemoryCurveWordEntry[] = useMemo(() => {
    let base: MemoryCurveWordEntry[];
    if (activeCluster) {
      base = [...activeCluster.words];
    } else {
      // 按清晰度从低到高排序，最急需复习的排在最上面
      base = model.words
        .filter((entry) => (filter === 'all' ? true : entry.zone === filter))
        .slice()
        .sort((a, b) => {
          if (a.retention !== b.retention) return a.retention - b.retention;
          if (a.isDue !== b.isDue) return a.isDue ? -1 : 1;
          return (a.word.nextReviewAt || 0) - (b.word.nextReviewAt || 0);
        });
    }

    if (request.focusWordId) {
      const focusIdx = base.findIndex((item) => item.word.id === request.focusWordId);
      if (focusIdx > 0) {
        const [focused] = base.splice(focusIdx, 1);
        base.unshift(focused);
      }
    }

    return base;
  }, [model.words, filter, activeCluster, request.focusWordId]);

  const displayedEntries = filteredEntries.slice(0, visibleCount);
  const hasMore = filteredEntries.length > visibleCount;

  const isUrgentSelection =
    (activeCluster ? activeCluster.zone === 'danger' : filter === 'danger') &&
    filteredEntries.length > 0;
  const practiceLimit = isUrgentSelection ? 20 : 15;
  const practiceCount = Math.min(practiceLimit, filteredEntries.length);

  const handleSelectFilter = (next: MemoryCurveSheetFilter) => {
    setFilter(next);
    setActiveClusterId(null);
    setVisibleCount(PAGE_SIZE);
  };

  const handlePracticeClick = () => {
    if (!onStartPractice || practiceCount === 0) return;
    const targetWords = filteredEntries.slice(0, practiceCount).map((e) => e.word);
    const label = activeCluster
      ? activeCluster.zone === 'danger'
        ? '快忘的词'
        : `${activeCluster.label}词`
      : filter === 'danger'
      ? '快忘的词'
      : filter === 'mid'
      ? '开始模糊的词'
      : filter === 'safe'
      ? '已学稳固词'
      : '待巩固词';
    onClose();
    onStartPractice(targetWords, label);
  };

  const filterTabs: Array<{
    id: MemoryCurveSheetFilter;
    label: string;
    count: number;
    dotClass?: string;
  }> = [
    { id: 'all', label: '全部', count: model.totalTracked },
    {
      id: 'danger',
      label: '快要忘了',
      count: model.zoneCounts.danger,
      dotClass: ZONE_DOT_STYLE.danger,
    },
    {
      id: 'mid',
      label: '开始模糊',
      count: model.zoneCounts.mid,
      dotClass: ZONE_DOT_STYLE.mid,
    },
    {
      id: 'safe',
      label: '记得很牢',
      count: model.zoneCounts.safe,
      dotClass: ZONE_DOT_STYLE.safe,
    },
  ];

  const footerVisible = Boolean(onStartPractice && practiceCount > 0);
  const footerHeightReserve = footerVisible ? 76 : 20;

  const sheetHeader = (
    <div
      className={`shrink-0 border-b border-[var(--border-subtle)] ${
        isMobile ? 'touch-none' : ''
      }`}
      {...(isMobile ? mobileSheet.dragHandlers : {})}
    >
      {isMobile && (
        <div
          data-sheet-handle="true"
          className="flex items-center justify-center pt-2.5 pb-1 cursor-grab active:cursor-grabbing"
        >
          <span className="h-1 w-10 rounded-full bg-black/15 dark:bg-white/20" />
        </div>
      )}

      <div
        className={`flex items-center justify-between gap-2 px-5 ${
          isMobile ? 'pt-1.5 pb-2.5' : 'pt-4 pb-2.5'
        }`}
      >
        <div className="flex items-baseline gap-2 min-w-0">
          <h3 className="text-[15.5px] font-semibold text-[var(--text-primary)]">
            遗忘曲线词单
          </h3>
          <span className="text-[12px] tabular-nums text-[var(--text-muted)]">
            {filteredEntries.length} 词
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="关闭遗忘曲线词单"
          className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-black/6 hover:text-[var(--text-primary)] dark:hover:bg-white/10 active:scale-90 transition cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="px-5 pb-3">
        <div
          role="tablist"
          aria-label="记忆状态筛选"
          className="flex items-center gap-1 overflow-x-auto no-scrollbar rounded-xl bg-[var(--bg-subtle)] p-1"
        >
          {filterTabs.map((tab) => {
            const active = !activeCluster && filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelectFilter(tab.id)}
                className={`relative flex shrink-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="memory-curve-sheet-tab"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 rounded-lg bg-[var(--bg-surface)] shadow-2xs"
                  />
                )}
                {tab.dotClass && (
                  <span
                    aria-hidden="true"
                    className={`relative z-10 h-1.5 w-1.5 rounded-full ${tab.dotClass}`}
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
                <span className="relative z-10 text-[11px] tabular-nums opacity-70">
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Sub-filter banner when opened directly from a specific bubble */}
        {activeCluster && (
          <div className="mt-2 flex items-center justify-between gap-2 text-[12px] text-[var(--text-secondary)]">
            <span className="truncate">
              当前气泡：
              <strong className="font-medium text-[var(--text-primary)]">
                {activeCluster.label}（清晰度 {activeCluster.rangeLabel}）
              </strong>
            </span>
            <button
              type="button"
              onClick={() => setActiveClusterId(null)}
              className="shrink-0 font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              看整区
            </button>
          </div>
        )}
      </div>
    </div>
  );

  const listBody = (
    <div
      style={
        isMobile
          ? {
              paddingBottom: Math.max(
                footerHeightReserve,
                mobileSheet.bottomScrollPad + footerHeightReserve
              ),
              contain: 'layout style',
            }
          : undefined
      }
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-1"
    >
      {displayedEntries.length === 0 ? (
        <div className="py-12 text-center text-[13px] text-[var(--text-muted)]">
          该区间目前没有单词
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)]/75">
          {displayedEntries.map((entry) => {
            const isFocused = request.focusWordId === entry.word.id;
            return (
              <div
                key={entry.word.id}
                className={`flex items-center justify-between gap-3 py-3 transition-colors ${
                  isFocused
                    ? '-mx-2 rounded-xl bg-[var(--accent-soft)]/70 px-2.5 border-b-0'
                    : ''
                }`}
              >
                <div
                  role={onLookupWord ? 'button' : undefined}
                  tabIndex={onLookupWord ? 0 : undefined}
                  onClick={
                    onLookupWord
                      ? () => onLookupWord(entry.word.word, entry.word)
                      : undefined
                  }
                  onKeyDown={
                    onLookupWord
                      ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onLookupWord(entry.word.word, entry.word);
                          }
                        }
                      : undefined
                  }
                  className={`min-w-0 flex-1 ${onLookupWord ? 'cursor-pointer group' : ''}`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[15px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                      {entry.word.word}
                    </span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium leading-none tabular-nums ${
                        ZONE_BADGE_STYLE[entry.zone]
                      }`}
                    >
                      {entry.retention}%
                    </span>
                    <span className="text-[11.5px] text-[var(--text-muted)]">
                      {entry.reviewHint}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[12.5px] text-[var(--text-secondary)]">
                    {entry.word.pos ? `${entry.word.pos} ` : ''}
                    {entry.word.meaning}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => speakWord(entry.word.word, accent)}
                  aria-label={`朗读 ${entry.word.word}`}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-black/[0.06] hover:text-[var(--accent)] active:scale-90 transition dark:hover:bg-white/[0.08] cursor-pointer"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {hasMore && (
        <div className="py-3 text-center">
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-4 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
          >
            加载更多（还剩 {filteredEntries.length - visibleCount} 词）
          </button>
        </div>
      )}
    </div>
  );

  const footerButton = footerVisible ? (
    <button
      type="button"
      onClick={handlePracticeClick}
      className={`inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl px-4 text-[13.5px] font-medium text-white active:scale-[0.985] transition cursor-pointer ${
        isUrgentSelection
          ? 'bg-amber-600 hover:opacity-92'
          : 'bg-[var(--accent)] hover:opacity-92'
      }`}
    >
      <RotateCw className="h-3.5 w-3.5 shrink-0" />
      <span>
        {isUrgentSelection
          ? `优先抢救这 ${practiceCount} 词`
          : `开始巩固这 ${practiceCount} 词`}
      </span>
    </button>
  ) : null;

  const content = isMobile ? (
    <div
      data-glass-skip=""
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      className="fixed inset-0 z-40 flex items-end justify-center overflow-clip"
    >
      <ModalBackdrop onClick={onClose} dragOpacity={mobileSheet.dragBackdropOpacity} />

      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="遗忘曲线词单"
        style={{
          y: mobileSheet.sheetY,
          height: mobileSheet.metrics.maxHeight + mobileSheet.sheetBottomSkirt,
          marginBottom: -mobileSheet.sheetBottomSkirt,
        }}
        exit={{
          y: mobileSheet.metrics.maxHeight + mobileSheet.sheetBottomSkirt,
          transition: SHEET_EXIT_TRANSITION,
        }}
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 flex w-full flex-col overflow-hidden rounded-t-[28px] will-change-transform ${
          mobileGlass
            ? 'border-t border-x border-black/10 bg-[#fbfcfe] shadow-[0_-12px_40px_rgba(15,23,42,0.2)] dark:border-white/14 dark:bg-[#141923] dark:shadow-[0_-14px_46px_rgba(0,0,0,0.58)]'
            : 'border-t border-x border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl'
        }`}
      >
        {sheetHeader}
        {listBody}
      </motion.div>

      {/* Mobile bottom sticky CTA bar synced to sheet GPU motion */}
      {footerButton && (
        <motion.div
          style={{ y: mobileSheet.footerY }}
          exit={{
            y: 120,
            transition: SHEET_EXIT_TRANSITION,
          }}
          onClick={(e) => e.stopPropagation()}
          className={`fixed inset-x-0 bottom-0 z-20 border-t px-5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] will-change-transform ${
            mobileGlass
              ? 'border-black/8 bg-[#fbfcfe]/95 backdrop-blur-md dark:border-white/10 dark:bg-[#141923]/95'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]/96 backdrop-blur-md'
          }`}
        >
          {footerButton}
        </motion.div>
      )}
    </div>
  ) : (
    <div
      data-glass-skip=""
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
    >
      <ModalBackdrop onClick={onClose} />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="遗忘曲线词单"
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 6, transition: MODAL_EXIT_TRANSITION }}
        transition={MODAL_ENTER_TRANSITION}
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 flex max-h-[78vh] w-full max-w-lg flex-col overflow-hidden rounded-[24px] ${
          glass
            ? 'border border-black/10 bg-white/95 backdrop-blur-xl shadow-2xl dark:border-white/14 dark:bg-[#151a24]/95'
            : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl'
        }`}
      >
        {sheetHeader}
        {listBody}
        {footerButton && (
          <div className="shrink-0 border-t border-[var(--border-subtle)] px-5 py-3">
            {footerButton}
          </div>
        )}
      </motion.div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(content, document.body);
}
