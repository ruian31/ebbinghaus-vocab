import type { RefObject } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  BookmarkPlus,
  BookPlus,
  Check,
  ChevronRight,
  GitBranch,
  Loader2,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { GlassCard } from '@/components/liquid-glass';
import type { AccentType, DictBookMeta } from '../../types/vocab';
import { getMorphemeById } from '../../data/morphemes';
import { speakWord } from '../../lib/speech';
import {
  formatWordMeaningPreview,
  type AnalyzedMorphemePart,
  type CognateEntry,
  type WordRootAnalysis,
} from '../../lib/wordRoots';
import type { MorphemeFamilyResult, WordLookupResult } from '../../lib/wordLookup';
import { ModalBackdrop } from '../ui/ModalBackdrop';
import { BookBadgeList } from '../vocab/BookBadgeList';

export interface DesktopWordRootTarget {
  word: string;
}

export const WORD_DRILL_STAGE_VARIANTS = {
  enter: (direction: number) => ({
    x: direction === 0 ? 0 : direction > 0 ? 32 : -32,
    opacity: direction === 0 ? 1 : 0,
  }),
  center: {
    x: 0,
    opacity: 1,
    transition: {
      duration: 0.24,
      ease: [0.22, 1, 0.36, 1] as const,
    },
  },
  exit: (direction: number) => ({
    x: direction === 0 ? 0 : direction > 0 ? -24 : 24,
    opacity: 0,
    transition: {
      duration: 0.18,
      ease: [0.32, 0.72, 0, 1] as const,
    },
  }),
};

export interface DesktopWordRootModalProps {
  dialogRef: RefObject<HTMLDivElement | null>;
  useWebGLModal: boolean;
  history: DesktopWordRootTarget[];
  stageKey: string;
  navDirection: number;
  currentWord: string;
  accent: AccentType;
  result: WordLookupResult | null;
  displayBookIds?: string[];
  catalogMap?: Map<string, DictBookMeta>;
  activeBookSet?: Set<string>;
  installedSet?: Set<string>;
  loading: boolean;
  analysis?: WordRootAnalysis;
  hasRootContent: boolean;
  cognates: CognateEntry[];
  otherMnemonics: string[];
  activeMorphemeId: string | null;
  familyResult: MorphemeFamilyResult | null;
  loadingFamily: boolean;
  adding: boolean;
  aiReady: boolean;
  aiLoading: boolean;
  aiError: string | null;
  savingToMnemonic: boolean;
  savedToMnemonic: boolean;
  speakKeyLabel: string;
  rootsKeyLabel: string;
  onSelectMorpheme: (morphemeId: string) => void;
  onDrillWord: (word: string) => void;
  onJumpHistory: (index: number) => void;
  onBackOrClose: () => void;
  onClose: () => void;
  onAddToVocab: () => void;
  onAiBreakdown: () => void;
  onSaveRootToMnemonic: () => void;
  onOpenAiSettings?: () => void;
}

function getKindLabel(kind: AnalyzedMorphemePart['kind']): string {
  if (kind === 'prefix') return '前缀';
  if (kind === 'root') return '词根';
  if (kind === 'suffix') return '后缀';
  return '词干';
}

function getSourceLabel(source?: WordRootAnalysis['source']): string | null {
  if (!source || source === 'none') return null;
  if (source === 'ai-saved') return 'AI 拆解';
  if (source === 'bank-ai') return '预置词根库';
  if (source === 'dict-formula') return '词库拆解';
  return '词根引擎';
}

function getDesktopChipStyle(kind: AnalyzedMorphemePart['kind'], selected: boolean): {
  card: string;
  dot: string;
  tag: string;
} {
  if (kind === 'prefix') {
    return {
      card: selected
        ? 'border-sky-500/55 bg-sky-500/[0.14] ring-2 ring-sky-500/20 dark:border-sky-400/60 dark:bg-sky-400/[0.18] dark:ring-sky-400/20'
        : 'border-sky-500/20 bg-sky-500/[0.06] hover:border-sky-500/40 hover:bg-sky-500/[0.1] dark:border-sky-400/20 dark:bg-sky-400/[0.08] dark:hover:border-sky-400/40',
      dot: 'bg-sky-500 dark:bg-sky-400',
      tag: 'text-sky-700 dark:text-sky-300',
    };
  }
  if (kind === 'root') {
    return {
      card: selected
        ? 'border-violet-500/55 bg-violet-500/[0.14] ring-2 ring-violet-500/20 dark:border-violet-400/60 dark:bg-violet-400/[0.18] dark:ring-violet-400/20'
        : 'border-violet-500/20 bg-violet-500/[0.06] hover:border-violet-500/40 hover:bg-violet-500/[0.1] dark:border-violet-400/20 dark:bg-violet-400/[0.08] dark:hover:border-violet-400/40',
      dot: 'bg-violet-500 dark:bg-violet-400',
      tag: 'text-violet-700 dark:text-violet-300',
    };
  }
  if (kind === 'suffix') {
    return {
      card: selected
        ? 'border-emerald-500/55 bg-emerald-500/[0.14] ring-2 ring-emerald-500/20 dark:border-emerald-400/60 dark:bg-emerald-400/[0.18] dark:ring-emerald-400/20'
        : 'border-emerald-500/20 bg-emerald-500/[0.06] hover:border-emerald-500/40 hover:bg-emerald-500/[0.1] dark:border-emerald-400/20 dark:bg-emerald-400/[0.08] dark:hover:border-emerald-400/40',
      dot: 'bg-emerald-500 dark:bg-emerald-400',
      tag: 'text-emerald-700 dark:text-emerald-300',
    };
  }
  return {
    card: 'border-black/[0.08] bg-black/[0.03] dark:border-white/[0.1] dark:bg-white/[0.05]',
    dot: 'bg-[var(--text-muted)]',
    tag: 'text-[var(--text-secondary)]',
  };
}

interface DesktopWordRootStageProps {
  accent: AccentType;
  result: WordLookupResult | null;
  displayBookIds?: string[];
  catalogMap?: Map<string, DictBookMeta>;
  activeBookSet?: Set<string>;
  installedSet?: Set<string>;
  loading: boolean;
  analysis?: WordRootAnalysis;
  hasRootContent: boolean;
  cognates: CognateEntry[];
  otherMnemonics: string[];
  activeMorphemeId: string | null;
  familyResult: MorphemeFamilyResult | null;
  loadingFamily: boolean;
  hasNetworkPane: boolean;
  adding: boolean;
  aiReady: boolean;
  aiLoading: boolean;
  aiError: string | null;
  savingToMnemonic: boolean;
  savedToMnemonic: boolean;
  speakKeyLabel: string;
  onSelectMorpheme: (morphemeId: string) => void;
  onDrillWord: (word: string) => void;
  onClose: () => void;
  onAddToVocab: () => void;
  onAiBreakdown: () => void;
  onSaveRootToMnemonic: () => void;
  onOpenAiSettings?: () => void;
}

/**
 * 独立的词条内容舞台：作为 AnimatePresence 的直接子组件，
 * 切换词条时退场层保留上一个词的完整画面，进场层滑入新词，实现流畅的推入/返回过场。
 */
function DesktopWordRootStage({
  accent,
  result,
  displayBookIds = [],
  catalogMap,
  activeBookSet,
  installedSet,
  loading,
  analysis,
  hasRootContent,
  cognates,
  otherMnemonics,
  activeMorphemeId,
  familyResult,
  loadingFamily,
  hasNetworkPane,
  adding,
  aiReady,
  aiLoading,
  aiError,
  savingToMnemonic,
  savedToMnemonic,
  speakKeyLabel,
  onSelectMorpheme,
  onDrillWord,
  onClose,
  onAddToVocab,
  onAiBreakdown,
  onSaveRootToMnemonic,
  onOpenAiSettings,
}: DesktopWordRootStageProps) {
  const explorableIds = analysis?.explorableMorphemeIds ?? [];
  const hasNotes = Boolean(
    analysis &&
      (analysis.logic ||
        (analysis.etymology && analysis.etymology !== analysis.logic) ||
        analysis.curatedMnemonic)
  );
  const canSaveMnemonic = Boolean(
    hasRootContent &&
      (analysis?.source === 'ai-saved' || analysis?.source === 'bank-ai') &&
      result?.existingWord
  );
  const hasAnyNetworkItems =
    cognates.length > 0 ||
    explorableIds.length > 0 ||
    loadingFamily ||
    Boolean(familyResult?.words.length);

  if (loading || !result) {
    return (
      <div className="flex h-full flex-1 items-center justify-center gap-2.5 py-20 text-[13.5px] text-[var(--text-muted)]">
        <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
        <span className="text-trim">正在检索词根词缀与释义…</span>
      </div>
    );
  }

  return (
    <div
      className={
        hasNetworkPane
          ? 'grid h-full min-h-0 flex-1 grid-cols-[minmax(0,1.22fr)_minmax(0,0.78fr)] overflow-hidden'
          : 'flex h-full min-h-0 flex-1 flex-col overflow-hidden'
      }
    >
      {/* Left Primary Column */}
      <div
        style={{ contain: 'layout style' }}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-7 py-6 space-y-6"
      >
        {/* Hero Word Header */}
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                <h2 className="text-[31px] font-bold tracking-[-0.03em] leading-[1.12] text-[var(--text-primary)] break-words">
                  {result.word}
                </h2>
                <div className="inline-flex items-center gap-2 pt-0.5">
                  {result.phonetic && (
                    <span className="font-mono text-[13.5px] leading-none text-[var(--text-muted)]">
                      {result.phonetic}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => void speakWord(result.word, accent)}
                    aria-label={`朗读 ${result.word}`}
                    title={speakKeyLabel ? `朗读发音（快捷键 ${speakKeyLabel}）` : '朗读发音'}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/[0.045] dark:bg-white/[0.08] text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] active:scale-90 transition cursor-pointer"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {result.matchedLemma &&
                result.queryWord.toLowerCase() !== result.word.toLowerCase() && (
                  <p className="mt-1.5 text-[12px] text-[var(--text-muted)]">
                    由词形{' '}
                    <span className="font-mono text-[var(--text-secondary)]">
                      {result.queryWord}
                    </span>{' '}
                    自动还原原型
                  </p>
                )}
            </div>

            {/* Vocabulary Status / Add Action */}
            <div className="shrink-0 pt-1">
              {result.existingWord ? (
                <span className="inline-flex h-7.5 items-center justify-center gap-1 rounded-full bg-emerald-500/12 dark:bg-emerald-400/15 px-3 text-[12px] font-medium text-emerald-700 dark:text-emerald-300">
                  <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />
                  <span className="text-trim">已在词库</span>
                </span>
              ) : result.meaning ? (
                <button
                  type="button"
                  disabled={adding}
                  onClick={onAddToVocab}
                  className="inline-flex h-7.5 items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 text-[12px] font-medium text-white shadow-xs hover:opacity-92 active:scale-95 disabled:opacity-50 transition cursor-pointer"
                >
                  {adding ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <BookPlus className="h-3.5 w-3.5" />
                  )}
                  <span className="text-trim">加入词库</span>
                </button>
              ) : null}
            </div>
          </div>

          {result.meaning ? (
            <p className="text-[15.5px] font-medium leading-[1.6] text-[var(--text-primary)]/92">
              {result.pos && !/^[a-z]{1,4}\.\s*/i.test(result.meaning.trim()) ? (
                <span className="mr-2 inline-flex h-5 items-center rounded-md bg-black/[0.055] dark:bg-white/[0.09] px-1.5 font-mono text-[12px] font-semibold text-[var(--text-secondary)] align-middle">
                  <span className="text-trim">{result.pos}</span>
                </span>
              ) : null}
              {result.meaning}
            </p>
          ) : (
            <p className="text-[13.5px] text-[var(--text-muted)]">
              本地离线词典暂未收录该词释义，已自动尝试下方词根词缀拆解。
            </p>
          )}

          {displayBookIds.length > 0 && catalogMap && activeBookSet && installedSet && (
            <BookBadgeList
              bookIds={displayBookIds}
              catalogMap={catalogMap}
              activeBookSet={activeBookSet}
              installedSet={installedSet}
              maxVisible={5}
              compact
              showPrefixIcon
            />
          )}
        </div>

        {/* Structured Morpheme Equation */}
        <section className="space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
              构词拆解
            </h3>
            <div className="flex items-center gap-1.5">
              {canSaveMnemonic && (
                <button
                  type="button"
                  disabled={savingToMnemonic || savedToMnemonic}
                  onClick={onSaveRootToMnemonic}
                  title="可选：将此拆解复制一条到闪卡助记中"
                  className="inline-flex h-7 items-center justify-center gap-1 rounded-full bg-black/[0.045] dark:bg-white/[0.075] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-black/[0.08] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.12] active:scale-95 disabled:opacity-60 transition cursor-pointer"
                >
                  {savedToMnemonic ? (
                    <Check className="h-3 w-3 text-emerald-500" />
                  ) : savingToMnemonic ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <BookmarkPlus className="h-3 w-3" />
                  )}
                  <span className="text-trim">{savedToMnemonic ? '已存入助记' : '存入助记'}</span>
                </button>
              )}
              {aiReady && (
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={onAiBreakdown}
                  className="inline-flex h-7 items-center justify-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 text-[11.5px] font-medium text-[var(--accent)] hover:opacity-88 active:scale-95 disabled:opacity-50 transition cursor-pointer"
                >
                  {aiLoading ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Sparkles className="h-3 w-3" />
                  )}
                  <span className="text-trim">
                    {aiLoading
                      ? '拆解中…'
                      : analysis?.source === 'ai-saved'
                      ? '重新拆解'
                      : 'AI 拆解'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {analysis && hasRootContent ? (
            <div className="space-y-4">
              {analysis.parts.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {analysis.parts.map((part, idx) => {
                    const clickable = Boolean(part.morphemeId);
                    const isSelected = Boolean(
                      part.morphemeId && part.morphemeId === activeMorphemeId
                    );
                    const tone = getDesktopChipStyle(part.kind, isSelected);
                    return (
                      <div key={`${part.text}-${idx}`} className="inline-flex items-center gap-2">
                        {idx > 0 && (
                          <span
                            aria-hidden="true"
                            className="text-[13px] font-semibold text-[var(--text-muted)]/60 select-none"
                          >
                            +
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={!clickable}
                          onClick={() => {
                            if (!part.morphemeId) return;
                            onSelectMorpheme(part.morphemeId);
                          }}
                          title={clickable ? '点击在右侧切换该词素的同族词' : undefined}
                          className={`min-w-[84px] rounded-2xl border px-3.5 py-2.5 text-left transition ${tone.card} ${
                            clickable ? 'cursor-pointer active:scale-[0.97]' : 'cursor-default'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2.5">
                            <span
                              className={`font-mono text-[15px] font-bold tracking-[-0.01em] leading-none ${tone.tag}`}
                            >
                              {part.text}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--text-muted)]">
                              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${tone.dot}`} />
                              <span className="text-trim">{getKindLabel(part.kind)}</span>
                            </span>
                          </div>
                          <div className="mt-1.5 text-[12px] leading-snug text-[var(--text-primary)]/90">
                            {part.meaning}
                          </div>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {hasNotes && (
                <div className="rounded-2xl bg-black/[0.028] dark:bg-white/[0.04] px-4.5 py-1 divide-y divide-black/[0.055] dark:divide-white/[0.065]">
                  {analysis.logic && (
                    <div className="flex items-baseline gap-3 py-3">
                      <span className="w-10 shrink-0 text-[12px] font-semibold leading-[1.65] text-[var(--text-muted)]">
                        推导
                      </span>
                      <p className="flex-1 text-[13.5px] leading-[1.65] text-[var(--text-primary)]/92">
                        {analysis.logic}
                      </p>
                    </div>
                  )}

                  {analysis.etymology && analysis.etymology !== analysis.logic && (
                    <div className="flex items-baseline gap-3 py-3">
                      <span className="w-10 shrink-0 text-[12px] font-semibold leading-[1.65] text-[var(--text-muted)]">
                        词源
                      </span>
                      <p className="flex-1 text-[13px] leading-[1.65] text-[var(--text-secondary)]">
                        {analysis.etymology}
                      </p>
                    </div>
                  )}

                  {analysis.curatedMnemonic && (
                    <div className="flex items-baseline gap-3 py-3">
                      <span className="w-10 shrink-0 text-[12px] font-semibold leading-[1.65] text-amber-600 dark:text-amber-400">
                        助记
                      </span>
                      <p className="flex-1 text-[13px] leading-[1.65] text-[var(--text-secondary)]">
                        {analysis.curatedMnemonic}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl bg-black/[0.028] dark:bg-white/[0.04] px-4.5 py-4 space-y-2 text-[13px] text-[var(--text-muted)]">
              <p>
                该词属于基础根词或暂无现成词根拆分。
                {otherMnemonics[0] ? `可参考记忆法：「${otherMnemonics[0]}」` : ''}
              </p>
              {!aiReady && onOpenAiSettings && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAiSettings();
                  }}
                  className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>配置 AI 助记可对任意生词实时生成词根拆解 →</span>
                </button>
              )}
            </div>
          )}

          {aiError && (
            <p className="text-[12.5px] text-rose-600 dark:text-rose-400">{aiError}</p>
          )}
        </section>

        {/* Editorial Example Sentence Quote */}
        {result.example && (
          <section className="space-y-1.5 border-l-2 border-[var(--accent)]/35 pl-4 py-0.5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
              例句
            </div>
            <p className="text-[13.5px] italic leading-[1.65] text-[var(--text-primary)]/85">
              {result.example}
            </p>
            {result.exampleCn && (
              <p className="text-[12.5px] leading-[1.6] text-[var(--text-muted)]">
                {result.exampleCn}
              </p>
            )}
          </section>
        )}
      </div>

      {/* Right Sidebar Column: Cognates + Morpheme Word Family */}
      {hasNetworkPane && (
        <aside
          style={{ contain: 'layout style' }}
          className="flex min-h-0 flex-col overflow-y-auto overscroll-contain border-l border-black/[0.06] dark:border-white/[0.08] bg-black/[0.022] dark:bg-white/[0.024] px-4 py-5 space-y-5"
        >
          {!hasAnyNetworkItems ? (
            <div className="flex flex-1 flex-col items-center justify-center px-4 text-center text-[12.5px] leading-relaxed text-[var(--text-muted)]">
              <p>已深入至基础词条，暂无更多衍生词。</p>
              <p className="mt-1 text-[11.5px] opacity-80">可点击左上角返回或按 ⌫ 回到上一词</p>
            </div>
          ) : (
            <>
              {/* Cognates */}
              {cognates.length > 0 && (
                <section className="space-y-2">
                  <div className="flex items-center justify-between px-2">
                    <h3 className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
                      同根衍生词
                    </h3>
                    <span className="text-[11px] tabular-nums text-[var(--text-muted)]/75">
                      {Math.min(cognates.length, 8)} 词
                    </span>
                  </div>
                  <div className="space-y-0.5">
                    {cognates.slice(0, 8).map((c) => (
                      <button
                        key={c.word}
                        type="button"
                        onClick={() => onDrillWord(c.word)}
                        className="group flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left hover:bg-black/[0.045] dark:hover:bg-white/[0.07] active:scale-[0.985] transition cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-mono text-[13.5px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                            {c.word}
                          </div>
                          <div className="mt-0.5 truncate text-[12px] text-[var(--text-muted)]">
                            {formatWordMeaningPreview(c.pos, c.meaning)}
                          </div>
                        </div>
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]/40 opacity-0 -translate-x-0.5 group-hover:opacity-100 group-hover:translate-x-0 transition" />
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {/* Morpheme Word Family */}
              {(explorableIds.length > 0 || loadingFamily || (familyResult && familyResult.words.length > 0)) && (
                <section className="space-y-2.5">
                  <div className="space-y-2 px-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
                        {familyResult
                          ? `${getKindLabel(familyResult.morpheme.kind)}「${familyResult.morpheme.label}」同族词`
                          : '词素同族词'}
                      </h3>
                      {familyResult && (
                        <span className="text-[11px] tabular-nums text-[var(--text-muted)]/75">
                          {familyResult.words.length} 词
                        </span>
                      )}
                    </div>

                    {explorableIds.length > 1 && (
                      <div className="flex flex-wrap gap-1.5">
                        {explorableIds.map((id) => {
                          const entry = getMorphemeById(id);
                          if (!entry) return null;
                          const active = id === activeMorphemeId;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => {
                                if (!active) onSelectMorpheme(id);
                              }}
                              className={`inline-flex h-[22px] items-center justify-center rounded-full px-2.5 font-mono text-[11px] font-semibold transition cursor-pointer ${
                                active
                                  ? 'bg-[var(--accent)] text-white shadow-2xs'
                                  : 'bg-black/[0.05] dark:bg-white/[0.08] text-[var(--text-secondary)] hover:bg-black/[0.09] dark:hover:bg-white/[0.14]'
                              }`}
                            >
                              <span className="text-trim">{entry.label.split('/')[0].trim()}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {familyResult && (
                      <p className="text-[11.5px] leading-snug text-[var(--text-muted)]">
                        {familyResult.morpheme.meaning}
                      </p>
                    )}
                  </div>

                  {loadingFamily ? (
                    <div className="flex items-center gap-1.5 px-2.5 py-3 text-[12px] text-[var(--text-muted)]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
                      <span className="text-trim">匹配词库中…</span>
                    </div>
                  ) : familyResult && familyResult.words.length > 0 ? (
                    <motion.div
                      key={activeMorphemeId ?? 'family'}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                      className="space-y-0.5"
                    >
                      {familyResult.words.map((item) => (
                        <button
                          key={item.word}
                          type="button"
                          onClick={() => onDrillWord(item.word)}
                          className="group flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left hover:bg-black/[0.045] dark:hover:bg-white/[0.07] active:scale-[0.985] transition cursor-pointer"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-mono text-[13.5px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                                {item.word}
                              </span>
                              {item.inVocab && (
                                <span
                                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500"
                                  title="已在本地词库"
                                />
                              )}
                            </div>
                            <div className="mt-0.5 truncate text-[12px] text-[var(--text-muted)]">
                              {formatWordMeaningPreview(item.pos, item.meaning)}
                            </div>
                          </div>
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]/40 opacity-0 -translate-x-0.5 group-hover:opacity-100 group-hover:translate-x-0 transition" />
                        </button>
                      ))}
                    </motion.div>
                  ) : null}
                </section>
              )}
            </>
          )}
        </aside>
      )}
    </div>
  );
}

export function DesktopWordRootModal({
  dialogRef,
  useWebGLModal,
  history,
  stageKey,
  navDirection,
  currentWord,
  accent,
  result,
  displayBookIds = [],
  catalogMap,
  activeBookSet,
  installedSet,
  loading,
  analysis,
  hasRootContent,
  cognates,
  otherMnemonics,
  activeMorphemeId,
  familyResult,
  loadingFamily,
  adding,
  aiReady,
  aiLoading,
  aiError,
  savingToMnemonic,
  savedToMnemonic,
  speakKeyLabel,
  rootsKeyLabel,
  onSelectMorpheme,
  onDrillWord,
  onJumpHistory,
  onBackOrClose,
  onClose,
  onAddToVocab,
  onAiBreakdown,
  onSaveRootToMnemonic,
  onOpenAiSettings,
}: DesktopWordRootModalProps) {
  const explorableIds = analysis?.explorableMorphemeIds ?? [];
  // 串查进入子词时保持宽双栏尺寸稳定，避免弹窗宽度在推入动画中途突然跳变
  const hasNetworkPane =
    history.length > 1 ||
    (!loading &&
      Boolean(result) &&
      (cognates.length > 0 ||
        explorableIds.length > 0 ||
        loadingFamily ||
        Boolean(familyResult?.words.length)));
  const sourceLabel = getSourceLabel(analysis?.source);

  const modalContent = (
    <div
      className={`flex h-full min-h-0 w-full flex-col ${
        useWebGLModal ? 'bg-white/[0.46] dark:bg-[#0e121c]/[0.64]' : ''
      }`}
    >
      {/* macOS Inspector Top Chrome — optically centered pills & keycaps */}
      <header className="flex h-[50px] shrink-0 items-center justify-between gap-3 border-b border-black/[0.06] dark:border-white/[0.08] px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          {history.length > 1 ? (
            <>
              <button
                type="button"
                onClick={onBackOrClose}
                className="inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-full bg-black/[0.05] dark:bg-white/[0.08] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-black/[0.09] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.14] active:scale-95 transition cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                <span className="text-trim">返回</span>
              </button>
              <nav
                aria-label="查词路径"
                className="flex min-w-0 items-center gap-1 overflow-hidden text-[12px] text-[var(--text-muted)]"
              >
                {history.slice(-4).map((item, idx, arr) => {
                  const realIndex = history.length - arr.length + idx;
                  const isLast = idx === arr.length - 1;
                  return (
                    <span
                      key={`${item.word}-${realIndex}`}
                      className="inline-flex min-w-0 items-center gap-1"
                    >
                      {idx > 0 && <ChevronRight className="h-3 w-3 shrink-0 opacity-45" />}
                      {isLast ? (
                        <span className="truncate font-mono font-semibold text-[var(--text-primary)]">
                          {item.word}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onJumpHistory(realIndex)}
                          className="truncate font-mono hover:text-[var(--accent)] transition-colors cursor-pointer"
                        >
                          {item.word}
                        </button>
                      )}
                    </span>
                  );
                })}
              </nav>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                <GitBranch className="h-3.5 w-3.5" />
              </span>
              <span className="inline-flex h-6 items-center text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                <span className="text-trim">词根词缀</span>
              </span>
              {sourceLabel && (
                <span className="inline-flex h-[22px] items-center justify-center rounded-full bg-black/[0.048] dark:bg-white/[0.08] px-2.5 text-[11px] font-medium text-[var(--text-muted)]">
                  <span className="text-trim">{sourceLabel}</span>
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <div className="hidden md:flex items-center gap-3 text-[11.5px] text-[var(--text-muted)] select-none">
            {speakKeyLabel && (
              <span className="inline-flex items-center gap-1.5">
                <kbd className="inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-md border border-black/[0.09] dark:border-white/[0.12] bg-black/[0.03] dark:bg-white/[0.06] px-1.5 font-mono text-[10.5px] font-semibold text-[var(--text-secondary)]">
                  <span className="text-trim">{speakKeyLabel}</span>
                </kbd>
                <span className="text-trim">朗读</span>
              </span>
            )}
            {history.length > 1 && (
              <span className="inline-flex items-center gap-1.5">
                <kbd className="inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-md border border-black/[0.09] dark:border-white/[0.12] bg-black/[0.03] dark:bg-white/[0.06] px-1.5 font-mono text-[10.5px] font-semibold text-[var(--text-secondary)]">
                  <span className="text-trim">⌫</span>
                </kbd>
                <span className="text-trim">返回</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <kbd className="inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-md border border-black/[0.09] dark:border-white/[0.12] bg-black/[0.03] dark:bg-white/[0.06] px-1.5 font-mono text-[10.5px] font-semibold text-[var(--text-secondary)]">
                <span className="text-trim">
                  {rootsKeyLabel ? `${rootsKeyLabel} / Esc` : 'Esc'}
                </span>
              </kbd>
              <span className="text-trim">关闭</span>
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭词根面板"
            className="flex h-7 w-7 items-center justify-center rounded-full bg-black/[0.048] dark:bg-white/[0.08] text-[var(--text-secondary)] hover:bg-black/[0.09] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.14] active:scale-90 transition cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Animated Push/Pop Stage Container */}
      <div className="relative grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] overflow-hidden">
        <AnimatePresence initial={false} custom={navDirection}>
          <motion.div
            key={stageKey}
            custom={navDirection}
            variants={WORD_DRILL_STAGE_VARIANTS}
            initial="enter"
            animate="center"
            exit="exit"
            className="col-start-1 row-start-1 flex h-full min-h-0 w-full flex-col overflow-hidden will-change-transform"
          >
            <DesktopWordRootStage
              accent={accent}
              result={result}
              displayBookIds={displayBookIds}
              catalogMap={catalogMap}
              activeBookSet={activeBookSet}
              installedSet={installedSet}
              loading={loading}
              analysis={analysis}
              hasRootContent={hasRootContent}
              cognates={cognates}
              otherMnemonics={otherMnemonics}
              activeMorphemeId={activeMorphemeId}
              familyResult={familyResult}
              loadingFamily={loadingFamily}
              hasNetworkPane={hasNetworkPane}
              adding={adding}
              aiReady={aiReady}
              aiLoading={aiLoading}
              aiError={aiError}
              savingToMnemonic={savingToMnemonic}
              savedToMnemonic={savedToMnemonic}
              speakKeyLabel={speakKeyLabel}
              onSelectMorpheme={onSelectMorpheme}
              onDrillWord={onDrillWord}
              onClose={onClose}
              onAddToVocab={onAddToVocab}
              onAiBreakdown={onAiBreakdown}
              onSaveRootToMnemonic={onSaveRootToMnemonic}
              onOpenAiSettings={onOpenAiSettings}
            />
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );

  const sizeClass = hasNetworkPane
    ? 'h-[min(640px,82vh)] w-full max-w-[840px]'
    : 'max-h-[80vh] w-full max-w-[580px]';

  if (useWebGLModal) {
    return (
      <div
        data-no-drag="true"
        onPointerDown={(e) => e.stopPropagation()}
        onPointerMove={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        className="fixed inset-0 z-50 flex items-center justify-center p-5"
      >
        <ModalBackdrop onClick={onClose} />
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={`${currentWord} · 词根词缀与释义`}
          onClick={(e) => e.stopPropagation()}
          className={`relative z-10 ${sizeClass} will-change-transform`}
        >
          <GlassCard
            tint={0.88}
            blur={16}
            className="h-full w-full overflow-hidden rounded-[26px]"
          >
            <div data-glass-skip="" className="flex h-full max-h-[82vh] w-full flex-col">
              {modalContent}
            </div>
          </GlassCard>
        </div>
      </div>
    );
  }

  return (
    <div
      data-glass-skip=""
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 flex items-center justify-center p-5"
    >
      <ModalBackdrop onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`${currentWord} · 词根词缀与释义`}
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 flex ${sizeClass} flex-col overflow-hidden rounded-[24px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[0_24px_64px_-16px_rgba(15,23,42,0.26)] dark:shadow-[0_28px_72px_-16px_rgba(0,0,0,0.68)] will-change-transform`}
      >
        {modalContent}
      </div>
    </div>
  );
}
