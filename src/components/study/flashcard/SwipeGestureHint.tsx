import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useLiquidGlassEnabled } from '../../../lib/ui/liquidGlassMode';
import { SPRING_FLUID } from '../../../lib/ui/motion';
import { formatRatingShortcutHint } from '../../../lib/ui/swipeHint';
import type { ShortcutMap } from '../../../types/vocab';

export type SwipeHintDirection = 'left' | 'right' | null;

interface SwipeGestureHintProps {
  shortcuts: ShortcutMap;
  activeDirection?: SwipeHintDirection;
  onDismiss: () => void;
}

/**
 * 首次卡片滑动手势轻提示：
 * 仅在用户首次翻开闪卡时浮现在牌堆下缘（零布局跳动、不遮挡正文与评分栏），
 * 与卡片的一次性柔缓探动同步高亮方向，并在拖拽时自动退场、关闭或完成拖拽后永久隐藏。
 */
export function SwipeGestureHint({
  shortcuts,
  activeDirection = null,
  onDismiss,
}: SwipeGestureHintProps) {
  const glass = useLiquidGlassEnabled();
  const prefersReducedMotion = useReducedMotion();
  const shortcutText = formatRatingShortcutHint(shortcuts);

  const leftActive = activeDirection === 'left';
  const rightActive = activeDirection === 'right';

  return (
    <div
      role="status"
      aria-live="polite"
      data-glass-skip=""
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="pointer-events-none absolute -bottom-1 md:bottom-0.5 left-1/2 z-[35] w-max max-w-[calc(100vw-2rem)] -translate-x-1/2"
    >
      <motion.div
        initial={
          prefersReducedMotion
            ? { opacity: 0 }
            : { opacity: 0, y: 6, scale: 0.97, filter: 'blur(4px)' }
        }
        animate={
          prefersReducedMotion
            ? { opacity: 1 }
            : { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }
        }
        exit={
          prefersReducedMotion
            ? { opacity: 0 }
            : { opacity: 0, y: 4, scale: 0.97, filter: 'blur(3px)' }
        }
        transition={{ duration: prefersReducedMotion ? 0.14 : 0.3, ease: [0.22, 1, 0.36, 1] }}
        className={`pointer-events-auto inline-flex h-[30px] md:h-8 items-center gap-2 md:gap-2.5 rounded-full pl-3.5 pr-1.5 text-[11.5px] md:text-[12px] leading-none select-none ${
          glass
            ? 'border border-black/8 bg-white/78 text-[var(--text-secondary)] backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.82),0_6px_20px_-6px_rgba(15,23,42,0.12)] dark:border-white/14 dark:bg-[#1b2130]/80 dark:text-[var(--text-secondary)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_8px_22px_-6px_rgba(0,0,0,0.4)]'
            : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)]/96 text-[var(--text-secondary)] shadow-[0_6px_18px_-6px_rgba(15,23,42,0.12)] dark:shadow-[0_8px_20px_-6px_rgba(0,0,0,0.44)]'
        }`}
      >
        <motion.span
          animate={{ opacity: rightActive ? 0.45 : 1 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          className="inline-flex items-center gap-1 whitespace-nowrap"
        >
          <motion.span
            aria-hidden="true"
            className="inline-flex text-rose-500 dark:text-rose-400"
            animate={prefersReducedMotion ? undefined : { x: leftActive ? -3 : 0 }}
            transition={SPRING_FLUID}
          >
            <ArrowLeft className="h-3 w-3 stroke-[2.2]" />
          </motion.span>
          <span className="text-trim">
            左滑
            <strong
              className={`ml-0.5 font-semibold transition-colors duration-200 ${
                leftActive
                  ? 'text-rose-500 dark:text-rose-300'
                  : 'text-rose-600/90 dark:text-rose-400/90'
              }`}
            >
              重学
            </strong>
          </span>
        </motion.span>

        <span aria-hidden="true" className="h-1 w-1 shrink-0 rounded-full bg-current opacity-25" />

        <motion.span
          animate={{ opacity: leftActive ? 0.45 : 1 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          className="inline-flex items-center gap-1 whitespace-nowrap"
        >
          <span className="text-trim">
            右滑
            <strong
              className={`ml-0.5 font-semibold transition-colors duration-200 ${
                rightActive
                  ? 'text-blue-500 dark:text-blue-300'
                  : 'text-blue-600/90 dark:text-blue-400/90'
              }`}
            >
              记得
            </strong>
          </span>
          <motion.span
            aria-hidden="true"
            className="inline-flex text-blue-500 dark:text-blue-400"
            animate={prefersReducedMotion ? undefined : { x: rightActive ? 3 : 0 }}
            transition={SPRING_FLUID}
          >
            <ArrowRight className="h-3 w-3 stroke-[2.2]" />
          </motion.span>
        </motion.span>

        <span className="hidden md:inline-flex items-center gap-1.5 whitespace-nowrap">
          <span
            aria-hidden="true"
            className="h-3 w-[1px] shrink-0 bg-[var(--border-strong)] opacity-60"
          />
          <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
            <span className="text-trim">按</span>
            <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded bg-black/5 dark:bg-white/10 px-1.5 font-mono text-[10.5px] font-medium leading-none text-[var(--text-primary)]">
              <span className="text-trim">{shortcutText}</span>
            </kbd>
            <span className="text-trim">评分</span>
          </span>
        </span>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDismiss();
          }}
          aria-label="关闭滑动手势提示"
          title="不再提示"
          className="inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-black/[0.045] text-[var(--text-muted)] hover:bg-black/10 hover:text-[var(--text-primary)] active:scale-92 dark:bg-white/[0.08] dark:hover:bg-white/16 transition-[background-color,color,transform] cursor-pointer"
        >
          <X className="h-3 w-3 stroke-[2.2]" />
        </button>
      </motion.div>
    </div>
  );
}
