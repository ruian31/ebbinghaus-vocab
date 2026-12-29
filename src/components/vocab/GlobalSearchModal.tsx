import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion } from 'motion/react';
import {
  BookPlus,
  Check,
  ChevronRight,
  Clock,
  GitBranch,
  Loader2,
  RotateCcw,
  Search,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { GlassCard } from '@/components/liquid-glass';
import { toast } from '@/components/ui/Toast';
import type { AccentType, DictBookMeta, WordItem } from '../../types/vocab';
import { db } from '../../lib/storage/db';
import { isNoBookSelected, parseActiveBookIds } from '../../lib/dicts/dictLoader';
import { estimateRetention } from '../../lib/learning/ebbinghaus';
import {
  addGlobalHitToVocab,
  clearRecentGlobalSearches,
  loadRecentGlobalSearches,
  recordRecentGlobalSearch,
  type GlobalWordSearchHit,
} from '../../lib/dicts/globalSearch';
import { refreshNestedGlass } from '../../lib/ui/motion';
import { triggerHapticImpact, triggerHapticNotification } from '../../lib/platform/native';
import { speakWord } from '../../lib/platform/speech';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { useAnchoredModal } from '../../hooks/ui/useAnchoredModal';
import { useBackInterceptor } from '../../hooks/ui/useBackInterceptor';
import { useGlassReady } from '../../hooks/ui/useGlassReady';
import { useGlobalWordSearch } from '../../hooks/vocab/useGlobalWordSearch';
import { useIsMobile } from '../../hooks/ui/useIsMobile';
import { ModalBackdrop } from '../ui/ModalBackdrop';
import { BookBadgeList } from './BookBadgeList';

interface GlobalSearchModalProps {
  catalog: DictBookMeta[];
  activeBookId: string;
  activeBookName: string;
  installedSet: Set<string>;
  accent: AccentType;
  /** 当上层查词抽屉（WordRootSheet）处于打开状态时，暂停键盘拦截 */
  suspended?: boolean;
  onLookupWord: (word: string, knownWord?: WordItem) => void;
  onWordAdded?: (word: WordItem) => void;
  onClose: () => void;
}

export function GlobalSearchModal({
  catalog,
  activeBookId,
  activeBookName,
  installedSet,
  accent,
  suspended = false,
  onLookupWord,
  onWordAdded,
  onClose,
}: GlobalSearchModalProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const useWebGLModal = glass && !isMobile;

  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    loadRecentGlobalSearches()
  );
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [mobileViewport, setMobileViewport] = useState<{ top: number; height: number } | null>(
    null
  );

  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const keyboardNavRef = useRef(false);
  const lastMousePosRef = useRef<{ x: number; y: number } | null>(null);

  const handleClose = useCallback(() => {
    if (isMobile) {
      inputRef.current?.blur();
    }
    onClose();
  }, [isMobile, onClose]);

  const localWords = useLiveQuery(() => db.words.toArray(), []) ?? [];
  const glassReady = useGlassReady(dialogRef, 180, undefined, useWebGLModal);

  useAnchoredModal({
    dialogRef,
    ready: useWebGLModal ? glassReady : true,
    fallbackY: useWebGLModal ? 0 : 12,
    disabled: isMobile,
    onEntered: () => {
      if (useWebGLModal) refreshNestedGlass(dialogRef.current);
    },
  });

  useBackInterceptor(!suspended, handleClose);

  // 移动端跟随 visualViewport 可视区域，确保结果列表始终贴合软键盘上方且不被遮挡
  useEffect(() => {
    if (!isMobile || typeof window === 'undefined') {
      setMobileViewport(null);
      return;
    }

    const syncViewport = () => {
      const vv = window.visualViewport;
      if (vv) {
        setMobileViewport({
          top: Math.max(0, Math.round(vv.offsetTop)),
          height: Math.round(vv.height),
        });
      } else {
        setMobileViewport({ top: 0, height: Math.round(window.innerHeight) });
      }
    };

    syncViewport();
    const vv = window.visualViewport;
    window.addEventListener('resize', syncViewport);
    vv?.addEventListener('resize', syncViewport);
    vv?.addEventListener('scroll', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('scroll', syncViewport);
    };
  }, [isMobile]);

  // 打开时自动聚焦输入框（preventScroll 防止移动端 WebView 尝试滚动底层文档）
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, []);

  const catalogMap = useMemo(
    () => new Map(catalog.map((b) => [b.id, b])),
    [catalog]
  );

  const activeBookSet = useMemo(() => {
    const parsed = parseActiveBookIds(activeBookId);
    if (!parsed) return new Set(installedSet);
    return new Set(parsed);
  }, [activeBookId, installedSet]);

  const noBookSelected = isNoBookSelected(activeBookId);

  const { hits, indexLoading, indexedWordCount, indexedBookCount } = useGlobalWordSearch({
    enabled: true,
    query: deferredQuery,
    localWords,
    activeBookId,
    installedSet,
    limit: 60,
  });

  // 搜索词变更时重置键盘选中项
  useEffect(() => {
    keyboardNavRef.current = false;
    setSelectedIndex(0);
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
  }, [deferredQuery]);

  // 键盘上下键切换选中项时，自动将选中行滚入可视区域
  useEffect(() => {
    if (!keyboardNavRef.current || isMobile) return;
    const container = listRef.current;
    if (!container) return;
    const row = container.querySelector<HTMLElement>(
      `[data-search-item-index="${selectedIndex}"]`
    );
    if (!row) return;

    const padding = 8;
    const containerRect = container.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();

    if (rowRect.top < containerRect.top + padding) {
      container.scrollTop += rowRect.top - (containerRect.top + padding);
    } else if (rowRect.bottom > containerRect.bottom - padding) {
      container.scrollTop += rowRect.bottom - (containerRect.bottom - padding);
    }
  }, [selectedIndex, hits.length, isMobile]);

  const handleOpenDetail = useCallback(
    (word: string, knownWord?: WordItem) => {
      const cleaned = word.trim();
      if (!cleaned) return;
      if (isMobile) {
        inputRef.current?.blur();
      }
      triggerHapticImpact('light');
      setRecentSearches(recordRecentGlobalSearch(cleaned));
      onLookupWord(cleaned, knownWord);
    },
    [isMobile, onLookupWord]
  );

  const handleAddOrLink = useCallback(
    async (hit: GlobalWordSearchHit) => {
      if (addingKey) return;
      setAddingKey(hit.key);
      try {
        const res = await addGlobalHitToVocab(hit, activeBookId);
        setRecentSearches(recordRecentGlobalSearch(hit.word));
        onWordAdded?.(res.word);
        if (res.action === 'already-active') {
          toast.info(`「${hit.word}」已在当前词书中`);
        } else if (res.action === 'restored') {
          triggerHapticNotification('success');
          toast.success(`已恢复「${hit.word}」到当前词书`);
        } else if (res.action === 'linked') {
          triggerHapticNotification('success');
          toast.success(`已将「${hit.word}」关联到当前词书（保留原有进度）`);
        } else {
          triggerHapticNotification('success');
          toast.success(
            noBookSelected
              ? `已将「${hit.word}」加入自定义生词`
              : `已将「${hit.word}」加入「${activeBookName}」`
          );
        }
      } catch {
        toast.error('加入词库失败，请稍后重试');
      } finally {
        setAddingKey(null);
      }
    },
    [addingKey, activeBookId, activeBookName, noBookSelected, onWordAdded]
  );

  const handleClearRecent = useCallback(() => {
    clearRecentGlobalSearches();
    setRecentSearches([]);
  }, []);

  const trimmedQuery = query.trim();
  const hasExactHit = useMemo(() => {
    if (!trimmedQuery) return false;
    const lower = trimmedQuery.toLowerCase();
    return hits.some((h) => h.word.toLowerCase() === lower);
  }, [hits, trimmedQuery]);

  const looksLikeEnglish = /^[a-z][a-z\-']*$/i.test(trimmedQuery);

  // 键盘导航：↑↓ 选择、Enter 打开词根与释义详情、Esc 关闭
  useEffect(() => {
    if (suspended) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        if (hits.length === 0) return;
        e.preventDefault();
        keyboardNavRef.current = true;
        setSelectedIndex((prev) => (prev + 1) % hits.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        if (hits.length === 0) return;
        e.preventDefault();
        keyboardNavRef.current = true;
        setSelectedIndex((prev) => (prev - 1 + hits.length) % hits.length);
        return;
      }
      if (e.key === 'Enter') {
        if (hits.length > 0) {
          const targetHit = hits[Math.min(selectedIndex, hits.length - 1)];
          if (targetHit) {
            e.preventDefault();
            handleOpenDetail(targetHit.word, targetHit.localWord);
          }
        } else if (trimmedQuery && looksLikeEnglish) {
          e.preventDefault();
          handleOpenDetail(trimmedQuery);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [suspended, hits, selectedIndex, trimmedQuery, looksLikeEnglish, handleOpenDetail, handleClose]);

  const showResultsBody = !isMobile || Boolean(trimmedQuery) || recentSearches.length > 0;
  const showFooter = !isMobile;

  const modalInner = (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Search Header */}
      <div
        className={`flex shrink-0 items-center gap-2.5 px-3.5 py-2.5 sm:px-5 sm:py-3.5 ${
          showResultsBody ? 'border-b border-[var(--border-subtle)]' : ''
        }`}
      >
        <Search className="h-[18px] w-[18px] shrink-0 text-[var(--accent)]" />
        <input
          ref={inputRef}
          type="text"
          enterKeyHint="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={isMobile ? '搜索单词或中文释义' : '搜索英文单词、词形或中文释义...'}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="min-w-0 flex-1 bg-transparent text-[16px] sm:text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
        />
        {indexLoading && (
          <Loader2
            aria-label="正在载入全词书索引"
            className="h-4 w-4 shrink-0 animate-spin text-[var(--accent)]"
          />
        )}
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus({ preventScroll: true });
            }}
            aria-label="清空搜索"
            title="清空输入"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-black/[0.07] text-[var(--text-secondary)] hover:text-[var(--text-primary)] dark:bg-white/[0.12] active:scale-90 transition cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        {isMobile ? (
          <button
            type="button"
            onClick={handleClose}
            aria-label="关闭跨书查词"
            className="shrink-0 pl-1 text-[13.5px] font-medium text-[var(--accent)] active:opacity-70 transition cursor-pointer"
          >
            取消
          </button>
        ) : (
          <button
            type="button"
            onClick={handleClose}
            aria-label="关闭跨书查词"
            title="关闭 (Esc)"
            className="shrink-0 rounded-md border border-[var(--border-subtle)] bg-black/[0.035] dark:bg-white/[0.06] px-2 py-1 font-mono text-[11px] leading-none text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] active:scale-95 transition cursor-pointer"
          >
            Esc
          </button>
        )}
      </div>

      {/* Results Body */}
      {showResultsBody && (
      <div
        ref={listRef}
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 py-2 sm:px-3 sm:py-3"
      >
        {!trimmedQuery ? (
          recentSearches.length > 0 ? (
            <div className="space-y-2 px-1.5 py-1 sm:px-2 sm:py-1.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-muted)]">
                  <Clock className="h-3.5 w-3.5" />
                  {isMobile ? '最近' : '最近查询'}
                </span>
                <button
                  type="button"
                  onClick={handleClearRecent}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] text-[var(--text-muted)] hover:text-rose-500 transition cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  清空
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {recentSearches.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => {
                      setQuery(term);
                      inputRef.current?.focus({ preventScroll: true });
                    }}
                    className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-3 py-1 text-[12.5px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/45 hover:text-[var(--accent)] active:scale-95 transition cursor-pointer"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="px-3 py-7 text-center text-[13px] text-[var(--text-muted)]">
              输入英文单词、词形变形或中文释义，跨全部词书即时查找
            </div>
          )
        ) : hits.length === 0 ? (
          <div className="px-3 py-6 sm:py-8 text-center space-y-2.5 sm:space-y-3">
            {indexLoading ? (
              <div className="inline-flex items-center gap-2 text-[13.5px] text-[var(--text-muted)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                <span>{isMobile ? '正在加载词书索引…' : '正在加载全部词书索引…'}</span>
              </div>
            ) : (
              <>
                <p className="text-[14px] font-medium text-[var(--text-primary)]">
                  {isMobile
                    ? `未找到「${trimmedQuery}」`
                    : `全部词书与本地词库暂未收录「${trimmedQuery}」`}
                </p>
                {(!isMobile || !looksLikeEnglish) && (
                  <p className="text-[12.5px] text-[var(--text-muted)]">
                    {looksLikeEnglish
                      ? '你可以直接打开词根拆解引擎查看构词含义，或使用 AI 拆解并加入生词本。'
                      : isMobile
                      ? '请检查拼写或换个关键词'
                      : '请检查拼写，或尝试输入更简短的英文词干 / 中文关键词。'}
                  </p>
                )}
                {looksLikeEnglish && (
                  <div className="pt-0.5 sm:pt-1">
                    <button
                      type="button"
                      onClick={() => handleOpenDetail(trimmedQuery)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[13px] font-medium text-white shadow-xs hover:opacity-92 active:scale-95 transition cursor-pointer"
                    >
                      <GitBranch className="h-3.5 w-3.5" />
                      <span>查看「{trimmedQuery}」词根与释义</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="space-y-1">
            {hits.map((hit, index) => {
              const isSelected = !isMobile && index === selectedIndex;
              const isAddingThis = addingKey === hit.key;
              const localWord = hit.localWord;

              return (
                <div
                  key={hit.key}
                  data-search-item-index={index}
                  onMouseMove={(e) => {
                    if (isMobile) return;
                    const prev = lastMousePosRef.current;
                    if (prev && prev.x === e.clientX && prev.y === e.clientY) return;
                    lastMousePosRef.current = { x: e.clientX, y: e.clientY };
                    keyboardNavRef.current = false;
                    if (selectedIndex !== index) {
                      setSelectedIndex(index);
                    }
                  }}
                  onClick={() => handleOpenDetail(hit.word, localWord)}
                  className={`group flex items-start justify-between gap-3 rounded-2xl px-3.5 py-2.5 transition-colors cursor-pointer ${
                    isSelected
                      ? glass
                        ? 'bg-black/[0.06] dark:bg-white/[0.09]'
                        : 'bg-[var(--accent-soft)]/70'
                      : glass
                      ? 'hover:bg-black/[0.045] dark:hover:bg-white/[0.06]'
                      : 'hover:bg-[var(--bg-canvas)]/75'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[15.5px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                        {hit.word}
                      </span>
                      {hit.phonetic && (
                        <span className="font-mono text-[12px] text-[var(--text-muted)]">
                          {hit.phonetic}
                        </span>
                      )}
                      {hit.matchedLemma && (
                        <span className="rounded-md bg-violet-500/12 px-1.5 py-0.5 text-[10.5px] font-medium leading-none text-violet-700 dark:text-violet-300">
                          词形还原
                        </span>
                      )}
                      {hit.wasDeletedLocally && (
                        <span className="rounded-md bg-amber-500/12 px-1.5 py-0.5 text-[10.5px] font-medium leading-none text-amber-700 dark:text-amber-300">
                          曾已删除
                        </span>
                      )}
                      {localWord && (
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-medium leading-none ${
                            localWord.status === 'mastered'
                              ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                              : localWord.status === 'learning'
                              ? 'bg-blue-500/12 text-blue-600 dark:text-blue-400'
                              : 'bg-black/[0.05] dark:bg-white/[0.08] text-[var(--text-muted)]'
                          }`}
                        >
                          {localWord.status === 'mastered'
                            ? '已掌握'
                            : localWord.status === 'learning'
                            ? `第 ${localWord.stage} 阶段 · ${estimateRetention(localWord)}%`
                            : '已加入'}
                        </span>
                      )}
                    </div>

                    <p className="truncate text-[13px] text-[var(--text-secondary)]">
                      {hit.pos ? `[${hit.pos}] ` : ''}
                      {hit.meaning}
                    </p>

                    <BookBadgeList
                      bookIds={hit.bookIds}
                      catalogMap={catalogMap}
                      activeBookSet={activeBookSet}
                      installedSet={installedSet}
                      maxVisible={isMobile ? 2 : 4}
                      compact
                      showPrefixIcon
                    />
                  </div>

                  {/* Quick Actions */}
                  <div
                    className="flex shrink-0 items-center gap-1 pt-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => void speakWord(hit.word, accent)}
                      aria-label={`朗读 ${hit.word}`}
                      title="朗读发音"
                      className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-black/[0.06] hover:text-[var(--accent)] dark:hover:bg-white/10 active:scale-90 transition cursor-pointer"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                    </button>

                    {hit.inActiveBook ? (
                      <span
                        title="已在当前词书中"
                        className="inline-flex h-7 items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 text-[11.5px] font-medium text-emerald-700 dark:text-emerald-300"
                      >
                        <Check className="h-3 w-3 shrink-0" />
                        <span className="hidden sm:inline">当前词书</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={Boolean(addingKey)}
                        onClick={() => void handleAddOrLink(hit)}
                        title={
                          hit.wasDeletedLocally
                            ? '恢复此前删除的词条与原有进度'
                            : localWord
                            ? '关联到当前正在学习的词书（保留已有进度）'
                            : '一键加入当前词书开始学习'
                        }
                        className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-2.5 text-[11.5px] font-medium text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white active:scale-95 disabled:opacity-50 transition cursor-pointer"
                      >
                        {isAddingThis ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : hit.wasDeletedLocally ? (
                          <RotateCcw className="h-3 w-3 shrink-0" />
                        ) : (
                          <BookPlus className="h-3 w-3 shrink-0" />
                        )}
                        <span>
                          {hit.wasDeletedLocally ? '恢复词条' : localWord ? '加入当前' : '加入词库'}
                        </span>
                      </button>
                    )}

                    <ChevronRight className="hidden sm:block h-4 w-4 text-[var(--text-muted)] opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 transition" />
                  </div>
                </div>
              );
            })}

            {/* 即使有模糊匹配，若用户输入了精确英文词未完全命中，仍提供直达词根引擎入口 */}
            {looksLikeEnglish && !hasExactHit && (
              <div className="pt-2 px-1">
                <button
                  type="button"
                  onClick={() => handleOpenDetail(trimmedQuery)}
                  className="flex w-full items-center justify-between rounded-xl border border-dashed border-[var(--border-strong)] px-3.5 py-2.5 text-left text-[12.5px] text-[var(--text-secondary)] hover:border-[var(--accent)]/50 hover:text-[var(--accent)] transition cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <GitBranch className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    <span>
                      {isMobile
                        ? `词根 / AI 拆解「${trimmedQuery}」`
                        : `直接用词根引擎 / AI 拆解「${trimmedQuery}」`}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 opacity-70" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      )}

      {/* Footer (桌面端展示快捷键提示与词库规模，移动端省去冗余提示条) */}
      {showFooter && (
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-4 py-2 text-[11.5px] text-[var(--text-muted)]">
        <div className="flex items-center gap-3">
          <span>↑↓ 选择</span>
          <span>Enter 查看词根与释义</span>
          <span>Esc 关闭</span>
        </div>
        {indexedWordCount > 0 && (
          <span className="shrink-0 tabular-nums">
            {indexedBookCount} 本词书 · {indexedWordCount.toLocaleString()} 词
          </span>
        )}
      </div>
      )}
    </div>
  );

  return (
    <div
      data-no-drag="true"
      data-modal-overlay="true"
      style={
        isMobile && mobileViewport
          ? {
              top: `${mobileViewport.top}px`,
              bottom: 'auto',
              height: `${mobileViewport.height}px`,
            }
          : undefined
      }
      className="fixed inset-x-0 top-0 bottom-0 z-50 flex items-start justify-center p-2.5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4 sm:pt-[9vh]"
    >
      <ModalBackdrop onClick={handleClose} />

      {useWebGLModal ? (
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="跨书全局查词"
          style={{ opacity: 0 }}
          onClick={(e) => e.stopPropagation()}
          className="relative z-10 flex w-full max-w-[660px] max-h-[min(80vh,640px)] flex-col will-change-transform"
        >
          <GlassCard
            tint={0.88}
            blur={16}
            className="flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-[26px]"
          >
            <div data-glass-skip="" className="flex min-h-0 max-h-[min(80vh,640px)] w-full flex-1 flex-col">
              {modalInner}
            </div>
          </GlassCard>
        </div>
      ) : (
        <motion.div
          ref={dialogRef}
          data-glass-skip=""
          role="dialog"
          aria-modal="true"
          aria-label="跨书全局查词"
          initial={{ opacity: 0, y: isMobile ? -12 : 10, scale: isMobile ? 1 : 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: isMobile ? -10 : 8, scale: isMobile ? 1 : 0.985 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          onClick={(e) => e.stopPropagation()}
          className={`relative z-10 flex w-full max-w-[660px] max-h-full sm:max-h-[min(82vh,640px)] flex-col overflow-hidden rounded-[20px] sm:rounded-[26px] ${
            glass
              ? 'border border-black/10 bg-white/96 shadow-[0_20px_54px_rgba(15,23,42,0.22)] dark:border-white/14 dark:bg-[#141923]/96'
              : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl'
          }`}
        >
          {modalInner}
        </motion.div>
      )}
    </div>
  );
}
