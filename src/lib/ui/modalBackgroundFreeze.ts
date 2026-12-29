import { useSyncExternalStore } from 'react';

const MOBILE_BREAKPOINT_PX = 768;
const RELEASE_HEIGHT_TOLERANCE_PX = 24;
const WIDTH_CHANGE_TOLERANCE_PX = 24;
const RELEASE_FALLBACK_MS = 450;

let activeCount = 0;
let frozenHeight: number | null = null;
let lockedWidth = 0;
let releaseTimer: number | null = null;
let resizeSubscribed = false;

const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

function getLayoutHeight(): number {
  if (typeof window === 'undefined') return 0;
  return Math.round(window.innerHeight || 0);
}

function getLayoutWidth(): number {
  if (typeof window === 'undefined') return 0;
  return Math.round(window.innerWidth || 0);
}

function clearReleaseTimer() {
  if (releaseTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(releaseTimer);
    releaseTimer = null;
  }
}

function detachResizeListeners() {
  if (!resizeSubscribed || typeof window === 'undefined') return;
  resizeSubscribed = false;
  window.removeEventListener('resize', handleViewportChange);
  window.removeEventListener('orientationchange', handleViewportChange);
  window.visualViewport?.removeEventListener('resize', handleViewportChange);
}

function attachResizeListeners() {
  if (resizeSubscribed || typeof window === 'undefined') return;
  resizeSubscribed = true;
  window.addEventListener('resize', handleViewportChange);
  window.addEventListener('orientationchange', handleViewportChange);
  window.visualViewport?.addEventListener('resize', handleViewportChange);
}

function clearFreeze() {
  clearReleaseTimer();
  detachResizeListeners();
  if (frozenHeight !== null) {
    frozenHeight = null;
    lockedWidth = 0;
    notify();
  }
}

function handleViewportChange() {
  if (frozenHeight === null) {
    detachResizeListeners();
    return;
  }

  const width = getLayoutWidth();
  const height = getLayoutHeight();
  const widthChanged = Math.abs(width - lockedWidth) > WIDTH_CHANGE_TOLERANCE_PX;

  // 横竖屏切换或窗口宽度显著变化时，更新或解除锁定
  if (widthChanged) {
    if (activeCount === 0 || width >= MOBILE_BREAKPOINT_PX) {
      clearFreeze();
      return;
    }
    lockedWidth = width;
    if (height > 0 && height !== frozenHeight) {
      frozenHeight = height;
      notify();
    }
    return;
  }

  // 所有弹层均已关闭：等待软键盘完全收起（视口高度恢复）后再平滑解除高度锁
  if (activeCount === 0 && height >= frozenHeight - RELEASE_HEIGHT_TOLERANCE_PX) {
    clearFreeze();
  }
}

/**
 * 在移动端打开模态弹层期间冻结底层应用壳层高度，防止软键盘弹起/收起压缩背景视口导致背景跳动。
 * 返回幂等的释放函数。
 */
export function acquireModalBackgroundFreeze(): () => void {
  activeCount += 1;
  clearReleaseTimer();

  if (typeof window !== 'undefined') {
    const width = getLayoutWidth();
    const height = getLayoutHeight();
    if (width > 0 && width < MOBILE_BREAKPOINT_PX) {
      if (frozenHeight === null) {
        if (height > 0) {
          frozenHeight = height;
          lockedWidth = width;
          attachResizeListeners();
          notify();
        }
      } else {
        // 复用仍在等待键盘收起的锁定时，确保宽度变更监听保持挂载
        attachResizeListeners();
      }
    }
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeCount = Math.max(0, activeCount - 1);

    if (activeCount > 0) return;
    if (frozenHeight === null) {
      detachResizeListeners();
      return;
    }

    const width = getLayoutWidth();
    const height = getLayoutHeight();
    const widthChanged = Math.abs(width - lockedWidth) > WIDTH_CHANGE_TOLERANCE_PX;

    if (widthChanged || height >= frozenHeight - RELEASE_HEIGHT_TOLERANCE_PX) {
      clearFreeze();
      return;
    }

    // 软键盘仍在收起动画中：保持锁定直到高度回弹或超时，避免关闭瞬间背景闪跳
    attachResizeListeners();
    clearReleaseTimer();
    if (typeof window !== 'undefined') {
      releaseTimer = window.setTimeout(() => {
        releaseTimer = null;
        if (activeCount === 0) {
          clearFreeze();
        }
      }, RELEASE_FALLBACK_MS);
    }
  };
}

export function getModalFrozenHeight(): number | null {
  return frozenHeight;
}

export function isModalOverlayActive(): boolean {
  return activeCount > 0 || frozenHeight !== null;
}

export function subscribeModalBackgroundFreeze(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useModalBackgroundFreeze(): number | null {
  return useSyncExternalStore(
    subscribeModalBackgroundFreeze,
    getModalFrozenHeight,
    () => null
  );
}

/** 仅供单元测试重置内部状态 */
export function resetModalBackgroundFreezeForTest(): void {
  activeCount = 0;
  clearReleaseTimer();
  detachResizeListeners();
  frozenHeight = null;
  lockedWidth = 0;
  listeners.clear();
}
