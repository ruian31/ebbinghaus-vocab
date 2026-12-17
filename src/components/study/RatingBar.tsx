import { AnimatePresence, motion } from 'motion/react';
import { Eye } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import type { ReviewRating, ShortcutMap } from '../../types/vocab';
import { DEFAULT_SHORTCUTS, formatKeyCode } from '../../lib/shortcuts';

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
}> = [
  {
    rating: 1,
    action: 'rate1',
    label: '忘记',
    tintClass: 'bg-rose-500 text-white',
  },
  {
    rating: 2,
    action: 'rate2',
    label: '模糊',
    tintClass: 'bg-amber-500 text-white',
  },
  {
    rating: 3,
    action: 'rate3',
    label: '记得',
    tintClass: 'bg-blue-600 text-white',
  },
  {
    rating: 4,
    action: 'rate4',
    label: '简单',
    tintClass: 'bg-emerald-600 text-white',
  },
];

export function RatingBar({
  revealed,
  shortcuts,
  onReveal,
  onRate,
  onHoverRating,
}: RatingBarProps) {
  const safe = shortcuts ?? DEFAULT_SHORTCUTS;
  const revealKey = formatKeyCode(safe.reveal);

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
