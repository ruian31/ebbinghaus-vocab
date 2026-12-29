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
  bounce: 0.08,
  duration: 0.36,
};

/**
 * Silky Apple-style modal emergence:
 * transform (scale / y) glides in on a buoyant, subtly settled spring while
 * opacity ramps cleanly with ease-out so surfaces materialize without harsh edges.
 */
export const MODAL_ENTER_TRANSITION: Transition = {
  type: 'spring',
  bounce: 0.1,
  duration: 0.36,
  opacity: { duration: 0.2, ease: [0.22, 1, 0.36, 1] },
};

/** Crisp, faster modal dismissal along the return path (no overshoot) */
export const MODAL_EXIT_TRANSITION: Transition = {
  duration: 0.17,
  ease: [0.32, 0.72, 0, 1],
};

/**
 * Anchored button-to-modal spring glide (Apple fluid interface physics):
 * near-critically damped (~0.85 damping ratio) so diagonal travel from any button
 * blooms smoothly into screen center with zero clumsy overshoot or wobble.
 */
export const MODAL_ANCHORED_SPRING: Transition = {
  type: 'spring',
  stiffness: 390,
  damping: 33,
  mass: 0.9,
};

/** Fast, clean opacity reveal as the modal leaves its trigger button */
export const MODAL_ANCHORED_OPACITY_ENTER: Transition = {
  duration: 0.18,
  ease: [0.22, 1, 0.36, 1],
};

/** Smooth tuck-back into the trigger button on close */
export const MODAL_ANCHORED_EXIT_TRANSITION: Transition = {
  duration: 0.22,
  ease: [0.32, 0.72, 0, 1],
};

export const MODAL_ANCHORED_OPACITY_EXIT: Transition = {
  duration: 0.17,
  ease: [0.32, 0.72, 0, 1],
};

/** Bottom sheet non-linear exponential slide-up emergence on mobile */
export const SHEET_ENTER_TRANSITION: Transition = {
  duration: 0.38,
  ease: [0.16, 1, 0.3, 1],
};

/** Bottom sheet crisp non-linear slide-down exit on mobile */
export const SHEET_EXIT_TRANSITION: Transition = {
  duration: 0.24,
  ease: [0.32, 0.72, 0, 1],
};

/** Anchored popover non-linear exponential bloom from trigger origin */
export const POPOVER_ENTER_TRANSITION: Transition = {
  duration: 0.28,
  ease: [0.16, 1, 0.3, 1],
  opacity: { duration: 0.11, ease: [0.16, 1, 0.3, 1] },
};

/** Crisp popover collapse back toward trigger origin */
export const POPOVER_EXIT_TRANSITION: Transition = {
  duration: 0.14,
  ease: [0.32, 0.72, 0, 1],
};

/** Immediate frosted backdrop fade-in (~85ms) + crisp exit synchronized with modal tuck-back */
export const BACKDROP_ENTER_TRANSITION: Transition = {
  duration: 0.085,
  ease: [0.16, 1, 0.3, 1],
};

/** Gradual frosted backdrop fade-in synchronized with mobile bottom-sheet slide-up */
export const SHEET_BACKDROP_ENTER_TRANSITION: Transition = {
  duration: 0.34,
  ease: [0.22, 1, 0.36, 1],
};

export const BACKDROP_EXIT_TRANSITION: Transition = {
  duration: 0.19,
  ease: [0.32, 0.72, 0, 1],
};

/**
 * After a WebGL2 Liquid Glass modal finishes scaling in to rest (scale: 1),
 * trigger one lightweight re-measure on nested glass controls (e.g. GlassButton)
 * so their rim refraction and cohesion coordinates sit at exact 1:1 layout pixels.
 * Note: the outer GlassCard center is invariant under centered scale, so its backdrop
 * stays pixel-locked throughout the animation with zero re-snapshot stutter.
 */
export function refreshNestedGlass(root: HTMLElement | null): void {
  if (!root) return;
  if (root.matches('[data-glass-host]')) {
    root.dispatchEvent(new Event('glass-measure'));
  }
  const hosts = root.querySelectorAll('[data-glass-host]');
  for (const el of hosts) {
    el.dispatchEvent(new Event('glass-measure'));
  }
}

export const PAGE_VARIANTS = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -6 },
};
