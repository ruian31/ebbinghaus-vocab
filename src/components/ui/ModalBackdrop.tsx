import { useLayoutEffect } from 'react';
import { motion, type MotionValue } from 'motion/react';
import { acquireModalBackgroundFreeze } from '../../lib/ui/modalBackgroundFreeze';
import { BACKDROP_ENTER_TRANSITION, BACKDROP_EXIT_TRANSITION } from '../../lib/ui/motion';

interface ModalBackdropProps {
  onClick?: () => void;
  /** Optional interactive opacity driven by drag gesture (e.g. mobile DailyReviewModal sheet). */
  dragOpacity?: MotionValue<number>;
}

/**
 * Dedicated sibling backdrop layer that blurs & dims the background IMMEDIATELY (~85ms)
 * on modal expansion. Because it is a sibling (never an ancestor) of the animated modal
 * dialog, the GPU caches the blurred layer once while the modal glides at 120fps.
 */
export function ModalBackdrop({ onClick, dragOpacity }: ModalBackdropProps) {
  useLayoutEffect(() => acquireModalBackgroundFreeze(), []);

  if (dragOpacity) {
    // 重要：切勿再用外层 opacity 动画容器包裹 `.modal-backdrop-blur`。
    // 按 CSS Backdrop Root 规范，祖先 opacity < 1 会阻断子元素采样背景，导致动画结束到达 1 时模糊瞬间闪现；
    // 直接在单层节点上用 dragOpacity 从 0→1 渐进过渡，既与抽屉滑升同步渐进模糊，又保持纯 GPU 合成 120fps。
    return (
      <motion.div
        aria-hidden="true"
        data-glass-skip=""
        onClick={onClick}
        style={{ opacity: dragOpacity }}
        exit={{ opacity: 0, transition: BACKDROP_EXIT_TRANSITION }}
        className="modal-backdrop-blur fixed inset-0 bg-black/32 dark:bg-black/48"
      />
    );
  }

  return (
    <motion.div
      aria-hidden="true"
      data-glass-skip=""
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: BACKDROP_EXIT_TRANSITION }}
      transition={BACKDROP_ENTER_TRANSITION}
      onClick={onClick}
      className="modal-backdrop-blur fixed inset-0 bg-black/32 dark:bg-black/48"
    />
  );
}
