import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AnimatePresence, motion } from 'motion/react';
import { Edit2, Plus, Search, Trash2, Upload, Volume2 } from 'lucide-react';
import type { AccentType, WordItem, WordStatus } from '../types/vocab';
import { db } from '../lib/db';
import { estimateRetention } from '../lib/ebbinghaus';
import { speakWord } from '../lib/speech';
import { WordFormModal } from '../components/vocab/WordFormModal';
import { ImportModal } from '../components/vocab/ImportModal';

interface VocabPageProps {
  accent: AccentType;
}

const STATUS_TABS: Array<{ id: 'all' | WordStatus; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'learning', label: '复习中' },
  { id: 'new', label: '未学习' },
  { id: 'mastered', label: '已掌握' },
];

export function VocabPage({ accent }: VocabPageProps) {
  const words = useLiveQuery(() => db.words.toArray(), [], [] as WordItem[]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | WordStatus>('all');
  const [editingWord, setEditingWord] = useState<WordItem | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);

  const activeWords = useMemo(
    () => words.filter((w) => !w.deleted).sort((a, b) => b.updatedAt - a.updatedAt),
    [words]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activeWords.filter((w) => {
      if (filter !== 'all' && w.status !== filter) return false;
      if (!q) return true;
      return w.word.toLowerCase().includes(q) || w.meaning.toLowerCase().includes(q);
    });
  }, [activeWords, filter, query]);

  const handleSaveWord = async (data: {
    word: string;
    phonetic: string;
    pos: string;
    meaning: string;
    example: string;
    exampleCn: string;
  }) => {
    const now = Date.now();
    if (editingWord) {
      await db.words.put({ ...editingWord, ...data, updatedAt: now });
      setEditingWord(null);
      return;
    }
    const id = `custom-${data.word.toLowerCase().replace(/[^a-z0-9-]/g, '')}-${now}`;
    await db.words.put({
      id,
      ...data,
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
  };

  const handleDelete = async (w: WordItem) => {
    await db.words.put({ ...w, deleted: true, updatedAt: Date.now() });
  };

  const handleBatchImport = async (items: WordItem[]) => {
    await db.words.bulkPut(items);
  };

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-5 md:px-8 md:py-7 space-y-5">
      {/* Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-tight">词库管理</h2>
          <p className="text-[12.5px] text-[var(--text-muted)]">
            共 {activeWords.length} 个单词 · 支持搜索、编辑与 CSV/TXT 批量导入
          </p>
        </div>
        <div className="flex items-center gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => setShowImportModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            批量导入
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => {
              setEditingWord(null);
              setShowAddModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-[13px] font-medium text-white hover:opacity-92 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            新增单词
          </motion.button>
        </div>
      </div>

      {/* Search & Status Filter */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索英文单词或中文释义..."
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2 pl-9 pr-3 text-[13.5px] outline-none focus:border-[var(--accent)]"
          />
        </div>
        <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 self-start">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-lg px-3 py-1 text-[12.5px] font-medium transition-colors cursor-pointer ${
                filter === tab.id
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Word List */}
      <div className="overflow-hidden rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--card-shadow)] divide-y divide-[var(--border-subtle)]">
        {filtered.length === 0 ? (
          <div className="py-14 text-center text-[13.5px] text-[var(--text-muted)]">
            没有找到匹配的单词
          </div>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-3 px-4 py-3.5 md:px-5 hover:bg-[var(--bg-canvas)]/55 transition-colors"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[15.5px] font-semibold text-[var(--text-primary)]">
                    {item.word}
                  </span>
                  {item.phonetic && (
                    <span className="font-mono text-[12px] text-[var(--text-muted)]">
                      {item.phonetic}
                    </span>
                  )}
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                      item.status === 'mastered'
                        ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                        : item.status === 'learning'
                        ? 'bg-blue-500/12 text-blue-600 dark:text-blue-400'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                    }`}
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
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => speakWord(item.word, accent)}
                  aria-label="朗读"
                  className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)] cursor-pointer"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingWord(item);
                    setShowAddModal(true);
                  }}
                  aria-label="编辑"
                  className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Edit2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(item)}
                  aria-label="删除"
                  className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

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
