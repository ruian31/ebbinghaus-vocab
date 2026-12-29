import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { RotateCw, Volume2, X } from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import type { AccentType, WordItem } from '../../types/vocab';
import type {
  MemoryCurveCluster,
  MemoryCurveModel,
  MemoryCurveWordEntry,
  MemoryCurveZone,
} from '../../lib/memoryCurve';
import {
  SHEET_EXIT_TRANSITION,
  SPRING_SNAPPY,
  refreshNestedGlass,
} from '../../lib/motion';
import { isSpeechMatching, speakWord, stopSpeaking } from '../../lib/speech';
import { useAnchoredModal } from '../../hooks/useAnchoredModal';
import { useBackInterceptor } from '../../hooks/useBackInterceptor';
import { useGlassReady } from '../../hooks/useGlassReady';
import { useIsMobile } from '../../hooks/useIsMobile';
import { useMobileResizableSheet } from '../../hooks/useMobileResizableSheet';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import { ModalBackdrop } from '../ui/ModalBackdrop';
import { SpeakingWaveIcon, useSpeechPlaybackState } from '../ui/SpeakingWaveIcon';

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

const ZONE_RETENTION_TEXT: Record<MemoryCurveZone, string> = {
  safe: 'text-emerald-600 dark:text-emerald-400',
  mid: 'text-blue-600 dark:text-blue-400',
  danger: 'text-amber-600 dark:text-amber-400',
};

const ZONE_DOT_STYLE: Record<MemoryCurveZone, string> = {
  safe: 'bg-emerald-500',
  mid: 'bg-blue-500',
  danger: 'bg-amber-500',
};

/** 拼接词性与中文释义，避免词库释义自带词性前缀时出现 `adj. adj.` 重复 */
function formatPosMeaning(pos: string, meaning: string): string {
  const cleanPos = pos.trim();
  const cleanMeaning = meaning.trim();
  if (!cleanPos) return cleanMeaning;
  if (!cleanMeaning) return cleanPos;
  if (
    cleanMeaning.toLowerCase().startsWith(cleanPos.toLowerCase()) ||
    /^(?:n|v|vt|vi|adj|adv|prep|conj|pron|art|num|int|aux)\.\s*/i.test(cleanMeaning)
  ) {
    return cleanMeaning;
  }
  return `${cleanPos} ${cleanMeaning}`;
}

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
  const useWebGLSheet = glass && !isMobile;
  const speechState = useSpeechPlaybackState();

  const [filter, setFilter] = useState<MemoryCurveSheetFilter>(request.filter);
  const [hasFilterChanged, setHasFilterChanged] = useState(false);
  const [activeClusterId, setActiveClusterId] = useState<string | null>(
    request.clusterId ?? null
  );
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const glassReady = useGlassReady(dialogRef, 180, undefined, useWebGLSheet);

  useAnchoredModal({
    dialogRef,
    ready: useWebGLSheet ? glassReady : true,
    fallbackY: useWebGLSheet ? 0 : 14,
    disabled: isMobile,
    onEntered: () => {
      if (useWebGLSheet) refreshNestedGlass(dialogRef.current);
    },
  });

  useBackInterceptor(true, onClose);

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
    setHasFilterChanged(true);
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
  const dividerClass = glass
    ? 'border-black/8 dark:border-white/10'
    : 'border-[var(--border-subtle)]';

  const modalBody = (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
      {/* Header + Drag Zone */}
      <div
        className={`shrink-0 border-b select-none ${
          isMobile ? 'touch-none cursor-grab active:cursor-grabbing' : ''
        } ${dividerClass}`}
        {...(isMobile ? mobileSheet.dragHandlers : {})}
      >
        {isMobile && (
          <div
            data-sheet-handle="true"
            title="上下拖动调节高度，轻点切换展开"
            className="flex justify-center pt-2.5 pb-1"
          >
            <span
              className={`h-1 rounded-full transition-[width,background-color] duration-200 ${
                mobileSheet.isNearExpanded
                  ? 'w-11 bg-black/22 dark:bg-white/30'
                  : 'w-9 bg-black/15 dark:bg-white/22'
              }`}
            />
          </div>
        )}

        <div className="flex items-center justify-between gap-3 px-4 pt-2 pb-3 sm:px-5 sm:py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-[16px] font-semibold leading-snug tracking-tight text-[var(--text-primary)]">
                遗忘曲线词单
              </h3>
              <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11.5px] font-semibold tabular-nums text-[var(--accent)]">
                {filteredEntries.length} 词
              </span>
            </div>

            {activeCluster && (
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] leading-snug text-[var(--text-muted)]">
                <span>
                  {activeCluster.label} · {activeCluster.rangeLabel}
                </span>
                {model.zoneCounts[activeCluster.zone] > activeCluster.count && (
                  <button
                    type="button"
                    onClick={() => {
                      setHasFilterChanged(true);
                      setActiveClusterId(null);
                    }}
                    className="font-medium text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    看全区 ({model.zoneCounts[activeCluster.zone]})
                  </button>
                )}
              </div>
            )}
          </div>

          {useWebGLSheet ? (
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
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/[0.05] text-[var(--text-secondary)] hover:bg-black/[0.09] hover:text-[var(--text-primary)] active:scale-95 transition-[background-color,color,transform] dark:bg-white/[0.08] dark:hover:bg-white/[0.13] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Segmented Filter Bar — always shows active zone cleanly */}
      <div className={`shrink-0 border-b px-4 py-2.5 sm:px-5 ${dividerClass}`}>
        <div
          role="tablist"
          aria-label="记忆状态筛选"
          className="grid grid-cols-4 gap-1 rounded-xl bg-black/[0.045] p-1 select-none dark:bg-white/[0.06]"
        >
          {filterTabs.map((tab) => {
            const active = activeCluster
              ? tab.id === activeCluster.zone
              : filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelectFilter(tab.id)}
                className={`relative flex h-7.5 items-center justify-center gap-1 rounded-lg px-1 text-[12px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'text-[var(--text-primary)] dark:text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="memory-curve-sheet-tab"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 rounded-lg bg-white shadow-2xs dark:bg-white/14"
                  />
                )}
                {tab.dotClass && (
                  <span
                    aria-hidden="true"
                    className={`relative z-10 hidden sm:inline-block h-1.5 w-1.5 shrink-0 rounded-full ${tab.dotClass}`}
                  />
                )}
                <span className="relative z-10 truncate">{tab.label}</span>
                <span
                  className={`relative z-10 tabular-nums text-[11px] ${
                    active ? 'opacity-80' : 'opacity-55'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Breathable Full-Bleed Word List */}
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
        className="scroll-stable min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        {displayedEntries.length === 0 ? (
          <div className="px-6 py-14 text-center text-[13px] text-[var(--text-muted)]">
            该区间目前没有单词
          </div>
        ) : (
          <motion.div
            key={`${filter}:${activeCluster?.id ?? 'zone'}`}
            initial={hasFilterChanged ? { opacity: 0, y: 5 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="divide-y divide-[var(--border-subtle)]/75"
          >
            {displayedEntries.map((entry) => {
              const isFocused = request.focusWordId === entry.word.id;
              const isSpeaking = isSpeechMatching(speechState, 'word', entry.word.word);
              const meaningLine = formatPosMeaning(entry.word.pos, entry.word.meaning);

              return (
                <div
                  key={entry.word.id}
                  onClick={
                    onLookupWord
                      ? () => onLookupWord(entry.word.word, entry.word)
                      : undefined
                  }
                  className={`group flex items-center justify-between gap-3 px-4 py-3 sm:px-5 transition-colors ${
                    isFocused
                      ? 'bg-[var(--accent-soft)]/55'
                      : onLookupWord
                      ? 'cursor-pointer hover:bg-black/[0.025] active:bg-black/[0.045] dark:hover:bg-white/[0.035] dark:active:bg-white/[0.055]'
                      : ''
                  }`}
                >
                  {/* Left: Word + Phonetic + Clean Meaning */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span className="truncate text-[15px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                        {entry.word.word}
                      </span>
                      {entry.word.phonetic && (
                        <span className="hidden sm:inline truncate font-mono text-[11.5px] text-[var(--text-muted)]">
                          {entry.word.phonetic}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[12.5px] leading-snug text-[var(--text-secondary)]">
                      {meaningLine}
                    </p>
                  </div>

                  {/* Right: Calm Aligned Retention + Hint + Speaker */}
                  <div className="flex shrink-0 items-center gap-2.5">
                    <div className="text-right">
                      <div
                        className={`text-[13px] font-semibold leading-tight tabular-nums ${
                          ZONE_RETENTION_TEXT[entry.zone]
                        }`}
                      >
                        {entry.retention}%
                      </div>
                      <div className="mt-0.5 text-[11px] leading-tight text-[var(--text-muted)]">
                        {entry.reviewHint}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isSpeaking) {
                          stopSpeaking();
                        } else {
                          speakWord(entry.word.word, accent);
                        }
                      }}
                      aria-label={
                        isSpeaking
                          ? `停止朗读 ${entry.word.word}`
                          : `朗读 ${entry.word.word}`
                      }
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-black/[0.06] active:scale-90 transition-[background-color,color,transform] dark:hover:bg-white/[0.08] cursor-pointer ${
                        isSpeaking
                          ? 'text-[var(--accent)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--accent)]'
                      }`}
                    >
                      {isSpeaking ? (
                        <SpeakingWaveIcon className="h-3.5 w-3.5" />
                      ) : (
                        <Volume2 className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </motion.div>
        )}

        {hasMore && (
          <div className="flex justify-center py-3.5">
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
              className="rounded-full bg-black/[0.05] px-4 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-black/[0.09] hover:text-[var(--text-primary)] dark:bg-white/[0.08] dark:hover:bg-white/[0.13] transition cursor-pointer"
            >
              显示更多（{visibleCount} / {filteredEntries.length}）
            </button>
          </div>
        )}
      </div>

      {/* Desktop Refined Footer Bar */}
      {!isMobile && footerVisible && (
        <div
          className={`flex shrink-0 items-center justify-between gap-3 border-t px-5 py-3 ${dividerClass}`}
        >
          <span className="text-[12px] text-[var(--text-muted)]">
            按最易忘优先
          </span>

          <button
            type="button"
            onClick={handlePracticeClick}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[13px] font-medium text-white shadow-xs hover:opacity-92 active:scale-[0.98] transition cursor-pointer"
          >
            <RotateCw className="h-3.5 w-3.5 shrink-0" />
            <span>
              {isUrgentSelection
                ? `抢救 ${practiceCount} 词`
                : `巩固 ${practiceCount} 词`}
            </span>
          </button>
        </div>
      )}
    </div>
  );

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
        className={`relative z-10 flex w-full flex-col overflow-hidden rounded-t-[24px] border-t border-x will-change-transform ${
          glass
            ? 'border-black/10 bg-[#fbfcfe] shadow-[0_-10px_36px_rgba(15,23,42,0.18)] dark:border-white/14 dark:bg-[#151a24] dark:shadow-[0_-12px_40px_rgba(0,0,0,0.55)]'
            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl'
        }`}
      >
        {modalBody}
      </motion.div>

      {/* Mobile Bottom Sticky CTA synced to sheet GPU motion */}
      {footerVisible && (
        <motion.div
          style={{ y: mobileSheet.footerY }}
          exit={{
            y: 120,
            transition: SHEET_EXIT_TRANSITION,
          }}
          onClick={(e) => e.stopPropagation()}
          className={`fixed inset-x-0 bottom-0 z-20 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] will-change-transform ${
            glass
              ? 'border-black/8 bg-[#fbfcfe]/95 backdrop-blur-md dark:border-white/10 dark:bg-[#151a24]/95'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]/96 backdrop-blur-md'
          }`}
        >
          <button
            type="button"
            onClick={handlePracticeClick}
            className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[13.5px] font-medium text-white active:scale-[0.985] transition cursor-pointer"
          >
            <RotateCw className="h-3.5 w-3.5 shrink-0" />
            <span>
              {isUrgentSelection
                ? `抢救 ${practiceCount} 词`
                : `巩固 ${practiceCount} 词`}
            </span>
          </button>
        </motion.div>
      )}
    </div>
  ) : useWebGLSheet ? (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-5">
      <ModalBackdrop onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="遗忘曲线词单"
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 h-[min(78dvh,640px)] w-full max-w-[540px] will-change-transform"
      >
        <GlassCard
          tint={0.82}
          blur={12}
          className="h-full w-full overflow-hidden rounded-[26px]"
        >
          <div data-glass-skip="" className="h-full w-full">
            {modalBody}
          </div>
        </GlassCard>
      </div>
    </div>
  ) : (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-5">
      <ModalBackdrop onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="遗忘曲线词单"
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 flex h-[min(78dvh,640px)] w-full max-w-[540px] flex-col overflow-hidden rounded-[24px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl will-change-transform"
      >
        {modalBody}
      </div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(content, document.body);
}
