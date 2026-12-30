import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { usePresence } from 'motion/react';
import {
  computeAnchoredModalGeometry,
  getRecentModalOrigin,
  type AnchoredModalGeometry,
  type ModalOriginRect,
} from '../../lib/ui/modalOrigin';

/** Exponential non-linear ease-out: snappy launch from button + long buttery deceleration tail */
const ENTER_TRANSFORM_EASING = 'cubic-bezier(0.16, 1, 0.3, 1)';
/** Crisp non-linear tuck back into the trigger button */
const EXIT_TRANSFORM_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export interface UseAnchoredModalOptions {
  /** Ref to the dialog panel element whose resting center is measured at identity transform. */
  dialogRef: RefObject<HTMLElement | null>;
  /**
   * Whether the modal is visually ready to reveal.
   * Pass `glassReady` for WebGL2 GlassCard modals; defaults to `true`.
   */
  ready?: boolean;
  /** Y fallback offset (px) when opened via keyboard without a recent button click. */
  fallbackY?: number;
  /** Disable anchored motion entirely (e.g. mobile bottom sheets). */
  disabled?: boolean;
  /** Fired once after the entrance animation settles at resting (0, 0, 1). */
  onEntered?: () => void;
}

/**
 * Off-main-thread GPU compositor (WAAPI) anchored modal emergence:
 * - Launches off the browser's compositor thread so heavy modal DOM mounts or WebGL2
 *   snapshots never cause frame drops or stutter.
 * - Uses non-linear exponential ease-out (`cubic-bezier(0.16, 1, 0.3, 1)`) so expansion
 *   from the exact clicked/tapped button feels snappy, buoyant, and silky on both desktop & mobile.
 * - Integrates seamlessly with `<AnimatePresence>` via `usePresence()` and supports mid-flight interruption.
 */
export function useAnchoredModal({
  dialogRef,
  ready = true,
  fallbackY = 16,
  disabled = false,
  onEntered,
}: UseAnchoredModalOptions): void {
  const [isPresent, safeToRemove] = usePresence();

  // Capture recent trigger button coordinates synchronously on mount (StrictMode-safe).
  const originRef = useRef<ModalOriginRect | null | undefined>(undefined);
  if (originRef.current === undefined) {
    originRef.current = getRecentModalOrigin();
  }

  const geometryRef = useRef<AnchoredModalGeometry | null>(null);
  const hasEnteredRef = useRef(false);
  const activeAnimsRef = useRef<Animation[]>([]);
  const isPresentRef = useRef(isPresent);
  isPresentRef.current = isPresent;
  const onEnteredRef = useRef(onEntered);
  onEnteredRef.current = onEntered;

  const cancelActive = () => {
    for (const anim of activeAnimsRef.current) {
      try {
        anim.cancel();
      } catch {
        // ignore already finished/cancelled animations
      }
    }
    activeAnimsRef.current = [];
  };

  // Measure untransformed resting box while invisible, then run GPU WAAPI emergence from button.
  useLayoutEffect(() => {
    const el = dialogRef.current;
    if (disabled || !el || !isPresentRef.current) return;

    if (!ready) {
      // Hold invisible at resting (0, 0, scale: 1) before first paint while WebGL2 glass snapshots.
      el.style.opacity = '0';
      el.style.transform = '';
      return;
    }

    if (hasEnteredRef.current) return;

    let cancelled = false;
    const rect = el.getBoundingClientRect();
    const viewport =
      typeof window !== 'undefined'
        ? { width: window.innerWidth, height: window.innerHeight }
        : { width: 1280, height: 800 };

    const geom = computeAnchoredModalGeometry(rect, originRef.current ?? null, viewport, {
      fallbackY,
    });
    geometryRef.current = geom;
    hasEnteredRef.current = true;

    cancelActive();

    if (typeof el.animate !== 'function') {
      el.style.opacity = '';
      el.style.transform = '';
      onEnteredRef.current?.();
      return;
    }

    const reduced = prefersReducedMotion();
    if (reduced) {
      el.style.transform = '';
      el.style.opacity = '';
      const fade = el.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 150,
        easing: 'ease-out',
        fill: 'both',
      });
      activeAnimsRef.current = [fade];
      void fade.finished
        .then(() => {
          if (cancelled || !isPresentRef.current) return;
          el.style.opacity = '';
          fade.cancel();
          onEnteredRef.current?.();
        })
        .catch(() => {});
    } else {
      const fromTransform = `translate3d(${geom.fromX}px, ${geom.fromY}px, 0) scale(${geom.fromScale})`;
      const toTransform = 'translate3d(0px, 0px, 0) scale(1)';

      // Clear any pre-ready inline opacity so WAAPI owns the animation cleanly.
      // Mark the modal as animating so WebGL2 GlassCard/GlassLayer keeps its resting-center
      // backdrop snapshot intact during off-center flight instead of re-snapshotting mid-flight.
      el.style.opacity = '';
      el.style.transform = '';
      el.dataset.modalAnimating = '1';

      const transformAnim = el.animate(
        [{ transform: fromTransform }, { transform: toTransform }],
        {
          duration: geom.anchored ? 390 : 300,
          easing: ENTER_TRANSFORM_EASING,
          fill: 'both',
        }
      );

      // Fast non-linear opacity reveal so the modal is immediately visible right as it leaves the button.
      const opacityAnim = el.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: geom.anchored ? 105 : 130,
        easing: ENTER_TRANSFORM_EASING,
        fill: 'both',
      });

      activeAnimsRef.current = [transformAnim, opacityAnim];

      void Promise.all([transformAnim.finished, opacityAnim.finished])
        .then(() => {
          if (cancelled || !isPresentRef.current) return;
          transformAnim.cancel();
          opacityAnim.cancel();
          activeAnimsRef.current = [];
          el.style.opacity = '';
          el.style.transform = '';
          delete el.dataset.modalAnimating;
          onEnteredRef.current?.();
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      cancelActive();
      hasEnteredRef.current = false;
      delete el.dataset.modalAnimating;
      el.style.opacity = '';
      el.style.transform = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled, ready, fallbackY]);

  // Interruptible GPU WAAPI exit: capture live presentation pose and tuck back into trigger button.
  useEffect(() => {
    if (isPresent) return;

    if (disabled) {
      safeToRemove();
      return;
    }

    const el = dialogRef.current;
    if (!el || typeof el.animate !== 'function') {
      safeToRemove();
      return;
    }

    let removed = false;
    const finish = () => {
      if (removed) return;
      removed = true;
      delete el.dataset.modalAnimating;
      safeToRemove();
    };

    // Snapshot live mid-flight transform & opacity before cancelling enter animations.
    const computed = window.getComputedStyle(el);
    const liveTransform =
      computed.transform && computed.transform !== 'none'
        ? computed.transform
        : 'translate3d(0px, 0px, 0) scale(1)';
    const liveOpacity = Number.isFinite(Number.parseFloat(computed.opacity))
      ? Number.parseFloat(computed.opacity)
      : 1;

    cancelActive();

    const geom = geometryRef.current;
    const reduced = prefersReducedMotion();
    const safetyTimer = window.setTimeout(finish, 320);

    el.dataset.modalAnimating = '1';

    if (reduced || !geom) {
      const fade = el.animate([{ opacity: liveOpacity }, { opacity: 0 }], {
        duration: 140,
        easing: 'ease-out',
        fill: 'forwards',
      });
      activeAnimsRef.current = [fade];
      void fade.finished.then(finish).catch(finish);
    } else {
      const toTransform = `translate3d(${geom.exitX}px, ${geom.exitY}px, 0) scale(${geom.exitScale})`;
      const exitDuration = geom.anchored ? 220 : 165;

      const transformAnim = el.animate(
        [{ transform: liveTransform }, { transform: toTransform }],
        {
          duration: exitDuration,
          easing: EXIT_TRANSFORM_EASING,
          fill: 'forwards',
        }
      );

      const opacityAnim = el.animate([{ opacity: liveOpacity }, { opacity: 0 }], {
        duration: geom.anchored ? 185 : 150,
        easing: EXIT_TRANSFORM_EASING,
        fill: 'forwards',
      });

      activeAnimsRef.current = [transformAnim, opacityAnim];
      void Promise.all([transformAnim.finished, opacityAnim.finished])
        .then(finish)
        .catch(finish);
    }

    return () => {
      window.clearTimeout(safetyTimer);
      delete el.dataset.modalAnimating;
      cancelActive();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPresent, disabled]);
}
