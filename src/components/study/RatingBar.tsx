import { AnimatePresence, motion } from 'motion/react';
import { Eye } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import type { ReviewRating, ShortcutMap } from '../../types/vocab';
import { DEFAULT_SHORTCUTS, formatKeyCode } from '../../lib/shortcuts';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';

interface RatingBarProps {
  revealed: boolean;
  shortcuts: ShortcutMap;
  onReveal: () => void;
  onRate: (rating: ReviewRating) => void;
  onHoverRating?: (rating: ReviewRating | null) => void;
}

const BUTTONS: Array<{
  rating: ReviewRating;
  action: 'rate1' | 'rate2' | 'rate3' | 'rate4';
  label: string;
  tintClass: string;
  classicStyleClass: string;
  classicBadgeClass: string;
}> = [
  {
    rating: 1,
    action: 'rate1',
    label: '忘记',
    tintClass: 'bg-rose-500 text-white',
    classicStyleClass:
      'bg-[#FDF2F2] border-[#F8D4D4] text-[#DC2626] hover:bg-[#FCE6E6] dark:bg-rose-500/12 dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-500/20',
    classicBadgeClass:
      'bg-[#FDE2E2] text-[#B91C1C] dark:bg-rose-500/20 dark:text-rose-300',
  },
  {
    rating: 2,
    action: 'rate2',
    label: '模糊',
    tintClass: 'bg-amber-500 text-white',
    classicStyleClass:
      'bg-[#FEF7E8] border-[#F7DEAE] text-[#D97706] hover:bg-[#FDEFD4] dark:bg-amber-500/12 dark:border-amber-500/30 dark:text-amber-400 dark:hover:bg-amber-500/20',
    classicBadgeClass:
      'bg-[#FDEAC7] text-[#B45309] dark:bg-amber-500/20 dark:text-amber-300',
  },
  {
    rating: 3,
    action: 'rate3',
    label: '记得',
    tintClass: 'bg-blue-600 text-white',
    classicStyleClass:
      'bg-[#EEF5FF] border-[#C9DFFE] text-[#2563EB] hover:bg-[#E1EDFF] dark:bg-blue-500/12 dark:border-blue-500/30 dark:text-blue-400 dark:hover:bg-blue-500/20',
    classicBadgeClass:
      'bg-[#DBEAFE] text-[#1D4ED8] dark:bg-blue-500/20 dark:text-blue-300',
  },
  {
    rating: 4,
    action: 'rate4',
    label: '简单',
    tintClass: 'bg-emerald-600 text-white',
    classicStyleClass:
      'bg-[#EEFAF2] border-[#C2EBD1] text-[#16A34A] hover:bg-[#E0F5E8] dark:bg-emerald-500/12 dark:border-emerald-500/30 dark:text-emerald-400 dark:hover:bg-emerald-500/20',
    classicBadgeClass:
      'bg-[#D1FAE5] text-[#15803D] dark:bg-emerald-500/20 dark:text-emerald-300',
  },
];

export function RatingBar({
  revealed,
  shortcuts,
  onReveal,
  onRate,
  onHoverRating,
}: RatingBarProps) {
  const glass = useLiquidGlassEnabled();
  const safe = shortcuts ?? DEFAULT_SHORTCUTS;
  const revealKey = formatKeyCode(safe.reveal);

  if (!glass) {
    return (
      <div className="w-full min-h-[46px] md:min-h-[48px]">
        <AnimatePresence mode="wait" initial={false}>
          {!revealed ? (
            <motion.button
              key="reveal-action"
              type="button"
              initial={{ opacity: 0, y: 4 }}
              animate={{
                opacity: 1,
                y: 0,
                transition: { duration: 0.14, ease: [0.22, 1, 0.36, 1] },
              }}
              exit={{
                opacity: 0,
                y: -3,
                transition: { duration: 0.08, ease: 'easeOut' },
              }}
              whileTap={{ scale: 0.985 }}
              onClick={onReveal}
              className="flex min-h-[46px] md:min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl border border-transparent bg-[var(--accent)] px-4 text-[14.5px] md:text-[15px] font-medium leading-none text-white shadow-xs hover:opacity-92 transition-opacity cursor-pointer select-none"
            >
              <Eye className="h-4 w-4 shrink-0 opacity-90" />
              <span className="text-trim">查看释义</span>
              <span className="hidden md:inline-flex h-[22px] min-w-[22px] items-center justify-center rounded bg-white/18 px-1.5 text-[11px] font-mono text-white/95">
                <span className="text-trim">{revealKey}</span>
              </span>
            </motion.button>
          ) : (
            <motion.div
              key="rating-actions"
              initial={{ opacity: 0, y: 4 }}
              animate={{
                opacity: 1,
                y: 0,
                transition: { duration: 0.14, ease: [0.22, 1, 0.36, 1] },
              }}
              exit={{
                opacity: 0,
                y: -3,
                transition: { duration: 0.08, ease: 'easeOut' },
              }}
              className="grid grid-cols-4 gap-2.5 md:gap-3.5"
              onMouseLeave={() => onHoverRating?.(null)}
            >
              {BUTTONS.map((btn) => (
                <motion.button
                  key={btn.rating}
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onMouseEnter={() => onHoverRating?.(btn.rating)}
                  onMouseLeave={() => onHoverRating?.(null)}
                  onBlur={() => onHoverRating?.(null)}
                  onClick={() => {
                    onHoverRating?.(null);
                    onRate(btn.rating);
                  }}
                  className={`flex min-h-[46px] md:min-h-[48px] items-center justify-center gap-2 rounded-xl border px-2 md:px-4 text-[14px] md:text-[14.5px] font-medium leading-none transition-colors cursor-pointer select-none ${btn.classicStyleClass}`}
                >
                  <span className="text-trim">{btn.label}</span>
                  <span
                    className={`hidden md:inline-flex h-[22px] min-w-[22px] items-center justify-center rounded px-1.5 text-[11px] font-mono ${btn.classicBadgeClass}`}
                  >
                    <span className="text-trim">{formatKeyCode(safe[btn.action])}</span>
                  </span>
                </motion.button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div className="w-full min-h-[48px]">
      <AnimatePresence mode="wait" initial={false}>
        {!revealed ? (
          <motion.div
            key="reveal-action"
            initial={{ opacity: 0, y: 4 }}
            animate={{
              opacity: 1,
              y: 0,
              transition: { duration: 0.14, ease: [0.22, 1, 0.36, 1] },
            }}
            exit={{
              opacity: 0,
              y: -3,
              transition: { duration: 0.08, ease: 'easeOut' },
            }}
          >
            <GlassButton
              size="lg"
              material="tinted"
              icon={<Eye />}
              iconPosition="start"
              onClick={onReveal}
              className="w-full bg-blue-600 text-white"
            >
              <span className="inline-flex items-center gap-2.5 leading-none">
                <span className="text-trim">查看释义</span>
                <span className="hidden md:inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-md bg-white/20 px-1.5 text-[11px] font-mono leading-none text-white/95">
                  <span className="text-trim">{revealKey}</span>
                </span>
              </span>
            </GlassButton>
          </motion.div>
        ) : (
          <motion.div
            key="rating-actions"
            initial={{ opacity: 0, y: 4 }}
            animate={{
              opacity: 1,
              y: 0,
              transition: { duration: 0.14, ease: [0.22, 1, 0.36, 1] },
            }}
            exit={{
              opacity: 0,
              y: -3,
              transition: { duration: 0.08, ease: 'easeOut' },
            }}
            className="grid grid-cols-4 gap-2.5 md:gap-3.5"
            onMouseLeave={() => onHoverRating?.(null)}
          >
            {BUTTONS.map((btn) => (
              <GlassButton
                key={btn.rating}
                size="lg"
                material="tinted"
                onMouseEnter={() => onHoverRating?.(btn.rating)}
                onMouseLeave={() => onHoverRating?.(null)}
                onBlur={() => onHoverRating?.(null)}
                onClick={() => {
                  onHoverRating?.(null);
                  onRate(btn.rating);
                }}
                className={`w-full !px-2 md:!px-4 ${btn.tintClass}`}
              >
                <span className="inline-flex items-center gap-2 leading-none">
                  <span className="text-trim">{btn.label}</span>
                  <span className="hidden md:inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-md bg-white/22 px-1.5 text-[11px] font-mono leading-none text-white">
                    <span className="text-trim">{formatKeyCode(safe[btn.action])}</span>
                  </span>
                </span>
              </GlassButton>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
