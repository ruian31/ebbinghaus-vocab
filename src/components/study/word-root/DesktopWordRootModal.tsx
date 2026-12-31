import type { RefObject } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ChevronRight, X } from 'lucide-react';
import { GlassCard } from '@/components/liquid-glass';
import type { AccentType } from '../../../types/vocab';
import { ModalBackdrop } from '../../ui/ModalBackdrop';
import {
  MorphemeBreakdownSection,
  WordIdentityHeader,
  WordRootExampleSection,
  WordRootLoadingState,
  WordRootNetworkSection,
} from './WordRootSections';
import {
  LearnerDictAiNuanceSection,
  LearnerDictExamplesSection,
  LearnerDictMetaBar,
  LearnerDictSensesSection,
  LearnerDictSidebarSection,
  WordDetailTabSwitcher,
} from './LearnerDictSections';
import {
  getAnalysisSourceLabel,
  WORD_DRILL_STAGE_VARIANTS,
  WORD_TAB_PANEL_VARIANTS,
  type WordRootController,
} from './types';

interface DesktopWordRootModalProps {
  dialogRef: RefObject<HTMLDivElement | null>;
  useWebGLModal: boolean;
  accent: AccentType;
  controller: WordRootController;
  onClose: () => void;
  onOpenAiSettings?: () => void;
}

interface DesktopWordRootStageProps {
  accent: AccentType;
  controller: WordRootController;
  hasNetworkPane: boolean;
  onClose: () => void;
  onOpenAiSettings?: () => void;
}

/**
 * 独立的词条内容舞台：作为 AnimatePresence 的直接子组件，
 * 切换词条时退场层保留上一个词的完整画面，进场层滑入新词。
 */
function DesktopWordRootStage({
  accent,
  controller,
  hasNetworkPane,
  onClose,
  onOpenAiSettings,
}: DesktopWordRootStageProps) {
  if (controller.loading || !controller.result) {
    return <WordRootLoadingState variant="desktop" />;
  }

  const isDictTab = controller.activeTab === 'dict';
  const learnerEntry = controller.learnerEntry;
  const hasDualPhonetics = Boolean(learnerEntry?.ukPhonetic || learnerEntry?.usPhonetic);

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
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-7 py-6 space-y-5"
      >
        <WordIdentityHeader
          variant="desktop"
          accent={accent}
          result={controller.result}
          controller={controller}
          hidePhonetic={isDictTab && hasDualPhonetics}
        />

        <AnimatePresence mode="wait" initial={false} custom={controller.tabDirection}>
          <motion.div
            key={controller.activeTab}
            custom={controller.tabDirection}
            variants={WORD_TAB_PANEL_VARIANTS}
            initial="enter"
            animate="center"
            exit="exit"
            className="space-y-5 will-change-transform"
          >
            {isDictTab ? (
              <>
                {learnerEntry && (
                  <LearnerDictMetaBar
                    variant="desktop"
                    entry={learnerEntry}
                    word={controller.result.word}
                    onDrillWord={controller.onDrillWord}
                  />
                )}
                <LearnerDictSensesSection
                  variant="desktop"
                  result={controller.result}
                  entry={learnerEntry}
                  loading={controller.loadingLearnerDict}
                />
                <LearnerDictExamplesSection
                  variant="desktop"
                  accent={accent}
                  word={controller.result.word}
                  entry={learnerEntry}
                  fallbackExample={controller.result.example}
                  fallbackExampleCn={controller.result.exampleCn}
                />
                <LearnerDictAiNuanceSection
                  variant="desktop"
                  controller={controller}
                  onClose={onClose}
                  onOpenAiSettings={onOpenAiSettings}
                />
              </>
            ) : (
              <>
                <MorphemeBreakdownSection
                  variant="desktop"
                  result={controller.result}
                  controller={controller}
                  onClose={onClose}
                  onOpenAiSettings={onOpenAiSettings}
                />
                <WordRootExampleSection
                  variant="desktop"
                  example={controller.result.example}
                  exampleCn={controller.result.exampleCn}
                />
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Right Sidebar Column */}
      {hasNetworkPane && (
        <aside
          style={{ contain: 'layout style' }}
          className="flex min-h-0 flex-col overflow-y-auto overscroll-contain border-l border-black/[0.06] dark:border-white/[0.08] bg-black/[0.022] dark:bg-white/[0.024] px-4 py-5"
        >
          <AnimatePresence mode="wait" initial={false} custom={controller.tabDirection}>
            <motion.div
              key={controller.activeTab}
              custom={controller.tabDirection}
              variants={WORD_TAB_PANEL_VARIANTS}
              initial="enter"
              animate="center"
              exit="exit"
              className="space-y-5 will-change-transform"
            >
              {isDictTab ? (
                <LearnerDictSidebarSection
                  variant="desktop"
                  entry={learnerEntry}
                  onDrillWord={controller.onDrillWord}
                />
              ) : (
                <WordRootNetworkSection variant="desktop" controller={controller} />
              )}
            </motion.div>
          </AnimatePresence>
        </aside>
      )}
    </div>
  );
}

export function DesktopWordRootModal({
  dialogRef,
  useWebGLModal,
  accent,
  controller,
  onClose,
  onOpenAiSettings,
}: DesktopWordRootModalProps) {
  const {
    activeTab,
    onChangeTab,
    history,
    analysis,
    loading,
    result,
    learnerEntry,
    cognates,
    familyResult,
    loadingFamily,
  } = controller;
  const explorableIds = analysis?.explorableMorphemeIds ?? [];
  const hasDictSidebar = Boolean(
    learnerEntry && (learnerEntry.phrases.length > 0 || learnerEntry.synonyms.length > 0)
  );
  const hasRootSidebar = Boolean(
    cognates.length > 0 ||
      explorableIds.length > 0 ||
      loadingFamily ||
      Boolean(familyResult?.words.length)
  );
  // 同一单词下只要任一页签存在侧栏，就锁定宽双栏外框，避免切换页签时弹窗宽度抖动导致顶部按钮移位
  const useWideFrame =
    history.length > 1 || (!loading && Boolean(result) && (hasDictSidebar || hasRootSidebar));
  const hasCurrentSidebar =
    !loading && Boolean(result) && (activeTab === 'dict' ? hasDictSidebar : hasRootSidebar);
  const sourceLabel = activeTab === 'roots' ? getAnalysisSourceLabel(analysis?.source) : null;

  const tabSwitcher = (
    <WordDetailTabSwitcher
      variant="desktop"
      activeTab={activeTab}
      onChangeTab={onChangeTab}
    />
  );

  const modalContent = (
    <div
      className={`flex h-full min-h-0 w-full flex-col ${
        useWebGLModal ? 'bg-white/[0.46] dark:bg-[#0e121c]/[0.64]' : ''
      }`}
    >
      {/* macOS Inspector Top Chrome */}
      <header className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-black/[0.06] dark:border-white/[0.08] px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          {history.length > 1 ? (
            <>
              <button
                type="button"
                onClick={controller.onBackOrClose}
                className="inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-full bg-black/[0.05] dark:bg-white/[0.08] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-black/[0.09] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.14] active:scale-95 transition cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                <span className="text-trim">返回</span>
              </button>
              <nav
                aria-label="查词路径"
                className="flex min-w-0 items-center gap-1 overflow-hidden text-[12px] text-[var(--text-muted)]"
              >
                {history.slice(-3).map((item, idx, arr) => {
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
                          onClick={() => controller.onJumpHistory(realIndex)}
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
            <div className="flex items-center gap-2.5">
              {tabSwitcher}
              {sourceLabel && (
                <span className="hidden lg:inline-flex h-[22px] items-center justify-center rounded-full bg-black/[0.048] dark:bg-white/[0.08] px-2.5 text-[11px] font-medium text-[var(--text-muted)]">
                  <span className="text-trim">{sourceLabel}</span>
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-3">
          {history.length > 1 && tabSwitcher}
          <div className="hidden md:flex items-center gap-3 text-[11.5px] text-[var(--text-muted)] select-none">
            {controller.speakKeyLabel && (
              <span className="inline-flex items-center gap-1.5">
                <kbd className="inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-md border border-black/[0.09] dark:border-white/[0.12] bg-black/[0.03] dark:bg-white/[0.06] px-1.5 font-mono text-[10.5px] font-semibold text-[var(--text-secondary)]">
                  <span className="text-trim">{controller.speakKeyLabel}</span>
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
                  {controller.rootsKeyLabel ? `${controller.rootsKeyLabel} / Esc` : 'Esc'}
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
        <AnimatePresence initial={false} custom={controller.navDirection}>
          <motion.div
            key={controller.stageKey}
            custom={controller.navDirection}
            variants={WORD_DRILL_STAGE_VARIANTS}
            initial="enter"
            animate="center"
            exit="exit"
            className="col-start-1 row-start-1 flex h-full min-h-0 w-full flex-col overflow-hidden will-change-transform"
          >
            <DesktopWordRootStage
              accent={accent}
              controller={controller}
              hasNetworkPane={hasCurrentSidebar}
              onClose={onClose}
              onOpenAiSettings={onOpenAiSettings}
            />
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );

  // 固定弹窗高度（与双栏保持一致），切换「词典释义 / 词根词缀」时顶部 Tab 与关闭按钮始终原地不动
  const sizeClass = useWideFrame
    ? 'h-[min(640px,82vh)] w-full max-w-[840px]'
    : 'h-[min(640px,82vh)] w-full max-w-[600px]';

  const dialogLabel = `${controller.currentTarget.word} · 词根词缀与释义`;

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
          aria-label={dialogLabel}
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
        aria-label={dialogLabel}
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 flex ${sizeClass} flex-col overflow-hidden rounded-[24px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[0_24px_64px_-16px_rgba(15,23,42,0.26)] dark:shadow-[0_28px_72px_-16px_rgba(0,0,0,0.68)] will-change-transform`}
      >
        {modalContent}
      </div>
    </div>
  );
}
