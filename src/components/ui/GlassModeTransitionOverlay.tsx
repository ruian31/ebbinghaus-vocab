import { AnimatePresence, motion } from 'motion/react';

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
          <motion.div
            initial={{ scale: 0.92, opacity: 0.6 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="flex h-[52px] w-[52px] items-center justify-center overflow-hidden rounded-[14px] shadow-[var(--card-shadow)]"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 128 128"
              aria-hidden="true"
              className="h-full w-full"
            >
              <rect width="128" height="128" fill="#2563EB" />
              <path
                d="M24 38 C36 86, 52 94, 62 50 C70 84, 86 88, 104 58"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="10"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="62" cy="50" r="6" fill="#93C5FD" />
              <circle cx="104" cy="58" r="6" fill="#86EFAC" />
            </svg>
          </motion.div>

          <div className="flex flex-col items-center gap-2.5">
            <span className="text-[15.5px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
              {transition.target ? '正在开启液态玻璃动效' : '正在切换至经典轻量界面'}
            </span>

            <div
              className="h-[4px] w-[156px] overflow-hidden rounded-full bg-slate-400/22 dark:bg-slate-400/16"
              aria-hidden="true"
            >
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{
                  scaleX: Math.max(0, Math.min(1, transition.progress / 100)),
                }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                className="h-full w-full origin-left rounded-full bg-gradient-to-r from-[#2563eb] to-[#60a5fa] dark:from-[#3b82f6] dark:to-[#60a5fa] will-change-transform"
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
