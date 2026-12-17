import { motion } from 'motion/react';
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
  styleClass: string;
  badgeClass: string;
}> = [
  {
    rating: 1,
    action: 'rate1',
    label: '忘记',
    styleClass:
      'bg-[#FDF2F2] border-[#F8D4D4] text-[#DC2626] hover:bg-[#FCE6E6] dark:bg-rose-500/12 dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-500/20',
    badgeClass:
      'bg-[#FDE2E2] text-[#B91C1C] dark:bg-rose-500/20 dark:text-rose-300',
  },
  {
    rating: 2,
    action: 'rate2',
    label: '模糊',
    styleClass:
      'bg-[#FEF7E8] border-[#F7DEAE] text-[#D97706] hover:bg-[#FDEFD4] dark:bg-amber-500/12 dark:border-amber-500/30 dark:text-amber-400 dark:hover:bg-amber-500/20',
    badgeClass:
      'bg-[#FDEAC7] text-[#B45309] dark:bg-amber-500/20 dark:text-amber-300',
  },
  {
    rating: 3,
    action: 'rate3',
    label: '记得',
    styleClass:
      'bg-[#EEF5FF] border-[#C9DFFE] text-[#2563EB] hover:bg-[#E1EDFF] dark:bg-blue-500/12 dark:border-blue-500/30 dark:text-blue-400 dark:hover:bg-blue-500/20',
    badgeClass:
      'bg-[#DBEAFE] text-[#1D4ED8] dark:bg-blue-500/20 dark:text-blue-300',
  },
  {
    rating: 4,
    action: 'rate4',
    label: '简单',
    styleClass:
      'bg-[#EEFAF2] border-[#C2EBD1] text-[#16A34A] hover:bg-[#E0F5E8] dark:bg-emerald-500/12 dark:border-emerald-500/30 dark:text-emerald-400 dark:hover:bg-emerald-500/20',
    badgeClass:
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
  const safe = shortcuts ?? DEFAULT_SHORTCUTS;
  const revealKey = formatKeyCode(safe.reveal);
  const speakKey = formatKeyCode(safe.speak);
  const k1 = formatKeyCode(safe.rate1);
  const k2 = formatKeyCode(safe.rate2);
  const k3 = formatKeyCode(safe.rate3);
  const k4 = formatKeyCode(safe.rate4);

  return (
    <div className="w-full space-y-3.5">
      <div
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
              if (!revealed) {
                onReveal();
                return;
              }
              onRate(btn.rating);
            }}
            className={`flex min-h-[46px] md:min-h-[48px] items-center justify-center gap-2 rounded-xl border px-2 md:px-4 text-[14px] md:text-[14.5px] font-medium leading-none transition-colors cursor-pointer select-none ${
              btn.styleClass
            } ${!revealed ? 'opacity-80' : 'opacity-100'}`}
          >
            <span className="text-trim">{btn.label}</span>
            <span
              className={`hidden md:inline-flex h-[22px] min-w-[22px] items-center justify-center rounded px-1.5 text-[11px] font-mono ${btn.badgeClass}`}
            >
              <span className="text-trim">{formatKeyCode(safe[btn.action])}</span>
            </span>
          </motion.button>
        ))}
      </div>

      <p className="hidden md:block text-center text-[12px] text-[var(--text-muted)]">
        快捷键：{revealKey} 翻卡/听音 | {speakKey} 朗读 | {k1} 忘记 | {k2} 模糊 | {k3} 记得 | {k4} 简单 · 翻开后可左滑插回 / 右滑抛出
      </p>
      <p className="md:hidden text-center text-[11.5px] text-[var(--text-muted)]">
        翻开后可左滑插回牌堆 · 右滑抛出过关
      </p>
    </div>
  );
}
