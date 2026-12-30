import type { CSSProperties } from 'react';

export interface ModalOriginRect {
  /** Trigger element center X in viewport coordinates (px) */
  x: number;
  /** Trigger element center Y in viewport coordinates (px) */
  y: number;
  width: number;
  height: number;
  timestamp: number;
}

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface AnchoredModalGeometry {
  /** Initial X offset from resting modal center toward trigger button (px) */
  fromX: number;
  /** Initial Y offset from resting modal center toward trigger button (px) */
  fromY: number;
  /** Initial uniform scale (0.36–0.62 when anchored, 0.92 when fallback centered) */
  fromScale: number;
  /** Exit X offset gliding back toward the trigger button (px) */
  exitX: number;
  /** Exit Y offset gliding back toward the trigger button (px) */
  exitY: number;
  /** Exit uniform scale */
  exitScale: number;
  /** True when computed from a real recent trigger origin */
  anchored: boolean;
}

const TRIGGER_SELECTOR = 'button, [role="button"], a, [data-modal-trigger]';
const DEFAULT_MAX_AGE_MS = 650;

let lastOrigin: ModalOriginRect | null = null;
let installed = false;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function recordFromEvent(e: Event, allowPointerFallback: boolean): void {
  const target = e.target;
  if (!(target instanceof Element)) return;

  const trigger = target.closest(TRIGGER_SELECTOR);
  if (trigger) {
    const rect = trigger.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      lastOrigin = {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
        width: rect.width,
        height: rect.height,
        timestamp: performance.now(),
      };
      return;
    }
  }

  if (
    allowPointerFallback &&
    'clientX' in e &&
    'clientY' in e &&
    typeof e.clientX === 'number' &&
    typeof e.clientY === 'number' &&
    (e.clientX !== 0 || e.clientY !== 0) &&
    target !== document.documentElement &&
    target !== document.body
  ) {
    const rect = target.getBoundingClientRect();
    const useElementCenter =
      rect.width > 0 && rect.height > 0 && rect.width <= 360 && rect.height <= 180;
    lastOrigin = {
      x: useElementCenter ? rect.left + rect.width / 2 : e.clientX,
      y: useElementCenter ? rect.top + rect.height / 2 : e.clientY,
      width: useElementCenter ? rect.width : 36,
      height: useElementCenter ? rect.height : 36,
      timestamp: performance.now(),
    };
  }
}

/**
 * Installs passive capture-phase listeners once so every button click/tap
 * (including keyboard Enter/Space button activation) automatically records
 * its screen coordinates for modal emergence animations.
 */
export function installModalOriginTracker(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;

  const onPointerDown = (e: PointerEvent) => recordFromEvent(e, true);
  const onClick = (e: MouseEvent) => recordFromEvent(e, true);

  document.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
  document.addEventListener('click', onClick, { capture: true, passive: true });
}

/** Explicitly record a trigger element or custom origin (optional manual override). */
export function setModalOriginFromElement(el: Element | null): void {
  if (!el) return;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  lastOrigin = {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
    width: rect.width,
    height: rect.height,
    timestamp: performance.now(),
  };
}

/**
 * Non-destructive read of the latest trigger origin within `maxAgeMs`.
 * Non-destructive so React StrictMode double-mounts still read the exact same origin.
 */
export function getRecentModalOrigin(maxAgeMs = DEFAULT_MAX_AGE_MS): ModalOriginRect | null {
  installModalOriginTracker();
  if (!lastOrigin) return null;
  if (performance.now() - lastOrigin.timestamp > maxAgeMs) {
    return null;
  }
  return lastOrigin;
}

/** Pure helper for tests to reset module state */
export function __resetModalOriginForTest(): void {
  lastOrigin = null;
}

/**
 * Computes direction-preserving spring start & exit transforms so a modal
 * appears to bloom smoothly out of its trigger button and fold back into it.
 *
 * Uses a hyperbolic tangent radial soft-cap (`tanh`) so:
 * - Direction angle from modal center to trigger button is 100% preserved.
 * - Nearby/mid-distance buttons launch from ~80–90% of exact button position.
 * - Extreme corners on large desktop monitors glide gracefully without harsh whip.
 */
export function computeAnchoredModalGeometry(
  modalRect: RectLike | null,
  origin: Pick<ModalOriginRect, 'x' | 'y' | 'width' | 'height'> | null,
  viewport: ViewportSize,
  options?: { fallbackY?: number }
): AnchoredModalGeometry {
  const fallbackY = options?.fallbackY ?? 16;

  if (!origin || !modalRect || modalRect.width <= 0 || modalRect.height <= 0) {
    return {
      fromX: 0,
      fromY: fallbackY,
      fromScale: 0.92,
      exitX: 0,
      exitY: Math.round(fallbackY * 0.6),
      exitScale: 0.96,
      anchored: false,
    };
  }

  const mx = modalRect.left + modalRect.width / 2;
  const my = modalRect.top + modalRect.height / 2;
  const rawDx = origin.x - mx;
  const rawDy = origin.y - my;
  const dist = Math.hypot(rawDx, rawDy);

  let fromX = 0;
  let fromY = 0;
  if (dist >= 1) {
    // Preserve exact button direction; mobile/normal distances launch straight from the button (~94%),
    // only softly compressing extreme corners on very wide desktop screens.
    const maxDist = Math.min(Math.max(viewport.width, viewport.height) * 0.56, 560);
    const effectiveDist = maxDist * Math.tanh((dist * 0.96) / maxDist);
    const ratio = effectiveDist / dist;
    fromX = Math.round(rawDx * ratio);
    fromY = Math.round(rawDy * ratio);
  }

  const triggerArea = Math.max(20, origin.width) * Math.max(20, origin.height);
  const modalArea = Math.max(1, modalRect.width * modalRect.height);
  const sizeRatio = Math.sqrt(triggerArea / modalArea);
  const fromScale = Number(clamp(sizeRatio, 0.24, 0.56).toFixed(3));

  const exitX = Math.round(fromX * 0.92);
  const exitY = Math.round(fromY * 0.92);
  const exitScale = Number(clamp(fromScale * 1.15, 0.3, 0.64).toFixed(3));

  return {
    fromX,
    fromY,
    fromScale,
    exitX,
    exitY,
    exitScale,
    anchored: true,
  };
}

/**
 * Computes CSS custom properties for centered `GlassDialog` instances
 * (which center via `fixed inset-0 m-auto` so their resting box is known pre-mount).
 */
export function computeCenteredGlassDialogStyle(
  estimatedSize: { width: number; height: number },
  origin: Pick<ModalOriginRect, 'x' | 'y' | 'width' | 'height'> | null
): CSSProperties {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const rect: RectLike = {
    left: (vw - estimatedSize.width) / 2,
    top: (vh - estimatedSize.height) / 2,
    width: estimatedSize.width,
    height: estimatedSize.height,
  };
  const geom = computeAnchoredModalGeometry(rect, origin, { width: vw, height: vh }, { fallbackY: 0 });
  return {
    '--modal-from-x': `${geom.fromX}px`,
    '--modal-from-y': `${geom.fromY}px`,
    '--modal-from-scale': String(geom.fromScale),
    '--modal-exit-x': `${geom.exitX}px`,
    '--modal-exit-y': `${geom.exitY}px`,
    '--modal-exit-scale': String(geom.exitScale),
  } as CSSProperties;
}

/**
 * Parses a computed CSS `translate` value (e.g. `"none"`, `"140px"`, `"140px -60px"`,
 * `"140px -60px 0px"`, `"-50% 25%"`) into `[tx, ty]` pixel offsets.
 */
export function parseCssTranslatePx(
  raw: string | null | undefined,
  width = 0,
  height = 0
): [number, number] {
  if (!raw || raw === 'none') return [0, 0];
  const parts = raw.trim().split(/\s+/);
  const parseAxis = (token: string | undefined, size: number): number => {
    if (!token) return 0;
    const value = Number.parseFloat(token);
    if (!Number.isFinite(value)) return 0;
    return token.endsWith('%') ? (value / 100) * size : value;
  };
  return [parseAxis(parts[0], width), parseAxis(parts[1], height)];
}
