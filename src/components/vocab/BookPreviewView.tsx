import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Check, Download, Lightbulb, Loader2, Search, Volume2, X } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import type { AccentType, DictBookMeta } from '../../types/vocab';
import { fetchBookPreviewWords, type PreviewWordEntry } from '../../lib/dictLoader';
import { speakWord } from '../../lib/speech';
import { useGlassReady } from '../../hooks/useGlassReady';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';

interface BookPreviewViewProps {
  book: DictBookMeta;
  accent: AccentType;
  isActive: boolean;
  isInstalled: boolean;
  isLoadingAction: boolean;
  onBack: () => void;
  onChoose: (book: DictBookMeta) => Promise<void>;
  onClose: () => void;
}

const PREVIEW_PAGE_SIZE = 60;

export function BookPreviewView({
  book,
  accent,
  isActive,
  isInstalled,
  isLoadingAction,
  onBack,
  onChoose,
  onClose,
}: BookPreviewViewProps) {
  const glass = useLiquidGlassEnabled();
  const [words, setWords] = useState<PreviewWordEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PREVIEW_PAGE_SIZE);
  const viewRef = useRef<HTMLDivElement | null>(null);
  const glassReady = useGlassReady(viewRef);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError(null);
    setQuery('');
    setVisibleCount(PREVIEW_PAGE_SIZE);

    fetchBookPreviewWords(book)
      .then((list) => {
        if (mounted) {
          setWords(list);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (mounted) {
          setError(err instanceof Error ? err.message : '加载词表失败');
          setLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [book]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return words;
    return words.filter(
      (w) => w.word.toLowerCase().includes(q) || w.meaning.toLowerCase().includes(q)
    );
  }, [words, query]);

  const visibleItems = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount]
  );

  if (!glass) {
    return (
      <motion.div
        initial={{ opacity: 0, x: 32 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{
          opacity: 0,
          x: 32,
          pointerEvents: 'none',
          transition: { duration: 0.18, ease: [0.32, 0, 0.67, 0] },
        }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        className="col-start-1 row-start-1 z-20 flex h-full w-full flex-col overflow-hidden bg-[var(--bg-surface)] will-change-transform"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={onBack}
              className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-[12.5px] font-medium leading-none text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">返回</span>
            </motion.button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="truncate text-[16px] font-semibold text-[var(--text-primary)]">
                  {book.name}
                </h3>
                <span className="shrink-0 rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                  {book.count.toLocaleString()} 词
                </span>
              </div>
              <p className="truncate text-[12px] text-[var(--text-muted)]">{book.description}</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              disabled={isLoadingAction}
              onClick={() => void onChoose(book)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-medium transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[var(--accent)] text-white'
                  : isInstalled
                  ? 'border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--accent)]'
                  : 'bg-[var(--accent)] text-white hover:opacity-92'
              }`}
            >
              {isLoadingAction ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  导入中...
                </>
              ) : isActive ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  当前学习中
                </>
              ) : isInstalled ? (
                '切换此书'
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  选用此书
                </>
              )}
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={onClose}
              aria-label="关闭"
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </motion.button>
          </div>
        </div>

        <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 px-5 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleCount(PREVIEW_PAGE_SIZE);
              }}
              placeholder={`在「${book.name}」中搜索单词或中文释义...`}
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] py-2 pl-9 pr-3 text-[13.5px] outline-none focus:border-[var(--accent)] transition-colors"
            />
          </div>
        </div>

        <div className="scroll-stable flex-1 overflow-y-auto px-5 py-3">
          {loading ? (
            <div className="flex h-full items-center justify-center gap-2 text-[13.5px] text-[var(--text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              正在加载词表预览...
            </div>
          ) : error ? (
            <div className="py-16 text-center text-[13.5px] text-rose-500">{error}</div>
          ) : visibleItems.length === 0 ? (
            <div className="py-16 text-center text-[13.5px] text-[var(--text-muted)]">
              没有找到匹配的单词
            </div>
          ) : (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16 }}
              className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/35 overflow-hidden"
            >
              {visibleItems.map((item, idx) => (
                <div
                  key={`${item.word}-${idx}`}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-[var(--bg-surface)]/80 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="w-7 shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                        {idx + 1}
                      </span>
                      <span className="text-[14.5px] font-semibold text-[var(--text-primary)]">
                        {item.word}
                      </span>
                      {item.phonetic && (
                        <span className="font-mono text-[12px] text-[var(--text-muted)]">
                          {item.phonetic}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 pl-9 truncate text-[12.5px] text-[var(--text-secondary)]">
                      {item.meaning}
                    </p>
                    {item.mnemonics.length > 0 && (
                      <p className="mt-0.5 flex items-center gap-1 pl-9 text-[11.5px] text-amber-600/90 dark:text-amber-400/85">
                        <Lightbulb className="h-3 w-3 shrink-0" />
                        <span className="truncate">{item.mnemonics[0]}</span>
                        {item.mnemonics.length > 1 && (
                          <span className="shrink-0 rounded bg-amber-500/12 px-1 py-0.2 text-[10px] font-mono">
                            +{item.mnemonics.length - 1}
                          </span>
                        )}
                      </p>
                    )}
                  </div>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.88 }}
                    onClick={() => speakWord(item.word, accent)}
                    aria-label={`朗读 ${item.word}`}
                    className="shrink-0 rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)] cursor-pointer"
                  >
                    <Volume2 className="h-4 w-4" />
                  </motion.button>
                </div>
              ))}
            </motion.div>
          )}

          {!loading && filtered.length > visibleCount && (
            <div className="flex justify-center py-4">
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => setVisibleCount((n) => n + PREVIEW_PAGE_SIZE)}
                className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                加载更多（已显示 {visibleCount} / {filtered.length} 词）
              </motion.button>
            </div>
          )}
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      ref={viewRef}
      initial={{ opacity: 0 }}
      animate={glassReady ? { opacity: 1 } : { opacity: 0 }}
      exit={{
        opacity: 0,
        pointerEvents: 'none',
        transition: { duration: 0.14, ease: [0.32, 0, 0.67, 0] },
      }}
      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
      className="col-start-1 row-start-1 z-20 flex h-full w-full flex-col overflow-hidden bg-white dark:bg-[#191d27]"
    >
      {/* Top Preview Header */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-black/8 dark:border-white/10 px-5 py-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <GlassButton
            size="sm"
            material="tinted"
            icon={<ArrowLeft />}
            iconPosition="start"
            onClick={onBack}
            className="bg-neutral-200/90 text-neutral-900 dark:bg-[#252c3c] dark:text-white"
          >
            返回
          </GlassButton>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-[16px] font-semibold text-[var(--text-primary)]">
                {book.name}
              </h3>
              <span className="shrink-0 rounded-full bg-black/[0.06] dark:bg-white/[0.08] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                {book.count.toLocaleString()} 词
              </span>
            </div>
            <p className="truncate text-[12px] text-[var(--text-muted)]">{book.description}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <GlassButton
            size="sm"
            material={isActive || !isInstalled ? 'tinted' : 'clear'}
            disabled={isLoadingAction}
            icon={
              isLoadingAction ? (
                <Loader2 className="animate-spin" />
              ) : isActive ? (
                <Check />
              ) : !isInstalled ? (
                <Download />
              ) : undefined
            }
            iconPosition="start"
            onClick={() => void onChoose(book)}
            className={isActive || !isInstalled ? 'bg-blue-600 text-white' : ''}
          >
            {isLoadingAction
              ? '导入中...'
              : isActive
              ? '当前学习中'
              : isInstalled
              ? '切换此书'
              : '选用此书'}
          </GlassButton>
          <GlassButton
            size="sm"
            material="clear"
            icon={<X />}
            onClick={onClose}
            aria-label="关闭"
            className="w-8 !px-0"
          />
        </div>
      </div>

      {/* Inline Search Bar */}
      <div className="shrink-0 border-b border-black/8 dark:border-white/10 px-5 py-3">
        <GlassInput
          size="md"
          value={query}
          onValueChange={(val) => {
            setQuery(val);
            setVisibleCount(PREVIEW_PAGE_SIZE);
          }}
          start={<Search />}
          clearLabel="清空搜索"
          placeholder={`在「${book.name}」中搜索单词或中文释义...`}
          className="w-full"
        />
      </div>

      {/* Word Preview List */}
      <div className="scroll-stable flex-1 overflow-y-auto px-5 py-3">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-[13.5px] text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
            正在加载词表预览...
          </div>
        ) : error ? (
          <div className="py-16 text-center text-[13.5px] text-rose-500">{error}</div>
        ) : visibleItems.length === 0 ? (
          <div className="py-16 text-center text-[13.5px] text-[var(--text-muted)]">
            没有找到匹配的单词
          </div>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16 }}
            className="overflow-hidden rounded-2xl border border-black/8 dark:border-white/12 bg-black/[0.02] dark:bg-white/[0.03] divide-y divide-black/6 dark:divide-white/8 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
          >
            {visibleItems.map((item, idx) => (
              <div
                key={`${item.word}-${idx}`}
                className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-black/[0.03] dark:hover:bg-white/[0.045] transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="w-7 shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                      {idx + 1}
                    </span>
                    <span className="text-[14.5px] font-semibold text-[var(--text-primary)]">
                      {item.word}
                    </span>
                    {item.phonetic && (
                      <span className="font-mono text-[12px] text-[var(--text-muted)]">
                        {item.phonetic}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 pl-9 truncate text-[12.5px] text-[var(--text-secondary)]">
                    {item.meaning}
                  </p>
                  {item.mnemonics.length > 0 && (
                    <p className="mt-0.5 flex items-center gap-1 pl-9 text-[11.5px] text-amber-600/90 dark:text-amber-400/85">
                      <Lightbulb className="h-3 w-3 shrink-0" />
                      <span className="truncate">{item.mnemonics[0]}</span>
                      {item.mnemonics.length > 1 && (
                        <span className="shrink-0 rounded-full border border-amber-500/25 bg-amber-500/12 px-1.5 py-0.2 text-[10px] font-mono">
                          +{item.mnemonics.length - 1}
                        </span>
                      )}
                    </p>
                  )}
                </div>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.88 }}
                  onClick={() => speakWord(item.word, accent)}
                  aria-label={`朗读 ${item.word}`}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-black/8 dark:border-white/12 bg-white/55 dark:bg-white/[0.05] text-[var(--text-secondary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] hover:bg-black/8 dark:hover:bg-white/12 hover:text-[var(--accent)] transition-colors cursor-pointer"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                </motion.button>
              </div>
            ))}
          </motion.div>
        )}

        {!loading && filtered.length > visibleCount && (
          <div className="flex justify-center py-4">
            <GlassButton
              size="sm"
              material="clear"
              onClick={() => setVisibleCount((n) => n + PREVIEW_PAGE_SIZE)}
            >
              加载更多（已显示 {visibleCount} / {filtered.length} 词）
            </GlassButton>
          </div>
        )}
      </div>
    </motion.div>
  );
}
