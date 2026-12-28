import { memo } from 'react';
import { motion } from 'motion/react';
import { CheckCheck, Edit2, RotateCcw, Trash2, Volume2 } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import type { AccentType, WordItem, WordStatus } from '../../types/vocab';
import { formatLastLapsedLabel, type LapsedWordEntry } from '../../lib/lapsedWords';
import { estimateRetention } from '../../lib/ebbinghaus';
import { speakWord } from '../../lib/speech';

export type VocabFilter = 'all' | 'lapsed' | WordStatus;

interface VocabWordListProps {
  glass: boolean;
  isMobile: boolean;
  accent: AccentType;
  filter: VocabFilter;
  filterKey: string;
  hasFilterChanged: boolean;
  loadingWords: boolean;
  query: string;
  visibleItems: WordItem[];
  totalFilteredCount: number;
  visibleCount: number;
  lapsedEntryMap: Map<string, LapsedWordEntry>;
  lapsedTotalUnmastered: number;
  lapsedTotalMastered: number;
  maskLapsedMeaning: boolean;
  revealedLapsedIds: Set<string>;
  onToggleRevealWord: (wordId: string) => void;
  onLookupWord?: (word: string, knownWord?: WordItem) => void;
  onToggleMasterWord: (word: WordItem) => void;
  onEditWord: (word: WordItem) => void;
  onDeleteWord: (word: WordItem) => void;
  onLoadMore: () => void;
}

export const VocabWordList = memo(function VocabWordList({
  glass,
  isMobile,
  accent,
  filter,
  filterKey,
  hasFilterChanged,
  loadingWords,
  query,
  visibleItems,
  totalFilteredCount,
  visibleCount,
  lapsedEntryMap,
  lapsedTotalUnmastered,
  lapsedTotalMastered,
  maskLapsedMeaning,
  revealedLapsedIds,
  onToggleRevealWord,
  onLookupWord,
  onToggleMasterWord,
  onEditWord,
  onDeleteWord,
  onLoadMore,
}: VocabWordListProps) {
  const useWebGLChrome = glass && !isMobile;

  return (
    <>
      <motion.div
        key={filterKey}
        initial={hasFilterChanged ? { opacity: 0, y: 5 } : false}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
        style={{ contain: 'layout style' }}
        className={
          glass
            ? 'overflow-hidden rounded-[22px] border border-black/8 dark:border-white/12 bg-white/94 dark:bg-[#151a24]/94 md:bg-white/60 md:dark:bg-[#141822]/66 md:backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.16),var(--card-shadow)] divide-y divide-black/6 dark:divide-white/8'
            : 'overflow-hidden rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--card-shadow)] divide-y divide-[var(--border-subtle)]'
        }
      >
        {loadingWords ? (
          <div className="min-h-[320px]" />
        ) : visibleItems.length === 0 ? (
          <div className="py-14 px-4 text-center text-[13.5px] text-[var(--text-muted)]">
            {filter === 'lapsed' && !query.trim()
              ? lapsedTotalUnmastered === 0 && lapsedTotalMastered === 0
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
                onClick={() => onToggleRevealWord(item.id)}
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
                        {onLookupWord && !isMasked ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onLookupWord(item.word, item);
                            }}
                            title="点击查看词根词缀与同根词"
                            className="truncate text-left text-[15.5px] font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline decoration-dashed underline-offset-4 transition-colors cursor-pointer"
                          >
                            {item.word}
                          </button>
                        ) : (
                          <span className="truncate text-[15.5px] font-semibold text-[var(--text-primary)]">
                            {item.word}
                          </span>
                        )}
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
                        {onLookupWord ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onLookupWord(item.word, item);
                            }}
                            title="点击查看词根词缀与同根词"
                            className="text-left text-[15.5px] font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline decoration-dashed underline-offset-4 transition-colors cursor-pointer"
                          >
                            {item.word}
                          </button>
                        ) : (
                          <span className="text-[15.5px] font-semibold text-[var(--text-primary)]">
                            {item.word}
                          </span>
                        )}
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
                      <button
                        type="button"
                        onClick={() => speakWord(item.word, accent)}
                        aria-label="朗读"
                        title="朗读发音"
                        className="flex h-full w-9 items-center justify-center pl-0.5 text-[var(--text-secondary)] hover:bg-black/8 dark:hover:bg-white/12 hover:text-[var(--accent)] active:scale-90 transition-[background-color,color,transform] cursor-pointer"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleMasterWord(item)}
                        aria-label={item.status === 'mastered' ? '取消已掌握' : '标熟'}
                        title={
                          item.status === 'mastered'
                            ? '取消已掌握，重新加入学习'
                            : '一键标熟 / 斩词（直接标记已掌握）'
                        }
                        className={`flex h-full w-8.5 items-center justify-center active:scale-90 transition-[background-color,color,transform] cursor-pointer ${
                          item.status === 'mastered'
                            ? 'text-emerald-600 dark:text-emerald-400 hover:bg-amber-500/14 hover:text-amber-600 dark:hover:text-amber-400'
                            : 'text-[var(--text-secondary)] hover:bg-emerald-500/16 hover:text-emerald-600 dark:hover:text-emerald-400'
                        }`}
                      >
                        {item.status === 'mastered' ? (
                          <RotateCcw className="h-3.5 w-3.5" />
                        ) : (
                          <CheckCheck className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditWord(item)}
                        aria-label="编辑"
                        title="编辑单词"
                        className="flex h-full w-8.5 items-center justify-center text-[var(--text-secondary)] hover:bg-black/8 dark:hover:bg-white/12 hover:text-[var(--text-primary)] active:scale-90 transition-[background-color,color,transform] cursor-pointer"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteWord(item)}
                        aria-label="删除"
                        title="删除单词"
                        className="flex h-full w-9 items-center justify-center pr-0.5 text-[var(--text-secondary)] hover:bg-rose-500/18 hover:text-rose-500 active:scale-90 transition-[background-color,color,transform] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => speakWord(item.word, accent)}
                        aria-label="朗读"
                        title="朗读发音"
                        className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)] active:scale-90 transition-[background-color,color,transform] cursor-pointer"
                      >
                        <Volume2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleMasterWord(item)}
                        aria-label={item.status === 'mastered' ? '取消已掌握' : '标熟'}
                        title={
                          item.status === 'mastered'
                            ? '取消已掌握，重新加入学习'
                            : '一键标熟 / 斩词（直接标记已掌握）'
                        }
                        className={`rounded-lg p-2 active:scale-90 transition-[background-color,color,transform] cursor-pointer ${
                          item.status === 'mastered'
                            ? 'text-emerald-600 dark:text-emerald-400 hover:bg-amber-500/10 hover:text-amber-600 dark:hover:text-amber-400'
                            : 'text-[var(--text-muted)] hover:bg-emerald-500/10 hover:text-emerald-600 dark:hover:text-emerald-400'
                        }`}
                      >
                        {item.status === 'mastered' ? (
                          <RotateCcw className="h-4 w-4" />
                        ) : (
                          <CheckCheck className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditWord(item)}
                        aria-label="编辑"
                        title="编辑单词"
                        className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] active:scale-90 transition-[background-color,color,transform] cursor-pointer"
                      >
                        <Edit2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteWord(item)}
                        aria-label="删除"
                        title="删除单词"
                        className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-500 active:scale-90 transition-[background-color,color,transform] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </motion.div>

      {totalFilteredCount > visibleCount && (
        <div className="flex justify-center pt-1">
          {useWebGLChrome ? (
            <GlassButton size="md" material="clear" onClick={onLoadMore}>
              加载更多（已显示 {visibleCount} / {totalFilteredCount} 词）
            </GlassButton>
          ) : glass ? (
            <button
              type="button"
              onClick={onLoadMore}
              className="inline-flex h-10 items-center justify-center rounded-full border border-black/10 bg-white/85 px-5 text-[13px] font-medium text-[var(--text-secondary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.65),0_2px_8px_rgba(15,23,42,0.06)] active:scale-[0.97] transition-transform dark:border-white/15 dark:bg-white/10 dark:text-white/90 cursor-pointer"
            >
              加载更多（已显示 {visibleCount} / {totalFilteredCount} 词）
            </button>
          ) : (
            <button
              type="button"
              onClick={onLoadMore}
              className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-[0.97] transition-transform cursor-pointer"
            >
              加载更多（已显示 {visibleCount} / {totalFilteredCount} 词）
            </button>
          )}
        </div>
      )}
    </>
  );
});
