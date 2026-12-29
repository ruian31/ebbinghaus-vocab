import { motion } from 'motion/react';
import { SPRING_SNAPPY } from '../../lib/ui/motion';

interface BookSwitchTooltipProps {
  bookCount: number;
  placement?: 'top' | 'bottom';
  align?: 'center' | 'start';
  onDismiss: () => void;
}

/**
 * 新用户零打扰轻提示气泡：
 * 仅在首次访问时挂载于现有「词书切换按钮」上方（移动端）或下方（桌面端），
 * 不增加任何页面区块或弹窗，用户点选词书、翻开第一张词卡或点击「好」后即淡出并永久退场。
 */
export function BookSwitchTooltip({
  bookCount,
  placement = 'bottom',
  align = 'center',
  onDismiss,
}: BookSwitchTooltipProps) {
  const countText = bookCount > 0 ? `${bookCount} 本` : '多本';
  const isTop = placement === 'top';
  const isStart = align === 'start';

  return (
    <div
      role="status"
      aria-live="polite"
      onClick={(e) => e.stopPropagation()}
      className={`absolute z-40 w-max max-w-[min(320px,calc(100vw-2rem))] ${
        isStart ? 'left-0' : 'left-1/2 -translate-x-1/2'
      } ${isTop ? 'bottom-full mb-2.5' : 'top-full mt-2.5'}`}
    >
      <motion.div
        initial={{ opacity: 0, y: isTop ? 4 : -4, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: isTop ? 4 : -4, scale: 0.96 }}
        transition={SPRING_SNAPPY}
      >
        <div className="relative rounded-full bg-[var(--accent)] pl-3.5 pr-1.5 py-1.5 text-[12px] leading-none text-white shadow-[0_10px_26px_-8px_rgba(37,99,235,0.55),0_2px_6px_rgba(15,23,42,0.12)]">
          <span
            aria-hidden="true"
            className={`absolute h-2.5 w-2.5 rotate-45 rounded-[2px] bg-[var(--accent)] ${
              isStart ? 'left-7' : 'left-1/2 -translate-x-1/2'
            } ${isTop ? '-bottom-1' : '-top-1'}`}
          />
          <div className="relative z-10 flex items-center gap-2">
            <span className="text-trim whitespace-nowrap">
              点这里切换 <strong className="font-semibold">{countText}词库</strong> 或测水平选书
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDismiss();
              }}
              aria-label="关闭词书切换提示"
              className="inline-flex h-[22px] min-w-[28px] shrink-0 items-center justify-center rounded-full bg-white/22 px-2 text-[11.5px] font-medium leading-none text-white hover:bg-white/32 active:scale-95 transition-[background-color,transform] cursor-pointer"
            >
              <span className="text-trim">好</span>
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
