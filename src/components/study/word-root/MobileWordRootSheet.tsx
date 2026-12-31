import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, X } from 'lucide-react';
import type { AccentType } from '../../../types/vocab';
import { SHEET_EXIT_TRANSITION } from '../../../lib/ui/motion';
import type { useMobileResizableSheet } from '../../../hooks/ui/useMobileResizableSheet';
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
  WORD_DRILL_STAGE_VARIANTS,
  WORD_TAB_PANEL_VARIANTS,
  type WordRootController,
} from './types';

interface MobileWordRootSheetProps {
  accent: AccentType;
  mobileGlass: boolean;
  mobileSheet: ReturnType<typeof useMobileResizableSheet>;
  controller: WordRootController;
  onClose: () => void;
  onOpenAiSettings?: () => void;
}

export function MobileWordRootSheet({
  accent,
  mobileGlass,
  mobileSheet,
  controller,
  onClose,
  onOpenAiSettings,
}: MobileWordRootSheetProps) {
  const isDictTab = controller.activeTab === 'dict';
  const learnerEntry = controller.learnerEntry;
  const hasDualPhonetics = Boolean(learnerEntry?.ukPhonetic || learnerEntry?.usPhonetic);

  return (
    <div
      data-glass-skip=""
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 flex items-end justify-center overflow-clip"
    >
      <ModalBackdrop onClick={onClose} dragOpacity={mobileSheet.dragBackdropOpacity} />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={`${controller.currentTarget.word} · 词根词缀与释义`}
        style={{
          y: mobileSheet.sheetY,
          height: mobileSheet.metrics.maxHeight + mobileSheet.sheetBottomSkirt,
          marginBottom: -mobileSheet.sheetBottomSkirt,
        }}
        exit={{
          y: mobileSheet.metrics.maxHeight + mobileSheet.sheetBottomSkirt,
          transition: SHEET_EXIT_TRANSITION,
        }}
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 flex w-full flex-col overflow-hidden rounded-t-[28px] will-change-transform ${
          mobileGlass
            ? 'border-t border-x border-black/10 bg-[#fbfcfe] shadow-[0_-12px_40px_rgba(15,23,42,0.2)] dark:border-white/14 dark:bg-[#141923] dark:shadow-[0_-14px_46px_rgba(0,0,0,0.58)]'
            : 'border-t border-x border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl'
        }`}
      >
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Mobile Drag Handle */}
          <div
            data-sheet-handle="true"
            className="flex shrink-0 touch-none items-center justify-center pt-2.5 pb-1 cursor-grab active:cursor-grabbing"
            {...mobileSheet.dragHandlers}
          >
            <span className="h-1 w-10 rounded-full bg-black/15 dark:bg-white/20" />
          </div>

          {/* Top Header */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-5 pt-1.5 pb-3">
            <div className="flex min-w-0 items-center gap-2">
              {controller.history.length > 1 && (
                <button
                  type="button"
                  onClick={controller.onBackOrClose}
                  className="inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)]/80 px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 transition cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                  <span className="text-trim">返回</span>
                </button>
              )}
              <WordDetailTabSwitcher
                variant="mobile"
                activeTab={controller.activeTab}
                onChangeTab={controller.onChangeTab}
              />
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭查词抽屉"
              className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-black/6 hover:text-[var(--text-primary)] dark:hover:bg-white/10 active:scale-90 transition cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Scrollable Content with Push/Pop Navigation Animation */}
          <div className="relative grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] overflow-hidden">
            <AnimatePresence initial={false} custom={controller.navDirection}>
              <motion.div
                key={controller.stageKey}
                custom={controller.navDirection}
                variants={WORD_DRILL_STAGE_VARIANTS}
                initial="enter"
                animate="center"
                exit="exit"
                style={{
                  paddingBottom: Math.max(24, mobileSheet.bottomScrollPad + 20),
                  contain: 'layout style',
                }}
                className="col-start-1 row-start-1 h-full min-h-0 w-full overflow-y-auto overscroll-contain px-5 py-4 space-y-4 will-change-transform"
              >
                {controller.loading || !controller.result ? (
                  <WordRootLoadingState variant="mobile" />
                ) : (
                  <>
                    <WordIdentityHeader
                      variant="mobile"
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
                        className="space-y-4 will-change-transform"
                      >
                        {isDictTab ? (
                          <>
                            {learnerEntry && (
                              <LearnerDictMetaBar
                                variant="mobile"
                                entry={learnerEntry}
                                word={controller.result.word}
                                onDrillWord={controller.onDrillWord}
                              />
                            )}
                            <LearnerDictSensesSection
                              variant="mobile"
                              result={controller.result}
                              entry={learnerEntry}
                              loading={controller.loadingLearnerDict}
                            />
                            <LearnerDictExamplesSection
                              variant="mobile"
                              accent={accent}
                              word={controller.result.word}
                              entry={learnerEntry}
                              fallbackExample={controller.result.example}
                              fallbackExampleCn={controller.result.exampleCn}
                            />
                            <LearnerDictSidebarSection
                              variant="mobile"
                              entry={learnerEntry}
                              onDrillWord={controller.onDrillWord}
                            />
                            <LearnerDictAiNuanceSection
                              variant="mobile"
                              controller={controller}
                              onClose={onClose}
                              onOpenAiSettings={onOpenAiSettings}
                            />
                          </>
                        ) : (
                          <>
                            <MorphemeBreakdownSection
                              variant="mobile"
                              result={controller.result}
                              controller={controller}
                              onClose={onClose}
                              onOpenAiSettings={onOpenAiSettings}
                            />
                            <WordRootNetworkSection variant="mobile" controller={controller} />
                            <WordRootExampleSection
                              variant="mobile"
                              example={controller.result.example}
                              exampleCn={controller.result.exampleCn}
                            />
                          </>
                        )}
                      </motion.div>
                    </AnimatePresence>
                  </>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
