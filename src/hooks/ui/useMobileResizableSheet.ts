import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { animate, useMotionValue, useTransform } from 'motion/react';
import { SHEET_BACKDROP_ENTER_TRANSITION, SHEET_ENTER_TRANSITION } from '../../lib/ui/motion';

/** 底部隐藏延展裙边，保证向上橡皮筋回弹拖拽时底部绝不露缝 */
export const SHEET_BOTTOM_SKIRT = 48;

export interface MobileSheetMetrics {
  safeVh: number;
  maxHeight: number;
  minHeight: number;
  targetHeight: number;
  targetOffsetY: number;
  maxRestOffsetY: number;
  dismissOffsetY: number;
}

export interface UseMobileResizableSheetOptions {
  /** Whether mobile resizable sheet behavior is active */
  enabled: boolean;
  /** localStorage key for persisting user's preferred sheet height ratio */
  storageKey: string;
  /** Minimum height ratio of viewport (default 0.45) */
  minRatio?: number;
  /** Default height ratio of viewport (default 0.68) */
  defaultRatio?: number;
  /** Maximum height ratio of viewport (default 0.9) */
  maxRatio?: number;
  /** Height ratio below which releasing dismisses the sheet (default 0.32) */
  dismissRatio?: number;
  onClose: () => void;
}

function clampRatio(ratio: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(ratio)) return fallback;
  return Math.min(max, Math.max(min, ratio));
}

function loadRatio(key: string, min: number, max: number, fallback: number): number {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return clampRatio(Number(raw), min, max, fallback);
  } catch {
    return fallback;
  }
}

function saveRatio(key: string, ratio: number, min: number, max: number, fallback: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, clampRatio(ratio, min, max, fallback).toFixed(4));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

function computeMetrics(
  viewportHeight: number,
  heightRatio: number,
  minRatio: number,
  maxRatio: number,
  defaultRatio: number,
  dismissRatio: number
): MobileSheetMetrics {
  const safeVh = Math.max(480, viewportHeight);
  const maxHeight = Math.max(360, Math.round(safeVh * maxRatio));
  const minHeight = Math.min(maxHeight, Math.max(260, Math.round(safeVh * minRatio)));
  const clamped = clampRatio(heightRatio, minRatio, maxRatio, defaultRatio);
  const targetHeight = Math.min(
    maxHeight,
    Math.max(minHeight, Math.round(safeVh * clamped))
  );
  const targetOffsetY = Math.max(0, maxHeight - targetHeight);
  const maxRestOffsetY = Math.max(0, maxHeight - minHeight);
  const dismissOffsetY = Math.max(
    maxRestOffsetY + 32,
    maxHeight - Math.round(safeVh * dismissRatio)
  );
  return {
    safeVh,
    maxHeight,
    minHeight,
    targetHeight,
    targetOffsetY,
    maxRestOffsetY,
    dismissOffsetY,
  };
}

/**
 * Shared 120fps pure-GPU resizable mobile bottom sheet engine:
 * - Non-linear exponential slide-up entrance to the user's saved height
 * - Drag grab handle / header to freely resize between [minRatio, maxRatio] and persist in localStorage
 * - Tap grab handle (`[data-sheet-handle="true"]`) to toggle between default and max height
 * - Flick up to expand, flick down to return/dismiss, interactive backdrop fade in dismiss zone
 */
export function useMobileResizableSheet({
  enabled,
  storageKey,
  minRatio = 0.45,
  defaultRatio = 0.68,
  maxRatio = 0.9,
  dismissRatio = 0.32,
  onClose,
}: UseMobileResizableSheetOptions) {
  const [viewportHeight, setViewportHeight] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight : 800
  );
  const [sheetRatio, setSheetRatio] = useState<number>(() =>
    loadRatio(storageKey, minRatio, maxRatio, defaultRatio)
  );
  const [hasEntered, setHasEntered] = useState<boolean>(() => !enabled);

  const metrics = useMemo(
    () =>
      computeMetrics(
        viewportHeight,
        sheetRatio,
        minRatio,
        maxRatio,
        defaultRatio,
        dismissRatio
      ),
    [viewportHeight, sheetRatio, minRatio, maxRatio, defaultRatio, dismissRatio]
  );

  const sheetY = useMotionValue(metrics.maxHeight);
  const dragBackdropOpacity = useMotionValue(enabled ? 0 : 1);
  const maxRestOffsetYRef = useRef(metrics.maxRestOffsetY);
  maxRestOffsetYRef.current = metrics.maxRestOffsetY;
  // 底部悬浮操作栏（如多选确认栏 / 输入栏）的纯 GPU 同步位移：
  // 抽屉在有效调高区间 [minRatio, maxRatio] 内时始终紧贴屏幕底边 (y = 0)，零空隙；
  // 仅在入场、拖入底部关闭区或退场时随抽屉同步滑出屏幕。
  const footerY = useTransform(sheetY, (latestY) => {
    const threshold = maxRestOffsetYRef.current;
    return latestY <= threshold ? 0 : latestY - threshold;
  });
  const activeAnimRef = useRef<ReturnType<typeof animate> | null>(null);
  const backdropAnimRef = useRef<ReturnType<typeof animate> | null>(null);
  const sheetRatioRef = useRef(sheetRatio);
  sheetRatioRef.current = sheetRatio;
  const prevViewportHeightRef = useRef(viewportHeight);

  const dragRef = useRef<{
    pointerId: number;
    startClientY: number;
    startSheetY: number;
    lastClientY: number;
    lastTime: number;
    velocityY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const handleResize = () => setViewportHeight(window.innerHeight);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [enabled]);

  const animateSheetTo = useCallback(
    (targetY: number, velocityPxPerSec?: number) => {
      activeAnimRef.current?.stop();
      activeAnimRef.current = animate(sheetY, targetY, {
        type: 'spring',
        bounce: 0,
        duration: 0.32,
        ...(typeof velocityPxPerSec === 'number' ? { velocity: velocityPxPerSec } : {}),
      });
    },
    [sheetY]
  );

  useLayoutEffect(() => {
    if (!enabled) {
      setHasEntered(true);
      return;
    }
    let settled = false;
    const markEntered = () => {
      if (settled) return;
      settled = true;
      setHasEntered(true);
    };

    setHasEntered(false);
    prevViewportHeightRef.current = viewportHeight;
    dragBackdropOpacity.set(0);
    backdropAnimRef.current?.stop();
    backdropAnimRef.current = animate(dragBackdropOpacity, 1, SHEET_BACKDROP_ENTER_TRANSITION);
    sheetY.set(metrics.maxHeight);
    activeAnimRef.current?.stop();
    activeAnimRef.current = animate(sheetY, metrics.targetOffsetY, {
      ...SHEET_ENTER_TRANSITION,
      onComplete: markEntered,
    });
    const fallbackTimer = window.setTimeout(markEntered, 430);
    return () => {
      settled = true;
      window.clearTimeout(fallbackTimer);
      activeAnimRef.current?.stop();
      backdropAnimRef.current?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  useEffect(() => {
    if (!enabled || dragRef.current) return;
    if (prevViewportHeightRef.current === viewportHeight) return;
    prevViewportHeightRef.current = viewportHeight;
    const nextMetrics = computeMetrics(
      viewportHeight,
      sheetRatioRef.current,
      minRatio,
      maxRatio,
      defaultRatio,
      dismissRatio
    );
    sheetY.set(nextMetrics.targetOffsetY);
  }, [enabled, viewportHeight, minRatio, maxRatio, defaultRatio, dismissRatio, sheetY]);

  const commitRatio = useCallback(
    (nextRatio: number, velocityPxPerSec?: number) => {
      const clamped = clampRatio(nextRatio, minRatio, maxRatio, defaultRatio);
      setSheetRatio(clamped);
      saveRatio(storageKey, clamped, minRatio, maxRatio, defaultRatio);
      const nextMetrics = computeMetrics(
        viewportHeight,
        clamped,
        minRatio,
        maxRatio,
        defaultRatio,
        dismissRatio
      );
      animateSheetTo(nextMetrics.targetOffsetY, velocityPxPerSec);
    },
    [storageKey, minRatio, maxRatio, defaultRatio, dismissRatio, viewportHeight, animateSheetTo]
  );

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!enabled) return;
      if ((e.target as HTMLElement).closest('button, input, a')) return;
      setHasEntered(true);
      activeAnimRef.current?.stop();
      e.currentTarget.setPointerCapture(e.pointerId);
      const now = performance.now();
      dragRef.current = {
        pointerId: e.pointerId,
        startClientY: e.clientY,
        startSheetY: sheetY.get(),
        lastClientY: e.clientY,
        lastTime: now,
        velocityY: 0,
        moved: false,
      };
    },
    [enabled, sheetY]
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const state = dragRef.current;
      if (!state || state.pointerId !== e.pointerId) return;
      const dy = e.clientY - state.startClientY;
      if (!state.moved && Math.abs(dy) > 4) {
        state.moved = true;
      }
      const now = performance.now();
      const dt = Math.max(1, now - state.lastTime);
      const instVel = (e.clientY - state.lastClientY) / dt;
      state.velocityY = state.velocityY * 0.5 + instVel * 0.5;
      state.lastClientY = e.clientY;
      state.lastTime = now;

      const rawY = state.startSheetY + dy;
      const clampedY =
        rawY < 0
          ? Math.max(-28, rawY * 0.2)
          : Math.min(metrics.maxHeight, rawY);
      sheetY.set(clampedY);

      if (clampedY > metrics.maxRestOffsetY) {
        backdropAnimRef.current?.stop();
        const span = Math.max(1, metrics.maxHeight - metrics.maxRestOffsetY);
        dragBackdropOpacity.set(Math.max(0, 1 - (clampedY - metrics.maxRestOffsetY) / span));
      } else {
        backdropAnimRef.current?.stop();
        dragBackdropOpacity.set(1);
      }
    },
    [sheetY, dragBackdropOpacity, metrics.maxHeight, metrics.maxRestOffsetY]
  );

  const onPointerEnd = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const state = dragRef.current;
      if (!state || state.pointerId !== e.pointerId) return;
      dragRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      if (!state.moved) {
        if ((e.target as HTMLElement).closest('[data-sheet-handle="true"]')) {
          const nextRatio =
            sheetRatioRef.current >= maxRatio - 0.06 ? defaultRatio : maxRatio;
          commitRatio(nextRatio);
        }
        return;
      }

      const currentY = sheetY.get();
      const vy = state.velocityY;
      const velocityPxPerSec = vy * 1000;

      if (
        currentY >= metrics.dismissOffsetY ||
        vy > 0.85 ||
        (vy > 0.5 && currentY > metrics.maxRestOffsetY * 0.65)
      ) {
        onClose();
        return;
      }

      backdropAnimRef.current?.stop();
      backdropAnimRef.current = animate(dragBackdropOpacity, 1, { duration: 0.16, ease: 'easeOut' });

      if (vy < -0.45) {
        commitRatio(maxRatio, velocityPxPerSec);
        return;
      }

      if (vy > 0.5) {
        commitRatio(defaultRatio, velocityPxPerSec);
        return;
      }

      const visibleHeight = metrics.maxHeight - currentY;
      commitRatio(visibleHeight / metrics.safeVh, velocityPxPerSec);
    },
    [
      sheetY,
      dragBackdropOpacity,
      metrics.dismissOffsetY,
      metrics.maxRestOffsetY,
      metrics.maxHeight,
      metrics.safeVh,
      maxRatio,
      defaultRatio,
      onClose,
      commitRatio,
    ]
  );

  return {
    sheetY,
    footerY,
    dragBackdropOpacity,
    metrics,
    hasEntered,
    isNearExpanded: sheetRatio >= maxRatio - 0.06,
    bottomScrollPad: metrics.targetOffsetY + SHEET_BOTTOM_SKIRT,
    sheetBottomSkirt: SHEET_BOTTOM_SKIRT,
    dragHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
    },
  };
}
