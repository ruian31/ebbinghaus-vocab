import { useLayoutEffect } from 'react';
import { motion, type MotionValue } from 'motion/react';
import { acquireModalBackgroundFreeze } from '../../lib/modalBackgroundFreeze';
import { BACKDROP_ENTER_TRANSITION, BACKDROP_EXIT_TRANSITION } from '../../lib/motion';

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
    return (
      <motion.div
        aria-hidden="true"
        data-glass-skip=""
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0, transition: BACKDROP_EXIT_TRANSITION }}
        transition={BACKDROP_ENTER_TRANSITION}
        className="fixed inset-0"
      >
        <motion.div
          onClick={onClick}
          style={{ opacity: dragOpacity }}
          className="modal-backdrop-blur fixed inset-0 bg-black/32 dark:bg-black/48"
        />
      </motion.div>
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
