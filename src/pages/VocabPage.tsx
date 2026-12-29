import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AnimatePresence, motion } from 'motion/react';
import { BookMarked, Compass, Globe, Layers, Plus, Search, Upload, X } from 'lucide-react';
import { GlassButton, GlassTabs } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { toast } from '@/components/ui/Toast';
import type { AccentType, ActiveBookUnitsMap, DictBookMeta, WordItem } from '../types/vocab';
import { db, notifyLocalDataChanged } from '../lib/storage/db';
import { isNoBookSelected, isWordInBook, parseActiveBookIds } from '../lib/dicts/dictLoader';
import {
  buildStudyScopeKey,
  getBookSelectedUnitIds,
  makeWordUnitKey,
} from '../lib/dicts/bookUnits';
import {
  markWordAsMastered,
  restoreWordProgressFromSnapshot,
  unmarkWordMastered,
} from '../lib/learning/ebbinghaus';
import { triggerHapticImpact, triggerHapticNotification } from '../lib/platform/native';
import {
  buildLapsedWordsSummary,
  toggleLapsedTier,
  type LapsedSortMode,
  type LapsedTier,
  type LapsedTimeRange,
  type LapsedWordEntry,
} from '../lib/learning/lapsedWords';
import { editActiveMnemonicOnWord } from '../lib/learning/mnemonics';
import type { VocabViewSnapshot } from '../lib/ui/navigationStack';
import { SPRING_SNAPPY } from '../lib/ui/motion';
import { useLiquidGlassEnabled } from '../lib/ui/liquidGlassMode';
import { useIsMobile } from '../hooks/ui/useIsMobile';
import { useGlobalWordSearch } from '../hooks/vocab/useGlobalWordSearch';
import { WordFormModal } from '../components/vocab/WordFormModal';
import { ImportModal } from '../components/vocab/ImportModal';
import { LapsedWordsPanel } from '../components/vocab/LapsedWordsPanel';
import { VocabWordList, type VocabFilter } from '../components/vocab/VocabWordList';
import { CrossBookResultsPanel } from '../components/vocab/CrossBookResultsPanel';

export interface VocabLapsedPreset {
  categories: LapsedTier[];
  nonce: number;
}

export interface VocabRestorePreset extends VocabViewSnapshot {
  nonce: number;
}

interface VocabPageProps {
  accent: AccentType;
  intervalsHours: number[];
  activeBookId: string;
  activeBookUnits?: ActiveBookUnitsMap;
  activeBookName: string;
  catalog?: DictBookMeta[];
  installedSet?: Set<string>;
  lapsedPreset?: VocabLapsedPreset | null;
  onConsumeLapsedPreset?: () => void;
  restorePreset?: VocabRestorePreset | null;
  onConsumeRestorePreset?: () => void;
  snapshotRef?: MutableRefObject<VocabViewSnapshot | null>;
  onOpenBookSelector: () => void;
  onOpenUnitSelector?: () => void;
  onOpenPlacementTest?: (mode: 'quiz' | 'result') => void;
  onStartLapsedPractice: (words: WordItem[]) => void;
  onLookupWord?: (word: string, knownWord?: WordItem) => void;
  onWordAdded?: (word: WordItem) => void;
}

const DESKTOP_PAGE_SIZE = 60;
const MOBILE_PAGE_SIZE = 30;

const STATUS_TABS: Array<{ id: VocabFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'lapsed', label: '易忘词' },
  { id: 'learning', label: '复习中' },
  { id: 'new', label: '未学习' },
  { id: 'mastered', label: '已掌握' },
];

export const VocabPage = memo(function VocabPage({
  accent,
  intervalsHours,
  activeBookId,
  activeBookUnits,
  activeBookName,
  catalog = [],
  installedSet: installedSetProp,
  lapsedPreset,
  onConsumeLapsedPreset,
  restorePreset,
  onConsumeRestorePreset,
  snapshotRef,
  onOpenBookSelector,
  onOpenUnitSelector,
  onOpenPlacementTest,
  onStartLapsedPractice,
  onLookupWord,
  onWordAdded,
}: VocabPageProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const useWebGLChrome = glass && !isMobile;
  const pageSize = isMobile ? MOBILE_PAGE_SIZE : DESKTOP_PAGE_SIZE;

  // 单次并发读取 words 与 reviewLogs，避免首次打开页面时触发两次全列表渲染与重复统计
  const vocabData = useLiveQuery(async () => {
    const [words, logs] = await Promise.all([
      db.words.toArray(),
      db.reviewLogs.toArray(),
    ]);
    return { words, logs };
  });
  const loadingWords = vocabData === undefined;

  const [query, setQuery] = useState(() => restorePreset?.query ?? '');
  const deferredQuery = useDeferredValue(query);
  const [searchScope, setSearchScope] = useState<'book' | 'all'>(
    () => (lapsedPreset ? 'book' : restorePreset?.searchScope ?? 'book')
  );
  const [filter, setFilter] = useState<VocabFilter>(() =>
    lapsedPreset ? 'lapsed' : restorePreset?.filter ?? 'all'
  );
  const [selectedLapsedTiers, setSelectedLapsedTiers] = useState<LapsedTier[]>(() =>
    lapsedPreset ? lapsedPreset.categories : restorePreset?.selectedLapsedTiers ?? []
  );
  const [lapsedTimeRange, setLapsedTimeRange] = useState<LapsedTimeRange>(
    () => restorePreset?.lapsedTimeRange ?? 'all'
  );
  const [lapsedSortBy, setLapsedSortBy] = useState<LapsedSortMode>(
    () => restorePreset?.lapsedSortBy ?? 'severity'
  );
  const [includeMasteredLapsed, setIncludeMasteredLapsed] = useState(
    () => restorePreset?.includeMasteredLapsed ?? false
  );
  const [maskLapsedMeaning, setMaskLapsedMeaning] = useState(
    () => restorePreset?.maskLapsedMeaning ?? false
  );
  const [revealedLapsedIds, setRevealedLapsedIds] = useState<Set<string>>(() => new Set());
  const [visibleCount, setVisibleCount] = useState(() =>
    restorePreset ? Math.max(pageSize, restorePreset.visibleCount) : pageSize
  );
  const skipNextVisibleResetRef = useRef(Boolean(restorePreset && !lapsedPreset));
  const [editingWord, setEditingWord] = useState<WordItem | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const scopeKey = useMemo(
    () => buildStudyScopeKey(activeBookId, activeBookUnits),
    [activeBookId, activeBookUnits]
  );
  const filterKey = `${scopeKey}-${filter}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  const [hasFilterChanged, setHasFilterChanged] = useState(false);

  if (prevFilterKey !== filterKey) {
    setPrevFilterKey(filterKey);
    setHasFilterChanged(true);
  }

  useEffect(() => {
    if (!lapsedPreset) return;
    setSearchScope('book');
    setFilter('lapsed');
    setSelectedLapsedTiers(lapsedPreset.categories);
    setLapsedTimeRange('all');
    onConsumeLapsedPreset?.();
  }, [lapsedPreset, onConsumeLapsedPreset]);

  useEffect(() => {
    if (!restorePreset) return;
    if (!lapsedPreset) {
      skipNextVisibleResetRef.current = true;
      setFilter(restorePreset.filter);
      setQuery(restorePreset.query);
      setSearchScope(restorePreset.searchScope ?? 'book');
      setSelectedLapsedTiers([...restorePreset.selectedLapsedTiers]);
      setLapsedTimeRange(restorePreset.lapsedTimeRange);
      setLapsedSortBy(restorePreset.lapsedSortBy);
      setIncludeMasteredLapsed(restorePreset.includeMasteredLapsed);
      setMaskLapsedMeaning(restorePreset.maskLapsedMeaning);
      setVisibleCount(Math.max(pageSize, restorePreset.visibleCount));
    }
    onConsumeRestorePreset?.();
  }, [restorePreset, lapsedPreset, pageSize, onConsumeRestorePreset]);

  useEffect(() => {
    if (skipNextVisibleResetRef.current) {
      skipNextVisibleResetRef.current = false;
      return;
    }
    setVisibleCount(pageSize);
  }, [
    pageSize,
    scopeKey,
    filter,
    deferredQuery,
    selectedLapsedTiers,
    lapsedTimeRange,
    lapsedSortBy,
    includeMasteredLapsed,
  ]);

  useEffect(() => {
    if (!snapshotRef) return;
    snapshotRef.current = {
      filter,
      query,
      searchScope,
      selectedLapsedTiers,
      lapsedTimeRange,
      lapsedSortBy,
      includeMasteredLapsed,
      maskLapsedMeaning,
      visibleCount,
    };
  }, [
    snapshotRef,
    filter,
    query,
    searchScope,
    selectedLapsedTiers,
    lapsedTimeRange,
    lapsedSortBy,
    includeMasteredLapsed,
    maskLapsedMeaning,
    visibleCount,
  ]);

  const allLocalWords = vocabData?.words ?? [];
  const installedSet = useMemo(
    () => installedSetProp ?? new Set<string>(),
    [installedSetProp]
  );
  const catalogMap = useMemo(
    () => new Map(catalog.map((b) => [b.id, b])),
    [catalog]
  );
  const activeBookSet = useMemo(() => {
    const parsed = parseActiveBookIds(activeBookId);
    if (!parsed) return new Set(installedSet);
    return new Set(parsed);
  }, [activeBookId, installedSet]);

  const activeWords = useMemo(
    () =>
      allLocalWords
        .filter((w) => !w.deleted && isWordInBook(w, activeBookId, activeBookUnits))
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [allLocalWords, activeBookId, activeBookUnits]
  );

  const hasSearchQuery = Boolean(deferredQuery.trim());
  const crossBookSearch = useGlobalWordSearch({
    enabled: searchScope === 'all' || hasSearchQuery,
    query: deferredQuery,
    localWords: allLocalWords,
    activeBookId,
    installedSet,
    excludeActiveBook: searchScope === 'book',
    limit: searchScope === 'all' ? 80 : 30,
  });

  // 非「易忘词」页签搜索时避免重复重算易忘词统计
  const lapsedQuery = filter === 'lapsed' ? deferredQuery : '';

  const lapsedSummary = useMemo(
    () =>
      buildLapsedWordsSummary(activeWords, vocabData?.logs ?? [], {
        categories: selectedLapsedTiers,
        timeRange: lapsedTimeRange,
        includeMastered: includeMasteredLapsed,
        sortBy: lapsedSortBy,
        query: lapsedQuery,
      }),
    [
      activeWords,
      vocabData?.logs,
      selectedLapsedTiers,
      lapsedTimeRange,
      includeMasteredLapsed,
      lapsedSortBy,
      lapsedQuery,
    ]
  );

  const lapsedEntryMap = useMemo(() => {
    const map = new Map<string, LapsedWordEntry>();
    if (filter !== 'lapsed') return map;
    for (const entry of lapsedSummary.items) {
      map.set(entry.word.id, entry);
    }
    return map;
  }, [filter, lapsedSummary.items]);

  const filtered = useMemo(() => {
    if (filter === 'lapsed') {
      return lapsedSummary.items.map((entry) => entry.word);
    }
    const q = deferredQuery.trim().toLowerCase();
    return activeWords.filter((w) => {
      if (filter !== 'all' && w.status !== filter) return false;
      if (!q) return true;
      return w.word.toLowerCase().includes(q) || w.meaning.toLowerCase().includes(q);
    });
  }, [activeWords, filter, deferredQuery, lapsedSummary.items]);

  const visibleItems = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount]);

  const handleToggleLapsedMask = useCallback(() => {
    setMaskLapsedMeaning((prev) => !prev);
    setRevealedLapsedIds(new Set());
  }, []);

  const handleToggleRevealWord = useCallback(
    (wordId: string) => {
      if (filter !== 'lapsed' || !maskLapsedMeaning) return;
      setRevealedLapsedIds((prev) => {
        const next = new Set(prev);
        if (next.has(wordId)) next.delete(wordId);
        else next.add(wordId);
        return next;
      });
    },
    [filter, maskLapsedMeaning]
  );

  const handleEditWord = useCallback((word: WordItem) => {
    setEditingWord(word);
    setShowAddModal(true);
  }, []);

  const handleOpenAddModal = useCallback(() => {
    setEditingWord(null);
    setShowAddModal(true);
  }, []);

  const handleCloseAddModal = useCallback(() => {
    setShowAddModal(false);
    setEditingWord(null);
  }, []);

  const handleOpenImportModal = useCallback(() => {
    setShowImportModal(true);
  }, []);

  const handleCloseImportModal = useCallback(() => {
    setShowImportModal(false);
  }, []);

  const handleLoadMore = useCallback(() => {
    setVisibleCount((n) => n + pageSize);
  }, [pageSize]);

  const handleSaveWord = useCallback(
    async (data: {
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
      const selectedIds = parseActiveBookIds(activeBookId);
      const targetBooks = selectedIds ? [...selectedIds, 'custom'] : ['custom'];
      const targetUnitKeys: string[] = [];
      if (selectedIds) {
        for (const bId of selectedIds) {
          const uIds = getBookSelectedUnitIds(bId, activeBookUnits);
          if (uIds.length > 0) {
            targetUnitKeys.push(makeWordUnitKey(bId, uIds[0]));
          }
        }
      }
      await db.words.put({
        id,
        ...data,
        mnemonics: data.mnemonic ? [data.mnemonic] : [],
        activeMnemonicIndex: 0,
        bookIds: Array.from(new Set(targetBooks)),
        ...(targetUnitKeys.length > 0 ? { unitIds: targetUnitKeys } : {}),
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
    },
    [editingWord, activeBookId, activeBookUnits]
  );

  const handleToggleMasterWord = useCallback(
    async (w: WordItem) => {
      const now = Date.now();
      const wasMastered = w.status === 'mastered';
      const updated = wasMastered
        ? unmarkWordMastered(w, now)
        : markWordAsMastered(w, intervalsHours, now);

      await db.words.put(updated);
      notifyLocalDataChanged();
      if (wasMastered) {
        triggerHapticImpact('light');
      } else {
        triggerHapticNotification('success');
      }

      const undoRestore = async () => {
        const latestOnDisk = await db.words.get(w.id);
        const restored = restoreWordProgressFromSnapshot(
          w,
          latestOnDisk,
          updated.updatedAt,
          Date.now()
        );
        await db.words.put(restored);
        notifyLocalDataChanged();
        triggerHapticImpact('light');
        toast(wasMastered ? `已恢复「${w.word}」为已掌握` : `已撤销「${w.word}」的标熟`);
      };

      if (wasMastered) {
        toast(`已取消「${w.word}」的已掌握状态`, {
          description: '该词已重新回到未学习队列',
          duration: 4200,
          action: {
            label: '撤销',
            onAction: () => {
              void undoRestore();
            },
          },
        });
      } else {
        toast.success(`已标熟「${w.word}」`, {
          description: '已标记为已掌握，后续不再安排复习',
          duration: 4200,
          action: {
            label: '撤销',
            onAction: () => {
              void undoRestore();
            },
          },
        });
      }
    },
    [intervalsHours]
  );

  const handleBatchImport = useCallback(
    async (items: WordItem[]) => {
      const selectedIds = parseActiveBookIds(activeBookId);
      const targetBooks = selectedIds ? [...selectedIds, 'custom'] : ['custom'];
      const targetUnitKeys: string[] = [];
      if (selectedIds) {
        for (const bId of selectedIds) {
          const uIds = getBookSelectedUnitIds(bId, activeBookUnits);
          if (uIds.length > 0) {
            targetUnitKeys.push(makeWordUnitKey(bId, uIds[0]));
          }
        }
      }
      const tagged = items.map((item) => ({
        ...item,
        bookIds: Array.from(new Set(targetBooks)),
        ...(targetUnitKeys.length > 0 ? { unitIds: targetUnitKeys } : {}),
      }));
      await db.words.bulkPut(tagged);
      notifyLocalDataChanged();
    },
    [activeBookId, activeBookUnits]
  );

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
        {useWebGLChrome ? (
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
            {onOpenUnitSelector && (
              <GlassButton
                size="md"
                material="clear"
                icon={<Layers />}
                iconPosition="start"
                onClick={onOpenUnitSelector}
              >
                选择单元
              </GlassButton>
            )}
            <GlassButton
              size="md"
              material="clear"
              icon={<Upload />}
              iconPosition="start"
              onClick={handleOpenImportModal}
            >
              批量导入
            </GlassButton>
            <GlassButton
              size="md"
              material="tinted"
              icon={<Plus />}
              iconPosition="start"
              onClick={handleOpenAddModal}
              className="bg-blue-600 text-white"
            >
              新增单词
            </GlassButton>
          </div>
        ) : glass ? (
          /* 移动端液态玻璃模式使用纯 CSS 轻量玻璃胶囊，避免点击瞬间触发 WebGL2 DOM 快照与弹窗抢 GPU */
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenBookSelector}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-black/10 bg-white/85 px-3.5 text-[13px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_2px_8px_rgba(15,23,42,0.06)] active:scale-95 transition-transform dark:border-white/15 dark:bg-white/12 dark:text-white cursor-pointer"
            >
              <BookMarked className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <span className="text-trim">切换词书</span>
            </button>
            {onOpenUnitSelector && (
              <button
                type="button"
                onClick={onOpenUnitSelector}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-black/10 bg-white/85 px-3.5 text-[13px] font-medium text-[var(--accent)] shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_2px_8px_rgba(15,23,42,0.06)] active:scale-95 transition-transform dark:border-white/15 dark:bg-white/12 cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span className="text-trim">选择单元</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleOpenImportModal}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-black/10 bg-white/85 px-3.5 text-[13px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_2px_8px_rgba(15,23,42,0.06)] active:scale-95 transition-transform dark:border-white/15 dark:bg-white/12 dark:text-white cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">批量导入</span>
            </button>
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-blue-600 px-3.5 text-[13px] font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_4px_12px_rgba(37,99,235,0.28)] active:scale-95 transition-transform cursor-pointer"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span className="text-trim">新增单词</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenBookSelector}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3.5 text-[13px] font-medium text-[var(--accent)] hover:opacity-90 active:scale-95 transition-[opacity,transform] cursor-pointer"
            >
              <BookMarked className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">切换词书</span>
            </button>
            {onOpenUnitSelector && (
              <button
                type="button"
                onClick={onOpenUnitSelector}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-[13px] font-medium text-[var(--accent)] hover:border-[var(--accent)] active:scale-95 transition-[color,border-color,transform] cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span className="text-trim">选择单元</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleOpenImportModal}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 transition-[color,transform] cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">批量导入</span>
            </button>
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 text-[13px] font-medium text-white hover:opacity-92 active:scale-95 transition-[opacity,transform] cursor-pointer"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span className="text-trim">新增单词</span>
            </button>
          </div>
        )}
      </div>

      {/* Search, Scope Toggle & Status Filter */}
      <div className="space-y-2.5">
        {useWebGLChrome ? (
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <GlassInput
              size="md"
              value={query}
              onValueChange={setQuery}
              start={<Search />}
              clearLabel="清空搜索"
              placeholder={
                searchScope === 'all'
                  ? '在全部内置词书与本地词库中搜索英文或中文...'
                  : '搜索单词或中文释义（未命中自动跨书查找）...'
              }
              className="w-full sm:w-auto sm:min-w-0 sm:flex-1"
            />
            <div className="flex items-center gap-2 self-start shrink-0">
              <GlassTabs
                aria-label="搜索范围切换"
                size="md"
                value={searchScope}
                onValueChange={setSearchScope}
                options={[
                  { value: 'book', label: '当前词书' },
                  { value: 'all', label: '全部词书' },
                ]}
              />
            </div>
          </div>
        ) : glass ? (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  searchScope === 'all'
                    ? '在全部词书与本地词库中搜索英文或中文...'
                    : '搜索单词或中文释义（未命中自动跨书查找）...'
                }
                className="h-10 w-full rounded-full border border-black/10 bg-white/88 pl-10 pr-9 text-[16px] sm:text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] shadow-[inset_0_1px_0_rgba(255,255,255,0.65),0_2px_8px_rgba(15,23,42,0.05)] outline-none focus:border-[var(--accent)] dark:border-white/14 dark:bg-white/[0.08]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="清空搜索"
                  className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-black/[0.07] text-[var(--text-secondary)] active:scale-90 transition-transform dark:bg-white/[0.12] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div
              role="tablist"
              aria-label="搜索范围切换"
              className="inline-flex self-start shrink-0 items-center gap-1 rounded-full bg-black/[0.05] p-1 select-none whitespace-nowrap dark:bg-white/[0.08]"
            >
              {(
                [
                  { id: 'book', label: '当前词书' },
                  { id: 'all', label: '全部词书' },
                ] as const
              ).map((opt) => {
                const active = searchScope === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSearchScope(opt.id)}
                    className={`relative inline-flex h-8 items-center gap-1 rounded-full px-3 text-[12.5px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'text-[var(--accent)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="vocab-scope-pill-glass"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-full bg-white shadow-2xs dark:bg-white/15"
                      />
                    )}
                    {opt.id === 'all' && <Globe className="relative z-10 h-3.5 w-3.5" />}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  searchScope === 'all'
                    ? '在全部内置词书与本地词库中搜索英文或中文...'
                    : '搜索单词或中文释义（未命中自动跨书查找）...'
                }
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2 pl-9 pr-8 text-[16px] sm:text-[13.5px] outline-none focus:border-[var(--accent)]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="清空搜索"
                  className="absolute right-2.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
            <div
              role="tablist"
              aria-label="搜索范围切换"
              className="inline-flex self-start shrink-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 select-none whitespace-nowrap"
            >
              {(
                [
                  { id: 'book', label: '当前词书' },
                  { id: 'all', label: '全部词书' },
                ] as const
              ).map((opt) => {
                const active = searchScope === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSearchScope(opt.id)}
                    className={`relative inline-flex items-center gap-1 rounded-lg px-2.5 sm:px-3 py-1 text-[12.5px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'text-[var(--accent)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="vocab-scope-pill-classic"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-lg bg-[var(--accent-soft)]"
                      />
                    )}
                    {opt.id === 'all' && <Globe className="relative z-10 h-3.5 w-3.5" />}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {searchScope === 'book' && (
          <div className="max-w-full overflow-x-auto no-scrollbar">
            {useWebGLChrome ? (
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
            ) : glass ? (
              <div
                role="tablist"
                aria-label="单词状态筛选"
                className="inline-flex items-center gap-1 rounded-full bg-black/[0.05] p-1 select-none whitespace-nowrap dark:bg-white/[0.08]"
              >
                {STATUS_TABS.map((tab) => {
                  const active = filter === tab.id;
                  const isLapseTab = tab.id === 'lapsed';
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setFilter(tab.id)}
                      className={`relative inline-flex h-8 items-center rounded-full px-3 text-[13px] font-semibold transition-colors cursor-pointer ${
                        active
                          ? isLapseTab
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-[var(--text-primary)] dark:text-white'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="vocab-mobile-status-pill"
                          transition={SPRING_SNAPPY}
                          className="absolute inset-0 rounded-full bg-white shadow-2xs dark:bg-white/15"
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
            ) : (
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
            )}
          </div>
        )}
      </div>

      {/* Lapsed Words Summary & Multi-Select Practice Toolbar */}
      {searchScope === 'book' && filter === 'lapsed' && !loadingWords && (
        <motion.div
          initial={hasFilterChanged ? { opacity: 0, y: -4 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
        >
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
        </motion.div>
      )}

      {/* All-Books Search View OR Active Book Word List + Automatic Cross-Book Fallback */}
      {searchScope === 'all' ? (
        <CrossBookResultsPanel
          glass={glass}
          isMobile={isMobile}
          accent={accent}
          query={deferredQuery}
          activeBookId={activeBookId}
          activeBookName={activeBookName}
          catalogMap={catalogMap}
          activeBookSet={activeBookSet}
          installedSet={installedSet}
          hits={crossBookSearch.hits}
          indexLoading={crossBookSearch.indexLoading}
          indexedBookCount={crossBookSearch.indexedBookCount}
          indexedWordCount={crossBookSearch.indexedWordCount}
          variant="full"
          onLookupWord={onLookupWord}
          onWordAdded={onWordAdded}
        />
      ) : isNoBookSelected(activeBookId) &&
        !loadingWords &&
        activeWords.length === 0 &&
        !hasSearchQuery ? (
        <div
          className={`rounded-2xl border px-6 py-10 text-center ${
            glass
              ? 'border-black/8 bg-white/60 dark:border-white/12 dark:bg-white/[0.04]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
          }`}
        >
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent)]/12 text-[var(--accent)]">
            <BookMarked className="h-5 w-5" />
          </div>
          <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
            还没选词书
          </h3>
          <p className="mt-1 text-[13px] text-[var(--text-muted)]">
            选好词书后在这里查看词表，或直接切换到「全部词书」查词
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {onOpenPlacementTest && (
              <button
                type="button"
                onClick={() => onOpenPlacementTest('quiz')}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[13px] font-semibold text-white hover:opacity-92 active:scale-95 transition cursor-pointer"
              >
                <Compass className="h-3.5 w-3.5" />
                <span>测词汇量选书</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenBookSelector}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 text-[13px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] active:scale-95 transition cursor-pointer"
            >
              <BookMarked className="h-3.5 w-3.5" />
              <span>选择词书</span>
            </button>
          </div>
        </div>
      ) : hasSearchQuery && !loadingWords && filtered.length === 0 ? (
        <CrossBookResultsPanel
          glass={glass}
          isMobile={isMobile}
          accent={accent}
          query={deferredQuery}
          activeBookId={activeBookId}
          activeBookName={activeBookName}
          catalogMap={catalogMap}
          activeBookSet={activeBookSet}
          installedSet={installedSet}
          hits={crossBookSearch.hits}
          indexLoading={crossBookSearch.indexLoading}
          indexedBookCount={crossBookSearch.indexedBookCount}
          indexedWordCount={crossBookSearch.indexedWordCount}
          variant="fallback"
          onSwitchToAllBooks={() => setSearchScope('all')}
          onLookupWord={onLookupWord}
          onWordAdded={onWordAdded}
        />
      ) : (
        <>
          <VocabWordList
            glass={glass}
            isMobile={isMobile}
            accent={accent}
            filter={filter}
            filterKey={filterKey}
            hasFilterChanged={hasFilterChanged}
            loadingWords={loadingWords}
            query={deferredQuery}
            visibleItems={visibleItems}
            totalFilteredCount={filtered.length}
            visibleCount={visibleCount}
            lapsedEntryMap={lapsedEntryMap}
            lapsedTotalUnmastered={lapsedSummary.totalUnmastered}
            lapsedTotalMastered={lapsedSummary.totalMastered}
            maskLapsedMeaning={maskLapsedMeaning}
            revealedLapsedIds={revealedLapsedIds}
            onToggleRevealWord={handleToggleRevealWord}
            onLookupWord={onLookupWord}
            onToggleMasterWord={handleToggleMasterWord}
            onEditWord={handleEditWord}
            onLoadMore={handleLoadMore}
          />
          {hasSearchQuery && !loadingWords && crossBookSearch.hits.length > 0 && (
            <CrossBookResultsPanel
              glass={glass}
              isMobile={isMobile}
              accent={accent}
              query={deferredQuery}
              activeBookId={activeBookId}
              activeBookName={activeBookName}
              catalogMap={catalogMap}
              activeBookSet={activeBookSet}
              installedSet={installedSet}
              hits={crossBookSearch.hits}
              indexLoading={crossBookSearch.indexLoading}
              indexedBookCount={crossBookSearch.indexedBookCount}
              indexedWordCount={crossBookSearch.indexedWordCount}
              variant="supplement"
              onSwitchToAllBooks={() => setSearchScope('all')}
              onLookupWord={onLookupWord}
              onWordAdded={onWordAdded}
            />
          )}
        </>
      )}

      <AnimatePresence>
        {showAddModal && (
          <WordFormModal
            initial={editingWord}
            onClose={handleCloseAddModal}
            onSubmit={handleSaveWord}
          />
        )}
        {showImportModal && (
          <ImportModal
            onClose={handleCloseImportModal}
            onImport={handleBatchImport}
          />
        )}
      </AnimatePresence>
    </div>
  );
});
