import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Loader2, Sparkles } from 'lucide-react';
import { toast } from '@/components/ui/Toast';
import type { AiMnemonicStyle } from '../../../types/vocab';
import {
  AI_MNEMONIC_STYLES,
  MAX_SELECTED_STYLES,
  toggleAiMnemonicStyle,
} from '../../../lib/ai';
import { useLiquidGlassEnabled } from '../../../lib/ui/liquidGlassMode';
import { useBackInterceptor } from '../../../hooks/ui/useBackInterceptor';
import { POPOVER_ENTER_TRANSITION, POPOVER_EXIT_TRANSITION } from '../../../lib/ui/motion';

interface AiStylePopoverProps {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  selectedStyles: AiMnemonicStyle[];
  generating: boolean;
  onChangeStyles: (next: AiMnemonicStyle[]) => void;
  onGenerateNow: () => void;
  onClose: () => void;
}

interface PopoverPos {
  top: number;
  left: number;
  origin: 'top' | 'bottom';
}

const POPOVER_WIDTH = 276;
const VIEWPORT_MARGIN = 12;
const ANCHOR_GAP = 8;

function SelectionBadge({ active }: { active: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors ${
        active
          ? 'bg-[var(--accent)] text-white'
          : 'ring-1 ring-inset ring-[var(--border-strong)]'
      }`}
    >
      {active && (
        <svg viewBox="0 0 16 16" fill="none" className="h-4 w-4">
          <path
            d="M4.5 8.15L6.85 10.5L11.5 5.5"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </span>
  );
}

export function AiStylePopover({
  open,
  anchorRef,
  selectedStyles,
  generating,
  onChangeStyles,
  onGenerateNow,
  onClose,
}: AiStylePopoverProps) {
  const glass = useLiquidGlassEnabled();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<PopoverPos | null>(null);
  const [limitHint, setLimitHint] = useState(false);

  useBackInterceptor(open, onClose);

  useEffect(() => {
    if (!open) {
      setLimitHint(false);
    }
  }, [open]);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }

    const updatePosition = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const panelWidth = Math.min(POPOVER_WIDTH, vw - VIEWPORT_MARGIN * 2);
      const panelHeight = panelRef.current?.offsetHeight ?? 368;

      const left = Math.max(
        VIEWPORT_MARGIN,
        Math.min(vw - panelWidth - VIEWPORT_MARGIN, rect.right - panelWidth)
      );

      const spaceBelow = vh - rect.bottom - VIEWPORT_MARGIN;
      const spaceAbove = rect.top - VIEWPORT_MARGIN;
      const openAbove = spaceBelow < panelHeight + ANCHOR_GAP && spaceAbove > spaceBelow;

      const top = openAbove
        ? Math.max(VIEWPORT_MARGIN, rect.top - panelHeight - ANCHOR_GAP)
        : Math.min(vh - panelHeight - VIEWPORT_MARGIN, rect.bottom + ANCHOR_GAP);

      setPos({
        top,
        left,
        origin: openAbove ? 'bottom' : 'top',
      });
    };

    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', onClose, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [open, anchorRef, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;

  const handleToggle = (styleId: AiMnemonicStyle) => {
    const { next, limitReached } = toggleAiMnemonicStyle(selectedStyles, styleId);
    if (limitReached) {
      setLimitHint(true);
      toast(`最多同时复选 ${MAX_SELECTED_STYLES} 种风格`);
      return;
    }
    setLimitHint(false);
    onChangeStyles(next);
  };

  const handleSelectAuto = () => {
    setLimitHint(false);
    onChangeStyles([]);
  };

  const autoActive = selectedStyles.length === 0;
  const generateLabel = generating
    ? '生成中...'
    : selectedStyles.length > 1
    ? `立即生成 ${selectedStyles.length} 条`
    : '立即生成';

  return createPortal(
    <AnimatePresence>
      {open && pos && (
        <div
          className="fixed inset-0 z-[60]"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Click-outside transparent backdrop */}
          <div
            aria-hidden="true"
            onClick={onClose}
            className="fixed inset-0"
          />

          {/* Floating Popover Panel */}
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-label="选择 AI 助记偏好"
            initial={{ opacity: 0, scale: 0.92, y: pos.origin === 'bottom' ? 8 : -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{
              opacity: 0,
              scale: 0.94,
              y: pos.origin === 'bottom' ? 6 : -6,
              transition: POPOVER_EXIT_TRANSITION,
            }}
            transition={POPOVER_ENTER_TRANSITION}
            style={{
              top: pos.top,
              left: pos.left,
              width: `min(${POPOVER_WIDTH}px, calc(100vw - ${VIEWPORT_MARGIN * 2}px))`,
              transformOrigin: pos.origin === 'bottom' ? 'bottom right' : 'top right',
            }}
            className={`fixed z-10 p-3 select-none will-change-transform ${
              glass
                ? 'rounded-2xl border border-black/10 dark:border-white/15 bg-white/88 dark:bg-[#191f2e]/92 backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_18px_42px_-10px_rgba(15,23,42,0.28)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_20px_48px_-10px_rgba(0,0,0,0.6)]'
                : 'rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl'
            }`}
          >
            {/* Header */}
            <div
              className={`flex items-center justify-between gap-2 pb-2.5 border-b ${
                glass ? 'border-black/8 dark:border-white/10' : 'border-[var(--border-subtle)]'
              }`}
            >
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                  AI 助记偏好
                </div>
                <div
                  className={`text-[11px] mt-0.5 ${
                    limitHint ? 'text-amber-600 dark:text-amber-400 font-medium' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {limitHint
                    ? `最多同时复选 ${MAX_SELECTED_STYLES} 种风格`
                    : '最多复选 3 种，自动同步为默认'}
                </div>
              </div>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                  autoActive
                    ? 'bg-black/6 dark:bg-white/10 text-[var(--text-secondary)]'
                    : 'bg-blue-500/14 text-blue-700 dark:text-blue-300'
                }`}
              >
                {autoActive ? '自动' : `${selectedStyles.length}/${MAX_SELECTED_STYLES}`}
              </span>
            </div>

            {/* Option Rows */}
            <div className="py-2 space-y-1">
              <button
                type="button"
                onClick={handleSelectAuto}
                className={`w-full flex items-center justify-between gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                  autoActive
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-primary)] hover:bg-black/[0.045] dark:hover:bg-white/[0.06]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium leading-tight">自动推荐</div>
                  <div className="text-[11px] leading-tight text-[var(--text-muted)] truncate mt-1">
                    由 AI 按单词特点自动择优
                  </div>
                </div>
                <SelectionBadge active={autoActive} />
              </button>

              {AI_MNEMONIC_STYLES.map((style) => {
                const active = selectedStyles.includes(style.id);
                return (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => handleToggle(style.id)}
                    className={`w-full flex items-center justify-between gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--text-primary)] hover:bg-black/[0.045] dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-medium leading-tight">{style.label}</div>
                      <div className="text-[11px] leading-tight text-[var(--text-muted)] truncate mt-1">
                        {style.shortDesc}
                      </div>
                    </div>
                    <SelectionBadge active={active} />
                  </button>
                );
              })}
            </div>

            {/* Footer */}
            <div
              className={`flex items-center justify-between gap-2 pt-2.5 border-t ${
                glass ? 'border-black/8 dark:border-white/10' : 'border-[var(--border-subtle)]'
              }`}
            >
              <button
                type="button"
                disabled={autoActive}
                onClick={handleSelectAuto}
                className="px-1.5 py-1 text-[11.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
              >
                恢复自动
              </button>

              <button
                type="button"
                disabled={generating}
                onClick={() => {
                  onClose();
                  onGenerateNow();
                }}
                className={`inline-flex h-7 items-center gap-1.5 px-3 text-[12px] font-medium text-white transition-opacity hover:opacity-92 disabled:opacity-60 cursor-pointer ${
                  glass ? 'rounded-full bg-blue-600' : 'rounded-lg bg-[var(--accent)]'
                }`}
              >
                {generating ? (
                  <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                ) : (
                  <Sparkles className="h-3 w-3 shrink-0" />
                )}
                <span className="text-trim">{generateLabel}</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}
