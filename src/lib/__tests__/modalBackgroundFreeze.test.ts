import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acquireModalBackgroundFreeze,
  getModalFrozenHeight,
  isModalOverlayActive,
  resetModalBackgroundFreezeForTest,
  subscribeModalBackgroundFreeze,
} from '../ui/modalBackgroundFreeze';

function createMockWindow(width: number, height: number) {
  const winListeners = new Map<string, Set<() => void>>();
  const vvListeners = new Map<string, Set<() => void>>();

  const mockWindow = {
    innerWidth: width,
    innerHeight: height,
    visualViewport: {
      height,
      addEventListener(type: string, fn: () => void) {
        if (!vvListeners.has(type)) vvListeners.set(type, new Set());
        vvListeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: () => void) {
        vvListeners.get(type)?.delete(fn);
      },
    },
    addEventListener(type: string, fn: () => void) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: () => void) {
      winListeners.get(type)?.delete(fn);
    },
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    emitResize(nextWidth: number, nextHeight: number) {
      mockWindow.innerWidth = nextWidth;
      mockWindow.innerHeight = nextHeight;
      mockWindow.visualViewport.height = nextHeight;
      winListeners.get('resize')?.forEach((fn) => fn());
      vvListeners.get('resize')?.forEach((fn) => fn());
    },
  };

  return mockWindow;
}

describe('modalBackgroundFreeze', () => {
  let mockWin: ReturnType<typeof createMockWindow>;

  beforeEach(() => {
    vi.useFakeTimers();
    mockWin = createMockWindow(390, 844);
    vi.stubGlobal('window', mockWin);
    resetModalBackgroundFreezeForTest();
  });

  afterEach(() => {
    resetModalBackgroundFreezeForTest();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('locks mobile viewport height on acquire and holds it steady while keyboard shrinks viewport', () => {
    const changes: Array<number | null> = [];
    subscribeModalBackgroundFreeze(() => changes.push(getModalFrozenHeight()));

    const release = acquireModalBackgroundFreeze();
    expect(getModalFrozenHeight()).toBe(844);
    expect(isModalOverlayActive()).toBe(true);

    // 软键盘弹起，视口压缩到 520px：底层锁定高度仍保持 844px
    mockWin.emitResize(390, 520);
    expect(getModalFrozenHeight()).toBe(844);

    // 弹层关闭时键盘尚未完全收起：继续维持 844px 锁定，防止背景瞬间跳动
    release();
    expect(getModalFrozenHeight()).toBe(844);
    expect(isModalOverlayActive()).toBe(true);

    // 软键盘收起完成，视口回弹至 844px：立即释放锁定
    mockWin.emitResize(390, 844);
    expect(getModalFrozenHeight()).toBeNull();
    expect(isModalOverlayActive()).toBe(false);
    expect(changes).toEqual([844, null]);
  });

  it('releases immediately when keyboard was never opened', () => {
    const release = acquireModalBackgroundFreeze();
    expect(getModalFrozenHeight()).toBe(844);

    release();
    expect(getModalFrozenHeight()).toBeNull();
    expect(isModalOverlayActive()).toBe(false);
  });

  it('falls back to releasing after timeout if viewport never recovers', () => {
    const release = acquireModalBackgroundFreeze();
    mockWin.emitResize(390, 520);
    release();

    expect(getModalFrozenHeight()).toBe(844);
    vi.advanceTimersByTime(460);
    expect(getModalFrozenHeight()).toBeNull();
    expect(isModalOverlayActive()).toBe(false);
  });

  it('handles nested modals with ref-counting and idempotent release', () => {
    const releaseFirst = acquireModalBackgroundFreeze();
    mockWin.emitResize(390, 520);
    const releaseSecond = acquireModalBackgroundFreeze();

    // 第二层弹层关闭后仍有第一层弹层，保持锁定
    releaseSecond();
    releaseSecond(); // 幂等重复调用不应多减计数
    expect(getModalFrozenHeight()).toBe(844);
    expect(isModalOverlayActive()).toBe(true);

    // 键盘收起但第一层弹层仍打开
    mockWin.emitResize(390, 844);
    expect(getModalFrozenHeight()).toBe(844);

    // 第一层弹层关闭后立即解锁
    releaseFirst();
    expect(getModalFrozenHeight()).toBeNull();
  });

  it('preserves full frozen height if a new modal opens while keyboard is still dismissing', () => {
    const release1 = acquireModalBackgroundFreeze();
    mockWin.emitResize(390, 520);
    release1();
    expect(getModalFrozenHeight()).toBe(844);

    // 键盘仍在收起动画中，用户立刻打开另一个弹层，应复用原本 844px 而非误锁 520px
    const release2 = acquireModalBackgroundFreeze();
    vi.advanceTimersByTime(600);
    expect(getModalFrozenHeight()).toBe(844);

    mockWin.emitResize(390, 844);
    release2();
    expect(getModalFrozenHeight()).toBeNull();
  });

  it('does not freeze height on desktop viewports', () => {
    mockWin.innerWidth = 1280;
    mockWin.innerHeight = 800;

    const release = acquireModalBackgroundFreeze();
    expect(getModalFrozenHeight()).toBeNull();
    expect(isModalOverlayActive()).toBe(true);

    release();
    expect(isModalOverlayActive()).toBe(false);
  });

  it('updates or releases height on orientation / width change', () => {
    const release = acquireModalBackgroundFreeze();
    expect(getModalFrozenHeight()).toBe(844);

    // 旋屏到横屏宽度 >= 768 时自动解除移动端高度锁
    mockWin.emitResize(844, 390);
    expect(getModalFrozenHeight()).toBeNull();

    release();
    expect(isModalOverlayActive()).toBe(false);
  });
});
