import { useId, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { RotateCw, Volume2, X } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import type { AccentType, WordItem } from '../../types/vocab';
import {
  DEFAULT_MEMORY_CURVE_BATCH,
  MEMORY_CURVE_BATCH_PRESETS,
  resolveMemoryCurveBatchSelection,
  type MemoryCurveBatchOption,
  type MemoryCurveBatchSelection,
  type MemoryCurveCluster,
  type MemoryCurveModel,
  type MemoryCurveWordEntry,
  type MemoryCurveZone,
} from '../../lib/learning/memoryCurve';
import { SPRING_SNAPPY } from '../../lib/ui/motion';
import { isSpeechMatching, speakWord, stopSpeaking } from '../../lib/platform/speech';
import { AdaptiveModalSheet, MobileSheetGrabHandle } from '../ui/AdaptiveModalSheet';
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
  onStartPractice?: (words: WordItem[], label?: string, limit?: number) => void;
  onLookupWord?: (word: string, knownWord?: WordItem) => void;
  onClose: () => void;
}

const PAGE_SIZE = 50;
const BATCH_PREFERENCE_STORAGE_KEY = 'ebbinghaus-memory-curve-batch-v1';

function loadPreferredBatchSize(): MemoryCurveBatchSelection {
  try {
    const raw = localStorage.getItem(BATCH_PREFERENCE_STORAGE_KEY);
    if (!raw) return DEFAULT_MEMORY_CURVE_BATCH;
    const parsed = Number(raw);
    if (
      MEMORY_CURVE_BATCH_PRESETS.includes(
        parsed as (typeof MEMORY_CURVE_BATCH_PRESETS)[number]
      )
    ) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_MEMORY_CURVE_BATCH;
}

function savePreferredBatchSize(value: MemoryCurveBatchSelection): void {
  if (typeof value !== 'number') return;
  try {
    localStorage.setItem(BATCH_PREFERENCE_STORAGE_KEY, String(value));
  } catch {
    // ignore storage errors
  }
}

interface BatchSizeSelectorProps {
  options: MemoryCurveBatchOption[];
  activeSelection: MemoryCurveBatchSelection;
  pillScopeId: string;
  animatePill: boolean;
  onSelect: (value: MemoryCurveBatchSelection) => void;
}

function BatchSizeSelector({
  options,
  activeSelection,
  pillScopeId,
  animatePill,
  onSelect,
}: BatchSizeSelectorProps) {
  return (
    <div
      role="radiogroup"
      aria-label="选择本轮练习数量"
      className="inline-flex items-center gap-0.5 rounded-xl bg-black/[0.045] p-1 select-none dark:bg-white/[0.06]"
    >
      {options.map((opt) => {
        const active = opt.value === activeSelection;
        return (
          <button
            key={String(opt.value)}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={opt.value === 'all' ? `全部 ${opt.count} 词` : `${opt.count} 词`}
            onClick={() => onSelect(opt.value)}
            className={`relative flex h-7 items-center justify-center rounded-lg px-2.5 text-[12px] font-medium tabular-nums transition-colors cursor-pointer ${
              active
                ? 'text-[var(--text-primary)] dark:text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {active &&
              (animatePill ? (
                <motion.span
                  layoutId={`memory-curve-batch-${pillScopeId}`}
                  transition={SPRING_SNAPPY}
                  className="absolute inset-0 rounded-lg bg-white shadow-2xs dark:bg-white/14"
                />
              ) : (
                <span className="absolute inset-0 rounded-lg bg-white shadow-2xs dark:bg-white/14" />
              ))}
            <span
              className={`relative z-10 whitespace-nowrap text-trim ${
                opt.value === 'all' ? '' : '-translate-y-[0.5px]'
              }`}
            >
              {opt.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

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
  const speechState = useSpeechPlaybackState();
  const pillScopeId = useId();

  const [filter, setFilter] = useState<MemoryCurveSheetFilter>(request.filter);
  const [hasFilterChanged, setHasFilterChanged] = useState(false);
  const [activeClusterId, setActiveClusterId] = useState<string | null>(
    request.clusterId ?? null
  );
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [preferredBatch, setPreferredBatch] = useState<MemoryCurveBatchSelection>(() =>
    loadPreferredBatchSize()
  );
  const [hasBatchChanged, setHasBatchChanged] = useState(false);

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
  const {
    options: batchOptions,
    selection: activeBatchSelection,
    count: practiceCount,
  } = useMemo(
    () => resolveMemoryCurveBatchSelection(preferredBatch, filteredEntries.length),
    [preferredBatch, filteredEntries.length]
  );
  const showBatchSelector = batchOptions.length > 1;

  const handleSelectBatch = (next: MemoryCurveBatchSelection) => {
    setHasBatchChanged(true);
    setPreferredBatch(next);
    savePreferredBatchSize(next);
  };

  const handleSelectFilter = (next: MemoryCurveSheetFilter) => {
    setHasFilterChanged(true);
    setFilter(next);
    setActiveClusterId(null);
    setVisibleCount(PAGE_SIZE);
  };

  const handleExitClusterFocus = () => {
    if (activeCluster) {
      setFilter(activeCluster.zone);
    }
    setHasFilterChanged(true);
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
    onStartPractice(targetWords, label, targetWords.length);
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
  const footerHeightReserve = footerVisible ? (showBatchSelector ? 118 : 76) : 20;

  return (
    <AdaptiveModalSheet
      ariaLabel="遗忘曲线词单"
      storageKey="ebbinghaus-memory-curve-sheet-ratio-v1"
      minRatio={0.48}
      defaultRatio={0.68}
      maxRatio={0.9}
      dismissRatio={0.32}
      zIndexClass="z-40"
      portal
      closeOnEscape
      fallbackY={14}
      onClose={onClose}
      mobileFooterClassName="fixed inset-x-0 bottom-0 z-20 will-change-transform"
      mobileFooterExitY="100%"
      mobileFooter={
        footerVisible
          ? ({ glass, entered }) => (
              <div
                className={`border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${
                  glass
                    ? 'border-black/8 bg-[#fbfcfe]/95 backdrop-blur-md dark:border-white/10 dark:bg-[#151a24]/95'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]/96 backdrop-blur-md'
                }`}
              >
                {showBatchSelector && (
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <span className="shrink-0 text-[12px] text-[var(--text-muted)] text-trim">
                      最易忘前
                    </span>
                    <BatchSizeSelector
                      options={batchOptions}
                      activeSelection={activeBatchSelection}
                      pillScopeId={pillScopeId}
                      animatePill={entered || hasBatchChanged}
                      onSelect={handleSelectBatch}
                    />
                  </div>
                )}
                <button
                  type="button"
                  onClick={handlePracticeClick}
                  className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[13.5px] font-medium text-white active:scale-[0.985] transition cursor-pointer"
                >
                  <RotateCw className="h-3.5 w-3.5 shrink-0" />
                  <span className="text-trim">
                    {isUrgentSelection
                      ? `抢救 ${practiceCount} 词`
                      : `巩固 ${practiceCount} 词`}
                  </span>
                </button>
              </div>
            )
          : undefined
      }
    >
      {({ glass, isMobile, useWebGL: useWebGLSheet, entered, mobileSheet, mobileDragProps }) => {
        const dividerClass = glass
          ? 'border-black/8 dark:border-white/10'
          : 'border-[var(--border-subtle)]';

        return (
          <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
            {/* Header + Drag Zone */}
            <div
              className={`shrink-0 border-b select-none ${
                isMobile ? 'touch-none cursor-grab active:cursor-grabbing' : ''
              } ${dividerClass}`}
              {...mobileDragProps}
            >
              {isMobile && <MobileSheetGrabHandle isNearExpanded={mobileSheet.isNearExpanded} />}

        <div className="flex items-center justify-between gap-3 px-4 pt-2 pb-3 sm:px-5 sm:py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {activeCluster && (
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${ZONE_DOT_STYLE[activeCluster.zone]}`}
                />
              )}
              <h3 className="truncate text-[16px] font-semibold leading-snug tracking-tight text-[var(--text-primary)]">
                {activeCluster ? activeCluster.label : '遗忘曲线词单'}
              </h3>
              <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11.5px] font-semibold tabular-nums text-[var(--accent)]">
                <span className="text-trim">{filteredEntries.length} 词</span>
              </span>
            </div>

            {activeCluster && (
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] leading-snug text-[var(--text-muted)]">
                <span>记忆清晰度 {activeCluster.rangeLabel}</span>
                <span aria-hidden="true" className="opacity-40">
                  ·
                </span>
                <button
                  type="button"
                  onClick={handleExitClusterFocus}
                  className="font-medium text-[var(--accent)] hover:underline cursor-pointer"
                >
                  查看全部分区
                </button>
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

      {/* Segmented Filter Bar — shown in zone overview mode; hidden when focused on a single bubble */}
      {!activeCluster && (
        <div className={`shrink-0 border-b px-4 py-2.5 sm:px-5 ${dividerClass}`}>
          <div
            role="tablist"
            aria-label="记忆状态筛选"
            className="grid grid-cols-4 gap-1 rounded-xl bg-black/[0.045] p-1 select-none dark:bg-white/[0.06]"
          >
            {filterTabs.map((tab) => {
              const active = filter === tab.id;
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
                  {active &&
                    (entered || hasFilterChanged ? (
                      <motion.span
                        layoutId={`memory-curve-sheet-tab-${pillScopeId}`}
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-lg bg-white shadow-2xs dark:bg-white/14"
                      />
                    ) : (
                      <span className="absolute inset-0 rounded-lg bg-white shadow-2xs dark:bg-white/14" />
                    ))}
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
      )}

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
          {showBatchSelector ? (
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 text-[12px] text-[var(--text-muted)] text-trim">
                最易忘前
              </span>
              <BatchSizeSelector
                options={batchOptions}
                activeSelection={activeBatchSelection}
                pillScopeId={pillScopeId}
                animatePill={entered || hasBatchChanged}
                onSelect={handleSelectBatch}
              />
            </div>
          ) : (
            <span className="text-[12px] text-[var(--text-muted)] text-trim">
              按最易忘优先
            </span>
          )}

          <button
            type="button"
            onClick={handlePracticeClick}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[13px] font-medium text-white shadow-xs hover:opacity-92 active:scale-[0.98] transition cursor-pointer"
          >
            <RotateCw className="h-3.5 w-3.5 shrink-0" />
            <span className="text-trim">
              {isUrgentSelection
                ? `抢救 ${practiceCount} 词`
                : `巩固 ${practiceCount} 词`}
            </span>
          </button>
        </div>
      )}
          </div>
        );
      }}
    </AdaptiveModalSheet>
  );
}
