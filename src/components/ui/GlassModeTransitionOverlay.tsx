import { AnimatePresence, motion } from 'motion/react';
import { CurveLoadingMark } from './CurveLoadingMark';

export interface GlassModeTransitionState {
  /** Target mode: true = enabling Liquid Glass, false = switching to classic mode */
  target: boolean;
  phase: 'entering' | 'switching' | 'exiting';
  progress: number;
}

interface GlassModeTransitionOverlayProps {
  transition: GlassModeTransitionState | null;
}

/**
 * Fullscreen waiting veil shown while toggling Liquid Glass mode so WebGL2 shaders,
 * DOM snapshots, and glass control canvases finish preparing before the page reveals.
 * Marked `data-glass-skip=""` so `dom-snapshot.ts` ignores it when refracting the page underneath.
 */
export function GlassModeTransitionOverlay({
  transition,
}: GlassModeTransitionOverlayProps) {
  return (
    <AnimatePresence>
      {transition && (
        <motion.div
          key="glass-mode-transition-overlay"
          data-glass-skip=""
          role="status"
          aria-live="polite"
          aria-busy={transition.phase !== 'exiting'}
          aria-label={
            transition.target ? '正在开启液态玻璃动效' : '正在切换至经典轻量界面'
          }
          initial={{ opacity: 0 }}
          animate={{ opacity: transition.phase === 'exiting' ? 0 : 1 }}
          exit={{ opacity: 0 }}
          transition={{
            duration: transition.phase === 'exiting' ? 0.22 : 0.18,
            ease: [0.22, 1, 0.36, 1],
          }}
          className={`fixed inset-0 z-[9998] flex flex-col items-center justify-center gap-4 select-none ${
            transition.target
              ? 'glass-transition-ambient'
              : 'bg-[var(--bg-canvas)]'
          } ${
            transition.phase === 'exiting'
              ? 'pointer-events-none'
              : 'pointer-events-auto'
          }`}
        >
          <CurveLoadingMark size="md" />

          <div className="flex flex-col items-center gap-2.5">
            <span className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
              {transition.target ? '正在开启液态玻璃动效' : '正在切换至经典轻量界面'}
            </span>

            <div
              className="h-[3.5px] w-[132px] overflow-hidden rounded-full bg-slate-400/22 dark:bg-slate-400/16"
              aria-hidden="true"
            >
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{
                  scaleX: Math.max(0, Math.min(1, transition.progress / 100)),
                }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                className="h-full w-full origin-left rounded-full bg-gradient-to-r from-[#2563eb] to-[#10b981] dark:from-[#3b82f6] dark:to-[#34d399] will-change-transform"
              />
            </div>

            <span className="text-[12px] text-[var(--text-muted)]">
              {transition.target
                ? '正在准备 WebGL2 光学材质与界面…'
                : '正在切换轻量渲染模式…'}
            </span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
