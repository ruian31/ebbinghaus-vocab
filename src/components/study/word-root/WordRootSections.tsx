import { motion } from 'motion/react';
import {
  BookmarkPlus,
  BookPlus,
  Check,
  ChevronRight,
  Loader2,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type { AccentType } from '../../../types/vocab';
import { getMorphemeById } from '../../../data/morphemes';
import { speakWord } from '../../../lib/platform/speech';
import { formatWordMeaningPreview } from '../../../lib/dicts/wordRoots';
import type { WordLookupResult } from '../../../lib/dicts/wordLookup';
import { BookBadgeList } from '../../vocab/BookBadgeList';
import {
  getAnalysisSourceLabel,
  getDesktopMorphemeChipStyle,
  getMobileMorphemeChipStyle,
  getMorphemeKindLabel,
  type WordRootController,
} from './types';

export type WordRootVariant = 'mobile' | 'desktop';

export function WordRootLoadingState({ variant }: { variant: WordRootVariant }) {
  const isDesktop = variant === 'desktop';
  return (
    <div
      className={
        isDesktop
          ? 'flex h-full flex-1 items-center justify-center gap-2.5 py-20 text-[13.5px] text-[var(--text-muted)]'
          : 'flex items-center justify-center gap-2 py-12 text-[13px] text-[var(--text-muted)]'
      }
    >
      <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
      <span className={isDesktop ? 'text-trim' : undefined}>正在检索词根词缀与释义…</span>
    </div>
  );
}

interface WordIdentityHeaderProps {
  variant: WordRootVariant;
  accent: AccentType;
  result: WordLookupResult;
  controller: WordRootController;
  hidePhonetic?: boolean;
}

export function WordIdentityHeader({
  variant,
  accent,
  result,
  controller,
  hidePhonetic = false,
}: WordIdentityHeaderProps) {
  const isDesktop = variant === 'desktop';
  const showLemmaHint =
    Boolean(result.matchedLemma) &&
    result.queryWord.toLowerCase() !== result.word.toLowerCase();
  const showPosBadge =
    Boolean(result.pos) &&
    (!isDesktop || !/^[a-z]{1,4}\.\s*/i.test(result.meaning.trim()));

  const speakButton = (
    <button
      type="button"
      onClick={() => void speakWord(result.word, accent)}
      aria-label={`朗读 ${result.word}`}
      title={
        isDesktop && controller.speakKeyLabel
          ? `朗读发音（快捷键 ${controller.speakKeyLabel}）`
          : '朗读发音'
      }
      className={
        isDesktop
          ? 'inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/[0.045] dark:bg-white/[0.08] text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] active:scale-90 transition cursor-pointer'
          : 'inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 text-[var(--text-secondary)] hover:border-[var(--accent)]/40 hover:text-[var(--accent)] active:scale-90 transition cursor-pointer'
      }
    >
      <Volume2 className="h-3.5 w-3.5" />
    </button>
  );

  const lemmaHint = showLemmaHint ? (
    <p
      className={
        isDesktop
          ? 'mt-1.5 text-[12px] text-[var(--text-muted)]'
          : 'mt-1 text-[11.5px] text-[var(--text-muted)]'
      }
    >
      {isDesktop ? '由词形 ' : '由例句词形 '}
      <span className="font-mono text-[var(--text-secondary)]">{result.queryWord}</span> 自动还原原型
    </p>
  ) : null;

  const vocabAction = result.existingWord ? (
    <span
      className={
        isDesktop
          ? 'inline-flex h-7.5 items-center justify-center gap-1 rounded-full bg-emerald-500/12 dark:bg-emerald-400/15 px-3 text-[12px] font-medium text-emerald-700 dark:text-emerald-300'
          : 'inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 text-[12px] font-medium text-emerald-600 dark:text-emerald-400'
      }
    >
      <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={isDesktop ? 2.5 : undefined} />
      <span className={isDesktop ? 'text-trim' : undefined}>已在词库</span>
    </span>
  ) : result.meaning ? (
    <button
      type="button"
      disabled={controller.adding}
      onClick={controller.onAddToVocab}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] text-[12px] font-medium text-white shadow-xs hover:opacity-92 active:scale-95 disabled:opacity-50 transition cursor-pointer ${
        isDesktop ? 'h-7.5 px-3.5' : 'h-8 px-3'
      }`}
    >
      {controller.adding ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <BookPlus className="h-3.5 w-3.5" />
      )}
      <span className={isDesktop ? 'text-trim' : undefined}>加入词库</span>
    </button>
  ) : null;

  const meaningBlock = result.meaning ? (
    <p
      className={
        isDesktop
          ? 'text-[15.5px] font-medium leading-[1.6] text-[var(--text-primary)]/92'
          : 'mt-2 text-[14.5px] font-medium leading-relaxed text-[var(--text-primary)]'
      }
    >
      {showPosBadge ? (
        <span
          className={
            isDesktop
              ? 'mr-2 inline-flex h-5 items-center rounded-md bg-black/[0.055] dark:bg-white/[0.09] px-1.5 font-mono text-[12px] font-semibold text-[var(--text-secondary)] align-middle'
              : 'mr-1.5 inline-block rounded bg-black/[0.05] dark:bg-white/[0.08] px-1.5 py-0.5 font-mono text-[11.5px] font-semibold text-[var(--text-secondary)]'
          }
        >
          <span className={isDesktop ? 'text-trim' : undefined}>{result.pos}</span>
        </span>
      ) : null}
      {result.meaning}
    </p>
  ) : (
    <p
      className={
        isDesktop
          ? 'text-[13.5px] text-[var(--text-muted)]'
          : 'mt-2 text-[13px] text-[var(--text-muted)]'
      }
    >
      本地离线词典暂未收录该词释义，已自动尝试下方词根词缀拆解。
    </p>
  );

  const bookBadges =
    controller.displayBookIds.length > 0 ? (
      <BookBadgeList
        bookIds={controller.displayBookIds}
        catalogMap={controller.catalogMap}
        activeBookSet={controller.activeBookSet}
        installedSet={controller.installedSet}
        maxVisible={isDesktop ? 5 : 4}
        compact
        showPrefixIcon
      />
    ) : null;

  const wordRow = (
    <div
      className={
        isDesktop
          ? 'flex flex-wrap items-center gap-x-2.5 gap-y-1.5'
          : 'flex flex-wrap items-center gap-2'
      }
    >
      {isDesktop ? (
        <h2 className="text-[31px] font-bold tracking-[-0.03em] leading-[1.12] text-[var(--text-primary)] break-words">
          {result.word}
        </h2>
      ) : (
        <h3 className="text-[22px] font-bold tracking-[-0.02em] leading-tight text-[var(--text-primary)] break-words">
          {result.word}
        </h3>
      )}
      <div className={isDesktop ? 'inline-flex items-center gap-2 pt-0.5' : 'contents'}>
        {!hidePhonetic && result.phonetic && (
          <span
            className={
              isDesktop
                ? 'font-mono text-[13.5px] leading-none text-[var(--text-muted)]'
                : 'font-mono text-[12.5px] text-[var(--text-muted)]'
            }
          >
            {result.phonetic}
          </span>
        )}
        {speakButton}
      </div>
    </div>
  );

  if (isDesktop) {
    return (
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            {wordRow}
            {lemmaHint}
          </div>
          <div className="shrink-0 pt-1">{vocabAction}</div>
        </div>
        {meaningBlock}
        {bookBadges}
      </div>
    );
  }

  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        {wordRow}
        {lemmaHint}
        {meaningBlock}
        {bookBadges && <div className="mt-2.5">{bookBadges}</div>}
      </div>
      {vocabAction}
    </div>
  );
}

interface MorphemeBreakdownSectionProps {
  variant: WordRootVariant;
  result: WordLookupResult;
  controller: WordRootController;
  onClose: () => void;
  onOpenAiSettings?: () => void;
}

export function MorphemeBreakdownSection({
  variant,
  result,
  controller,
  onClose,
  onOpenAiSettings,
}: MorphemeBreakdownSectionProps) {
  const isDesktop = variant === 'desktop';
  const { analysis, hasRootContent } = controller;
  const sourceLabel = getAnalysisSourceLabel(analysis?.source);
  const canSaveMnemonic = Boolean(
    hasRootContent &&
      (analysis?.source === 'ai-saved' || analysis?.source === 'bank-ai') &&
      result.existingWord
  );

  const noteItems = analysis
    ? [
        analysis.logic
          ? {
              key: 'logic',
              desktopLabel: '推导',
              mobileLabel: '推导：',
              text: analysis.logic,
              desktopLabelClass: 'text-[var(--text-muted)]',
              desktopTextClass: 'text-[13.5px] text-[var(--text-primary)]/92',
              mobileBoxClass:
                'bg-[var(--bg-surface)]/80 dark:bg-black/20 text-[12.5px]',
            }
          : null,
        analysis.etymology && analysis.etymology !== analysis.logic
          ? {
              key: 'etymology',
              desktopLabel: '词源',
              mobileLabel: '词源：',
              text: analysis.etymology,
              desktopLabelClass: 'text-[var(--text-muted)]',
              desktopTextClass: 'text-[13px] text-[var(--text-secondary)]',
              mobileBoxClass:
                'bg-[var(--bg-surface)]/65 dark:bg-black/15 text-[12px]',
            }
          : null,
        analysis.curatedMnemonic
          ? {
              key: 'mnemonic',
              desktopLabel: '助记',
              mobileLabel: '精选助记：',
              text: analysis.curatedMnemonic,
              desktopLabelClass: 'text-amber-600 dark:text-amber-400',
              desktopTextClass: 'text-[13px] text-[var(--text-secondary)]',
              mobileBoxClass:
                'bg-[var(--bg-surface)]/65 dark:bg-black/15 text-[12px]',
            }
          : null,
      ].filter((item): item is NonNullable<typeof item> => item !== null)
    : [];

  return (
    <section
      className={
        isDesktop
          ? 'space-y-3.5'
          : 'rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/65 dark:bg-white/[0.03] p-3.5 space-y-3'
      }
    >
      <div className={`flex items-center justify-between gap-2 ${isDesktop ? '' : 'flex-wrap'}`}>
        {isDesktop ? (
          <h3 className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
            构词拆解
          </h3>
        ) : (
          <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-primary)]">
            <span>词根词缀拆解</span>
            {sourceLabel && (
              <span className="rounded-full bg-black/[0.05] dark:bg-white/[0.08] px-2 py-0.5 text-[10.5px] font-normal text-[var(--text-muted)]">
                {sourceLabel}
              </span>
            )}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          {canSaveMnemonic && (
            <button
              type="button"
              disabled={controller.savingToMnemonic || controller.savedToMnemonic}
              onClick={controller.onSaveRootToMnemonic}
              title="可选：将此拆解复制一条到闪卡助记中"
              className={
                isDesktop
                  ? 'inline-flex h-7 items-center justify-center gap-1 rounded-full bg-black/[0.045] dark:bg-white/[0.075] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-black/[0.08] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.12] active:scale-95 disabled:opacity-60 transition cursor-pointer'
                  : 'inline-flex items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)]/80 px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 disabled:opacity-60 transition cursor-pointer'
              }
            >
              {controller.savedToMnemonic ? (
                <Check className="h-3 w-3 text-emerald-500" />
              ) : controller.savingToMnemonic ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <BookmarkPlus className="h-3 w-3" />
              )}
              <span className={isDesktop ? 'text-trim' : undefined}>
                {controller.savedToMnemonic ? '已存入助记' : '存入助记'}
              </span>
            </button>
          )}
          {controller.aiReady && (
            <button
              type="button"
              disabled={controller.aiLoading}
              onClick={controller.onAiBreakdown}
              className={
                isDesktop
                  ? 'inline-flex h-7 items-center justify-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 text-[11.5px] font-medium text-[var(--accent)] hover:opacity-88 active:scale-95 disabled:opacity-50 transition cursor-pointer'
                  : 'inline-flex items-center gap-1 rounded-full border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--accent)] hover:opacity-90 active:scale-95 disabled:opacity-50 transition cursor-pointer'
              }
            >
              {controller.aiLoading ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Sparkles className="h-3 w-3" />
              )}
              <span className={isDesktop ? 'text-trim' : undefined}>
                {controller.aiLoading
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
        <div className={isDesktop ? 'space-y-4' : 'space-y-3'}>
          {analysis.parts.length > 0 && (
            <div className={`flex flex-wrap items-center ${isDesktop ? 'gap-2' : 'gap-1.5'}`}>
              {analysis.parts.map((part, idx) => {
                const clickable = Boolean(part.morphemeId);
                const isSelected = Boolean(
                  part.morphemeId && part.morphemeId === controller.activeMorphemeId
                );
                const desktopTone = isDesktop
                  ? getDesktopMorphemeChipStyle(part.kind, isSelected)
                  : null;
                return (
                  <div
                    key={`${part.text}-${idx}`}
                    className={`inline-flex items-center ${isDesktop ? 'gap-2' : 'gap-1.5'}`}
                  >
                    {idx > 0 && (
                      <span
                        aria-hidden="true"
                        className={
                          isDesktop
                            ? 'text-[13px] font-semibold text-[var(--text-muted)]/60 select-none'
                            : 'text-[12px] font-bold text-[var(--text-muted)]'
                        }
                      >
                        +
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={!clickable}
                      onClick={() => {
                        if (!part.morphemeId) return;
                        controller.onSelectMorpheme(part.morphemeId);
                      }}
                      title={
                        clickable
                          ? isDesktop
                            ? '点击在右侧切换该词素的同族词'
                            : '点击查看该词根/词缀的同族词'
                          : undefined
                      }
                      className={
                        isDesktop
                          ? `min-w-[84px] rounded-2xl border px-3.5 py-2.5 text-left transition ${desktopTone!.card} ${
                              clickable ? 'cursor-pointer active:scale-[0.97]' : 'cursor-default'
                            }`
                          : `rounded-xl border px-2.5 py-1.5 text-left transition ${getMobileMorphemeChipStyle(
                              part.kind,
                              isSelected
                            )} ${clickable ? 'cursor-pointer active:scale-95' : 'cursor-default'}`
                      }
                    >
                      <div
                        className={
                          isDesktop
                            ? 'flex items-center justify-between gap-2.5'
                            : 'flex items-center gap-1'
                        }
                      >
                        <span
                          className={
                            isDesktop
                              ? `font-mono text-[15px] font-bold tracking-[-0.01em] leading-none ${desktopTone!.tag}`
                              : 'font-mono text-[13px] font-bold leading-none'
                          }
                        >
                          {part.text}
                        </span>
                        <span
                          className={
                            isDesktop
                              ? 'inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--text-muted)]'
                              : 'text-[10.5px] opacity-75'
                          }
                        >
                          {isDesktop && (
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${desktopTone!.dot}`}
                            />
                          )}
                          <span className={isDesktop ? 'text-trim' : undefined}>
                            {getMorphemeKindLabel(part.kind)}
                          </span>
                        </span>
                      </div>
                      <div
                        className={
                          isDesktop
                            ? 'mt-1.5 text-[12px] leading-snug text-[var(--text-primary)]/90'
                            : 'mt-1 text-[11.5px] leading-snug text-[var(--text-primary)] opacity-90'
                        }
                      >
                        {part.meaning}
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {noteItems.length > 0 &&
            (isDesktop ? (
              <div className="rounded-2xl bg-black/[0.028] dark:bg-white/[0.04] px-4.5 py-1 divide-y divide-black/[0.055] dark:divide-white/[0.065]">
                {noteItems.map((note) => (
                  <div key={note.key} className="flex items-baseline gap-3 py-3">
                    <span
                      className={`w-10 shrink-0 text-[12px] font-semibold leading-[1.65] ${note.desktopLabelClass}`}
                    >
                      {note.desktopLabel}
                    </span>
                    <p className={`flex-1 leading-[1.65] ${note.desktopTextClass}`}>{note.text}</p>
                  </div>
                ))}
              </div>
            ) : (
              noteItems.map((note) => (
                <div
                  key={note.key}
                  className={`rounded-xl border border-[var(--border-subtle)] px-3 py-2 leading-relaxed text-[var(--text-secondary)] ${note.mobileBoxClass}`}
                >
                  <span className="mr-1 font-medium text-[var(--text-primary)]">
                    {note.mobileLabel}
                  </span>
                  {note.text}
                </div>
              ))
            ))}

          {!isDesktop && analysis.explorableMorphemeIds.length > 0 && (
            <p className="text-[11px] text-[var(--text-muted)]">
              提示：点击上方带色词根或词缀块，可展开同根/同缀词族并继续点词串查。
            </p>
          )}
        </div>
      ) : (
        <div
          className={
            isDesktop
              ? 'rounded-2xl bg-black/[0.028] dark:bg-white/[0.04] px-4.5 py-4 space-y-2 text-[13px] text-[var(--text-muted)]'
              : 'space-y-2 text-[12.5px] text-[var(--text-muted)]'
          }
        >
          <p>
            该词属于基础根词或暂无现成词根拆分。
            {controller.otherMnemonics[0]
              ? `可参考记忆法：「${controller.otherMnemonics[0]}」`
              : ''}
          </p>
          {!controller.aiReady && onOpenAiSettings && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAiSettings();
              }}
              className={`inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline cursor-pointer ${
                isDesktop ? 'text-[12.5px]' : 'text-[12px]'
              }`}
            >
              <Sparkles className={isDesktop ? 'h-3.5 w-3.5' : 'h-3 w-3'} />
              <span>配置 AI 助记可对任意生词实时生成词根拆解 →</span>
            </button>
          )}
        </div>
      )}

      {controller.aiError && (
        <p className={`text-rose-600 dark:text-rose-400 ${isDesktop ? 'text-[12.5px]' : 'text-[12px]'}`}>
          {controller.aiError}
        </p>
      )}
    </section>
  );
}

interface WordRootExampleSectionProps {
  variant: WordRootVariant;
  example?: string;
  exampleCn?: string;
}

export function WordRootExampleSection({
  variant,
  example,
  exampleCn,
}: WordRootExampleSectionProps) {
  if (!example) return null;
  const isDesktop = variant === 'desktop';
  return (
    <section
      className={
        isDesktop
          ? 'space-y-1.5 border-l-2 border-[var(--accent)]/35 pl-4 py-0.5'
          : 'rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 dark:bg-white/[0.025] px-3.5 py-2.5 space-y-1'
      }
    >
      <div
        className={
          isDesktop
            ? 'text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]'
            : 'text-[11px] font-medium text-[var(--text-muted)]'
        }
      >
        例句
      </div>
      <p
        className={
          isDesktop
            ? 'text-[13.5px] italic leading-[1.65] text-[var(--text-primary)]/85'
            : 'text-[13px] italic leading-relaxed text-[var(--text-secondary)]'
        }
      >
        {example}
      </p>
      {exampleCn && (
        <p
          className={
            isDesktop
              ? 'text-[12.5px] leading-[1.6] text-[var(--text-muted)]'
              : 'text-[12px] leading-relaxed text-[var(--text-muted)]'
          }
        >
          {exampleCn}
        </p>
      )}
    </section>
  );
}

interface NetworkWordItemProps {
  variant: WordRootVariant;
  word: string;
  pos?: string;
  meaning?: string;
  inVocab?: boolean;
  mobileHoverClass?: string;
  onSelect: (word: string) => void;
}

function NetworkWordItem({
  variant,
  word,
  pos,
  meaning,
  inVocab,
  mobileHoverClass = 'hover:border-[var(--accent)]/45',
  onSelect,
}: NetworkWordItemProps) {
  const preview = formatWordMeaningPreview(pos, meaning);
  if (variant === 'desktop') {
    return (
      <button
        type="button"
        onClick={() => onSelect(word)}
        className="group flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left hover:bg-black/[0.045] dark:hover:bg-white/[0.07] active:scale-[0.985] transition cursor-pointer"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate font-mono text-[13.5px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
              {word}
            </span>
            {inVocab && (
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" title="已在本地词库" />
            )}
          </div>
          <div className="mt-0.5 truncate text-[12px] text-[var(--text-muted)]">{preview}</div>
        </div>
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]/40 opacity-0 -translate-x-0.5 group-hover:opacity-100 group-hover:translate-x-0 transition" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onSelect(word)}
      className={`rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 dark:bg-white/[0.04] px-3 py-2 text-left ${mobileHoverClass} active:scale-[0.98] transition cursor-pointer`}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="truncate font-mono text-[13px] font-semibold text-[var(--text-primary)]">
          {word}
        </span>
        {inVocab && (
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" title="已在本地词库" />
        )}
      </div>
      <div className="mt-0.5 truncate text-[11.5px] text-[var(--text-muted)]">{preview}</div>
    </button>
  );
}

interface WordRootNetworkSectionProps {
  variant: WordRootVariant;
  controller: WordRootController;
}

export function WordRootNetworkSection({
  variant,
  controller,
}: WordRootNetworkSectionProps) {
  const isDesktop = variant === 'desktop';
  const {
    analysis,
    cognates,
    activeMorphemeId,
    familyResult,
    loadingFamily,
    onSelectMorpheme,
    onDrillWord,
  } = controller;
  const explorableIds = analysis?.explorableMorphemeIds ?? [];
  const hasAnyNetworkItems =
    cognates.length > 0 ||
    explorableIds.length > 0 ||
    loadingFamily ||
    Boolean(familyResult?.words.length);

  if (isDesktop && !hasAnyNetworkItems) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-4 text-center text-[12.5px] leading-relaxed text-[var(--text-muted)]">
        <p>已深入至基础词条，暂无更多衍生词。</p>
        <p className="mt-1 text-[11.5px] opacity-80">可点击左上角返回或按 ⌫ 回到上一词</p>
      </div>
    );
  }

  const showFamilySection = isDesktop
    ? explorableIds.length > 0 || loadingFamily || Boolean(familyResult?.words.length)
    : loadingFamily || Boolean(familyResult?.words.length);

  return (
    <>
      {cognates.length > 0 && (
        <section className="space-y-2">
          {isDesktop ? (
            <div className="flex items-center justify-between px-2">
              <h3 className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
                同根衍生词
              </h3>
              <span className="text-[11px] tabular-nums text-[var(--text-muted)]/75">
                {Math.min(cognates.length, 8)} 词
              </span>
            </div>
          ) : (
            <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--text-secondary)]">
              <span>同根衍生词</span>
              <span className="font-normal text-[var(--text-muted)]">点击直接查词</span>
            </div>
          )}
          <div className={isDesktop ? 'space-y-0.5' : 'grid grid-cols-2 gap-2'}>
            {cognates.slice(0, 8).map((c) => (
              <NetworkWordItem
                key={c.word}
                variant={variant}
                word={c.word}
                pos={c.pos}
                meaning={c.meaning}
                onSelect={onDrillWord}
              />
            ))}
          </div>
        </section>
      )}

      {showFamilySection && (
        <section className={isDesktop ? 'space-y-2.5' : 'space-y-2'}>
          {isDesktop ? (
            <div className="space-y-2 px-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
                  {familyResult
                    ? `${getMorphemeKindLabel(familyResult.morpheme.kind)}「${familyResult.morpheme.label}」同族词`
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
          ) : (
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span className="font-semibold text-[var(--text-secondary)]">
                {familyResult
                  ? `${getMorphemeKindLabel(familyResult.morpheme.kind)}「${familyResult.morpheme.label}」同族词 · ${familyResult.morpheme.meaning}`
                  : '正在加载同族词…'}
              </span>
            </div>
          )}

          {loadingFamily ? (
            <div
              className={
                isDesktop
                  ? 'flex items-center gap-1.5 px-2.5 py-3 text-[12px] text-[var(--text-muted)]'
                  : 'flex items-center gap-1.5 py-2 text-[12px] text-[var(--text-muted)]'
              }
            >
              <Loader2 className={`h-3.5 w-3.5 animate-spin ${isDesktop ? 'text-[var(--accent)]' : ''}`} />
              <span className={isDesktop ? 'text-trim' : undefined}>匹配词库中…</span>
            </div>
          ) : familyResult && familyResult.words.length > 0 ? (
            isDesktop ? (
              <motion.div
                key={activeMorphemeId ?? 'family'}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-0.5"
              >
                {familyResult.words.map((item) => (
                  <NetworkWordItem
                    key={item.word}
                    variant="desktop"
                    word={item.word}
                    pos={item.pos}
                    meaning={item.meaning}
                    inVocab={item.inVocab}
                    onSelect={onDrillWord}
                  />
                ))}
              </motion.div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {familyResult.words.map((item) => (
                  <NetworkWordItem
                    key={item.word}
                    variant="mobile"
                    word={item.word}
                    pos={item.pos}
                    meaning={item.meaning}
                    inVocab={item.inVocab}
                    mobileHoverClass="hover:border-violet-500/45"
                    onSelect={onDrillWord}
                  />
                ))}
              </div>
            )
          ) : null}
        </section>
      )}
    </>
  );
}
