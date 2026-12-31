import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetThemeTransitionForTest,
  clearThemeTransitionOrigin,
  computeRevealDuration,
  computeRevealRadius,
  consumeThemeTransitionOrigin,
  isThemeTransitionActive,
  recordThemeTransitionOrigin,
  recordThemeTransitionOriginFromEvent,
  registerThemeSyncFlusher,
  waitForThemeTransitionIdle,
} from '../ui/themeTransition';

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
    const { runThemeTransition } = await import('../ui/themeTransition');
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
      expect(dataset.themeTransition).toBe('radial');
      await Promise.resolve();
      await Promise.resolve();
      expect(mockRoot.animate).toHaveBeenCalledWith(
        expect.objectContaining({ clipPath: expect.any(Array) }),
        expect.objectContaining({ pseudoElement: '::view-transition-new(root)' })
      );
    } finally {
      Object.defineProperty(globalThis, 'document', { configurable: true, value: prevDoc });
      Object.defineProperty(globalThis, 'window', { configurable: true, value: prevWin });
    }
  });

  it('uses radial reveal with origin and old-root opacity fade when system theme changes without origin', async () => {
    const { runThemeTransition } = await import('../ui/themeTransition');
    const dataset: Record<string, string> = {};
    const applyDom = vi.fn();
    const onFinished = vi.fn();

    const startViewTransition = vi.fn((cb: () => unknown) => {
      cb();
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
        innerWidth: 390,
        innerHeight: 844,
        matchMedia: () => ({ matches: false }),
      },
    });

    try {
      // 移动端点击触发仍保留圆形扩散动画
      recordThemeTransitionOrigin({ x: 320, y: 40 });
      runThemeTransition(applyDom, onFinished);
      expect(dataset.themeTransition).toBe('radial');
      await Promise.resolve();
      await Promise.resolve();
      expect(mockRoot.animate).toHaveBeenLastCalledWith(
        expect.objectContaining({ clipPath: expect.any(Array) }),
        expect.objectContaining({ pseudoElement: '::view-transition-new(root)' })
      );

      // 无点击坐标（如跟随系统自动切换）使用静态旧层淡出
      runThemeTransition(applyDom, onFinished);
      expect(dataset.themeTransition).toBe('fade');
      await Promise.resolve();
      await Promise.resolve();
      expect(mockRoot.animate).toHaveBeenLastCalledWith(
        { opacity: [1, 0] },
        expect.objectContaining({ pseudoElement: '::view-transition-old(root)' })
      );
      expect(onFinished).toHaveBeenCalledTimes(2);
    } finally {
      Object.defineProperty(globalThis, 'document', { configurable: true, value: prevDoc });
      Object.defineProperty(globalThis, 'window', { configurable: true, value: prevWin });
    }
  });

  it('sets data-theme-transition inside callback and resolves waitForThemeTransitionIdle on finish', async () => {
    const { runThemeTransition } = await import('../ui/themeTransition');
    const dataset: Record<string, string> = {};
    let resolveFinished!: () => void;
    let capturedCallback: (() => void) | null = null;
    const applyDom = vi.fn();

    const startViewTransition = vi.fn((cb: () => void) => {
      capturedCallback = cb;
      return {
        ready: Promise.resolve(),
        finished: new Promise<void>((resolve) => {
          resolveFinished = resolve;
        }),
        skipTransition: vi.fn(),
      };
    });

    const mockRoot = {
      dataset,
      classList: { contains: () => true, add: vi.fn(), remove: vi.fn() },
      animate: vi.fn(),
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
        innerWidth: 390,
        innerHeight: 844,
        matchMedia: () => ({ matches: false }),
      },
    });

    try {
      recordThemeTransitionOrigin({ x: 350, y: 24 });
      runThemeTransition(applyDom);

      // 快照捕获前不写入 dataset，避免捕获前多余样式重算，同时内存态已标记过渡进行中
      expect(isThemeTransitionActive()).toBe(true);
      expect(dataset.themeTransition).toBeUndefined();

      let idleResolved = false;
      const idlePromise = waitForThemeTransitionIdle().then(() => {
        idleResolved = true;
      });
      await Promise.resolve();
      expect(idleResolved).toBe(false);

      // 回调内同步写入 dataset 并执行 applyDom
      expect(capturedCallback).not.toBeNull();
      capturedCallback!();
      expect(dataset.themeTransition).toBe('radial');
      expect(applyDom).toHaveBeenCalledTimes(1);

      resolveFinished();
      await idlePromise;
      expect(idleResolved).toBe(true);
      expect(isThemeTransitionActive()).toBe(false);
      expect(dataset.themeTransition).toBeUndefined();
    } finally {
      Object.defineProperty(globalThis, 'document', { configurable: true, value: prevDoc });
      Object.defineProperty(globalThis, 'window', { configurable: true, value: prevWin });
    }
  });

  it('invokes registered theme sync flushers right after applyDom inside startViewTransition callback', async () => {
    const { runThemeTransition } = await import('../ui/themeTransition');
    const order: string[] = [];
    const dataset: Record<string, string> = {};
    const unregister = registerThemeSyncFlusher(() => {
      order.push(`flush:${dataset.themeTransition}`);
    });

    const startViewTransition = vi.fn((cb: () => void) => {
      cb();
      return {
        ready: Promise.resolve(),
        finished: Promise.resolve(),
        skipTransition: vi.fn(),
      };
    });

    const mockRoot = {
      dataset,
      classList: { contains: () => false, add: vi.fn(), remove: vi.fn() },
      animate: vi.fn(),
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
        innerWidth: 1440,
        innerHeight: 900,
        matchMedia: () => ({ matches: false }),
      },
    });

    try {
      recordThemeTransitionOrigin({ x: 200, y: 860 });
      runThemeTransition(() => {
        order.push(`applyDom:${dataset.themeTransition}`);
      });
      expect(order).toEqual(['applyDom:radial', 'flush:radial']);
    } finally {
      unregister();
      Object.defineProperty(globalThis, 'document', { configurable: true, value: prevDoc });
      Object.defineProperty(globalThis, 'window', { configurable: true, value: prevWin });
    }
  });

  it('prefers cached Android native system dark mode over polluted WebView matchMedia in resolveIsDark', async () => {
    const { resolveIsDark } = await import('../../hooks/platform/useTheme');
    const { __setNativeSystemDarkModeForTest } = await import('../platform/native');

    const prevWin = globalThis.window;
    let mediaMatches = true;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        matchMedia: () => ({ matches: mediaMatches }),
      },
    });

    try {
      // 未注入原生缓存时回退到 WebView matchMedia
      __setNativeSystemDarkModeForTest(null, false);
      expect(resolveIsDark('system')).toBe(true);

      // 模拟深色模式下 Android WebView matchMedia 被应用级 MODE_NIGHT_YES 污染为 true，但真实系统为浅色
      mediaMatches = true;
      __setNativeSystemDarkModeForTest(false, true);
      expect(resolveIsDark('system')).toBe(false);
      expect(resolveIsDark('dark')).toBe(true);
      expect(resolveIsDark('light')).toBe(false);

      // 相反：浅色模式下 matchMedia 被污染为 false，但真实系统为深色
      mediaMatches = false;
      __setNativeSystemDarkModeForTest(true, true);
      expect(resolveIsDark('system')).toBe(true);
    } finally {
      __setNativeSystemDarkModeForTest(null, false);
      Object.defineProperty(globalThis, 'window', { configurable: true, value: prevWin });
    }
  });
});
