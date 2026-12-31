import { useId } from 'react';
import { motion } from 'motion/react';

interface CurveLoadingMarkProps {
  /** 'md' 用于全屏切换/过渡遮罩（88×70），'sm' 用于卡片或弹窗内加载（64×52） */
  size?: 'sm' | 'md';
  /** 是否在长时等待时循环轻缓重绘（默认 false，单次描边入场） */
  loop?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: { width: 64, height: 52, containerClass: 'h-[52px] w-[64px]' },
  md: { width: 88, height: 70, containerClass: 'h-[70px] w-[88px]' },
} as const;

/**
 * 统一的艾宾浩斯「记忆曲线流光绘制」品牌加载标识：
 * 与 Android 原生启动屏及 index.html 首屏保持同一视觉语言，自动适配浅色/暗黑模式。
 */
export function CurveLoadingMark({
  size = 'md',
  loop = false,
  className = '',
}: CurveLoadingMarkProps) {
  const gradId = `curve-loading-grad-${useId().replace(/:/g, '')}`;
  const dims = SIZE_MAP[size];

  return (
    <div
      className={`relative flex items-center justify-center ${dims.containerClass} ${className}`}
      aria-hidden="true"
    >
      <div className="pointer-events-none absolute -inset-3.5 rounded-full bg-[radial-gradient(circle,rgba(37,99,235,0.12)_0%,transparent_68%)] dark:bg-[radial-gradient(circle,rgba(59,130,246,0.22)_0%,transparent_68%)]" />
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 120 96"
        width={dims.width}
        height={dims.height}
        fill="none"
      >
        <defs>
          <linearGradient
            id={gradId}
            x1="12"
            y1="22"
            x2="108"
            y2="34"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#3B82F6" />
            <stop offset="52%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#34D399" />
          </linearGradient>
        </defs>

        <line
          x1="14"
          y1="76"
          x2="106"
          y2="76"
          className="stroke-slate-900/10 dark:stroke-slate-400/20"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeDasharray="3 5"
        />

        <motion.path
          d="M16 28 C28 68, 43 72, 54 38 C64 64, 80 65, 102 30"
          stroke={`url(#${gradId})`}
          strokeWidth="6.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0, opacity: 0.45 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={
            loop
              ? {
                  duration: 1.15,
                  ease: [0.22, 1, 0.36, 1],
                  repeat: Infinity,
                  repeatDelay: 0.65,
                }
              : {
                  duration: 0.62,
                  delay: 0.04,
                  ease: [0.22, 1, 0.36, 1],
                }
          }
        />

        <motion.circle
          cx="54"
          cy="38"
          r="5"
          fill="#38BDF8"
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.3, delay: 0.28, ease: [0.34, 1.56, 0.64, 1] }}
        />

        <motion.circle
          cx="76"
          cy="54"
          r="3.4"
          fill="#60A5FA"
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 0.88 }}
          transition={{ duration: 0.3, delay: 0.42, ease: [0.34, 1.56, 0.64, 1] }}
        />

        <motion.g
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.34, delay: 0.52, ease: [0.34, 1.56, 0.64, 1] }}
          style={{ transformOrigin: '102px 30px' }}
        >
          <circle cx="102" cy="30" r="11" fill="#34D399" opacity="0.24" />
          <circle cx="102" cy="30" r="5.5" fill="#34D399" />
        </motion.g>
      </svg>
    </div>
  );
}
