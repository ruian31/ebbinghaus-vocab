import { useCallback, useEffect, useRef, useState } from 'react';

export interface UseAutoLoadMoreOptions {
  /** 是否还有更多可加载项 */
  hasMore: boolean;
  /** 触发加载下一批数据的回调 */
  onLoadMore: () => void;
  /** 当前已展示条目数；变化后重新观察哨兵，支持快速连续滚动到底部时继续加载 */
  itemCount: number;
  /** 距离滚动容器底部多远开始预加载（px），默认 360 */
  rootMarginBottom?: number;
  /** 禁用自动加载（例如首屏数据加载中） */
  disabled?: boolean;
}

/** 查找最近的纵向可滚动祖先作为 IntersectionObserver 的 root，回退到视口（null） */
export function findScrollParent(element: HTMLElement | null): HTMLElement | null {
  if (typeof window === 'undefined' || !element) return null;
  let parent = element.parentElement;
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const { overflowY } = window.getComputedStyle(parent);
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') {
      return parent;
    }
    parent = parent.parentElement;
  }
  return null;
}

/**
 * 基于 IntersectionObserver 的自动懒加载 Hook：
 * - 自动识别最近的可滚动父容器（兼容 AppShell <main> 与弹窗内滚动列表）
 * - 距底部 rootMarginBottom 像素时提前触发加载，减少触底停顿感
 * - 每次 itemCount 增长后通过 rAF 节流并重新观察哨兵，支持高速滚动连续加载
 */
export function useAutoLoadMore({
  hasMore,
  onLoadMore,
  itemCount,
  rootMarginBottom = 360,
  disabled = false,
}: UseAutoLoadMoreOptions) {
  const [sentinelEl, setSentinelEl] = useState<HTMLElement | null>(null);
  const onLoadMoreRef = useRef(onLoadMore);
  onLoadMoreRef.current = onLoadMore;

  const sentinelRef = useCallback((node: HTMLElement | null) => {
    setSentinelEl(node);
  }, []);

  useEffect(() => {
    if (disabled || !hasMore || !sentinelEl) return;
    if (typeof IntersectionObserver === 'undefined') return;

    const root = findScrollParent(sentinelEl);
    let triggered = false;
    let rafId: number | null = null;

    const observer = new IntersectionObserver(
      (entries) => {
        if (triggered) return;
        if (!entries.some((entry) => entry.isIntersecting)) return;
        triggered = true;
        observer.disconnect();
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          onLoadMoreRef.current();
        });
      },
      {
        root,
        rootMargin: `0px 0px ${rootMarginBottom}px 0px`,
        threshold: 0,
      }
    );

    observer.observe(sentinelEl);

    return () => {
      observer.disconnect();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [disabled, hasMore, itemCount, rootMarginBottom, sentinelEl]);

  return sentinelRef;
}
