import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetThemeTransitionForTest,
  clearThemeTransitionOrigin,
  computeRevealDuration,
  computeRevealRadius,
  consumeThemeTransitionOrigin,
  recordThemeTransitionOrigin,
  recordThemeTransitionOriginFromEvent,
} from '../themeTransition';

describe('themeTransition', () => {
  beforeEach(() => {
    __resetThemeTransitionForTest();
  });

  it('computes corner-covering reveal radius from click origin', () => {
    // From top-left corner (0, 0) on 300x400 viewport -> hypot(300, 400) = 500 + 2px margin
    expect(computeRevealRadius({ x: 0, y: 0 }, { width: 300, height: 400 })).toBe(502);
    // From exact center (150, 200) -> hypot(150, 200) = 250 + 2px margin
    expect(computeRevealRadius({ x: 150, y: 200 }, { width: 300, height: 400 })).toBe(252);
    // From bottom-right corner -> same as top-left
    expect(computeRevealRadius({ x: 300, y: 400 }, { width: 300, height: 400 })).toBe(502);
  });

  it('clamps adaptive reveal duration within comfortable range', () => {
    expect(computeRevealDuration(200)).toBeGreaterThanOrEqual(340);
    expect(computeRevealDuration(200)).toBeLessThanOrEqual(460);
    expect(computeRevealDuration(3000)).toBe(460);
    expect(computeRevealDuration(900)).toBeGreaterThan(computeRevealDuration(300));
  });

  it('records and consumes transition origin once, and expires stale origins', () => {
    const nowSpy = vi.spyOn(performance, 'now');
    nowSpy.mockReturnValue(1000);

    recordThemeTransitionOrigin({ x: 120, y: 80 });
    expect(consumeThemeTransitionOrigin(600)).toEqual({ x: 120, y: 80 });
    // Second read should be null (single-use)
    expect(consumeThemeTransitionOrigin(600)).toBeNull();

    recordThemeTransitionOrigin({ x: 50, y: 60 });
    nowSpy.mockReturnValue(1800);
    expect(consumeThemeTransitionOrigin(600)).toBeNull();

    nowSpy.mockRestore();
  });

  it('clears pending origin explicitly', () => {
    recordThemeTransitionOrigin({ x: 10, y: 20 });
    clearThemeTransitionOrigin();
    expect(consumeThemeTransitionOrigin()).toBeNull();
  });

  it('captures pointer coordinates from mouse/pointer event', () => {
    recordThemeTransitionOriginFromEvent({ clientX: 245, clientY: 64 });
    expect(consumeThemeTransitionOrigin()).toEqual({ x: 245, y: 64 });
  });

  it('commits DOM update synchronously inside startViewTransition callback without awaiting rAF', async () => {
    const { runThemeTransition } = await import('../themeTransition');
    const dataset: Record<string, string> = {};
    const applyDom = vi.fn();
    let callbackReturn: unknown = 'unset';

    const startViewTransition = vi.fn((cb: () => unknown) => {
      callbackReturn = cb();
      return {
        ready: Promise.resolve(),
        finished: Promise.resolve(),
        skipTransition: vi.fn(),
      };
    });

    const mockRoot = {
      dataset,
      classList: { contains: () => true, add: vi.fn(), remove: vi.fn() },
      animate: vi.fn(),
      matches: () => false,
      querySelectorAll: () => [],
    };

    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        documentElement: mockRoot,
        startViewTransition,
      },
    });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        innerWidth: 1280,
        innerHeight: 800,
        matchMedia: () => ({ matches: false }),
      },
    });

    try {
      recordThemeTransitionOrigin({ x: 100, y: 100 });
      runThemeTransition(applyDom);

      expect(startViewTransition).toHaveBeenCalledTimes(1);
      expect(applyDom).toHaveBeenCalledTimes(1);
      expect(callbackReturn).toBeUndefined();
      await Promise.resolve();
      await Promise.resolve();
      expect(mockRoot.animate).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, 'document', { configurable: true, value: prevDoc });
      Object.defineProperty(globalThis, 'window', { configurable: true, value: prevWin });
    }
  });
});
