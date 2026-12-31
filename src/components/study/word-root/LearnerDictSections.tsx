import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import {
  BookOpen,
  ChevronRight,
  GitBranch,
  Link2,
  Loader2,
  RefreshCw,
  Sparkles,
  Star,
  Volume2,
} from 'lucide-react';
import type { AccentType } from '../../../types/vocab';
import type {
  LearnerDictEntry,
  LearnerDictSenseGroup,
} from '../../../lib/dicts/learnerDictBank';
import type { WordLookupResult } from '../../../lib/dicts/wordLookup';
import { speakExample, speakWord } from '../../../lib/platform/speech';
import { SPRING_SNAPPY } from '../../../lib/ui/motion';
import type { WordDetailTab, WordRootController } from './types';

export type LearnerDictVariant = 'mobile' | 'desktop';

interface WordDetailTabSwitcherProps {
  variant: LearnerDictVariant;
  activeTab: WordDetailTab;
  onChangeTab: (tab: WordDetailTab) => void;
}

const WORD_DETAIL_TABS: Array<{ id: WordDetailTab; label: string }> = [
  { id: 'dict', label: '词典释义' },
  { id: 'roots', label: '词根词缀' },
];

/**
 * 桌面端 / 移动端共用的分段 Tab 切换器：
 * 使用局部容器坐标系（grid-cols-2 + translateX）驱动弹簧滑块，
 * 避免 Motion layoutId 在父弹窗缩放/位移动画期间因测量视口矩阵而错位溢出。
 */
export function WordDetailTabSwitcher({
  variant,
  activeTab,
  onChangeTab,
}: WordDetailTabSwitcherProps) {
  const isDesktop = variant === 'desktop';

  return (
    <div
      role="tablist"
      aria-label="详情视图切换"
      className="relative inline-grid h-8 grid-cols-2 items-center rounded-full bg-black/[0.055] dark:bg-white/[0.08] p-0.5 text-[12px] font-medium select-none"
    >
      <motion.span
        aria-hidden="true"
        initial={false}
        animate={{ x: activeTab === 'dict' ? '0%' : '100%' }}
        transition={SPRING_SNAPPY}
        className="pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-white dark:bg-white/[0.16] shadow-xs"
      />
      {WORD_DETAIL_TABS.map((tab) => {
        const active = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChangeTab(tab.id)}
            className={`relative z-10 inline-flex h-7 items-center justify-center gap-1.5 rounded-full ${
              isDesktop ? 'px-3' : 'px-2.5'
            } transition-colors duration-150 cursor-pointer ${
              active
                ? 'text-[var(--text-primary)] font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {tab.id === 'dict' ? (
              <BookOpen className={isDesktop ? 'h-3.5 w-3.5 shrink-0' : 'h-3 w-3 shrink-0'} />
            ) : (
              <GitBranch className={isDesktop ? 'h-3.5 w-3.5 shrink-0' : 'h-3 w-3 shrink-0'} />
            )}
            <span className="text-trim">{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function getPosChipStyle(pos: string): string {
  const p = pos.toLowerCase();
  if (p === 'v' || p === 'vt' || p === 'vi' || p === 'aux' || p === 'modal') {
    return 'bg-violet-500/12 text-violet-700 dark:bg-violet-400/16 dark:text-violet-300 border-violet-500/20';
  }
  if (p === 'n') {
    return 'bg-sky-500/12 text-sky-700 dark:bg-sky-400/16 dark:text-sky-300 border-sky-500/20';
  }
  if (p === 'adj') {
    return 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/16 dark:text-emerald-300 border-emerald-500/20';
  }
  if (p === 'adv') {
    return 'bg-amber-500/14 text-amber-800 dark:bg-amber-400/16 dark:text-amber-300 border-amber-500/20';
  }
  return 'bg-black/[0.05] text-[var(--text-secondary)] dark:bg-white/[0.08] border-black/[0.08] dark:border-white/[0.1]';
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlightedExample(sentence: string, targetWord: string): ReactNode {
  const cleanTarget = targetWord.trim();
  if (!cleanTarget || cleanTarget.length < 2) return sentence;
  const stem =
    cleanTarget.length >= 4 && !cleanTarget.includes(' ')
      ? cleanTarget.replace(/(?:e|y)$/i, '')
      : cleanTarget;
  const pattern = cleanTarget.includes(' ')
    ? `\\b${escapeRegExp(cleanTarget)}\\b`
    : `\\b(?:${escapeRegExp(cleanTarget)}|${escapeRegExp(stem)}[a-z]{0,4})\\b`;

  try {
    const regex = new RegExp(`(${pattern})`, 'gi');
    const parts = sentence.split(regex);
    if (parts.length <= 1) return sentence;
    return parts.map((part, idx) =>
      idx % 2 === 1 ? (
        <mark
          key={idx}
          className="rounded-xs bg-[var(--accent-soft)] px-0.5 font-semibold text-[var(--text-primary)] underline decoration-[var(--accent)]/40 decoration-1 underline-offset-3"
        >
          {part}
        </mark>
      ) : (
        <span key={idx}>{part}</span>
      )
    );
  } catch {
    return sentence;
  }
}

interface LearnerDictMetaBarProps {
  variant: LearnerDictVariant;
  entry: LearnerDictEntry;
  word: string;
  onDrillWord: (word: string) => void;
}

/**
 * 牛津学习词典风格顶部信息栏：英美双音标发音、Oxford 3000 / 柯林斯星级 / 考试等级徽章、全套词形变化
 */
export function LearnerDictMetaBar({
  variant,
  entry,
  word,
  onDrillWord,
}: LearnerDictMetaBarProps) {
  const isDesktop = variant === 'desktop';
  const hasDualPhonetics = Boolean(entry.ukPhonetic || entry.usPhonetic);
  const hasBadges = Boolean(
    entry.oxford3000 || entry.collinsStars || entry.examTags.length > 0
  );
  const hasInflections = entry.inflections.length > 0 || Boolean(entry.lemma);

  if (!hasDualPhonetics && !hasBadges && !hasInflections) return null;

  return (
    <div className={isDesktop ? 'space-y-3' : 'space-y-2.5'}>
      {/* 英美双音标快捷朗读 */}
      {hasDualPhonetics && (
        <div className="flex flex-wrap items-center gap-2">
          {entry.ukPhonetic && (
            <button
              type="button"
              onClick={() => void speakWord(word, 'en-GB')}
              title="点击朗读英式发音"
              className="inline-flex h-7 items-center justify-center gap-1.5 rounded-full border border-black/[0.07] dark:border-white/[0.1] bg-black/[0.03] dark:bg-white/[0.05] pl-2.5 pr-2 text-[12px] text-[var(--text-secondary)] hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] active:scale-95 transition cursor-pointer"
            >
              <span className="text-trim font-semibold text-[10.5px] uppercase tracking-wide opacity-75">
                英
              </span>
              <span className="font-mono leading-none">/{entry.ukPhonetic}/</span>
              <Volume2 className="h-3 w-3 shrink-0 opacity-75" />
            </button>
          )}
          {entry.usPhonetic && (
            <button
              type="button"
              onClick={() => void speakWord(word, 'en-US')}
              title="点击朗读美式发音"
              className="inline-flex h-7 items-center justify-center gap-1.5 rounded-full border border-black/[0.07] dark:border-white/[0.1] bg-black/[0.03] dark:bg-white/[0.05] pl-2.5 pr-2 text-[12px] text-[var(--text-secondary)] hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] active:scale-95 transition cursor-pointer"
            >
              <span className="text-trim font-semibold text-[10.5px] uppercase tracking-wide opacity-75">
                美
              </span>
              <span className="font-mono leading-none">/{entry.usPhonetic}/</span>
              <Volume2 className="h-3 w-3 shrink-0 opacity-75" />
            </button>
          )}
        </div>
      )}

      {/* Oxford 3000 / 柯林斯星级 / 考试等级标签 */}
      {hasBadges && (
        <div className="flex flex-wrap items-center gap-1.5">
          {entry.oxford3000 && (
            <span className="inline-flex h-[22px] items-center justify-center gap-1 rounded-full border border-emerald-500/28 bg-emerald-500/10 px-2.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-400/14 dark:text-emerald-300">
              <BookOpen className="h-3 w-3 shrink-0" />
              <span className="text-trim">Oxford 3000</span>
            </span>
          )}
          {entry.collinsStars !== null && (
            <span
              title={`柯林斯常用频度 ${entry.collinsStars} 星（满分 5 星）`}
              className="inline-flex h-[22px] items-center justify-center gap-0.5 rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 text-[11px] font-medium text-amber-700 dark:border-amber-400/25 dark:bg-amber-400/12 dark:text-amber-300"
            >
              <span className="mr-0.5 text-[10.5px] text-trim translate-y-[0.35px]">柯林斯</span>
              {Array.from({ length: 5 }, (_, idx) => (
                <Star
                  key={idx}
                  className={`h-2.5 w-2.5 shrink-0 ${
                    idx < entry.collinsStars!
                      ? 'fill-amber-500 text-amber-500 dark:fill-amber-400 dark:text-amber-400'
                      : 'text-amber-500/25 dark:text-amber-400/25'
                  }`}
                />
              ))}
            </span>
          )}
          {entry.examTags.map((tag) => (
            <span
              key={tag}
              className="inline-flex h-[22px] items-center justify-center rounded-full bg-black/[0.048] dark:bg-white/[0.08] px-2.5 text-[11px] font-medium text-[var(--text-muted)]"
            >
              <span className="text-trim translate-y-[0.35px]">{tag}</span>
            </span>
          ))}
        </div>
      )}

      {/* 词形变化栏 */}
      {hasInflections && (
        <div
          className={
            isDesktop
              ? 'flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-black/[0.025] dark:bg-white/[0.035] px-3.5 py-2 text-[12px]'
              : 'flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3 py-2 text-[11.5px]'
          }
        >
          {entry.lemma && (
            <button
              type="button"
              onClick={() => onDrillWord(entry.lemma!)}
              className="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              <span className="text-[var(--text-muted)]">原型</span>
              <span className="font-mono font-semibold">{entry.lemma}</span>
            </button>
          )}
          {entry.inflections.map((inf) => (
            <span key={inf.code} className="inline-flex items-baseline gap-1">
              <span className="text-[var(--text-muted)]">{inf.label}</span>
              <span className="font-mono font-medium text-[var(--text-primary)]">{inf.form}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

interface LearnerDictSensesSectionProps {
  variant: LearnerDictVariant;
  result: WordLookupResult;
  entry: LearnerDictEntry | null;
  loading: boolean;
}

/**
 * 分词性编号双解义项卡片（英英释义 + 精准中文释义一一对照）
 */
export function LearnerDictSensesSection({
  variant,
  result,
  entry,
  loading,
}: LearnerDictSensesSectionProps) {
  const isDesktop = variant === 'desktop';

  if (loading && !entry) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] px-4 py-5 text-[13px] text-[var(--text-muted)]">
        <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
        <span>正在自动加载离线双解词典…</span>
      </div>
    );
  }

  const senseGroups: LearnerDictSenseGroup[] = entry?.senseGroups ?? [];

  if (senseGroups.length === 0) {
    return (
      <section className="space-y-2.5">
        <h3 className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
          词典释义
        </h3>
        <div
          className={
            isDesktop
              ? 'rounded-2xl border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] px-4 py-3.5 text-[13.5px] text-[var(--text-secondary)]'
              : 'rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-3 text-[13px] text-[var(--text-secondary)]'
          }
        >
          {result.meaning ? (
            <p className="leading-relaxed text-[var(--text-primary)]">{result.meaning}</p>
          ) : (
            <p className="text-[var(--text-muted)]">
              离线双解词典暂未收录该词条，可切换「词根词缀」或使用下方 AI 意境精讲查看。
            </p>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
          英汉双解
        </h3>
        <span className="text-[11px] text-[var(--text-muted)]/80">
          {senseGroups.reduce((acc, g) => acc + g.senses.length, 0)} 条义项
        </span>
      </div>

      <div className="space-y-3.5">
        {senseGroups.map((group, gIdx) => (
          <div
            key={`${group.pos || 'default'}-${gIdx}`}
            className={
              isDesktop
                ? 'rounded-2xl border border-black/[0.065] dark:border-white/[0.08] bg-black/[0.018] dark:bg-white/[0.028] px-4 py-3.5 space-y-3'
                : 'rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/75 px-3.5 py-3 space-y-2.5'
            }
          >
            {/* 词性标题徽章 */}
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex h-[24px] items-center justify-center rounded-md border px-2 text-[11.5px] font-semibold tracking-[0.01em] ${getPosChipStyle(
                  group.pos
                )}`}
              >
                <span className="text-trim translate-y-[0.35px]">{group.posLabel}</span>
              </span>
            </div>

            {/* 编号义项列表 */}
            <ol className="space-y-2.5">
              {group.senses.map((sense, sIdx) => (
                <li key={sIdx} className="flex items-start gap-2.5">
                  <span className="mt-[3px] inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.1] font-mono text-[10.5px] font-bold text-[var(--text-secondary)]">
                    <span className="text-trim">{sIdx + 1}</span>
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    {sense.en && (
                      <p
                        className={
                          isDesktop
                            ? 'text-[14px] leading-[1.6] font-medium text-[var(--text-primary)]'
                            : 'text-[13.5px] leading-[1.58] font-medium text-[var(--text-primary)]'
                        }
                      >
                        {sense.en}
                      </p>
                    )}
                    {sense.cn && (
                      <p
                        className={
                          sense.en
                            ? 'text-[13.5px] leading-[1.58] text-[var(--text-primary)]/82'
                            : 'text-[14px] leading-[1.58] font-medium text-[var(--text-primary)]'
                        }
                      >
                        {sense.cn}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </section>
  );
}

interface LearnerDictExamplesSectionProps {
  variant: LearnerDictVariant;
  accent: AccentType;
  word: string;
  entry: LearnerDictEntry | null;
  fallbackExample?: string;
  fallbackExampleCn?: string;
}

/**
 * 地道双语例句（支持目标词柔和强调 + 逐句语音朗读）
 */
export function LearnerDictExamplesSection({
  variant,
  accent,
  word,
  entry,
  fallbackExample,
  fallbackExampleCn,
}: LearnerDictExamplesSectionProps) {
  const isDesktop = variant === 'desktop';
  const examples =
    entry?.examples && entry.examples.length > 0
      ? entry.examples
      : fallbackExample
        ? [{ en: fallbackExample, cn: fallbackExampleCn || '' }]
        : [];

  if (examples.length === 0) return null;

  return (
    <section className="space-y-2.5">
      <h3 className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
        地道双语例句
      </h3>
      <div className="space-y-2.5">
        {examples.map((ex, idx) => (
          <div
            key={idx}
            className={
              isDesktop
                ? 'group relative flex items-start justify-between gap-3 rounded-2xl border border-black/[0.055] dark:border-white/[0.075] bg-black/[0.02] dark:bg-white/[0.03] px-4 py-3'
                : 'relative flex items-start justify-between gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5'
            }
          >
            <div className="min-w-0 flex-1 space-y-1 border-l-2 border-[var(--accent)]/45 pl-3">
              <p
                className={
                  isDesktop
                    ? 'text-[13.5px] leading-[1.62] text-[var(--text-primary)]'
                    : 'text-[13px] leading-[1.58] text-[var(--text-primary)]'
                }
              >
                {renderHighlightedExample(ex.en, word)}
              </p>
              {ex.cn && (
                <p className="text-[12.5px] leading-[1.55] text-[var(--text-muted)]">{ex.cn}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void speakExample(ex.en, accent)}
              aria-label="朗读例句"
              title="朗读例句"
              className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-black/[0.04] dark:bg-white/[0.07] text-[var(--text-muted)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] active:scale-90 transition cursor-pointer"
            >
              <Volume2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

interface LearnerDictAiNuanceSectionProps {
  variant: LearnerDictVariant;
  controller: WordRootController;
  onClose: () => void;
  onOpenAiSettings?: () => void;
}

/**
 * 可选 AI 意境与近义词辨析精讲（柯林斯/牛津风画面感 + 易混词对比，生成后本地缓存）
 */
export function LearnerDictAiNuanceSection({
  variant,
  controller,
  onClose,
  onOpenAiSettings,
}: LearnerDictAiNuanceSectionProps) {
  const isDesktop = variant === 'desktop';
  const {
    aiNuance,
    aiNuanceLoading,
    aiNuanceError,
    aiReady,
    onGenerateAiNuance,
    onDrillWord,
  } = controller;

  if (aiNuance) {
    return (
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-violet-600 dark:text-violet-300">
            <Sparkles className="h-3.5 w-3.5" />
            <span>AI 意境与近义词辨析</span>
          </h3>
          <button
            type="button"
            disabled={aiNuanceLoading}
            onClick={onGenerateAiNuance}
            className="inline-flex h-6 items-center justify-center gap-1 rounded-full px-2 text-[11px] font-medium text-[var(--text-muted)] hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.08] disabled:opacity-50 transition cursor-pointer"
          >
            <RefreshCw className={`h-3 w-3 shrink-0 ${aiNuanceLoading ? 'animate-spin' : ''}`} />
            <span className="text-trim">重新生成</span>
          </button>
        </div>

        <div
          className={
            isDesktop
              ? 'rounded-2xl border border-violet-500/20 bg-violet-500/[0.05] dark:border-violet-400/22 dark:bg-violet-400/[0.07] px-4 py-3.5 space-y-3'
              : 'rounded-2xl border border-violet-500/20 bg-violet-500/[0.05] dark:border-violet-400/22 dark:bg-violet-400/[0.07] px-3.5 py-3 space-y-2.5'
          }
        >
          {aiNuance.registerTone && (
            <span className="inline-flex h-[22px] items-center justify-center rounded-full bg-violet-500/12 dark:bg-violet-400/18 px-2.5 text-[11px] font-medium text-violet-700 dark:text-violet-200">
              <span className="text-trim">{aiNuance.registerTone}</span>
            </span>
          )}

          <p className="text-[13.5px] leading-[1.65] font-medium text-[var(--text-primary)]">
            {aiNuance.coreImage}
          </p>

          {aiNuance.englishSimple && (
            <p className="rounded-xl bg-black/[0.03] dark:bg-white/[0.05] px-3 py-2 text-[12.5px] italic leading-[1.58] text-[var(--text-secondary)]">
              “{aiNuance.englishSimple}”
            </p>
          )}

          {aiNuance.comparisons.length > 0 && (
            <div className="space-y-1.5 pt-0.5">
              <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                易混近义词对比
              </div>
              <div className="space-y-1.5">
                {aiNuance.comparisons.map((cmp) => (
                  <div
                    key={cmp.word}
                    className="flex items-start gap-2 text-[12.5px] leading-[1.55]"
                  >
                    <button
                      type="button"
                      onClick={() => onDrillWord(cmp.word)}
                      className="mt-[1px] inline-flex h-[22px] shrink-0 items-center justify-center rounded-md bg-white/80 dark:bg-white/[0.1] border border-violet-500/25 px-2 text-[11.5px] font-semibold text-violet-700 dark:text-violet-200 hover:border-violet-500/60 transition cursor-pointer"
                    >
                      <span className="text-trim-ex">{cmp.word}</span>
                    </button>
                    <span className="text-[var(--text-secondary)]">{cmp.diff}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {aiNuance.usageTip && (
            <p className="border-t border-violet-500/15 pt-2 text-[12px] leading-[1.55] text-[var(--text-muted)]">
              💡 {aiNuance.usageTip}
            </p>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-1.5">
      <div
        className={
          isDesktop
            ? 'flex items-center justify-between gap-3 rounded-2xl border border-dashed border-violet-500/28 bg-violet-500/[0.035] dark:border-violet-400/25 dark:bg-violet-400/[0.05] px-4 py-3'
            : 'flex items-center justify-between gap-2.5 rounded-xl border border-dashed border-violet-500/28 bg-violet-500/[0.035] dark:border-violet-400/25 dark:bg-violet-400/[0.05] px-3.5 py-2.5'
        }
      >
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-primary)]">
            <Sparkles className="h-3.5 w-3.5 text-violet-500 dark:text-violet-300" />
            <span>AI 意境与近义词辨析</span>
          </div>
          <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
            {aiReady
              ? '用画面感讲透核心意境，并对比最易混近义词（本地自动缓存）'
              : '配置 AI 后可一键生成牛津/柯林斯风格的语境与近义词辨析'}
          </p>
        </div>

        <button
          type="button"
          disabled={aiNuanceLoading}
          onClick={() => {
            if (!aiReady && onOpenAiSettings) {
              onClose();
              onOpenAiSettings();
              return;
            }
            onGenerateAiNuance();
          }}
          className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full bg-violet-600/90 hover:bg-violet-600 dark:bg-violet-500/85 dark:hover:bg-violet-500 px-3.5 text-[12px] font-medium text-white shadow-xs active:scale-95 disabled:opacity-55 transition cursor-pointer"
        >
          {aiNuanceLoading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              <span className="text-trim">生成中…</span>
            </>
          ) : (
            <span className="text-trim">{aiReady ? '讲透意境' : '去配置'}</span>
          )}
        </button>
      </div>
      {aiNuanceError && (
        <p className="px-1 text-[11.5px] text-rose-500 dark:text-rose-400">{aiNuanceError}</p>
      )}
    </section>
  );
}

interface LearnerDictSidebarSectionProps {
  variant: LearnerDictVariant;
  entry: LearnerDictEntry | null;
  onDrillWord: (word: string) => void;
}

/**
 * 右侧辅助栏（桌面端）/ 下方扩展区（移动端）：高频搭配短语 + 按词性分组的可点击同近义词
 */
export function LearnerDictSidebarSection({
  variant,
  entry,
  onDrillWord,
}: LearnerDictSidebarSectionProps) {
  const isDesktop = variant === 'desktop';
  const phrases = entry?.phrases ?? [];
  const synonyms = entry?.synonyms ?? [];

  if (phrases.length === 0 && synonyms.length === 0) return null;

  return (
    <>
      {phrases.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
              <Link2 className="h-3.5 w-3.5 opacity-75" />
              <span>高频短语搭配</span>
            </h3>
            <span className="text-[11px] tabular-nums text-[var(--text-muted)]/75">
              {phrases.length} 条
            </span>
          </div>

          <div className={isDesktop ? 'space-y-1.5' : 'grid grid-cols-1 gap-1.5'}>
            {phrases.map((ph, idx) => (
              <div
                key={`${ph.en}-${idx}`}
                className={
                  isDesktop
                    ? 'rounded-xl bg-white/65 dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.06] px-3 py-2 space-y-0.5'
                    : 'rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3 py-2 flex items-baseline justify-between gap-2'
                }
              >
                <div className="font-mono text-[12.5px] font-semibold text-[var(--text-primary)] leading-snug">
                  {ph.en}
                </div>
                <div className="text-[12px] text-[var(--text-muted)] leading-snug">
                  {ph.cn}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {synonyms.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
              同近义词
            </h3>
            <span className="text-[11px] text-[var(--text-muted)]/75">点击跳查</span>
          </div>

          <div className="space-y-3">
            {synonyms.map((group, idx) => (
              <div key={`${group.pos}-${idx}`} className="space-y-1.5">
                {(group.pos || group.meaning) && (
                  <div className="flex items-baseline gap-1.5 text-[11.5px] text-[var(--text-muted)]">
                    {group.pos && (
                      <span className="font-mono font-semibold text-[var(--text-secondary)]">
                        {group.pos}.
                      </span>
                    )}
                    {group.meaning && <span className="truncate">{group.meaning}</span>}
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {group.words.map((synWord) => (
                    <button
                      key={synWord}
                      type="button"
                      onClick={() => onDrillWord(synWord)}
                      className="group/syn inline-flex h-7 items-center justify-center gap-1 rounded-full border border-black/[0.08] dark:border-white/[0.1] bg-white/80 dark:bg-white/[0.06] pl-3 pr-2 text-[12.5px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/50 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] active:scale-95 transition cursor-pointer"
                    >
                      <span className="text-trim-ex">{synWord}</span>
                      <ChevronRight className="h-3 w-3 shrink-0 opacity-45 group-hover/syn:opacity-90 transition-opacity" />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
