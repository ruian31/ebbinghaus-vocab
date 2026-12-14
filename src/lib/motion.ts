import type { Transition } from 'motion/react';

/** Apple-style critically damped spring (no overshoot, smooth settle, interruptible) */
export const SPRING_FLUID: Transition = {
  type: 'spring',
  bounce: 0,
  duration: 0.34,
};

/** Snappy spring for pill indicators, progress bars & micro-interactions */
export const SPRING_SNAPPY: Transition = {
  type: 'spring',
  bounce: 0,
  duration: 0.26,
};

/** Gentle spring for modals & panels */
export const SPRING_MODAL: Transition = {
  type: 'spring',
  bounce: 0.06,
  duration: 0.32,
};

export const PAGE_VARIANTS = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -6 },
};
