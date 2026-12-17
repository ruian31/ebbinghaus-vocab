import { useEffect, useState, type RefObject } from 'react';
import { isLiquidGlassEnabled } from '../lib/liquidGlassMode';

/**
 * Waits until WebGL2 Liquid Glass hosts inside `containerRef` finish their first
 * frame (`data-glass-ready`) before revealing a newly mounted modal/panel,
 * preventing any 1-frame flash of the plain CSS fallback styling.
 * Immediately returns `true` when Liquid Glass is disabled, and falls back
 * automatically after `maxWaitMs` when WebGL2 is unavailable.
 */
export function useGlassReady(
  containerRef: RefObject<HTMLElement | null>,
  maxWaitMs = 140
): boolean {
  const [ready, setReady] = useState(() => !isLiquidGlassEnabled());

  useEffect(() => {
    if (!isLiquidGlassEnabled()) {
      setReady(true);
      return;
    }
    const root = containerRef.current;
    if (!root) {
      setReady(true);
      return;
    }

    const check = () => {
      const hosts = root.querySelectorAll('[data-glass-host]');
      if (hosts.length === 0) return false;
      for (const h of hosts) {
        if (!h.hasAttribute('data-glass-ready')) return false;
      }
      return true;
    };

    if (check()) {
      setReady(true);
      return;
    }

    const observer = new MutationObserver(() => {
      if (check()) {
        observer.disconnect();
        setReady(true);
      }
    });

    observer.observe(root, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-glass-ready'],
    });

    const timer = window.setTimeout(() => {
      observer.disconnect();
      setReady(true);
    }, maxWaitMs);

    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [containerRef, maxWaitMs]);

  return ready;
}
