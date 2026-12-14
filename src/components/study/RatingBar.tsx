import { motion } from 'motion/react';
import type { ReviewRating } from '../../types/vocab';

interface RatingBarProps {
  revealed: boolean;
  onReveal: () => void;
  onRate: (rating: ReviewRating) => void;
}

const BUTTONS: Array<{
  rating: ReviewRating;
  label: string;
  keycap: string;
  desktopKeycap: string;
  styleClass: string;
  badgeClass: string;
}> = [
  {
    rating: 1,
    label: '忘记',
    keycap: '1',
    desktopKeycap: '1',
    styleClass:
      'bg-[#FDF2F2] border-[#F8D4D4] text-[#DC2626] hover:bg-[#FCE6E6] dark:bg-rose-500/12 dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-500/20',
    badgeClass:
      'bg-[#FDE2E2] text-[#B91C1C] dark:bg-rose-500/20 dark:text-rose-300',
  },
  {
    rating: 2,
    label: '模糊',
    keycap: '2',
    desktopKeycap: '2',
    styleClass:
      'bg-[#FEF7E8] border-[#F7DEAE] text-[#D97706] hover:bg-[#FDEFD4] dark:bg-amber-500/12 dark:border-amber-500/30 dark:text-amber-400 dark:hover:bg-amber-500/20',
    badgeClass:
      'bg-[#FDEAC7] text-[#B45309] dark:bg-amber-500/20 dark:text-amber-300',
  },
  {
    rating: 3,
    label: '记得',
    keycap: '3',
    desktopKeycap: '3',
    styleClass:
      'bg-[#EEF5FF] border-[#C9DFFE] text-[#2563EB] hover:bg-[#E1EDFF] dark:bg-blue-500/12 dark:border-blue-500/30 dark:text-blue-400 dark:hover:bg-blue-500/20',
    badgeClass:
      'bg-[#DBEAFE] text-[#1D4ED8] dark:bg-blue-500/20 dark:text-blue-300',
  },
  {
    rating: 4,
    label: '简单',
    keycap: '4',
    desktopKeycap: '4',
    styleClass:
      'bg-[#EEFAF2] border-[#C2EBD1] text-[#16A34A] hover:bg-[#E0F5E8] dark:bg-emerald-500/12 dark:border-emerald-500/30 dark:text-emerald-400 dark:hover:bg-emerald-500/20',
    badgeClass:
      'bg-[#D1FAE5] text-[#15803D] dark:bg-emerald-500/20 dark:text-emerald-300',
  },
];

export function RatingBar({ revealed, onReveal, onRate }: RatingBarProps) {
  return (
    <div className="w-full space-y-3.5">
      <div className="grid grid-cols-4 gap-2.5 md:gap-3.5">
        {BUTTONS.map((btn) => (
          <motion.button
            key={btn.rating}
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => {
              if (!revealed) {
                onReveal();
                return;
              }
              onRate(btn.rating);
            }}
            className={`flex min-h-[46px] md:min-h-[48px] items-center justify-center gap-2 rounded-xl border px-2 md:px-4 text-[14px] md:text-[14.5px] font-medium transition-colors cursor-pointer select-none ${
              btn.styleClass
            } ${!revealed ? 'opacity-80' : 'opacity-100'}`}
          >
            <span>{btn.label}</span>
            <span
              className={`hidden md:inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-mono leading-none ${btn.badgeClass}`}
            >
              {btn.desktopKeycap}
            </span>
          </motion.button>
        ))}
      </div>

      <p className="hidden md:block text-center text-[12px] text-[var(--text-muted)]">
        快捷键：Space 翻卡/听音 | R 朗读 | 1 忘记 | 2 模糊 | 3 记得 | 4 简单
      </p>
    </div>
  );
}
