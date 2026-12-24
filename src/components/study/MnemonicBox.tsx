import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, Lightbulb, Loader2, Sparkles } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import type { AiMnemonicConfig, AiMnemonicStyle, WordItem } from '../../types/vocab';
import {
  DEFAULT_AI_CONFIG,
  formatAiStyleBadge,
  formatAiStyleSummary,
} from '../../lib/aiMnemonic';
import { getActiveMnemonicIndex, getWordMnemonics } from '../../lib/mnemonics';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import { useAiMnemonicGenerator } from '../../hooks/useAiMnemonicGenerator';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { AiStylePopover } from './AiStylePopover';
import { MnemonicPickerModal } from './MnemonicPickerModal';

interface MnemonicBoxProps {
  word: WordItem;
  aiConfig?: AiMnemonicConfig;
  onSelectIndex: (wordId: string, nextIndex: number) => Promise<void>;
  onAppendMnemonic: (wordId: string, text: string) => Promise<void>;
  onAppendMnemonics?: (wordId: string, texts: string[]) => Promise<void>;
  onEditMnemonicAt: (wordId: string, index: number, text: string) => Promise<void>;
  onUpdateAiStyles?: (styles: AiMnemonicStyle[]) => Promise<void>;
  onOpenAiSettings?: () => void;
}

export function MnemonicBox({
  word,
  aiConfig = DEFAULT_AI_CONFIG,
  onSelectIndex,
  onAppendMnemonic,
  onAppendMnemonics,
  onEditMnemonicAt,
  onUpdateAiStyles,
  onOpenAiSettings,
}: MnemonicBoxProps) {
  const glass = useLiquidGlassEnabled();
  const list = getWordMnemonics(word);
  const activeIdx = getActiveMnemonicIndex(word);
  const currentText = list[activeIdx] || '';

  const [open, setOpen] = useState(false);
  const [stylePopoverOpen, setStylePopoverOpen] = useState(false);
  const [setupPromptOpen, setSetupPromptOpen] = useState(false);
  const styleTriggerRef = useRef<HTMLDivElement | null>(null);

  const [activeStyles, setActiveStyles] = useState<AiMnemonicStyle[]>(() => [
    ...(aiConfig.styles ?? []),
  ]);
  const configStylesKey = (aiConfig.styles ?? []).join(',');
  useEffect(() => {
    setActiveStyles([...(aiConfig.styles ?? [])]);
  }, [configStylesKey]);

  const styleBadge = formatAiStyleBadge(activeStyles);
  const styleSummary = formatAiStyleSummary(activeStyles);
  const emptyGenerateLabel = activeStyles.length === 0 ? 'AI 生成助记' : styleBadge;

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

  useEffect(() => {
    setOpen(false);
    setStylePopoverOpen(false);
    setSetupPromptOpen(false);
  }, [word.id]);

  const handleQuickGenerate = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (ai.generating) return;
    setStylePopoverOpen(false);
    void ai.generate(word, activeStyles);
  };

  const handleUnconfiguredAiClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setSetupPromptOpen(true);
  };

  const handleToggleStylePopover = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (ai.generating) return;
    setStylePopoverOpen((prev) => !prev);
  };

  const handleUpdateStyles = (nextStyles: AiMnemonicStyle[]) => {
    setActiveStyles(nextStyles);
    void onUpdateAiStyles?.(nextStyles);
  };

  return (
    <div className="pt-0.5 space-y-1.5" onClick={(e) => e.stopPropagation()}>
      {list.length > 0 ? (
        <div
          role="button"
          tabIndex={0}
          data-drag-passthrough="true"
          onClick={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setOpen(true);
            }
          }}
          className={
            glass
              ? 'group w-full rounded-2xl border border-amber-500/28 bg-amber-500/[0.08] hover:bg-amber-500/[0.13] dark:bg-amber-400/[0.09] dark:hover:bg-amber-400/[0.14] backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] px-3.5 py-2.5 text-left transition-colors cursor-pointer'
              : 'group w-full rounded-xl border border-amber-500/22 bg-amber-500/[0.06] hover:bg-amber-500/[0.10] dark:bg-amber-400/[0.07] dark:hover:bg-amber-400/[0.11] px-3.5 py-2.5 text-left transition-colors cursor-pointer'
          }
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="inline-flex h-5 items-center gap-1.5 text-[12px] font-medium text-amber-700 dark:text-amber-300">
              <Lightbulb className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              <span className="text-trim">助记</span>
            </span>

            <div className="flex items-center gap-1.5">
              {ai.ready ? (
                <div
                  ref={styleTriggerRef}
                  data-no-drag="true"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  className={
                    glass
                      ? 'inline-flex h-6 items-center overflow-hidden rounded-full border border-blue-500/34 bg-blue-500/12 text-[11px] font-medium text-blue-700 dark:text-blue-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]'
                      : 'inline-flex h-6 items-center overflow-hidden rounded-md border border-[var(--accent)]/32 bg-[var(--accent-soft)] text-[11px] font-medium text-[var(--accent)]'
                  }
                >
                  <button
                    type="button"
                    disabled={ai.generating}
                    onClick={handleQuickGenerate}
                    title={`按当前偏好（${styleSummary}）生成新助记`}
                    aria-label={`按当前偏好（${styleSummary}）生成新助记`}
                    className={
                      glass
                        ? 'inline-flex h-full items-center gap-1 pl-2 pr-2 hover:bg-blue-500/16 disabled:opacity-60 transition-colors cursor-pointer'
                        : 'inline-flex h-full items-center gap-1 pl-2 pr-2 hover:bg-[var(--accent)]/12 disabled:opacity-60 transition-colors cursor-pointer'
                    }
                  >
                    {ai.generating ? (
                      <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                    ) : (
                      <Sparkles className="h-3 w-3 shrink-0" />
                    )}
                    <span className="text-trim">{ai.generating ? '生成中' : styleBadge}</span>
                  </button>

                  {onUpdateAiStyles && (
                    <>
                      <span
                        aria-hidden="true"
                        className={
                          glass
                            ? 'w-[1px] self-stretch bg-blue-500/38 dark:bg-blue-400/38'
                            : 'w-[1px] self-stretch bg-[var(--accent)]/35'
                        }
                      />
                      <button
                        type="button"
                        disabled={ai.generating}
                        aria-haspopup="dialog"
                        aria-expanded={stylePopoverOpen}
                        aria-label={`切换 AI 助记偏好（当前：${styleSummary}）`}
                        title={`切换 AI 助记偏好（当前：${styleSummary}）`}
                        onClick={handleToggleStylePopover}
                        className={
                          glass
                            ? `inline-flex h-full items-center justify-center pl-1.5 pr-2 transition-colors disabled:opacity-50 cursor-pointer ${
                                stylePopoverOpen
                                  ? 'bg-blue-500/24'
                                  : 'bg-blue-500/[0.08] hover:bg-blue-500/20'
                              }`
                            : `inline-flex h-full items-center justify-center pl-1.5 pr-2 transition-colors disabled:opacity-50 cursor-pointer ${
                                stylePopoverOpen
                                  ? 'bg-[var(--accent)]/22'
                                  : 'bg-[var(--accent)]/[0.08] hover:bg-[var(--accent)]/18'
                              }`
                        }
                      >
                        <ChevronDown
                          className={`h-3 w-3 shrink-0 transition-transform duration-150 ${
                            stylePopoverOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    </>
                  )}
                </div>
              ) : (
                onOpenAiSettings && (
                  <button
                    type="button"
                    data-no-drag="true"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={handleUnconfiguredAiClick}
                    title="AI 助记尚未配置，点击查看配置引导"
                    aria-label="配置 AI 助记"
                    className={
                      glass
                        ? 'inline-flex h-6 items-center gap-1 rounded-full border border-dashed border-blue-500/40 bg-blue-500/[0.06] px-2 text-[11px] font-medium text-blue-700/85 hover:bg-blue-500/14 dark:border-blue-400/40 dark:bg-blue-400/[0.08] dark:text-blue-300/90 transition-colors cursor-pointer'
                        : 'inline-flex h-6 items-center gap-1 rounded-md border border-dashed border-[var(--accent)]/40 bg-[var(--accent-soft)]/55 px-2 text-[11px] font-medium text-[var(--accent)]/90 hover:bg-[var(--accent-soft)] transition-colors cursor-pointer'
                    }
                  >
                    <Sparkles className="h-3 w-3 shrink-0" />
                    <span className="text-trim">AI 生成</span>
                  </button>
                )
              )}

              <span
                className={
                  glass
                    ? 'inline-flex h-6 items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/15 px-2.5 text-[11px] font-medium text-amber-700 dark:text-amber-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] group-hover:bg-amber-500/22 transition-colors'
                    : 'inline-flex h-6 items-center gap-1 rounded-md bg-amber-500/12 px-2 text-[11px] font-medium text-amber-700 dark:text-amber-300 group-hover:bg-amber-500/20 transition-colors'
                }
              >
                <span className="text-trim">
                  {list.length > 1 ? `切换助记 · ${activeIdx + 1}/${list.length}` : '编辑 / 添加'}
                </span>
                <ChevronDown className="h-3 w-3 shrink-0" />
              </span>
            </div>
          </div>
          <p className="text-[12.5px] leading-relaxed text-[var(--text-secondary)] break-words line-clamp-2">
            {currentText}
          </p>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {glass ? (
            <>
              <GlassButton
                size="sm"
                material="clear"
                data-drag-passthrough="true"
                icon={<Lightbulb className="text-amber-500" />}
                iconPosition="start"
                onClick={() => setOpen(true)}
              >
                添加我的助记
              </GlassButton>
              {ai.ready ? (
                <div
                  ref={styleTriggerRef}
                  data-no-drag="true"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex h-8 items-center overflow-hidden rounded-full bg-blue-600 text-[12px] font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_2px_8px_rgba(37,99,235,0.28)]"
                >
                  <button
                    type="button"
                    disabled={ai.generating}
                    onClick={handleQuickGenerate}
                    title={`按当前偏好（${styleSummary}）生成助记`}
                    className="inline-flex h-full items-center gap-1.5 pl-3 pr-2.5 hover:bg-white/10 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {ai.generating ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="text-trim">
                      {ai.generating ? '生成中...' : emptyGenerateLabel}
                    </span>
                  </button>
                  {onUpdateAiStyles && (
                    <>
                      <span aria-hidden="true" className="w-[1px] self-stretch bg-white/30" />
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
              ) : (
                onOpenAiSettings && (
                  <button
                    type="button"
                    data-no-drag="true"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={handleUnconfiguredAiClick}
                    title="AI 助记尚未配置，点击查看配置引导"
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed border-blue-500/45 bg-blue-500/[0.07] px-3 text-[12px] font-medium text-blue-700 hover:bg-blue-500/14 dark:border-blue-400/45 dark:bg-blue-400/[0.09] dark:text-blue-300 transition-colors cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    <span className="text-trim">AI 生成助记</span>
                    <span className="rounded-full bg-blue-500/15 px-1.5 py-0.5 text-[10px] leading-none dark:bg-blue-400/20">
                      待配置
                    </span>
                  </button>
                )
              )}
            </>
          ) : (
            <>
              <motion.button
                type="button"
                data-drag-passthrough="true"
                whileTap={{ scale: 0.97 }}
                onClick={() => setOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-dashed border-[var(--border-strong)] px-3 text-[12px] leading-none text-[var(--text-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
              >
                <Lightbulb className="h-3.5 w-3.5 shrink-0" />
                <span className="text-trim">添加我的助记</span>
              </motion.button>
              {ai.ready ? (
                <div
                  ref={styleTriggerRef}
                  data-no-drag="true"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex h-8 items-center overflow-hidden rounded-lg border border-[var(--accent)]/35 bg-[var(--accent-soft)] text-[12px] font-medium leading-none text-[var(--accent)]"
                >
                  <button
                    type="button"
                    disabled={ai.generating}
                    onClick={handleQuickGenerate}
                    title={`按当前偏好（${styleSummary}）生成助记`}
                    className="inline-flex h-full items-center gap-1.5 pl-3 pr-2.5 hover:bg-[var(--accent)]/12 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {ai.generating ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="text-trim">
                      {ai.generating ? '生成中...' : emptyGenerateLabel}
                    </span>
                  </button>
                  {onUpdateAiStyles && (
                    <>
                      <span
                        aria-hidden="true"
                        className="w-[1px] self-stretch bg-[var(--accent)]/35"
                      />
                      <button
                        type="button"
                        disabled={ai.generating}
                        aria-haspopup="dialog"
                        aria-expanded={stylePopoverOpen}
                        aria-label={`切换 AI 助记偏好（当前：${styleSummary}）`}
                        title={`切换 AI 助记偏好（当前：${styleSummary}）`}
                        onClick={handleToggleStylePopover}
                        className={`inline-flex h-full items-center justify-center pl-2 pr-2.5 transition-colors disabled:opacity-50 cursor-pointer ${
                          stylePopoverOpen
                            ? 'bg-[var(--accent)]/22'
                            : 'bg-[var(--accent)]/[0.08] hover:bg-[var(--accent)]/18'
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
              ) : (
                onOpenAiSettings && (
                  <motion.button
                    type="button"
                    data-no-drag="true"
                    whileTap={{ scale: 0.97 }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={handleUnconfiguredAiClick}
                    title="AI 助记尚未配置，点击查看配置引导"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-dashed border-[var(--accent)]/45 bg-[var(--accent-soft)]/55 px-3 text-[12px] font-medium leading-none text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    <span className="text-trim">AI 生成助记</span>
                    <span className="rounded-full bg-[var(--accent)]/14 px-1.5 py-0.5 text-[10px] leading-none">
                      待配置
                    </span>
                  </motion.button>
                )
              )}
            </>
          )}
        </div>
      )}

      {!glass && ai.error && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/25 bg-rose-500/[0.07] px-2.5 py-1.5 text-[11.5px] text-rose-600 dark:text-rose-400">
          <span className="truncate">{ai.error}</span>
          <button
            type="button"
            onClick={ai.clearError}
            className="shrink-0 text-[11px] underline cursor-pointer"
          >
            关闭
          </button>
        </div>
      )}

      {ai.ready && onUpdateAiStyles && (
        <AiStylePopover
          open={stylePopoverOpen}
          anchorRef={styleTriggerRef}
          selectedStyles={activeStyles}
          generating={ai.generating}
          onChangeStyles={handleUpdateStyles}
          onGenerateNow={() => handleQuickGenerate()}
          onClose={() => setStylePopoverOpen(false)}
        />
      )}

      {onOpenAiSettings && (
        <ConfirmDialog
          open={setupPromptOpen}
          icon={<Sparkles />}
          title="尚未配置 AI 助记"
          description="填写任意兼容平台（如 DeepSeek、Gemini、OpenAI 等）的 API Key 后，即可按偏好一键生成个性化单词助记。是否前往配置？"
          cancelLabel="稍后再说"
          confirmLabel="去配置"
          onCancel={() => setSetupPromptOpen(false)}
          onConfirm={() => {
            setSetupPromptOpen(false);
            onOpenAiSettings();
          }}
        />
      )}

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <MnemonicPickerModal
                word={word}
                aiConfig={aiConfig}
                onSelectIndex={onSelectIndex}
                onAppendMnemonic={onAppendMnemonic}
                onAppendMnemonics={appendBatch}
                onEditMnemonicAt={onEditMnemonicAt}
                onUpdateAiStyles={onUpdateAiStyles}
                onOpenAiSettings={() => {
                  setOpen(false);
                  onOpenAiSettings?.();
                }}
                onClose={() => setOpen(false)}
              />
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}
