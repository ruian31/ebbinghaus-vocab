import { useEffect, useState, type RefObject } from 'react';
import { getGlassEngine } from '@/components/liquid-glass/engine';
import { isLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';

const GLASS_ELEMENT_SELECTOR = '[data-glass-host]:not([role="radiogroup"]), [data-glass-canvas]';

function inspectVisibleGlassHosts(root: HTMLElement): {
  visibleCount: number;
  allReady: boolean;
} {
  // GlassTabs uses GlassLens (not GlassLayer) and renders via CSS at rest, so it never sets data-glass-ready
  const hosts = root.querySelectorAll(GLASS_ELEMENT_SELECTOR);
  const vw = typeof window !== 'undefined' ? window.innerWidth : 9999;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 9999;
  let visibleCount = 0;

  for (const h of hosts) {
    const rect = h.getBoundingClientRect();
    // Skip display:none responsive elements and off-viewport hosts (which engine.ts skips)
    if (
      rect.width === 0 ||
      rect.height === 0 ||
      rect.bottom <= 0 ||
      rect.top >= vh ||
      rect.right <= 0 ||
      rect.left >= vw
    ) {
      continue;
    }
    visibleCount++;
    if (!h.hasAttribute('data-glass-ready')) {
      return { visibleCount, allReady: false };
    }
  }

  return { visibleCount, allReady: visibleCount > 0 };
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => resolve());
  });
}

/**
 * Waits until a newly committed Liquid Glass (or classic) page inside `root` has
 * finished mounting, rendering every visible WebGL2 glass host and glass control
 * canvas (`data-glass-ready`), and committing pixels to the compositor.
 */
export async function waitForGlassReady(
  root: HTMLElement | null,
  options?: {
    expectedMode?: 'glass-on' | 'glass-off';
    maxWaitMs?: number;
  }
): Promise<void> {
  if (typeof window === 'undefined' || !root) return;

  const expectedMode = options?.expectedMode;
  const maxWaitMs = options?.maxWaitMs ?? 1800;
  const deadline = performance.now() + maxWaitMs;

  // Wait until React commits the expected mode onto the container
  if (expectedMode) {
    while (root.dataset.glassMode !== expectedMode && performance.now() < deadline) {
      await nextAnimationFrame();
    }
  }

  // Let layout + mount useEffects register all GlassLayer / useGlassCanvas instances
  await nextAnimationFrame();

  if (expectedMode === 'glass-off' || !isLiquidGlassEnabled() || !getGlassEngine()) {
    await nextAnimationFrame();
    return;
  }

  const remainingMs = Math.max(80, deadline - performance.now());

  await new Promise<void>((resolve) => {
    let settled = false;
    let raf1 = 0;
    let raf2 = 0;
    let emptyRaf1 = 0;
    let emptyRaf2 = 0;

    const finish = () => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      window.clearTimeout(timer);
      if (emptyRaf1) window.cancelAnimationFrame(emptyRaf1);
      if (emptyRaf2) window.cancelAnimationFrame(emptyRaf2);
      // Wait 2 rAFs so WebGL-to-2D canvas copies are guaranteed composited before reveal
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          resolve();
        });
      });
    };

    const observer = new MutationObserver(() => {
      if (inspectVisibleGlassHosts(root).allReady) {
        finish();
      }
    });

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      if (emptyRaf1) window.cancelAnimationFrame(emptyRaf1);
      if (emptyRaf2) window.cancelAnimationFrame(emptyRaf2);
      resolve();
    }, remainingMs);

    if (inspectVisibleGlassHosts(root).allReady) {
      finish();
    } else {
      observer.observe(root, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['data-glass-ready'],
      });

      emptyRaf1 = window.requestAnimationFrame(() => {
        emptyRaf2 = window.requestAnimationFrame(() => {
          if (settled) return;
          const { visibleCount, allReady } = inspectVisibleGlassHosts(root);
          if (allReady || visibleCount === 0) {
            finish();
          }
        });
      });
    }
  });
}

/**
 * Waits until visible WebGL2 Liquid Glass hosts inside `containerRef` finish their
 * first frame (`data-glass-ready`) before revealing a newly mounted view/modal,
 * preventing any flash of plain CSS fallback styling or blank LiquidSwitch canvases.
 * Immediately returns `true` when Liquid Glass is disabled, and falls back
 * automatically after `maxWaitMs` when WebGL2 is unavailable.
 */
export function useGlassReady(
  containerRef: RefObject<HTMLElement | null>,
  maxWaitMs = 180,
  resetKey?: string | number,
  enabled = true
): boolean {
  const active = enabled && isLiquidGlassEnabled();
  const [ready, setReady] = useState(() => !active);
  const [trackedKey, setTrackedKey] = useState(resetKey);

  // Synchronously hide on key change (e.g. tab switch or turning Liquid Glass ON)
  // before the browser paints the new un-upgraded CSS fallback frame.
  if (trackedKey !== resetKey) {
    setTrackedKey(resetKey);
    if (active && ready) {
      setReady(false);
    }
  }

  useEffect(() => {
    if (!active) {
      setReady(true);
      return;
    }
    const root = containerRef.current;
    if (!root) {
      setReady(true);
      return;
    }

    let settled = false;
    let rafId = 0;
    let emptyCheckRaf1 = 0;
    let emptyCheckRaf2 = 0;

    const finish = () => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      window.clearTimeout(timer);
      // Wait 1 rAF so WebGL/2D glass canvases (including LiquidSwitch) commit pixels before reveal
      rafId = window.requestAnimationFrame(() => {
        setReady(true);
      });
    };

    const observer = new MutationObserver(() => {
      if (inspectVisibleGlassHosts(root).allReady) {
        finish();
      }
    });

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      setReady(true);
    }, maxWaitMs);

    if (inspectVisibleGlassHosts(root).allReady) {
      finish();
    } else {
      observer.observe(root, {
        subtree: true,
        attributes: true,
        attributeFilter: ['data-glass-ready'],
      });

      // If this subtree genuinely has zero visible glass hosts after layout settles, reveal promptly
      emptyCheckRaf1 = window.requestAnimationFrame(() => {
        emptyCheckRaf2 = window.requestAnimationFrame(() => {
          if (settled) return;
          const { visibleCount, allReady } = inspectVisibleGlassHosts(root);
          if (allReady || visibleCount === 0) {
            finish();
          }
        });
      });
    }

    return () => {
      settled = true;
      observer.disconnect();
      window.clearTimeout(timer);
      if (rafId) window.cancelAnimationFrame(rafId);
      if (emptyCheckRaf1) window.cancelAnimationFrame(emptyCheckRaf1);
      if (emptyCheckRaf2) window.cancelAnimationFrame(emptyCheckRaf2);
    };
  }, [containerRef, maxWaitMs, resetKey, active]);

  return !active || (trackedKey === resetKey && ready);
}
