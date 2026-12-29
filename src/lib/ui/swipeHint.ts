import type { ShortcutMap } from '../../types/vocab';
import { DEFAULT_SHORTCUTS, formatKeyCode } from './shortcuts';

export const SWIPE_HINT_STORAGE_KEY = 'ebbinghaus-swipe-hint-v1';
export const SWIPE_HINT_MAX_PASSIVE_RATINGS = 2;

const DISMISSED_VALUE = 'dismissed';

// 内存兜底，防止无痕模式或受限 WebView 禁用 localStorage 时重复弹出
let memoryDismissed = false;

export interface SwipeHintStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function getDefaultStorage(): SwipeHintStorage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * 读取是否仍应向用户展示「首次卡片滑动手势轻提示」
 */
export function shouldShowSwipeHint(storage: SwipeHintStorage | null = getDefaultStorage()): boolean {
  if (memoryDismissed) return false;
  if (!storage) return true;
  try {
    return storage.getItem(SWIPE_HINT_STORAGE_KEY) !== DISMISSED_VALUE;
  } catch {
    return true;
  }
}

/**
 * 永久关闭「首次卡片滑动手势轻提示」
 */
export function markSwipeHintDismissed(storage: SwipeHintStorage | null = getDefaultStorage()): void {
  memoryDismissed = true;
  if (!storage) return;
  try {
    storage.setItem(SWIPE_HINT_STORAGE_KEY, DISMISSED_VALUE);
  } catch {
    // ignore quota / private-mode storage errors
  }
}

/**
 * 重置状态（供单元测试或调试使用）
 */
export function resetSwipeHintState(storage: SwipeHintStorage | null = getDefaultStorage()): void {
  memoryDismissed = false;
  if (!storage || typeof storage.removeItem !== 'function') return;
  try {
    storage.removeItem(SWIPE_HINT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * 将评分快捷键格式化为桌面端轻提示短文案：
 * 默认 1/2/3/4 压缩为「1–4」，自定义按键展示为「A/S/D/F」等形式。
 */
export function formatRatingShortcutHint(shortcuts?: ShortcutMap): string {
  const safe = shortcuts ?? DEFAULT_SHORTCUTS;
  const labels = [
    formatKeyCode(safe.rate1),
    formatKeyCode(safe.rate2),
    formatKeyCode(safe.rate3),
    formatKeyCode(safe.rate4),
  ];

  if (
    labels[0] === '1' &&
    labels[1] === '2' &&
    labels[2] === '3' &&
    labels[3] === '4'
  ) {
    return '1–4';
  }

  return labels.join('/');
}
