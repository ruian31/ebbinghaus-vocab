import { memo, useCallback, useState } from 'react';
import {
  BookPlus,
  Check,
  GitBranch,
  Globe,
  Loader2,
  RotateCcw,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { toast } from '@/components/ui/Toast';
import type { AccentType, DictBookMeta, WordItem } from '../../types/vocab';
import { isNoBookSelected } from '../../lib/dicts/dictLoader';
import { estimateRetention } from '../../lib/learning/ebbinghaus';
import {
  addGlobalHitToVocab,
  type GlobalWordSearchHit,
} from '../../lib/dicts/globalSearch';
import { triggerHapticNotification } from '../../lib/platform/native';
import { speakWord } from '../../lib/platform/speech';
import { BookBadgeList } from './BookBadgeList';

interface CrossBookResultsPanelProps {
  glass: boolean;
  isMobile: boolean;
  accent: AccentType;
  query: string;
  activeBookId: string;
  activeBookName: string;
  catalogMap: Map<string, DictBookMeta>;
  activeBookSet: Set<string>;
  installedSet: Set<string>;
  hits: GlobalWordSearchHit[];
  indexLoading: boolean;
  indexedBookCount: number;
  indexedWordCount: number;
  /** full: 全部词书搜索主视图; fallback: 当前词书无命中时的自动跨书兜底; supplement: 当前词书有部分命中时的补充提示 */
  variant: 'full' | 'fallback' | 'supplement';
  onSwitchToAllBooks?: () => void;
  onLookupWord?: (word: string, knownWord?: WordItem) => void;
  onWordAdded?: (word: WordItem) => void;
}

export const CrossBookResultsPanel = memo(function CrossBookResultsPanel({
  glass,
  isMobile,
  accent,
  query,
  activeBookId,
  activeBookName,
  catalogMap,
  activeBookSet,
  installedSet,
  hits,
  indexLoading,
  indexedBookCount,
  indexedWordCount,
  variant,
  onSwitchToAllBooks,
  onLookupWord,
  onWordAdded,
}: CrossBookResultsPanelProps) {
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const trimmed = query.trim();
  const looksLikeEnglish = /^[a-z][a-z\-']*$/i.test(trimmed);
  const noBookSelected = isNoBookSelected(activeBookId);

  const displayHits = variant === 'supplement' ? hits.slice(0, 5) : hits;

  const handleAddOrLink = useCallback(
    async (hit: GlobalWordSearchHit) => {
      if (addingKey) return;
      setAddingKey(hit.key);
      try {
        const res = await addGlobalHitToVocab(hit, activeBookId);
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

  const containerClass = glass
    ? 'overflow-hidden rounded-[22px] border border-black/8 dark:border-white/12 bg-white/94 dark:bg-[#151a24]/94 md:bg-white/60 md:dark:bg-[#141822]/66 md:backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.16),var(--card-shadow)]'
    : 'overflow-hidden rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--card-shadow)]';

  if (variant === 'full' && !trimmed) {
    return (
      <div className={`${containerClass} px-6 py-12 text-center space-y-2.5`}>
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent)]/12 text-[var(--accent)]">
          <Globe className="h-5 w-5" />
        </div>
        <h3 className="text-[15.5px] font-semibold text-[var(--text-primary)]">
          跨全部词书一次查词
        </h3>
        <p className="mx-auto max-w-md text-[13px] leading-relaxed text-[var(--text-muted)]">
          在上方输入任意英文单词、词形变形或中文释义，直接检索全部{' '}
          {indexedBookCount > 0 ? indexedBookCount : Math.max(catalogMap.size, 35)} 本词书
          {indexedWordCount > 0 ? `（${indexedWordCount.toLocaleString()} 去重词条）` : ''}
          与本地词库，直接展示单词归属哪些词书，无需一本本切换。
        </p>
      </div>
    );
  }

  return (
    <div className={containerClass}>
      {/* Banner Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/6 dark:border-white/8 px-4 py-3 md:px-5 bg-[var(--accent-soft)]/35">
        <div className="flex min-w-0 items-center gap-2 text-[12.5px] font-medium text-[var(--text-primary)]">
          {indexLoading ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent)]" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
          )}
          <span className="truncate">
            {variant === 'fallback'
              ? indexLoading
                ? `当前词书未找到「${trimmed}」，正在检索全部词书…`
                : hits.length > 0
                ? hits.some((h) => h.wasDeletedLocally)
                  ? `当前词书未显示「${trimmed}」，在内置词库中找到 ${hits.length} 个词条（可直接恢复或加入）`
                  : `当前词书未收录「${trimmed}」，已在其他词书中找到 ${hits.length} 个结果`
                : `当前词书与其他内置词书均未收录「${trimmed}」`
              : variant === 'supplement'
              ? `其他词书中还有 ${hits.length} 个相关词条`
              : indexLoading
              ? '正在加载全部词书索引…'
              : `全词库共找到 ${hits.length} 个匹配词条`}
          </span>
        </div>

        {onSwitchToAllBooks && variant !== 'full' && hits.length > 0 && (
          <button
            type="button"
            onClick={onSwitchToAllBooks}
            className="shrink-0 rounded-full border border-[var(--accent)]/35 bg-[var(--bg-surface)]/80 px-2.5 py-1 text-[11.5px] font-medium text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white active:scale-95 transition cursor-pointer"
          >
            切到全部词书视图
          </button>
        )}
      </div>

      {/* Results List */}
      {displayHits.length === 0 ? (
        <div className="py-10 px-4 text-center space-y-3">
          {indexLoading ? (
            <div className="inline-flex items-center gap-2 text-[13px] text-[var(--text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              <span>正在加载全词书跨书索引…</span>
            </div>
          ) : (
            <>
              <p className="text-[13.5px] text-[var(--text-muted)]">
                全部内置词书与本地词库中暂未找到「{trimmed}」
              </p>
              {looksLikeEnglish && onLookupWord && (
                <button
                  type="button"
                  onClick={() => onLookupWord(trimmed)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[13px] font-medium text-white shadow-xs hover:opacity-92 active:scale-95 transition cursor-pointer"
                >
                  <GitBranch className="h-3.5 w-3.5" />
                  <span>用词根引擎 / AI 拆解「{trimmed}」</span>
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="divide-y divide-black/6 dark:divide-white/8">
          {displayHits.map((hit) => {
            const localWord = hit.localWord;
            const isAddingThis = addingKey === hit.key;

            return (
              <div
                key={hit.key}
                className={`group flex items-start justify-between gap-3 px-4 py-3.5 md:px-5 transition-colors ${
                  glass
                    ? 'hover:bg-white/45 dark:hover:bg-white/[0.045]'
                    : 'hover:bg-[var(--bg-canvas)]/55'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    {onLookupWord ? (
                      <button
                        type="button"
                        onClick={() => onLookupWord(hit.word, localWord)}
                        title="点击查看词根词缀、同根词与详细释义"
                        className="text-left text-[15.5px] font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline decoration-dashed underline-offset-4 transition-colors cursor-pointer"
                      >
                        {hit.word}
                      </button>
                    ) : (
                      <span className="text-[15.5px] font-semibold text-[var(--text-primary)]">
                        {hit.word}
                      </span>
                    )}

                    {hit.phonetic && (
                      <span className="font-mono text-[12px] text-[var(--text-muted)]">
                        {hit.phonetic}
                      </span>
                    )}

                    {hit.matchedLemma && (
                      <span className="rounded-md bg-violet-500/12 px-1.5 py-0.5 text-[11px] font-medium leading-none text-violet-700 dark:text-violet-300">
                        词形还原
                      </span>
                    )}

                    {hit.wasDeletedLocally && (
                      <span className="rounded-md bg-amber-500/12 px-1.5 py-0.5 text-[11px] font-medium leading-none text-amber-700 dark:text-amber-300">
                        曾已删除
                      </span>
                    )}

                    {localWord && (
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium leading-none ${
                          localWord.status === 'mastered'
                            ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                            : localWord.status === 'learning'
                            ? 'bg-blue-500/12 text-blue-600 dark:text-blue-400'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                        }`}
                      >
                        {localWord.status === 'mastered'
                          ? '已掌握'
                          : localWord.status === 'learning'
                          ? `第 ${localWord.stage} 阶段 · ${estimateRetention(localWord)}%`
                          : '未学习'}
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
                    maxVisible={isMobile ? 3 : 5}
                    compact
                    showPrefixIcon
                  />
                </div>

                <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() => void speakWord(hit.word, accent)}
                    aria-label={`朗读 ${hit.word}`}
                    title="朗读发音"
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-black/8 dark:border-white/12 bg-white/60 dark:bg-white/[0.05] text-[var(--text-secondary)] hover:text-[var(--accent)] active:scale-90 transition cursor-pointer"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                  </button>

                  {hit.inActiveBook ? (
                    <span className="inline-flex h-8 items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 text-[11.5px] font-medium text-emerald-700 dark:text-emerald-300">
                      <Check className="h-3.5 w-3.5 shrink-0" />
                      <span>当前词书</span>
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
                          ? '关联到当前词书（保留原学习进度）'
                          : '一键加入词库开始艾宾浩斯复习'
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--accent)] px-3 text-[12px] font-medium text-white shadow-xs hover:opacity-92 active:scale-95 disabled:opacity-50 transition cursor-pointer"
                    >
                      {isAddingThis ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : hit.wasDeletedLocally ? (
                        <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <BookPlus className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>
                        {hit.wasDeletedLocally ? '恢复词条' : localWord ? '加入当前' : '加入词库'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
