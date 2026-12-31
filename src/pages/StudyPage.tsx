import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BookMarked, ChevronDown, Layers, ListChecks, Undo2 } from 'lucide-react';
import { GlassButton, GlassCounter } from '@/components/liquid-glass';
import { toast } from '@/components/ui/Toast';
import { CurveLoadingMark } from '../components/ui/CurveLoadingMark';
import { useLiquidGlassEnabled } from '../lib/ui/liquidGlassMode';
import type {
  AiMnemonicStyle,
  PlacementResult,
  ReviewRating,
  StudyMode,
  UserSettings,
  WordItem,
} from '../types/vocab';
import { isNoBookSelected } from '../lib/dicts/dictLoader';
import { normalizeAiConfig } from '../lib/ai';
import { previewNextInterval } from '../lib/learning/ebbinghaus';
import { DEFAULT_SHORTCUTS, formatKeyCode } from '../lib/ui/shortcuts';
import {
  extractEditableLetters,
  recommendSpellingRating,
  type SpellingResultSummary,
} from '../lib/learning/spelling';
import { speakWord } from '../lib/platform/speech';
import {
  SWIPE_HINT_MAX_PASSIVE_RATINGS,
  markSwipeHintDismissed,
  shouldShowSwipeHint,
} from '../lib/ui/swipeHint';
import { useIsMobile } from '../hooks/ui/useIsMobile';
import { useKeyboardShortcuts } from '../hooks/ui/useKeyboardShortcuts';
import { useMobileKeyboardOpen } from '../hooks/ui/useMobileKeyboardOpen';
import type { CardDragContext, useStudySession } from '../hooks/study/useStudySession';
import { BookSwitchTooltip } from '../components/study/BookSwitchTooltip';
import { EmptyBookWelcome } from '../components/study/EmptyBookWelcome';
import { FLASHCARD_HEIGHT_CLASS } from '../components/study/flashcard/Flashcard';
import { FlashcardDeck } from '../components/study/flashcard/FlashcardDeck';
import type { WordDetailTab } from '../components/study/word-root';
import { RatingBar } from '../components/study/flashcard/RatingBar';
import { SessionComplete } from '../components/study/SessionComplete';
import type { SpellInputBridge } from '../components/study/modes/SpellingPractice';
import { StudyModeSwitch } from '../components/study/modes/StudyModeSwitch';

const RATING_LABELS: Record<ReviewRating, string> = {
  1: '忘记',
  2: '模糊',
  3: '记得',
  4: '简单',
};

const DailyProgressContext = createContext({ completed: 0, total: 0 });

/**
 * 通过 Context 读取进度数字，保持传入 GlassButton 的子元素无变动 props，
 * 避免触发 GlassSwap 对整段「今日学习 35 / 74」的模糊重绘闪烁，让 GlassCounter 只平滑滚动变化的数字位。
 */
function DailyProgressGlassLabel() {
  const { completed, total } = useContext(DailyProgressContext);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className="text-trim">今日学习</span>
      <strong className="inline-flex items-center gap-1 font-semibold tabular-nums text-[var(--text-primary)]">
        <GlassCounter value={completed} follow />
        <span className="text-trim opacity-70">/</span>
        <GlassCounter value={total} follow />
      </strong>
    </span>
  );
}

interface StudyPageProps {
  settings: UserSettings;
  onUpdateSettings: (partial: Partial<UserSettings>) => Promise<UserSettings>;
  session: ReturnType<typeof useStudySession>;
  activeBookName: string;
  bookCount?: number;
  placementResult?: PlacementResult | null;
  showBookHint?: boolean;
  onDismissBookHint?: () => void;
  onOpenBookSelector: () => void;
  onOpenUnitSelector?: () => void;
  onOpenPlacementTest: (mode: 'quiz' | 'result') => void;
  onTryStarterBook: () => void;
  onOpenDailyReview: () => void;
  onOpenCheckinPoster?: () => void;
  onOpenAiSettings?: () => void;
  onLookupWord?: (word: string, knownWord?: WordItem, initialTab?: WordDetailTab) => void;
  isActive: boolean;
}

export const StudyPage = memo(function StudyPage({
  settings,
  onUpdateSettings,
  session,
  activeBookName,
  bookCount = 0,
  placementResult = null,
  showBookHint = false,
  onDismissBookHint,
  onOpenBookSelector,
  onOpenUnitSelector,
  onOpenPlacementTest,
  onTryStarterBook,
  onOpenDailyReview,
  onOpenCheckinPoster,
  onOpenAiSettings,
  onLookupWord,
  isActive,
}: StudyPageProps) {
  const {
    loading,
    currentWord,
    upcomingDeck,
    revealed,
    lastExitTransition,
    canUndo,
    lastUndoAction,
    lastUndoEventId,
    completedCount,
    totalSessionPlanned,
    backlogCount,
    dailyNewCap,
    newWordsCappedForRamp,
    remainingNewAvailable,
    upcomingReviewCount,
    handleReveal,
    handleRate,
    handleMasterWord,
    handleUndo,
    consumeExitTransition,
    consumeUndoEvent,
    handleSelectMnemonicIndex,
    handleAppendMnemonic,
    handleAppendMnemonics,
    handleEditMnemonicAt,
    loadMoreNewWords,
    loadMoreDueReviews,
    loadAheadReviews,
  } = session;

  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const mobileKeyboardOpen = useMobileKeyboardOpen();
  const studyMode: StudyMode = settings.studyMode ?? 'recall';
  const [hoveredRating, setHoveredRating] = useState<ReviewRating | null>(null);
  const [hoveredMaster, setHoveredMaster] = useState(false);
  const [dragPillVisible, setDragPillVisible] = useState(false);
  const [spellingSummary, setSpellingSummary] = useState<SpellingResultSummary | null>(null);
  const [spellInputFocused, setSpellInputFocused] = useState(false);
  const [swipeHintEligible, setSwipeHintEligible] = useState<boolean>(() => shouldShowSwipeHint());
  const spellInputRef = useRef<HTMLInputElement | null>(null);
  const spellCharHandlerRef = useRef<((ch: string) => void) | null>(null);
  const passiveRatingCountRef = useRef(0);
  const revealedRef = useRef(revealed);
  revealedRef.current = revealed;
  const lastRevealAtRef = useRef(0);
  const stageTapRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);

  const dismissSwipeHint = useCallback(() => {
    markSwipeHintDismissed();
    setSwipeHintEligible(false);
  }, []);

  const handleRateWithSwipeHint = useCallback(
    async (rating: ReviewRating, dragContext?: CardDragContext) => {
      // 移动端点击底部热区揭晓后，极短时间内忽略因手指抖动/连点落在新浮现评分按钮上的误触
      if (
        isMobile &&
        !dragContext &&
        lastRevealAtRef.current > 0 &&
        performance.now() - lastRevealAtRef.current < 120
      ) {
        return;
      }
      if (swipeHintEligible) {
        if (dragContext) {
          dismissSwipeHint();
        } else {
          passiveRatingCountRef.current += 1;
          if (passiveRatingCountRef.current >= SWIPE_HINT_MAX_PASSIVE_RATINGS) {
            dismissSwipeHint();
          }
        }
      }
      await handleRate(rating, dragContext);
    },
    [isMobile, swipeHintEligible, dismissSwipeHint, handleRate]
  );

  useEffect(() => {
    setHoveredRating(null);
    setHoveredMaster(false);
    if (!revealed) {
      lastRevealAtRef.current = 0;
      setSpellingSummary(null);
    }
  }, [currentWord?.id, currentWord?.reviewCount, revealed]);

  const handleStudyModeChange = useCallback(
    (nextMode: StudyMode) => {
      if (nextMode === studyMode) return;
      if (showBookHint) {
        onDismissBookHint?.();
      }
      setSpellingSummary(null);
      if (nextMode === 'listen' && currentWord && !revealedRef.current) {
        // 同步在用户点击调用栈内发音，确保 iOS / 微信 / 小红书 WebView 音频稳定起播
        speakWord(currentWord.word, settings.accent);
      }
      void onUpdateSettings({ studyMode: nextMode });
    },
    [studyMode, showBookHint, onDismissBookHint, currentWord, settings.accent, onUpdateSettings]
  );

  const handleSpeak = () => {
    if (currentWord) {
      speakWord(currentWord.word, settings.accent);
    }
  };

  const handleToggleAccent = async () => {
    const nextAccent = settings.accent === 'en-US' ? 'en-GB' : 'en-US';
    if (currentWord) {
      // 在点击事件的同步调用栈内触发发音，避免 await 存储写入后被 iOS / 微信 / 小红书 WebView 拦截
      speakWord(currentWord.word, nextAccent);
    }
    await onUpdateSettings({ accent: nextAccent });
  };

  const handleUpdateAiStyles = async (styles: AiMnemonicStyle[]) => {
    const nextAiConfig = normalizeAiConfig({
      ...settings.aiConfig,
      styles,
      updatedAt: Date.now(),
    });
    await onUpdateSettings({ aiConfig: nextAiConfig });
  };

  const masterToastIdsByLogRef = useRef<Map<string, string>>(new Map());

  const dismissMasterToastByLogId = (logId?: string) => {
    if (!logId) return;
    const toastId = masterToastIdsByLogRef.current.get(logId);
    if (toastId) {
      masterToastIdsByLogRef.current.delete(logId);
      toast.dismiss(toastId);
    }
  };

  const handleUndoWithToast = async (expectedLogId?: string) => {
    if (!canUndo && !expectedLogId) return;
    const undone = await handleUndo(expectedLogId);
    if (undone) {
      dismissMasterToastByLogId(undone.logId);
      if (undone.action === 'master') {
        toast(`已撤销「${undone.word}」的标熟`, {
          description: '已恢复至标熟前的学习状态',
        });
      } else {
        toast(`已撤销「${undone.word}」的评分`, {
          description: `原评分：${RATING_LABELS[undone.rating]}`,
        });
      }
    }
  };

  const handleMasterWithToast = async () => {
    if (!currentWord) return;
    if (showBookHint) {
      onDismissBookHint?.();
    }
    if (swipeHintEligible && revealed) {
      passiveRatingCountRef.current += 1;
      if (passiveRatingCountRef.current >= SWIPE_HINT_MAX_PASSIVE_RATINGS) {
        dismissSwipeHint();
      }
    }
    setHoveredMaster(false);
    const result = await handleMasterWord();
    if (!result) return;
    const toastId = toast.success(`已标熟「${result.word}」`, {
      description: '已标记为已掌握，后续不再安排复习',
      duration: 4200,
      onDismiss: () => {
        masterToastIdsByLogRef.current.delete(result.logId);
      },
      action: {
        label: '撤销',
        onAction: () => {
          void handleUndoWithToast(result.logId);
        },
      },
    });
    masterToastIdsByLogRef.current.set(result.logId, toastId);
  };

  const handleOpenBookSelectorWithHintDismiss = () => {
    if (showBookHint) {
      onDismissBookHint?.();
    }
    onOpenBookSelector();
  };

  const handleRevealWithHintDismiss = useCallback(() => {
    if (revealedRef.current) return;
    revealedRef.current = true;
    lastRevealAtRef.current = performance.now();
    if (showBookHint) {
      onDismissBookHint?.();
    }
    handleReveal();
  }, [showBookHint, onDismissBookHint, handleReveal]);

  const handleSpellingComplete = useCallback(
    (summary: SpellingResultSummary) => {
      setSpellingSummary(summary);
      handleRevealWithHintDismiss();
    },
    [handleRevealWithHintDismiss]
  );

  const handleSpellingSkip = useCallback(
    (summary: SpellingResultSummary) => {
      setSpellingSummary(summary);
      handleRevealWithHintDismiss();
    },
    [handleRevealWithHintDismiss]
  );

  const handleSpellingAutoAdvance = useCallback(
    (summary: SpellingResultSummary) => {
      setSpellingSummary(null);
      void handleRateWithSwipeHint(summary.recommendedRating);
    },
    [handleRateWithSwipeHint]
  );

  const handleRevealAction = useCallback(() => {
    if (studyMode === 'spell' && currentWord && !revealedRef.current) {
      if (isMobile) {
        spellInputRef.current?.blur();
      }
      const editableCount = extractEditableLetters(currentWord.word).length;
      setSpellingSummary({
        wordId: currentWord.id,
        editableCount,
        mistakes: 0,
        hints: 0,
        perfect: false,
        skipped: true,
        recommendedRating: recommendSpellingRating({
          editableCount,
          mistakes: 0,
          hints: 0,
          skipped: true,
        }),
      });
    }
    handleRevealWithHintDismiss();
  }, [studyMode, currentWord, isMobile, handleRevealWithHintDismiss]);

  const spellInputBridge = useMemo<SpellInputBridge>(
    () => ({
      focused: spellInputFocused,
      focus: () => {
        spellInputRef.current?.focus({ preventScroll: true });
      },
      blur: () => {
        spellInputRef.current?.blur();
      },
      registerCharHandler: (handler) => {
        spellCharHandlerRef.current = handler;
      },
    }),
    [spellInputFocused]
  );

  const activeSuggestedRating: ReviewRating | null =
    studyMode === 'spell' && revealed && spellingSummary && spellingSummary.wordId === currentWord?.id
      ? spellingSummary.recommendedRating
      : null;

  const handleStagePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isMobile || loading || !currentWord || revealedRef.current || studyMode === 'spell') return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!e.isPrimary) return;

      const target = e.target as HTMLElement | null;
      if (!target || !e.currentTarget.contains(target)) return;
      if (
        target.closest(
          'button, a, input, textarea, [data-flashcard-surface="true"], [data-no-stage-reveal="true"]'
        )
      ) {
        return;
      }

      stageTapRef.current = {
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
      };
    },
    [isMobile, loading, currentWord, studyMode]
  );

  const handleStagePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const tap = stageTapRef.current;
    if (!tap || tap.pointerId !== e.pointerId) return;
    if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 10) {
      stageTapRef.current = null;
    }
  }, []);

  const handleStagePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const tap = stageTapRef.current;
      if (!tap || tap.pointerId !== e.pointerId) return;
      stageTapRef.current = null;
      if (!revealedRef.current) {
        handleRevealWithHintDismiss();
      }
    },
    [handleRevealWithHintDismiss]
  );

  const handleStagePointerCancel = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (stageTapRef.current?.pointerId === e.pointerId) {
      stageTapRef.current = null;
    }
  }, []);

  useKeyboardShortcuts({
    enabled: isActive,
    disableSingleKeyShortcuts: studyMode === 'spell' && !revealed,
    hasCurrentWord: Boolean(currentWord),
    revealed,
    canUndo,
    shortcuts: settings.shortcuts,
    onReveal: handleRevealAction,
    onSpeak: handleSpeak,
    onUndo: () => {
      void handleUndoWithToast();
    },
    onMaster: () => {
      void handleMasterWithToast();
    },
    onOpenRoots:
      currentWord && onLookupWord
        ? () => {
            onLookupWord(currentWord.word, currentWord, 'roots');
          }
        : undefined,
    onRate: handleRateWithSwipeHint,
    onConfirmSuggested: activeSuggestedRating
      ? () => {
          void handleRateWithSwipeHint(activeSuggestedRating);
        }
      : undefined,
  });

  const undoKeyLabel = formatKeyCode((settings.shortcuts ?? DEFAULT_SHORTCUTS).undo);
  const undoTitle = lastUndoAction
    ? lastUndoAction.action === 'master'
      ? `撤销上次标熟：「${lastUndoAction.word}」（恢复标熟前状态）· ${undoKeyLabel} / Ctrl+Z`
      : `撤销上次评分：「${lastUndoAction.word}」（原评分：${RATING_LABELS[lastUndoAction.rating]}）· ${undoKeyLabel} / Ctrl+Z`
    : `暂无可撤销的操作（${undoKeyLabel} / Ctrl+Z）`;

  const noBookSelected = isNoBookSelected(settings.activeBookId);
  const showFloatingBookHint = showBookHint && !noBookSelected;

  const headerStageTitle = loading
    ? '正在加载...'
    : noBookSelected
    ? '选择词书开始学习'
    : currentWord
    ? currentWord.inSessionRetry
      ? previewNextInterval(currentWord, settings.intervalsHours)
      : currentWord.stage === 0
      ? previewNextInterval(currentWord, settings.intervalsHours)
      : `第 ${currentWord.stage} 阶段 · ${previewNextInterval(currentWord, settings.intervalsHours)}`
    : '今日计划已完成';

  const mobileLayout = settings.mobileRatingLayout ?? 'grid2x2';
  const mobileSticky = settings.mobileRatingSticky ?? true;
  const isMobileSpellingKeyboard =
    isMobile && studyMode === 'spell' && !revealed && !loading && Boolean(currentWord) && mobileKeyboardOpen;
  const useStickyMobileDock =
    isMobile && mobileSticky && !loading && Boolean(currentWord) && !isMobileSpellingKeyboard;
  const dailyProgressValue = useMemo(
    () => ({ completed: completedCount, total: totalSessionPlanned }),
    [completedCount, totalSessionPlanned]
  );

  const canTapStageToReveal =
    isMobile && !loading && Boolean(currentWord) && !revealed && studyMode !== 'spell';

  return (
    <div
      className={`flex h-full flex-col overflow-hidden ${
        canTapStageToReveal ? 'cursor-pointer' : ''
      }`}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerUp}
      onPointerCancel={handleStagePointerCancel}
    >
      {/* Persistent hidden input for continuous mobile/desktop spelling without keyboard drop between words */}
      {studyMode === 'spell' && !loading && Boolean(currentWord) && (
        <input
          ref={spellInputRef}
          type="text"
          data-spelling-input="true"
          inputMode="text"
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          aria-label={currentWord ? `拼写单词：${currentWord.meaning}` : '拼写输入'}
          onFocus={() => setSpellInputFocused(true)}
          onBlur={() => setSpellInputFocused(false)}
          onChange={(e) => {
            const val = e.target.value;
            e.target.value = '';
            if (!val) return;
            for (const ch of val) {
              spellCharHandlerRef.current?.(ch);
            }
          }}
          className="sr-only"
        />
      )}

      {/* Desktop Top Status Header (unmounted on mobile to avoid hidden WebGL2 glass hosts) */}
      {!isMobile && (glass ? (
        <header className="relative z-40 hidden md:flex h-[58px] shrink-0 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-white/45 dark:bg-[#10131a]/45 backdrop-blur-xl px-7">
          <div className="flex items-center gap-3 min-w-0">
            <span className="truncate text-[14.5px] font-semibold text-[var(--text-primary)]">
              {headerStageTitle}
            </span>
            <div className="relative shrink-0">
              <GlassButton
                size="sm"
                material="clear"
                icon={<ChevronDown />}
                iconPosition="end"
                onClick={handleOpenBookSelectorWithHintDismiss}
                title="点击切换学习词书"
                className="max-w-[260px]"
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <BookMarked className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate max-w-[180px]">{activeBookName}</span>
                </span>
              </GlassButton>
              <AnimatePresence>
                {showFloatingBookHint && onDismissBookHint && (
                  <BookSwitchTooltip
                    bookCount={bookCount}
                    onDismiss={onDismissBookHint}
                  />
                )}
              </AnimatePresence>
            </div>
            {onOpenUnitSelector && (
              <GlassButton
                size="sm"
                material="clear"
                icon={<Layers />}
                iconPosition="start"
                onClick={onOpenUnitSelector}
                title="按分册 / 单元选择学习范围"
                className="shrink-0"
              >
                选单元
              </GlassButton>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-3 text-[12.5px]">
            <GlassButton
              size="sm"
              material="clear"
              icon={<Undo2 />}
              iconPosition="start"
              onClick={() => void handleUndoWithToast()}
              disabled={!canUndo}
              title={undoTitle}
              aria-label={undoTitle}
            >
              <span className="inline-flex items-center gap-1.5 leading-none">
                <span className="text-trim">撤销</span>
                <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded bg-black/8 dark:bg-white/12 px-1 font-mono text-[10.5px] leading-none">
                  <span className="text-trim">{undoKeyLabel}</span>
                </span>
              </span>
            </GlassButton>
            <DailyProgressContext.Provider value={dailyProgressValue}>
              <GlassButton
                size="sm"
                material="clear"
                icon={<ListChecks />}
                iconPosition="start"
                onClick={onOpenDailyReview}
                title="点击查看今日背词清单"
              >
                <DailyProgressGlassLabel />
              </GlassButton>
            </DailyProgressContext.Provider>
          </div>
        </header>
      ) : (
        <header className="relative z-40 hidden md:flex h-[58px] shrink-0 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 backdrop-blur-md px-7">
          <div className="flex items-center gap-3 min-w-0">
            <span className="truncate text-[14.5px] font-semibold text-[var(--text-primary)]">
              {headerStageTitle}
            </span>
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={handleOpenBookSelectorWithHintDismiss}
                title="点击切换学习词书"
                className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-[12px] font-medium leading-none text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
              >
                <BookMarked className="h-3.5 w-3.5 shrink-0" />
                <span className="text-trim max-w-[190px] truncate py-[3px]">{activeBookName}</span>
                <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
              </button>
              <AnimatePresence>
                {showFloatingBookHint && onDismissBookHint && (
                  <BookSwitchTooltip
                    bookCount={bookCount}
                    onDismiss={onDismissBookHint}
                  />
                )}
              </AnimatePresence>
            </div>
            {onOpenUnitSelector && (
              <button
                type="button"
                onClick={onOpenUnitSelector}
                title="按分册 / 单元选择学习范围"
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-[12px] font-medium leading-none text-[var(--accent)] hover:border-[var(--accent)] transition-colors cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span className="text-trim">选单元</span>
              </button>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2.5 text-[12.5px]">
            <button
              type="button"
              onClick={() => void handleUndoWithToast()}
              disabled={!canUndo}
              title={undoTitle}
              aria-label={undoTitle}
              className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium leading-none transition-colors ${
                canUndo
                  ? 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer'
                  : 'border-[var(--border-subtle)]/70 bg-[var(--bg-subtle)]/50 text-[var(--text-muted)] opacity-50 cursor-not-allowed'
              }`}
            >
              <Undo2 className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">撤销</span>
              <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded bg-[var(--bg-subtle)] px-1 font-mono text-[10.5px] text-[var(--text-muted)]">
                <span className="text-trim">{undoKeyLabel}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={onOpenDailyReview}
              title="点击查看今日背词清单"
              className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg border border-transparent bg-[var(--bg-subtle)] px-3 font-medium text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
            >
              <ListChecks className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">今日学习</span>
              <strong className="inline-flex items-center gap-1 font-semibold tabular-nums text-[var(--text-primary)]">
                <GlassCounter value={completedCount} follow />
                <span className="text-trim opacity-70">/</span>
                <GlassCounter value={totalSessionPlanned} follow />
              </strong>
            </button>
          </div>
        </header>
      ))}

      {/* Main Centered Study Stage */}
      <div
        className={`relative flex flex-1 min-h-0 flex-col items-center overflow-y-auto overflow-x-clip px-5 md:px-8 md:py-10 ${
          useStickyMobileDock || isMobileSpellingKeyboard ? 'py-3' : 'justify-center py-4'
        }`}
      >
        <div
          className={`flex w-full max-w-[356px] sm:max-w-[420px] md:max-w-[580px] flex-col items-center ${
            useStickyMobileDock || isMobileSpellingKeyboard ? 'my-auto' : ''
          }`}
        >
        {/* Mobile Quiet Context Strip (无边框克制顶栏：左词书、右进度与撤销，避免与下方模式切换形成双排胶囊堆叠) */}
        <div
          data-no-stage-reveal="true"
          className={`relative z-40 md:hidden mb-2.5 flex h-7 w-full items-center justify-between gap-2 px-1 transition-opacity duration-150 ${
            dragPillVisible ? 'opacity-30 pointer-events-none' : 'opacity-100'
          }`}
        >
          <div className="relative flex min-w-0 flex-1 items-center gap-1.5">
            <button
              type="button"
              onClick={handleOpenBookSelectorWithHintDismiss}
              title="点击切换学习词书"
              className="inline-flex h-7 min-w-0 max-w-full items-center gap-1.5 rounded-lg pr-1 text-[13px] font-medium text-[var(--text-primary)]/90 active:opacity-65 transition-opacity cursor-pointer"
            >
              <BookMarked className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <span className="truncate">{activeBookName}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
            </button>
            {onOpenUnitSelector && (
              <button
                type="button"
                onClick={onOpenUnitSelector}
                title="按分册 / 单元选择学习范围"
                className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-blue-500/10 px-2 text-[11px] font-medium text-blue-600 active:scale-95 transition-transform dark:bg-blue-400/16 dark:text-blue-300 cursor-pointer"
              >
                <Layers className="h-3 w-3 shrink-0" />
                <span>单元</span>
              </button>
            )}
            <AnimatePresence>
              {showFloatingBookHint && onDismissBookHint && (
                <BookSwitchTooltip
                  bookCount={bookCount}
                  placement="top"
                  align="start"
                  onDismiss={onDismissBookHint}
                />
              )}
            </AnimatePresence>
          </div>

          <div className="flex shrink-0 items-center gap-2 text-[12.5px]">
            <button
              type="button"
              onClick={onOpenDailyReview}
              title="查看今日背词清单"
              className="inline-flex h-7 items-center gap-1 rounded-lg px-1 font-medium tabular-nums text-[var(--text-secondary)] active:opacity-65 transition-opacity cursor-pointer"
            >
              <ListChecks className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
                <GlassCounter value={completedCount} follow />
                <span className="opacity-55">/</span>
                <GlassCounter value={totalSessionPlanned} follow />
              </span>
            </button>

            <AnimatePresence mode="popLayout">
              {canUndo && (
                <motion.div
                  key="mobile-undo-action"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                  className="inline-flex items-center gap-2"
                >
                  <span aria-hidden="true" className="h-3 w-px bg-[var(--border-strong)]/70" />
                  <button
                    type="button"
                    onClick={() => void handleUndoWithToast()}
                    title={undoTitle}
                    aria-label={undoTitle}
                    className="inline-flex h-7 items-center gap-1 rounded-lg px-1 font-medium text-[var(--accent)] active:opacity-65 transition-opacity cursor-pointer"
                  >
                    <Undo2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="whitespace-nowrap">撤销</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Lightweight Study Mode Switcher (认词 / 听音 / 拼写) */}
        {!loading && currentWord && (
          <div
            data-no-stage-reveal="true"
            className={`relative z-30 mb-3.5 md:mb-4 flex w-full items-center justify-center transition-[opacity,transform] duration-150 ${
              dragPillVisible ? 'opacity-0 scale-95 pointer-events-none' : 'opacity-100 scale-100'
            }`}
          >
            <StudyModeSwitch mode={studyMode} onChange={handleStudyModeChange} />
          </div>
        )}

        <div className="w-full max-w-[356px] sm:max-w-[420px] md:max-w-[580px] space-y-3.5 md:space-y-5">
          {loading ? (
            <div className={`flex ${FLASHCARD_HEIGHT_CLASS} w-full flex-col items-center justify-center gap-3 text-[13px] text-[var(--text-muted)]`}>
              <CurveLoadingMark size="sm" loop />
              <span>正在准备今日复习计划…</span>
            </div>
          ) : noBookSelected ? (
            <EmptyBookWelcome
              bookCount={bookCount}
              placementResult={placementResult}
              onOpenPlacementTest={onOpenPlacementTest}
              onOpenBookSelector={handleOpenBookSelectorWithHintDismiss}
              onTryStarterBook={onTryStarterBook}
            />
          ) : currentWord ? (
            <>
              <FlashcardDeck
                upcomingDeck={upcomingDeck}
                completedCount={completedCount}
                totalCount={totalSessionPlanned}
                revealed={revealed}
                studyMode={studyMode}
                spellingSummary={spellingSummary}
                spellInputBridge={spellInputBridge}
                accent={settings.accent}
                shortcuts={settings.shortcuts}
                hoveredRating={hoveredRating}
                hoveredMaster={hoveredMaster}
                showSwipeHint={swipeHintEligible && isActive && !showBookHint}
                onDismissSwipeHint={dismissSwipeHint}
                lastExitTransition={lastExitTransition}
                lastUndoEventId={lastUndoEventId}
                onExitTransitionComplete={consumeExitTransition}
                onUndoAnimationComplete={consumeUndoEvent}
                onReveal={handleRevealAction}
                onSpellingComplete={handleSpellingComplete}
                onSpellingAutoAdvance={handleSpellingAutoAdvance}
                onSpellingSkip={handleSpellingSkip}
                onRate={handleRateWithSwipeHint}
                onMaster={() => {
                  void handleMasterWithToast();
                }}
                onHoverMaster={setHoveredMaster}
                onDragPillVisibleChange={setDragPillVisible}
                onSpeak={handleSpeak}
                onToggleAccent={handleToggleAccent}
                onSelectMnemonicIndex={handleSelectMnemonicIndex}
                onAppendMnemonic={handleAppendMnemonic}
                onAppendMnemonics={handleAppendMnemonics}
                onEditMnemonicAt={handleEditMnemonicAt}
                aiConfig={settings.aiConfig}
                onUpdateAiStyles={handleUpdateAiStyles}
                onOpenAiSettings={onOpenAiSettings}
                onLookupWord={onLookupWord}
              />

              {!useStickyMobileDock && !isMobileSpellingKeyboard && (
                <RatingBar
                  revealed={revealed}
                  studyMode={studyMode}
                  suggestedRating={activeSuggestedRating}
                  shortcuts={settings.shortcuts}
                  mobileLayout={mobileLayout}
                  onReveal={handleRevealAction}
                  onRate={handleRateWithSwipeHint}
                  onHoverRating={setHoveredRating}
                />
              )}
            </>
          ) : (
            <SessionComplete
              completedCount={completedCount}
              remainingNewAvailable={remainingNewAvailable}
              upcomingReviewCount={upcomingReviewCount}
              backlogCount={backlogCount}
              dailyNewCap={dailyNewCap}
              newWordsCappedForRamp={newWordsCappedForRamp}
              canUndo={canUndo}
              lastUndoWord={lastUndoAction?.word}
              onUndo={() => void handleUndoWithToast()}
              onOpenDailyReview={onOpenDailyReview}
              onOpenCheckinPoster={onOpenCheckinPoster}
              onLoadMoreNew={() => loadMoreNewWords(10)}
              onLoadMoreDueReviews={() => loadMoreDueReviews(20)}
              onLoadAheadReviews={() => loadAheadReviews(15)}
            />
          )}
        </div>
        </div>
      </div>

      {/* Mobile Sticky Bottom Rating Dock (borderless & locked height -> zero card jump) */}
      {useStickyMobileDock && (
        <div className="shrink-0 px-4 pt-2 pb-3">
          <div className="mx-auto w-full max-w-[580px]">
            <RatingBar
              revealed={revealed}
              studyMode={studyMode}
              suggestedRating={activeSuggestedRating}
              shortcuts={settings.shortcuts}
              mobileLayout={mobileLayout}
              onReveal={handleRevealAction}
              onRate={handleRateWithSwipeHint}
              onHoverRating={setHoveredRating}
            />
          </div>
        </div>
      )}
    </div>
  );
});
