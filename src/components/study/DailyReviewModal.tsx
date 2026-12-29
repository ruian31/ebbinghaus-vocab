import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion } from 'motion/react';
import { ChevronDown, Eye, EyeOff, Lightbulb, Search, Volume2, X } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import type { AccentType, ReviewLog, WordItem } from '../../types/vocab';
import { db } from '../../lib/storage/db';
import {
  buildDailyReviewSummary,
  filterDailyReviewItems,
  formatDailyReviewDateLabel,
  formatReviewedTime,
  getStudyDayRangeFromDateKey,
  type DailyReviewFilter,
  type DailyStudiedWordItem,
} from '../../lib/learning/dailyReview';
import { estimateRetention, getDateKey, getStudyDayStart } from '../../lib/learning/ebbinghaus';
import { getActiveMnemonicIndex, getWordMnemonics } from '../../lib/learning/mnemonics';
import { isSpeechMatching, speakExample, speakWord, stopSpeaking } from '../../lib/platform/speech';
import { SPRING_SNAPPY } from '../../lib/ui/motion';
import { AdaptiveModalSheet, MobileSheetGrabHandle } from '../ui/AdaptiveModalSheet';
import { SpeakingWaveIcon, useSpeechPlaybackState } from '../ui/SpeakingWaveIcon';

interface DailyReviewModalProps {
  /** 指定要查看的学习日 YYYY-MM-DD；省略则默认查看今天 */
  dateKey?: string;
  /** 打开时默认选中的筛选标签（例如从热力图「难背度」视角点击进入「忘过」） */
  initialFilter?: DailyReviewFilter;
  accent: AccentType;
  onClose: () => void;
}

const PAGE_SIZE = 40;

export function DailyReviewModal({
  dateKey,
  initialFilter = 'all',
  accent,
  onClose,
}: DailyReviewModalProps) {
  const speechState = useSpeechPlaybackState();
  const pillScopeId = useId();

  const targetDateKey = useMemo(
    () => dateKey || getDateKey(getStudyDayStart()),
    [dateKey]
  );

  // 按 reviewedAt / dateKey 索引精准查询当日日志，再按 wordId bulkGet，避免全表扫描
  const queried = useLiveQuery(async () => {
    const range = getStudyDayRangeFromDateKey(targetDateKey);
    const [byTime, byKey] = range
      ? await Promise.all([
          db.reviewLogs.where('reviewedAt').between(range.start, range.end, true, false).toArray(),
          db.reviewLogs.where('dateKey').equals(targetDateKey).toArray(),
        ])
      : [[], await db.reviewLogs.where('dateKey').equals(targetDateKey).toArray()];

    const logMap = new Map<string, ReviewLog>();
    for (const l of byTime) logMap.set(l.id, l);
    for (const l of byKey) logMap.set(l.id, l);
    const logs = Array.from(logMap.values()).filter((l) => !l.deleted);

    const wordIds = Array.from(new Set(logs.map((l) => l.wordId)));
    const fetched = wordIds.length > 0 ? await db.words.bulkGet(wordIds) : [];
    const words = fetched.filter((w): w is WordItem => Boolean(w && !w.deleted));

    return { words, logs };
  }, [targetDateKey]);

  const loading = queried === undefined;
  const [filter, setFilter] = useState<DailyReviewFilter>(initialFilter);
  const [hasFilterChanged, setHasFilterChanged] = useState(false);
  const [query, setQuery] = useState('');
  const [maskMeaning, setMaskMeaning] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
  }, [filter, query, targetDateKey]);

  const handleSelectFilter = (next: DailyReviewFilter) => {
    if (next === filter) return;
    setHasFilterChanged(true);
    setFilter(next);
  };

  const summary = useMemo(
    () =>
      buildDailyReviewSummary(queried?.words ?? [], queried?.logs ?? [], {
        dateKey: targetDateKey,
      }),
    [queried, targetDateKey]
  );

  const filteredItems = useMemo(
    () => filterDailyReviewItems(summary.items, filter, query),
    [summary.items, filter, query]
  );

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount]
  );

  const dateLabel = useMemo(
    () => formatDailyReviewDateLabel(summary.dateKey),
    [summary.dateKey]
  );

  const handleToggleMask = () => {
    setMaskMeaning((prev) => !prev);
    setRevealedIds(new Set());
  };

  const handleRowClick = (item: DailyStudiedWordItem, hasDetails: boolean) => {
    if (maskMeaning) {
      setRevealedIds((prev) => {
        const next = new Set(prev);
        if (next.has(item.word.id)) {
          next.delete(item.word.id);
        } else {
          next.add(item.word.id);
        }
        return next;
      });
      return;
    }
    if (!hasDetails) return;
    setExpandedId((prev) => (prev === item.word.id ? null : item.word.id));
  };

  const filterTabs: Array<{ id: DailyReviewFilter; label: string; count: number }> = [
    { id: 'all', label: '全部', count: summary.totalWords },
    { id: 'lapsed', label: '忘过', count: summary.lapsedWordsCount },
    { id: 'new', label: '新学', count: summary.newWordsCount },
    { id: 'review', label: '复习', count: summary.reviewWordsCount },
  ];

  const showSearch = summary.totalWords >= 10 || query.length > 0;
  const titleText = summary.isToday ? '今日学习复盘' : `${dateLabel} 复盘`;

  return (
    <AdaptiveModalSheet
      ariaLabel={titleText}
      storageKey="ebbinghaus-daily-review-sheet-ratio-v1"
      minRatio={0.45}
      defaultRatio={0.66}
      maxRatio={0.88}
      dismissRatio={0.32}
      zIndexClass="z-[60]"
      closeOnEscape
      onClose={onClose}
    >
      {({ glass, isMobile, useWebGL, entered, mobileSheet, mobileDragProps }) => (
        <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
          {/* Draggable Grab Handle + Header Zone on Mobile */}
          <div
            {...mobileDragProps}
            className={`shrink-0 border-b select-none ${
              isMobile ? 'touch-none cursor-grab active:cursor-grabbing' : ''
            } ${glass ? 'border-black/8 dark:border-white/10' : 'border-[var(--border-subtle)]'}`}
          >
            {isMobile && <MobileSheetGrabHandle isNearExpanded={mobileSheet.isNearExpanded} />}

        {/* Header Row */}
        <div className="flex items-center justify-between gap-3 px-4 pt-2 pb-3 sm:px-5 sm:py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-[16px] font-semibold leading-snug tracking-tight text-[var(--text-primary)]">
                {titleText}
              </h3>
              {!loading && summary.totalWords > 0 && (
                <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11.5px] font-semibold tabular-nums text-[var(--accent)]">
                  {summary.totalWords} 词
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[12px] leading-snug text-[var(--text-muted)] tabular-nums">
              {loading
                ? '正在读取学习记录...'
                : summary.totalWords > 0
                ? `${summary.dateKey} · 新学 ${summary.newWordsCount} · 复习 ${summary.reviewWordsCount}${
                    summary.lapsedWordsCount > 0 ? ` · 忘过 ${summary.lapsedWordsCount}` : ''
                  }`
                : `${summary.dateKey} · 暂无学习记录`}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {!loading && summary.totalWords > 0 && (
              <button
                type="button"
                onClick={handleToggleMask}
                title={maskMeaning ? '显示全部中文释义' : '遮住中文释义自测'}
                className={`inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium transition-colors cursor-pointer ${
                  maskMeaning
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : 'bg-black/[0.05] text-[var(--text-secondary)] hover:bg-black/[0.09] hover:text-[var(--text-primary)] dark:bg-white/[0.08] dark:hover:bg-white/[0.13]'
                }`}
              >
                {maskMeaning ? (
                  <>
                    <Eye className="h-3.5 w-3.5 shrink-0" />
                    <span>显义</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="h-3.5 w-3.5 shrink-0" />
                    <span>遮义</span>
                  </>
                )}
              </button>
            )}

            {useWebGL ? (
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
      </div>

      {/* Animated Segmented Filter + Optional Search */}
      {!loading && summary.totalWords > 0 && (
        <div
          className={`shrink-0 space-y-2.5 border-b px-4 py-2.5 sm:px-5 ${
            glass ? 'border-black/8 dark:border-white/10' : 'border-[var(--border-subtle)]'
          }`}
        >
          <div
            role="tablist"
            aria-label="复盘词条筛选"
            className="grid grid-cols-4 gap-1 rounded-xl bg-black/[0.045] p-1 select-none dark:bg-white/[0.06]"
          >
            {filterTabs.map((tab) => {
              const active = filter === tab.id;
              const isLapse = tab.id === 'lapsed';
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSelectFilter(tab.id)}
                  className={`relative flex h-7 items-center justify-center gap-1 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                    active
                      ? isLapse
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-[var(--text-primary)] dark:text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {active &&
                    (entered || hasFilterChanged ? (
                      <motion.span
                        layoutId={`daily-review-filter-pill-${pillScopeId}`}
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-lg bg-white shadow-2xs dark:bg-white/14"
                      />
                    ) : (
                      <span className="absolute inset-0 rounded-lg bg-white shadow-2xs dark:bg-white/14" />
                    ))}
                  <span className="relative z-10">{tab.label}</span>
                  <span
                    className={`relative z-10 tabular-nums text-[11px] ${
                      active ? 'opacity-80' : 'opacity-60'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {showSearch && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="筛选单词或中文释义..."
                className="h-8.5 w-full rounded-xl bg-black/[0.045] pl-8.5 pr-8 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:ring-2 focus:ring-[var(--accent)]/35 dark:bg-white/[0.06]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="清空搜索"
                  className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Breathable Minimalist Word List */}
      <div
        ref={listRef}
        style={
          isMobile
            ? {
                paddingBottom: `calc(${mobileSheet.bottomScrollPad}px + max(1rem, env(safe-area-inset-bottom)))`,
                contain: 'layout style',
              }
            : undefined
        }
        className="scroll-stable min-h-0 flex-1 overflow-y-auto overscroll-contain sm:pb-4"
      >
        {loading ? (
          <div className="flex h-40 items-center justify-center text-[13px] text-[var(--text-muted)]">
            正在加载...
          </div>
        ) : summary.totalWords === 0 ? (
          <div className="px-6 py-14 text-center space-y-1.5">
            <p className="text-[14px] font-medium text-[var(--text-secondary)]">
              {summary.isToday ? '今天还没有背词记录' : '这一天没有学习记录'}
            </p>
            <p className="text-[12.5px] leading-relaxed text-[var(--text-muted)]">
              {summary.isToday
                ? '完成任意一张卡片评分后，这里会自动汇总今日背过的单词。'
                : '可以在统计页热力图中点击其他有颜色的日期查看当日复盘。'}
            </p>
          </div>
        ) : (
          <motion.div
            key={filter}
            initial={hasFilterChanged ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          >
            {visibleItems.length === 0 ? (
              <div className="px-6 py-12 text-center text-[13px] text-[var(--text-muted)]">
                {filter === 'lapsed' && !query.trim()
                  ? '当天没有点过「忘记」或「模糊」的词，掌握得很稳！'
                  : '没有找到匹配的单词'}
              </div>
            ) : (
              <>
                <div className="divide-y divide-[var(--border-subtle)]/80">
                  {visibleItems.map((item) => {
                    const isMeaningHidden = maskMeaning && !revealedIds.has(item.word.id);
                    const mnemonics = getWordMnemonics(item.word);
                    const activeMnemonic = mnemonics[getActiveMnemonicIndex(item.word)] || '';
                    const hasDetails = Boolean(item.word.example || activeMnemonic);
                    const isExpanded = !maskMeaning && expandedId === item.word.id;

                    return (
                      <div
                        key={item.word.id}
                        onClick={() => handleRowClick(item, hasDetails)}
                        className={`px-4 py-3 sm:px-5 transition-colors ${
                          maskMeaning || hasDetails
                            ? 'cursor-pointer hover:bg-black/[0.025] active:bg-black/[0.04] dark:hover:bg-white/[0.035] dark:active:bg-white/[0.055]'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2.5">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="truncate text-[15px] font-semibold text-[var(--text-primary)]">
                                {item.word.word}
                              </span>
                              {item.word.phonetic && (
                                <span className="hidden sm:inline truncate font-mono text-[11.5px] text-[var(--text-muted)]">
                                  {item.word.phonetic}
                                </span>
                              )}
                              {item.isNewToday && (
                                <span className="shrink-0 rounded bg-indigo-500/12 px-1.5 py-0.5 text-[10px] font-medium leading-none text-indigo-600 dark:text-indigo-400">
                                  新
                                </span>
                              )}
                              {item.masteredToday ? (
                                <span className="shrink-0 rounded bg-emerald-500/14 px-1.5 py-0.5 text-[10.5px] font-medium leading-none text-emerald-600 dark:text-emerald-400">
                                  已标熟
                                </span>
                              ) : item.stillInRetry ? (
                                <span className="shrink-0 rounded bg-amber-500/14 px-1.5 py-0.5 text-[10.5px] font-medium leading-none text-amber-700 dark:text-amber-300">
                                  待巩固
                                </span>
                              ) : item.forgotCountToday > 0 ? (
                                <span className="shrink-0 rounded bg-rose-500/12 px-1.5 py-0.5 text-[10.5px] font-medium leading-none text-rose-600 dark:text-rose-400">
                                  忘过{item.forgotCountToday > 1 ? ` ×${item.forgotCountToday}` : ''}
                                </span>
                              ) : item.fuzzyCountToday > 0 ? (
                                <span className="shrink-0 rounded bg-amber-500/14 px-1.5 py-0.5 text-[10.5px] font-medium leading-none text-amber-700 dark:text-amber-300">
                                  模糊
                                </span>
                              ) : null}
                            </div>

                            {isMeaningHidden ? (
                              <div className="mt-1">
                                <span className="inline-block rounded-md bg-black/[0.045] px-2 py-0.5 text-[12px] text-[var(--text-muted)] dark:bg-white/[0.07]">
                                  点按显示释义
                                </span>
                              </div>
                            ) : (
                              <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-[var(--text-secondary)]">
                                {item.word.pos ? `${item.word.pos} ` : ''}
                                {item.word.meaning}
                              </p>
                            )}
                          </div>

                          <div
                            className="flex shrink-0 items-center gap-0.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {(() => {
                              const isSpeakingItemWord = isSpeechMatching(
                                speechState,
                                'word',
                                item.word.word
                              );
                              return (
                                <button
                                  type="button"
                                  onClick={() =>
                                    isSpeakingItemWord
                                      ? stopSpeaking()
                                      : speakWord(item.word.word, accent)
                                  }
                                  aria-label={
                                    isSpeakingItemWord
                                      ? `停止朗读 ${item.word.word}`
                                      : `朗读 ${item.word.word}`
                                  }
                                  title={isSpeakingItemWord ? '停止朗读' : '朗读发音'}
                                  className={`flex h-8 w-8 items-center justify-center rounded-full hover:bg-black/[0.06] active:scale-90 transition-[background-color,color,transform] dark:hover:bg-white/[0.08] cursor-pointer ${
                                    isSpeakingItemWord
                                      ? 'text-[var(--accent)]'
                                      : 'text-[var(--text-muted)] hover:text-[var(--accent)]'
                                  }`}
                                >
                                  {isSpeakingItemWord ? (
                                    <SpeakingWaveIcon className="h-3.5 w-3.5" />
                                  ) : (
                                    <Volume2 className="h-4 w-4" />
                                  )}
                                </button>
                              );
                            })()}
                            {!maskMeaning && hasDetails && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedId((prev) =>
                                    prev === item.word.id ? null : item.word.id
                                  )
                                }
                                aria-label={isExpanded ? '收起例句与助记' : '展开例句与助记'}
                                className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)]/70 hover:bg-black/[0.06] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.08] cursor-pointer"
                              >
                                <ChevronDown
                                  className={`h-3.5 w-3.5 transition-transform duration-150 ${
                                    isExpanded ? 'rotate-180' : ''
                                  }`}
                                />
                              </button>
                            )}
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="mt-2.5 space-y-2 rounded-xl bg-black/[0.03] px-3 py-2.5 dark:bg-white/[0.045]">
                            {item.word.phonetic && (
                              <p className="sm:hidden font-mono text-[11.5px] text-[var(--text-muted)]">
                                {item.word.phonetic}
                              </p>
                            )}
                            {item.word.example && (() => {
                              const isSpeakingItemExample = isSpeechMatching(
                                speechState,
                                'example',
                                item.word.example
                              );
                              return (
                                <div className="space-y-0.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      isSpeakingItemExample
                                        ? stopSpeaking()
                                        : speakExample(item.word.example, accent)
                                    }
                                    title={isSpeakingItemExample ? '点击停止朗读' : '点击朗读例句'}
                                    aria-label={
                                      isSpeakingItemExample
                                        ? '停止朗读例句'
                                        : `朗读例句：${item.word.example}`
                                    }
                                    aria-pressed={isSpeakingItemExample}
                                    className="group flex max-w-full items-start gap-1.5 py-0.5 text-left transition-opacity active:opacity-75 cursor-pointer"
                                  >
                                    {isSpeakingItemExample ? (
                                      <SpeakingWaveIcon className="mt-[3px] h-3.5 w-3.5 text-[var(--accent)]" />
                                    ) : (
                                      <Volume2 className="mt-[3px] h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] group-hover:text-[var(--accent)] transition-colors" />
                                    )}
                                    <span
                                      className={`text-[12.5px] italic leading-relaxed transition-colors ${
                                        isSpeakingItemExample
                                          ? 'text-[var(--accent)]'
                                          : 'text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]'
                                      }`}
                                    >
                                      {item.word.example}
                                    </span>
                                  </button>
                                  {item.word.exampleCn && (
                                    <p className="pl-5 text-[12px] leading-snug text-[var(--text-muted)]">
                                      {item.word.exampleCn}
                                    </p>
                                  )}
                                </div>
                              );
                            })()}
                            {activeMnemonic && (
                              <div className="flex items-start gap-1.5 rounded-lg bg-amber-500/[0.09] px-2.5 py-1.5 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                                <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                                <span>{activeMnemonic}</span>
                              </div>
                            )}
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                              <span>
                                {item.word.status === 'mastered'
                                  ? '已掌握'
                                  : item.word.status === 'learning'
                                  ? `第 ${item.word.stage} 阶段 · 保持率 ${estimateRetention(item.word)}%`
                                  : '未学习'}
                              </span>
                              <span>· 评分 {item.reviewCountToday} 次</span>
                              {item.lastReviewedAt > 0 && (
                                <span>· {formatReviewedTime(item.lastReviewedAt)}</span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {filteredItems.length > visibleCount && (
                  <div className="flex justify-center py-3">
                    <button
                      type="button"
                      onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                      className="rounded-full bg-black/[0.05] px-4 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-black/[0.09] hover:text-[var(--text-primary)] dark:bg-white/[0.08] dark:hover:bg-white/[0.13] cursor-pointer"
                    >
                      显示更多（{visibleCount} / {filteredItems.length}）
                    </button>
                  </div>
                )}
              </>
            )}
          </motion.div>
        )}
      </div>
    </div>
      )}
    </AdaptiveModalSheet>
  );
}
