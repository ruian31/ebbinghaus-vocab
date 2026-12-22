import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AnimatePresence, motion } from 'motion/react';
import { BookMarked, Edit2, Plus, Search, Trash2, Upload, Volume2 } from 'lucide-react';
import { GlassButton, GlassTabs } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import type { AccentType, ReviewLog, WordItem, WordStatus } from '../types/vocab';
import { db, notifyLocalDataChanged } from '../lib/db';
import { isWordInBook } from '../lib/dictLoader';
import {
  buildLapsedWordsSummary,
  formatLastLapsedLabel,
  toggleLapsedTier,
  type LapsedSortMode,
  type LapsedTier,
  type LapsedTimeRange,
  type LapsedWordEntry,
} from '../lib/lapsedWords';
import { editActiveMnemonicOnWord } from '../lib/mnemonics';
import { estimateRetention } from '../lib/ebbinghaus';
import { speakWord } from '../lib/speech';
import { SPRING_SNAPPY } from '../lib/motion';
import { useLiquidGlassEnabled } from '../lib/liquidGlassMode';
import { WordFormModal } from '../components/vocab/WordFormModal';
import { ImportModal } from '../components/vocab/ImportModal';
import { LapsedWordsPanel } from '../components/vocab/LapsedWordsPanel';

type VocabFilter = 'all' | 'lapsed' | WordStatus;

export interface VocabLapsedPreset {
  categories: LapsedTier[];
  nonce: number;
}

interface VocabPageProps {
  accent: AccentType;
  activeBookId: string;
  activeBookName: string;
  lapsedPreset?: VocabLapsedPreset | null;
  onConsumeLapsedPreset?: () => void;
  onOpenBookSelector: () => void;
  onStartLapsedPractice: (words: WordItem[]) => void;
}

const PAGE_SIZE = 60;
const EMPTY_LOGS: ReviewLog[] = [];

const STATUS_TABS: Array<{ id: VocabFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'lapsed', label: '易忘词' },
  { id: 'learning', label: '复习中' },
  { id: 'new', label: '未学习' },
  { id: 'mastered', label: '已掌握' },
];

export function VocabPage({
  accent,
  activeBookId,
  activeBookName,
  lapsedPreset,
  onConsumeLapsedPreset,
  onOpenBookSelector,
  onStartLapsedPractice,
}: VocabPageProps) {
  const glass = useLiquidGlassEnabled();
  const words = useLiveQuery(() => db.words.toArray());
  const allLogs = useLiveQuery(() => db.reviewLogs.toArray(), [], EMPTY_LOGS);
  const loadingWords = words === undefined;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<VocabFilter>(() =>
    lapsedPreset ? 'lapsed' : 'all'
  );
  const [selectedLapsedTiers, setSelectedLapsedTiers] = useState<LapsedTier[]>(
    () => lapsedPreset?.categories ?? []
  );
  const [lapsedTimeRange, setLapsedTimeRange] = useState<LapsedTimeRange>('all');
  const [lapsedSortBy, setLapsedSortBy] = useState<LapsedSortMode>('severity');
  const [includeMasteredLapsed, setIncludeMasteredLapsed] = useState(false);
  const [maskLapsedMeaning, setMaskLapsedMeaning] = useState(false);
  const [revealedLapsedIds, setRevealedLapsedIds] = useState<Set<string>>(() => new Set());
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [editingWord, setEditingWord] = useState<WordItem | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const filterKey = `${activeBookId}-${filter}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  const [hasFilterChanged, setHasFilterChanged] = useState(false);

  if (prevFilterKey !== filterKey) {
    setPrevFilterKey(filterKey);
    setHasFilterChanged(true);
  }

  useEffect(() => {
    if (!lapsedPreset) return;
    setFilter('lapsed');
    setSelectedLapsedTiers(lapsedPreset.categories);
    setLapsedTimeRange('all');
    onConsumeLapsedPreset?.();
  }, [lapsedPreset, onConsumeLapsedPreset]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [
    activeBookId,
    filter,
    query,
    selectedLapsedTiers,
    lapsedTimeRange,
    lapsedSortBy,
    includeMasteredLapsed,
  ]);

  const activeWords = useMemo(
    () =>
      (words ?? [])
        .filter((w) => !w.deleted && isWordInBook(w, activeBookId))
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [words, activeBookId]
  );

  const lapsedSummary = useMemo(
    () =>
      buildLapsedWordsSummary(activeWords, allLogs, {
        categories: selectedLapsedTiers,
        timeRange: lapsedTimeRange,
        includeMastered: includeMasteredLapsed,
        sortBy: lapsedSortBy,
        query,
      }),
    [
      activeWords,
      allLogs,
      selectedLapsedTiers,
      lapsedTimeRange,
      includeMasteredLapsed,
      lapsedSortBy,
      query,
    ]
  );

  const lapsedEntryMap = useMemo(() => {
    const map = new Map<string, LapsedWordEntry>();
    for (const entry of lapsedSummary.items) {
      map.set(entry.word.id, entry);
    }
    return map;
  }, [lapsedSummary.items]);

  const filtered = useMemo(() => {
    if (filter === 'lapsed') {
      return lapsedSummary.items.map((entry) => entry.word);
    }
    const q = query.trim().toLowerCase();
    return activeWords.filter((w) => {
      if (filter !== 'all' && w.status !== filter) return false;
      if (!q) return true;
      return w.word.toLowerCase().includes(q) || w.meaning.toLowerCase().includes(q);
    });
  }, [activeWords, filter, query, lapsedSummary.items]);

  const visibleItems = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount]);

  const handleToggleLapsedMask = () => {
    setMaskLapsedMeaning((prev) => !prev);
    setRevealedLapsedIds(new Set());
  };

  const handleToggleRevealWord = (wordId: string) => {
    if (filter !== 'lapsed' || !maskLapsedMeaning) return;
    setRevealedLapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(wordId)) next.delete(wordId);
      else next.add(wordId);
      return next;
    });
  };

  const handleSaveWord = async (data: {
    word: string;
    phonetic: string;
    pos: string;
    meaning: string;
    example: string;
    exampleCn: string;
    mnemonic: string;
  }) => {
    const now = Date.now();
    if (editingWord) {
      const withMnemonic = editActiveMnemonicOnWord(editingWord, data.mnemonic, now);
      await db.words.put({
        ...withMnemonic,
        word: data.word,
        phonetic: data.phonetic,
        pos: data.pos,
        meaning: data.meaning,
        example: data.example,
        exampleCn: data.exampleCn,
        updatedAt: now,
      });
      notifyLocalDataChanged();
      setEditingWord(null);
      return;
    }
    const id = `custom-${data.word.toLowerCase().replace(/[^a-z0-9-]/g, '')}-${now}`;
    const targetBooks = activeBookId === 'all' ? ['custom'] : [activeBookId, 'custom'];
    await db.words.put({
      id,
      ...data,
      mnemonics: data.mnemonic ? [data.mnemonic] : [],
      activeMnemonicIndex: 0,
      bookIds: Array.from(new Set(targetBooks)),
      stage: 0,
      ease: 1.0,
      stabilityHours: 12,
      nextReviewAt: 0,
      lastReviewedAt: null,
      reviewCount: 0,
      lapseCount: 0,
      inSessionRetry: false,
      status: 'new',
      createdAt: now,
      updatedAt: now,
    });
    notifyLocalDataChanged();
  };

  const handleDelete = async (w: WordItem) => {
    await db.words.put({ ...w, deleted: true, updatedAt: Date.now() });
    notifyLocalDataChanged();
  };

  const handleBatchImport = async (items: WordItem[]) => {
    const targetBooks = activeBookId === 'all' ? ['custom'] : [activeBookId, 'custom'];
    const tagged = items.map((item) => ({
      ...item,
      bookIds: Array.from(new Set(targetBooks)),
    }));
    await db.words.bulkPut(tagged);
    notifyLocalDataChanged();
  };

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-5 md:px-8 md:py-7 space-y-5">
      {/* Header & Book Selector Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-tight">词库管理</h2>
          <p className="text-[12.5px] text-[var(--text-muted)]">
            当前词书：<strong className="text-[var(--text-primary)]">{activeBookName}</strong> · 共{' '}
            {loadingWords ? '—' : activeWords.length.toLocaleString()} 词
          </p>
        </div>
        {glass ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <GlassButton
              size="md"
              material="clear"
              icon={<BookMarked />}
              iconPosition="start"
              onClick={onOpenBookSelector}
            >
              切换词书
            </GlassButton>
            <GlassButton
              size="md"
              material="clear"
              icon={<Upload />}
              iconPosition="start"
              onClick={() => setShowImportModal(true)}
            >
              批量导入
            </GlassButton>
            <GlassButton
              size="md"
              material="tinted"
              icon={<Plus />}
              iconPosition="start"
              onClick={() => {
                setEditingWord(null);
                setShowAddModal(true);
              }}
              className="bg-blue-600 text-white"
            >
              新增单词
            </GlassButton>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onOpenBookSelector}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3.5 text-[13px] font-medium text-[var(--accent)] hover:opacity-90 cursor-pointer"
            >
              <BookMarked className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">切换词书</span>
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => setShowImportModal(true)}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">批量导入</span>
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => {
                setEditingWord(null);
                setShowAddModal(true);
              }}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 text-[13px] font-medium text-white hover:opacity-92 cursor-pointer"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span className="text-trim">新增单词</span>
            </motion.button>
          </div>
        )}
      </div>

      {/* Search & Status Filter */}
      {glass ? (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <GlassInput
            size="md"
            value={query}
            onValueChange={setQuery}
            start={<Search />}
            clearLabel="清空搜索"
            placeholder="搜索当前词书中的英文单词或中文释义..."
            className="w-full sm:w-auto sm:min-w-0 sm:flex-1"
          />
          <div className="max-w-full overflow-x-auto no-scrollbar self-start shrink-0">
            <GlassTabs
              aria-label="单词状态筛选"
              size="md"
              value={filter}
              onValueChange={setFilter}
              options={STATUS_TABS.map((t) => ({
                value: t.id,
                label:
                  t.id === 'lapsed' && lapsedSummary.totalUnmastered > 0
                    ? `${t.label} ${lapsedSummary.totalUnmastered}`
                    : t.label,
              }))}
            />
          </div>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索当前词书中的英文单词或中文释义..."
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2 pl-9 pr-3 text-[13.5px] outline-none focus:border-[var(--accent)]"
            />
          </div>
          <div className="max-w-full overflow-x-auto no-scrollbar self-start">
            <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 select-none whitespace-nowrap">
              {STATUS_TABS.map((tab) => {
                const active = filter === tab.id;
                const isLapseTab = tab.id === 'lapsed';
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`relative rounded-lg px-2.5 sm:px-3 py-1 text-[12.5px] font-medium transition-colors cursor-pointer ${
                      active
                        ? isLapseTab
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-[var(--accent)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="vocab-status-pill"
                        transition={SPRING_SNAPPY}
                        className={`absolute inset-0 rounded-lg ${
                          isLapseTab ? 'bg-rose-500/12' : 'bg-[var(--accent-soft)]'
                        }`}
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1">
                      <span>{tab.label}</span>
                      {isLapseTab && lapsedSummary.totalUnmastered > 0 && (
                        <span className="tabular-nums text-[11px] opacity-80">
                          {lapsedSummary.totalUnmastered}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Lapsed Words Summary & Multi-Select Practice Toolbar */}
      {filter === 'lapsed' && !loadingWords && (
        <LapsedWordsPanel
          summary={lapsedSummary}
          selectedTiers={selectedLapsedTiers}
          timeRange={lapsedTimeRange}
          sortBy={lapsedSortBy}
          includeMastered={includeMasteredLapsed}
          maskMeaning={maskLapsedMeaning}
          onToggleTier={(tier) =>
            setSelectedLapsedTiers((prev) => toggleLapsedTier(prev, tier))
          }
          onClearTiers={() => setSelectedLapsedTiers([])}
          onTimeRangeChange={setLapsedTimeRange}
          onSortByChange={setLapsedSortBy}
          onToggleIncludeMastered={() => setIncludeMasteredLapsed((v) => !v)}
          onToggleMaskMeaning={handleToggleLapsedMask}
          onStartPractice={() =>
            onStartLapsedPractice(lapsedSummary.items.map((entry) => entry.word))
          }
        />
      )}

      {/* Paginated Word List with Smooth Filter Transition */}
      <motion.div
        key={filterKey}
        initial={hasFilterChanged ? { opacity: 0, y: 5 } : false}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
        className={
          glass
            ? 'overflow-hidden rounded-[22px] border border-black/8 dark:border-white/12 bg-white/60 dark:bg-[#141822]/66 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.16),var(--card-shadow)] divide-y divide-black/6 dark:divide-white/8'
            : 'overflow-hidden rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--card-shadow)] divide-y divide-[var(--border-subtle)]'
        }
      >
        {loadingWords ? (
          <div className="min-h-[320px]" />
        ) : visibleItems.length === 0 ? (
          <div className="py-14 px-4 text-center text-[13.5px] text-[var(--text-muted)]">
            {filter === 'lapsed' && !query.trim()
              ? lapsedSummary.totalUnmastered === 0 && lapsedSummary.totalMastered === 0
                ? '当前词书还没有遗忘或模糊记录，继续保持！'
                : '当前时间范围内没有易忘词，可以切换「全部」或勾选「含已克服」查看。'
              : '没有找到匹配的单词'}
          </div>
        ) : (
          visibleItems.map((item) => {
            const lapsedEntry = lapsedEntryMap.get(item.id);
            const isMasked =
              filter === 'lapsed' && maskLapsedMeaning && !revealedLapsedIds.has(item.id);
            const showForgotBadge =
              filter === 'lapsed'
                ? Boolean(lapsedEntry && (lapsedEntry.forgotCount > 0 || lapsedEntry.fuzzyCount > 0))
                : item.lapseCount > 0 && item.status !== 'mastered';

            return (
              <div
                key={item.id}
                onClick={() => handleToggleRevealWord(item.id)}
                className={`group flex items-center justify-between gap-3 px-4 py-3.5 md:px-5 transition-colors ${
                  filter === 'lapsed' && maskLapsedMeaning ? 'cursor-pointer' : ''
                } ${
                  glass
                    ? 'hover:bg-white/45 dark:hover:bg-white/[0.045]'
                    : 'hover:bg-[var(--bg-canvas)]/55'
                }`}
              >
                <div className="min-w-0 flex-1">
                  {filter === 'lapsed' && lapsedEntry ? (
                    <>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="truncate text-[15.5px] font-semibold text-[var(--text-primary)]">
                          {item.word}
                        </span>
                        {item.phonetic && (
                          <span className="hidden sm:inline truncate font-mono text-[12px] text-[var(--text-muted)]">
                            {item.phonetic}
                          </span>
                        )}
                        {lapsedEntry.forgotCount > 0 ? (
                          <span
                            className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium leading-none tabular-nums ${
                              lapsedEntry.isStubborn
                                ? 'bg-rose-500/16 text-rose-700 dark:text-rose-300'
                                : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            忘 {lapsedEntry.forgotCount} 次
                          </span>
                        ) : (
                          <span className="shrink-0 rounded-md bg-amber-500/14 px-1.5 py-0.5 text-[11px] font-medium leading-none tabular-nums text-amber-700 dark:text-amber-300">
                            模糊 {Math.max(1, lapsedEntry.fuzzyCount)} 次
                          </span>
                        )}
                        {item.inSessionRetry ? (
                          <span className="shrink-0 rounded-md bg-amber-500/14 px-1.5 py-0.5 text-[11px] font-medium leading-none text-amber-700 dark:text-amber-300">
                            待巩固
                          </span>
                        ) : lapsedEntry.isStalled ? (
                          <span className="shrink-0 rounded-md bg-indigo-500/12 px-1.5 py-0.5 text-[11px] font-medium leading-none tabular-nums text-indigo-600 dark:text-indigo-400">
                            已学 {lapsedEntry.studiedDays} 天
                          </span>
                        ) : item.status === 'mastered' ? (
                          <span className="shrink-0 rounded-md bg-emerald-500/12 px-1.5 py-0.5 text-[11px] font-medium leading-none text-emerald-600 dark:text-emerald-400">
                            已克服
                          </span>
                        ) : null}
                      </div>

                      {isMasked ? (
                        <div className="mt-1">
                          <span className="inline-block rounded-md bg-black/[0.045] px-2 py-0.5 text-[12px] text-[var(--text-muted)] dark:bg-white/[0.07]">
                            点按显示释义
                          </span>
                        </div>
                      ) : (
                        <p className="mt-0.5 truncate text-[13px] text-[var(--text-secondary)]">
                          {item.pos ? `${item.pos} ` : ''}
                          {item.meaning}
                        </p>
                      )}

                      <p className="mt-1 text-[11.5px] tabular-nums text-[var(--text-muted)]">
                        {item.status === 'mastered'
                          ? '已掌握'
                          : `第 ${item.stage} 阶段 · 保持率 ${lapsedEntry.retention}%`}
                        {lapsedEntry.lastLapsedAt > 0
                          ? ` · ${formatLastLapsedLabel(lapsedEntry.lastLapsedAt)}`
                          : ''}
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <span className="text-[15.5px] font-semibold text-[var(--text-primary)]">
                          {item.word}
                        </span>
                        {item.phonetic && (
                          <span className="font-mono text-[12px] text-[var(--text-muted)]">
                            {item.phonetic}
                          </span>
                        )}
                        {showForgotBadge && (
                          <span className="rounded-md bg-rose-500/10 px-1.5 py-0.5 text-[11px] font-medium leading-none tabular-nums text-rose-600 dark:text-rose-400">
                            忘 {item.lapseCount} 次
                          </span>
                        )}
                        <span
                          className={
                            glass
                              ? `rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                  item.status === 'mastered'
                                    ? 'border-emerald-500/25 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                                    : item.status === 'learning'
                                    ? 'border-blue-500/25 bg-blue-500/12 text-blue-600 dark:text-blue-400'
                                    : 'border-black/8 dark:border-white/10 bg-black/[0.04] dark:bg-white/[0.06] text-[var(--text-muted)]'
                                }`
                              : `rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                                  item.status === 'mastered'
                                    ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                                    : item.status === 'learning'
                                    ? 'bg-blue-500/12 text-blue-600 dark:text-blue-400'
                                    : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                                }`
                          }
                        >
                          {item.status === 'mastered'
                            ? '已掌握'
                            : item.status === 'learning'
                            ? `第 ${item.stage} 阶段 · ${estimateRetention(item)}%`
                            : '未学习'}
                        </span>
                      </div>

                      <p className="mt-0.5 truncate text-[13px] text-[var(--text-secondary)]">
                        {item.pos ? `[${item.pos}] ` : ''}
                        {item.meaning}
                      </p>
                    </>
                  )}
                </div>

                <div
                  className="shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  {glass ? (
                    <div className="inline-flex h-8 shrink-0 items-stretch overflow-hidden rounded-full border border-black/8 dark:border-white/12 bg-white/55 dark:bg-white/[0.05] divide-x divide-black/8 dark:divide-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        onClick={() => speakWord(item.word, accent)}
                        aria-label="朗读"
                        className="flex h-full w-9 items-center justify-center pl-0.5 text-[var(--text-secondary)] hover:bg-black/8 dark:hover:bg-white/12 hover:text-[var(--accent)] transition-colors cursor-pointer"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                      </motion.button>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        onClick={() => {
                          setEditingWord(item);
                          setShowAddModal(true);
                        }}
                        aria-label="编辑"
                        className="flex h-full w-8.5 items-center justify-center text-[var(--text-secondary)] hover:bg-black/8 dark:hover:bg-white/12 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </motion.button>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        onClick={() => void handleDelete(item)}
                        aria-label="删除"
                        className="flex h-full w-9 items-center justify-center pr-0.5 text-[var(--text-secondary)] hover:bg-rose-500/18 hover:text-rose-500 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </motion.button>
                    </div>
                  ) : (
                    <div className="flex shrink-0 items-center gap-1">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.88 }}
                        onClick={() => speakWord(item.word, accent)}
                        aria-label="朗读"
                        className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)] cursor-pointer"
                      >
                        <Volume2 className="h-4 w-4" />
                      </motion.button>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.88 }}
                        onClick={() => {
                          setEditingWord(item);
                          setShowAddModal(true);
                        }}
                        aria-label="编辑"
                        className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <Edit2 className="h-4 w-4" />
                      </motion.button>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.88 }}
                        onClick={() => void handleDelete(item)}
                        aria-label="删除"
                        className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </motion.button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </motion.div>

      {filtered.length > visibleCount && (
        <div className="flex justify-center pt-1">
          {glass ? (
            <GlassButton
              size="md"
              material="clear"
              onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
            >
              加载更多（已显示 {visibleCount} / {filtered.length} 词）
            </GlassButton>
          ) : (
            <button
              type="button"
              onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
              className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              加载更多（已显示 {visibleCount} / {filtered.length} 词）
            </button>
          )}
        </div>
      )}

      <AnimatePresence>
        {showAddModal && (
          <WordFormModal
            initial={editingWord}
            onClose={() => {
              setShowAddModal(false);
              setEditingWord(null);
            }}
            onSubmit={handleSaveWord}
          />
        )}
        {showImportModal && (
          <ImportModal
            onClose={() => setShowImportModal(false)}
            onImport={handleBatchImport}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
