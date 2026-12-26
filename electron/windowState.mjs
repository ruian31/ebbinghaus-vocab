import fs from 'node:fs';
import path from 'node:path';

export const MIN_WINDOW_WIDTH = 900;
export const MIN_WINDOW_HEIGHT = 640;

export const DEFAULT_WINDOW_STATE = {
  width: 1180,
  height: 780,
  isMaximized: false,
};

export const DEFAULT_DESKTOP_PREFS = {
  closeToTray: true,
  launchAtLogin: false,
};

export function readJsonFileSafe(filePath, fallback) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return { ...fallback, ...parsed };
    }
  } catch {
    // 首次启动或文件损坏时回退默认值
  }
  return { ...fallback };
}

export function writeJsonFileSafe(filePath, data) {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  } catch {
    // 忽略受限目录写入失败
  }
}

/**
 * 校验并修正保存的窗口几何信息，防止外接显示器拔出后窗口跑到屏幕外
 * @param {Partial<{ x: number; y: number; width: number; height: number; isMaximized: boolean }>} saved
 * @param {Array<{ x: number; y: number; width: number; height: number }>} workAreas
 */
export function clampWindowBounds(saved, workAreas = []) {
  const rawWidth = Number(saved?.width);
  const rawHeight = Number(saved?.height);
  const isMaximized = Boolean(saved?.isMaximized);

  let width = Number.isFinite(rawWidth)
    ? Math.max(MIN_WINDOW_WIDTH, Math.round(rawWidth))
    : DEFAULT_WINDOW_STATE.width;
  let height = Number.isFinite(rawHeight)
    ? Math.max(MIN_WINDOW_HEIGHT, Math.round(rawHeight))
    : DEFAULT_WINDOW_STATE.height;

  const primary = workAreas[0];
  if (primary) {
    width = Math.min(width, Math.max(MIN_WINDOW_WIDTH, primary.width));
    height = Math.min(height, Math.max(MIN_WINDOW_HEIGHT, primary.height));
  }

  const hasCoords = Number.isFinite(saved?.x) && Number.isFinite(saved?.y);
  if (!hasCoords || workAreas.length === 0) {
    return { width, height, isMaximized };
  }

  const x = Math.round(Number(saved.x));
  const y = Math.round(Number(saved.y));

  // 至少保证窗口有 120x80 的可见区域落在某块显示器工作区内
  const visibleOnAnyDisplay = workAreas.some((area) => {
    const overlapW = Math.min(x + width, area.x + area.width) - Math.max(x, area.x);
    const overlapH = Math.min(y + height, area.y + area.height) - Math.max(y, area.y);
    return overlapW >= 120 && overlapH >= 80;
  });

  if (!visibleOnAnyDisplay) {
    return { width, height, isMaximized };
  }

  return { x, y, width, height, isMaximized };
}
