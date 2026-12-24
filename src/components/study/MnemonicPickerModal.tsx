import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  ChevronDown,
  Lightbulb,
  Loader2,
  Pencil,
  Plus,
  Settings,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import type { AiMnemonicConfig, AiMnemonicStyle, WordItem } from '../../types/vocab';
import {
  DEFAULT_AI_CONFIG,
  formatAiStyleBadge,
  formatAiStyleSummary,
} from '../../lib/aiMnemonic';
import { getActiveMnemonicIndex, getWordMnemonics } from '../../lib/mnemonics';
import { SHEET_EXIT_TRANSITION, refreshNestedGlass } from '../../lib/motion';
import { useAnchoredModal } from '../../hooks/useAnchoredModal';
import { useMobileResizableSheet } from '../../hooks/useMobileResizableSheet';
import { useGlassReady } from '../../hooks/useGlassReady';
import { useIsMobile } from '../../hooks/useIsMobile';
import { useBackInterceptor } from '../../hooks/useBackInterceptor';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import { useAiMnemonicGenerator } from '../../hooks/useAiMnemonicGenerator';
import { ModalBackdrop } from '../ui/ModalBackdrop';
import { AiStylePopover } from './AiStylePopover';

interface MnemonicPickerModalProps {
  word: WordItem;
  aiConfig?: AiMnemonicConfig;
  onSelectIndex: (wordId: string, index: number) => Promise<void>;
  onAppendMnemonic: (wordId: string, text: string) => Promise<void>;
  onAppendMnemonics?: (wordId: string, texts: string[]) => Promise<void>;
  onEditMnemonicAt: (wordId: string, index: number, text: string) => Promise<void>;
  onUpdateAiStyles?: (styles: AiMnemonicStyle[]) => Promise<void>;
  onOpenAiSettings?: () => void;
  onClose: () => void;
}

export function MnemonicPickerModal({
  word,
  aiConfig = DEFAULT_AI_CONFIG,
  onSelectIndex,
  onAppendMnemonic,
  onAppendMnemonics,
  onEditMnemonicAt,
  onUpdateAiStyles,
  onOpenAiSettings,
  onClose,
}: MnemonicPickerModalProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const useWebGLModal = glass && !isMobile;
  const mobileGlass = glass && isMobile;
  const list = getWordMnemonics(word);
  const activeIdx = getActiveMnemonicIndex(word);

  const [newText, setNewText] = useState('');
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [stylePopoverOpen, setStylePopoverOpen] = useState(false);
  const styleTriggerRef = useRef<HTMLDivElement | null>(null);
  const [selectedStyles, setSelectedStyles] = useState<AiMnemonicStyle[]>(() => [
    ...(aiConfig.styles || []),
  ]);
  const configStylesKey = (aiConfig.styles || []).join(',');
  useEffect(() => {
    setSelectedStyles([...(aiConfig.styles || [])]);
  }, [configStylesKey]);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const glassReady = useGlassReady(dialogRef, 180, undefined, useWebGLModal);
  useAnchoredModal({
    dialogRef,
    ready: useWebGLModal ? glassReady : true,
    fallbackY: useWebGLModal ? 0 : 16,
    disabled: isMobile,
    onEntered: () => {
      if (useWebGLModal) refreshNestedGlass(dialogRef.current);
    },
  });
  const mobileSheet = useMobileResizableSheet({
    enabled: isMobile,
    storageKey: 'ebbinghaus-mnemonic-sheet-ratio-v1',
    minRatio: 0.48,
    defaultRatio: 0.72,
    maxRatio: 0.9,
    dismissRatio: 0.32,
    onClose,
  });

  useBackInterceptor(true, onClose);

  const appendBatch = async (wordId: string, texts: string[]) => {
    if (onAppendMnemonics) {
      await onAppendMnemonics(wordId, texts);
      return;
    }
    for (let i = texts.length - 1; i >= 0; i--) {
      await onAppendMnemonic(wordId, texts[i]);
    }
  };

  const ai = useAiMnemonicGenerator({
    aiConfig,
    wordId: word.id,
    onAppendMnemonics: appendBatch,
  });

  const handleChoose = async (idx: number) => {
    await onSelectIndex(word.id, idx);
    onClose();
  };

  const handleAdd = async () => {
    if (!newText.trim()) return;
    await onAppendMnemonic(word.id, newText);
    setNewText('');
    onClose();
  };

  const handleSaveEdit = async (idx: number) => {
    await onEditMnemonicAt(word.id, idx, editDraft);
    setEditingIdx(null);
    setEditDraft('');
  };

  const handleUpdateStyles = (nextStyles: AiMnemonicStyle[]) => {
    setSelectedStyles(nextStyles);
    void onUpdateAiStyles?.(nextStyles);
  };

  const handleAiGenerate = () => {
    if (ai.generating) return;
    setStylePopoverOpen(false);
    void ai.generate(word, selectedStyles);
  };

  const handleToggleStylePopover = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (ai.generating) return;
    setStylePopoverOpen((prev) => !prev);
  };

  const styleBadge = formatAiStyleBadge(selectedStyles);
  const styleSummary = formatAiStyleSummary(selectedStyles);
  const aiButtonLabel = ai.generating
    ? '生成中...'
    : selectedStyles.length === 0
    ? 'AI 一键生成'
    : styleBadge;

  const bottomAppendBar = (
    <div
      className={`shrink-0 border-t p-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${
        isMobile
          ? mobileGlass
            ? 'border-black/8 bg-[#fbfcfe] dark:border-white/10 dark:bg-[#141923]'
            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
          : glass
          ? 'border-black/8 dark:border-white/10'
          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60'
      }`}
    >
      {useWebGLModal ? (
        <div className="flex items-center gap-2.5">
          <GlassInput
            size="md"
            value={newText}
            onValueChange={setNewText}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleAdd();
              }
            }}
            clearLabel="清空输入"
            placeholder="新增一条自己的词根、谐音或画面联想助记..."
            className="min-w-0 flex-1"
          />
          <GlassButton
            size="md"
            material="tinted"
            icon={<Plus />}
            iconPosition="start"
            disabled={!newText.trim()}
            onClick={() => void handleAdd()}
            className="shrink-0 bg-blue-600 text-white"
          >
            添加
          </GlassButton>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <input
            value={newText}
            onChange={(e) => setNewText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleAdd();
              }
            }}
            placeholder="新增一条自己的词根、谐音或画面联想助记..."
            className={`h-9 min-w-0 flex-1 px-3.5 text-[16px] sm:text-[13px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)] transition-colors ${
              mobileGlass
                ? 'rounded-full border border-black/10 bg-black/[0.035] dark:border-white/14 dark:bg-white/[0.06]'
                : 'rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)]'
            }`}
          />
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            disabled={!newText.trim()}
            onClick={() => void handleAdd()}
            className={`inline-flex h-9 shrink-0 items-center justify-center gap-1 px-3.5 text-[13px] font-medium leading-none text-white hover:opacity-92 disabled:opacity-45 cursor-pointer ${
              mobileGlass
                ? 'rounded-full bg-blue-600 shadow-[0_4px_12px_rgba(37,99,235,0.28)]'
                : 'rounded-xl bg-[var(--accent)]'
            }`}
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="text-trim">添加</span>
          </motion.button>
        </div>
      )}
    </div>
  );

  const modalBody = (
    <div
      className={
        isMobile
          ? 'flex h-full min-h-0 w-full flex-col overflow-hidden'
          : glass
          ? 'flex max-h-[82vh] w-full flex-col overflow-hidden rounded-[28px]'
          : 'flex max-h-[82vh] w-full flex-col overflow-hidden'
      }
    >
      {/* Draggable Grab Handle + Header */}
      <div
        {...(isMobile ? mobileSheet.dragHandlers : undefined)}
        className={`shrink-0 border-b select-none ${
          isMobile ? 'touch-none cursor-grab active:cursor-grabbing' : ''
        } ${glass ? 'border-black/8 dark:border-white/10' : 'border-[var(--border-subtle)]'}`}
      >
        {isMobile && (
          <div
            data-sheet-handle="true"
            title="上下拖动调节高度，轻点切换展开"
            className="flex justify-center pt-2.5 pb-1"
          >
            <span
              className={`h-1 rounded-full transition-[width,background-color] duration-200 ${
                mobileSheet.isNearExpanded
                  ? 'w-11 bg-black/22 dark:bg-white/30'
                  : 'w-9 bg-black/15 dark:bg-white/22'
              }`}
            />
          </div>
        )}
        <div
          className={`flex items-center justify-between ${
            isMobile ? 'px-4 pt-1.5 pb-3' : 'px-5 py-4'
          }`}
        >
          <h3 className="flex min-w-0 items-center gap-2 text-[15.5px] font-semibold text-[var(--text-primary)]">
            <Lightbulb className="h-4 w-4 shrink-0 text-amber-500" />
            <span className="text-trim truncate py-[3px]">{word.word} · 选择助记</span>
          </h3>
          {useWebGLModal ? (
            <GlassButton
              size="sm"
              material="clear"
              icon={<X />}
              onClick={onClose}
              aria-label="关闭"
              className="w-8 !px-0"
            />
          ) : (
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={onClose}
              aria-label="关闭"
              className={
                mobileGlass
                  ? 'flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.05] text-[var(--text-secondary)] dark:bg-white/[0.08] cursor-pointer'
                  : 'flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer'
              }
            >
              <X className="h-4 w-4" />
            </motion.button>
          )}
        </div>
      </div>

      {/* AI Generator Bar (single-row compact toolbar with Split Button + style popover) */}
      <div
        className={`shrink-0 border-b px-4 py-2.5 sm:px-5 space-y-2 ${
          glass
            ? 'border-black/8 dark:border-white/10 bg-blue-500/[0.04] dark:bg-blue-400/[0.05]'
            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55'
        }`}
      >
        {ai.ready ? (
          <>
            <div className="flex items-center justify-between gap-2.5">
              <button
                type="button"
                disabled={ai.generating || !onUpdateAiStyles}
                onClick={handleToggleStylePopover}
                title={`当前风格偏好：${styleSummary}（点击调整）`}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:pointer-events-none transition-colors cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <span className="shrink-0 text-[var(--text-muted)]">偏好：</span>
                <span className="truncate font-medium text-[var(--text-primary)]">
                  {styleSummary}
                </span>
              </button>

              <div
                ref={styleTriggerRef}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className={`inline-flex h-8 shrink-0 items-center overflow-hidden text-[12px] font-medium text-white ${
                  glass
                    ? 'rounded-full bg-blue-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_2px_8px_rgba(37,99,235,0.24)]'
                    : 'rounded-xl bg-[var(--accent)]'
                }`}
              >
                <button
                  type="button"
                  disabled={ai.generating}
                  onClick={handleAiGenerate}
                  title={`按当前偏好（${styleSummary}）生成助记`}
                  className="inline-flex h-full items-center gap-1.5 pl-3 pr-2.5 hover:bg-white/10 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {ai.generating ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="text-trim">{aiButtonLabel}</span>
                </button>
                {onUpdateAiStyles && (
                  <>
                    <span aria-hidden="true" className="w-[1px] self-stretch bg-white/28" />
                    <button
                      type="button"
                      disabled={ai.generating}
                      aria-haspopup="dialog"
                      aria-expanded={stylePopoverOpen}
                      aria-label={`切换 AI 助记偏好（当前：${styleSummary}）`}
                      title={`切换 AI 助记偏好（当前：${styleSummary}）`}
                      onClick={handleToggleStylePopover}
                      className={`inline-flex h-full items-center justify-center pl-2 pr-2.5 transition-colors disabled:opacity-50 cursor-pointer ${
                        stylePopoverOpen ? 'bg-black/22' : 'bg-black/10 hover:bg-black/18'
                      }`}
                    >
                      <ChevronDown
                        className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                          stylePopoverOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </>
                )}
              </div>
            </div>

            {ai.error && (
              <p className="text-[12px] text-rose-600 dark:text-rose-400 break-words">
                {ai.error}
              </p>
            )}
          </>
        ) : (
          <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--text-secondary)]">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <span className="truncate">配置 API Key 即可一键生成助记</span>
            </span>
            {onOpenAiSettings && (
              <button
                type="button"
                onClick={onOpenAiSettings}
                className={`inline-flex h-7 shrink-0 items-center gap-1 px-2.5 text-[12px] font-medium text-[var(--accent)] transition-colors cursor-pointer ${
                  glass
                    ? 'rounded-full border border-blue-500/35 bg-blue-500/10 hover:bg-blue-500/18'
                    : 'rounded-lg border border-[var(--accent)]/35 bg-[var(--accent-soft)] hover:bg-[var(--accent)]/15'
                }`}
              >
                <Settings className="h-3 w-3 shrink-0" />
                <span className="text-trim">去配置</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Candidate List */}
      <div
        style={
          isMobile
            ? {
                paddingBottom: `calc(${mobileSheet.bottomScrollPad}px + 80px + max(1rem, env(safe-area-inset-bottom)))`,
                contain: 'layout style',
              }
            : undefined
        }
        className="scroll-stable flex-1 space-y-2.5 overflow-y-auto overscroll-contain p-4 sm:p-5"
      >
        {list.length === 0 ? (
          <div className="py-8 text-center text-[13px] text-[var(--text-muted)]">
            暂无内置助记，可点上方 AI 生成或在下方写一条属于你的记忆方法
          </div>
        ) : (
          list.map((item, idx) => {
            const isSelected = idx === activeIdx;
            const isEditing = editingIdx === idx;

            if (isEditing) {
              return (
                <div
                  key={`edit-${idx}`}
                  className={
                    glass
                      ? 'rounded-2xl border border-[var(--accent)] bg-white/55 dark:bg-black/25 p-3 space-y-2.5'
                      : 'rounded-xl border border-[var(--accent)] bg-[var(--bg-canvas)] p-3 space-y-2.5'
                  }
                >
                  <textarea
                    autoFocus
                    rows={2}
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSaveEdit(idx);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setEditingIdx(null);
                      }
                    }}
                    className="w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-[var(--text-primary)] outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    {useWebGLModal ? (
                      <>
                        <GlassButton size="sm" material="clear" onClick={() => setEditingIdx(null)}>
                          取消
                        </GlassButton>
                        <GlassButton
                          size="sm"
                          material="tinted"
                          onClick={() => void handleSaveEdit(idx)}
                          className="bg-blue-600 text-white"
                        >
                          保存修改
                        </GlassButton>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setEditingIdx(null)}
                          className={`inline-flex h-7 items-center px-3 text-[12px] leading-none text-[var(--text-secondary)] cursor-pointer ${
                            mobileGlass
                              ? 'rounded-full border border-black/10 bg-black/[0.04] dark:border-white/14 dark:bg-white/[0.08]'
                              : 'rounded-lg border border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]'
                          }`}
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSaveEdit(idx)}
                          className="inline-flex h-7 items-center rounded-lg bg-[var(--accent)] px-3 text-[12px] font-medium leading-none text-white hover:opacity-92 cursor-pointer"
                        >
                          保存修改
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            }

            return (
              <motion.div
                key={`${idx}-${item}`}
                whileTap={{ scale: 0.99 }}
                onClick={() => void handleChoose(idx)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    void handleChoose(idx);
                  }
                }}
                className={`group flex items-center justify-between gap-3 border px-3.5 py-3 text-left transition-colors cursor-pointer ${
                  glass
                    ? isSelected
                      ? 'rounded-2xl border-amber-500/45 bg-amber-500/[0.11] dark:bg-amber-400/[0.12]'
                      : 'rounded-2xl border-black/8 dark:border-white/12 bg-white/45 dark:bg-white/[0.045] hover:border-black/15 dark:hover:border-white/22 hover:bg-white/65 dark:hover:bg-white/[0.075]'
                    : isSelected
                    ? 'rounded-xl border-amber-500/45 bg-amber-500/[0.09] dark:bg-amber-400/[0.10]'
                    : 'rounded-xl border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 hover:border-[var(--border-strong)] hover:bg-[var(--bg-canvas)]'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-medium leading-none tabular-nums ${
                      isSelected
                        ? 'border-amber-500 bg-amber-500 text-white'
                        : 'border-[var(--border-strong)] text-[var(--text-muted)]'
                    }`}
                  >
                    {isSelected ? (
                      <Check className="h-3 w-3" strokeWidth={2.5} />
                    ) : (
                      <span className="text-trim">{idx + 1}</span>
                    )}
                  </span>
                  <p className="text-[13.5px] leading-[1.55] text-[var(--text-primary)] break-words">
                    {item}
                  </p>
                </div>

                <div
                  className="flex shrink-0 items-center gap-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setEditingIdx(idx);
                      setEditDraft(item);
                    }}
                    title="编辑此条助记"
                    aria-label="编辑此条助记"
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-black/8 dark:hover:bg-white/10 hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void onEditMnemonicAt(word.id, idx, '')}
                    title="删除此条助记"
                    aria-label="删除此条助记"
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-rose-500/12 hover:text-rose-500 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </motion.div>
            );
          })
        )}
      </div>

      {/* Bottom Append Custom Mnemonic Bar (desktop inline; mobile uses viewport-pinned dock below) */}
      {!isMobile && bottomAppendBar}

      {ai.ready && onUpdateAiStyles && (
        <AiStylePopover
          open={stylePopoverOpen}
          anchorRef={styleTriggerRef}
          selectedStyles={selectedStyles}
          generating={ai.generating}
          onChangeStyles={handleUpdateStyles}
          onGenerateNow={handleAiGenerate}
          onClose={() => setStylePopoverOpen(false)}
        />
      )}
    </div>
  );

  if (!useWebGLModal) {
    return (
      <div
        data-glass-skip=""
        data-no-drag="true"
        onPointerDown={(e) => e.stopPropagation()}
        onPointerMove={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center overflow-clip sm:p-4"
      >
        <ModalBackdrop
          onClick={onClose}
          dragOpacity={isMobile ? mobileSheet.dragBackdropOpacity : undefined}
        />
        {isMobile ? (
          <>
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={`${word.word} · 选择助记`}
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
              {modalBody}
            </motion.div>
            <motion.div
              style={{ y: mobileSheet.footerY }}
              exit={{ y: '100%', transition: SHEET_EXIT_TRANSITION }}
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-x-0 bottom-0 z-20 will-change-transform"
            >
              {bottomAppendBar}
            </motion.div>
          </>
        ) : (
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 flex max-h-[82vh] w-full sm:max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl will-change-transform"
          >
            {modalBody}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <ModalBackdrop onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full sm:max-w-lg will-change-transform"
      >
        <GlassCard
          tint={0.78}
          blur={12}
          className="flex max-h-[82vh] w-full flex-col rounded-[28px]"
        >
          <div data-glass-skip="" className="flex max-h-[82vh] w-full flex-col">
            {modalBody}
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
