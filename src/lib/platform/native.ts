import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { ReviewRating, ThemeMode } from '../../types/vocab';

interface NativeThemeSyncPlugin {
  setThemeMode: (options: { mode: ThemeMode }) => Promise<{ mode: ThemeMode; systemDark?: boolean }>;
  getSystemDarkMode: () => Promise<{ isDark: boolean }>;
  addListener: (
    eventName: 'systemDarkModeChange',
    listenerFunc: (event: { isDark: boolean }) => void
  ) => Promise<PluginListenerHandle>;
}

const NativeThemeSync = registerPlugin<NativeThemeSyncPlugin>('ThemeSync');

let cachedNativeSystemDark: boolean | null = null;
let nativeSystemDarkSupported = false;

export type NativePlatform = 'android' | 'ios' | 'web';

export interface NativeLiveReloadInfo {
  mode: 'usb' | 'lan' | 'custom';
  origin: string;
  host: string;
}

let hapticsEnabledFlag = true;

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

export function isElectronApp(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.ebbinghausDesktop?.isElectron) return true;
  return /\bElectron\//i.test(window.navigator?.userAgent || '');
}

export function getNativePlatform(): NativePlatform {
  const platform = Capacitor.getPlatform();
  if (platform === 'android' || platform === 'ios') {
    return platform;
  }
  return 'web';
}

/**
 * 判断当前是否处于原生 App 热重载开发模式（正式构建下由 import.meta.env.DEV 静态剔除）
 */
export function getNativeLiveReloadInfo(
  options: { isDev?: boolean; isNative?: boolean; origin?: string } = {}
): NativeLiveReloadInfo | null {
  const isDev = options.isDev ?? import.meta.env.DEV;
  const isNative = options.isNative ?? isNativeApp();
  if (!isDev || !isNative) {
    return null;
  }

  const origin =
    options.origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  let host = origin;
  let mode: NativeLiveReloadInfo['mode'] = 'custom';

  try {
    const parsed = new URL(origin);
    host = parsed.host;
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      mode = 'usb';
    } else if (/^(\d{1,3}\.){3}\d{1,3}$/.test(parsed.hostname)) {
      mode = 'lan';
    }
  } catch {
    // 保留回退 host 与 custom 模式
  }

  return { mode, origin, host };
}

export function setNativeHapticsEnabled(enabled: boolean): void {
  hapticsEnabledFlag = Boolean(enabled);
}

export function isNativeHapticsEnabled(): boolean {
  return hapticsEnabledFlag;
}

/**
 * 返回已缓存的 Android 真实系统深浅色（不受应用级夜间模式覆盖影响）；Web / iOS / 未支持原生插件时为 null
 */
export function getCachedNativeSystemDarkMode(): boolean | null {
  return cachedNativeSystemDark;
}

/**
 * 当前环境是否已接入 Android 原生真实系统深浅色数据源
 */
export function isNativeSystemDarkModeSupported(): boolean {
  return nativeSystemDarkSupported;
}

/**
 * 主动向 Android 原生层查询不受应用级 nightMode 污染的真实系统深浅色并更新缓存
 */
export async function queryNativeSystemDarkMode(): Promise<boolean | null> {
  if (!isNativeApp() || getNativePlatform() !== 'android') return null;
  try {
    const res = await NativeThemeSync.getSystemDarkMode();
    if (typeof res?.isDark === 'boolean') {
      cachedNativeSystemDark = res.isDark;
      nativeSystemDarkSupported = true;
      return res.isDark;
    }
  } catch {
    // 兼容未包含 getSystemDarkMode 的旧版 APK，回退到 WebView matchMedia
  }
  return null;
}

/**
 * 监听 Android 真实系统深浅色切换事件（如用户下拉控制中心切换系统夜间模式）
 */
export function subscribeNativeSystemDarkMode(
  handler: (isDark: boolean) => void
): () => void {
  if (!isNativeApp() || getNativePlatform() !== 'android') {
    return () => {};
  }

  let disposed = false;
  let handle: PluginListenerHandle | null = null;

  void NativeThemeSync.addListener('systemDarkModeChange', (event) => {
    if (typeof event?.isDark !== 'boolean') return;
    cachedNativeSystemDark = event.isDark;
    nativeSystemDarkSupported = true;
    if (!disposed) {
      handler(event.isDark);
    }
  })
    .then((listener) => {
      if (disposed) {
        void listener.remove();
      } else {
        handle = listener;
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (handle) {
      void handle.remove();
      handle = null;
    }
  };
}

/**
 * 将应用内深浅色偏好同步给 Android 原生层（持久化到系统夜间模式，确保下次冷启动第 0ms 启动屏即匹配深/浅色）
 */
export async function syncNativeThemeMode(mode: ThemeMode): Promise<void> {
  if (!isNativeApp() || getNativePlatform() !== 'android') return;
  try {
    const res = await NativeThemeSync.setThemeMode({ mode });
    if (typeof res?.systemDark === 'boolean') {
      cachedNativeSystemDark = res.systemDark;
      nativeSystemDarkSupported = true;
    }
  } catch {
    // 兼容未包含 ThemeSync 插件的旧版 APK，安全静默忽略
  }
}

/** 测试辅助：重置或注入原生系统深浅色缓存状态 */
export function __setNativeSystemDarkModeForTest(
  isDark: boolean | null,
  supported: boolean = isDark !== null
): void {
  cachedNativeSystemDark = isDark;
  nativeSystemDarkSupported = supported;
}

/**
 * 同步原生系统状态栏深浅色图标与底色（Android / iOS 双端通用，Web 端安全空实现）
 */
export async function syncNativeStatusBar(isDark: boolean): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });
    if (getNativePlatform() === 'android') {
      await StatusBar.setBackgroundColor({ color: isDark ? '#0b0d11' : '#f6f7f9' }).catch(
        () => {}
      );
    }
  } catch {
    // ignore unsupported platform / Android 15+ edge-to-edge restrictions
  }
}

/**
 * 首屏渲染就绪后平滑淡出原生启动屏
 */
export async function hideNativeSplash(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await SplashScreen.hide();
  } catch {
    // ignore
  }
}

function fallbackWebVibrate(durationMs: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(durationMs);
    }
  } catch {
    // ignore unsupported vibration environments
  }
}

/**
 * 原生触觉冲击反馈（翻卡 / 轻点 / 按钮分级手感），Web 端自动降级为轻震动
 */
export function triggerHapticImpact(
  style: 'light' | 'medium' | 'heavy' = 'light',
  enabled: boolean = hapticsEnabledFlag
): void {
  if (!enabled) return;

  if (!isNativeApp()) {
    const ms = style === 'heavy' ? 18 : style === 'medium' ? 12 : 8;
    fallbackWebVibrate(ms);
    return;
  }

  const impact =
    style === 'heavy'
      ? ImpactStyle.Heavy
      : style === 'medium'
      ? ImpactStyle.Medium
      : ImpactStyle.Light;

  void Haptics.impact({ style: impact }).catch(() => {});
}

/**
 * 原生触觉通知反馈（完成今日目标 / 简单直通 / 操作确认）
 */
export function triggerHapticNotification(
  type: 'success' | 'warning' | 'error' = 'success',
  enabled: boolean = hapticsEnabledFlag
): void {
  if (!enabled) return;

  if (!isNativeApp()) {
    const pattern = type === 'error' ? [18, 40, 18] : type === 'warning' ? 14 : [10, 30, 14];
    fallbackWebVibrate(pattern);
    return;
  }

  const notificationType =
    type === 'error'
      ? NotificationType.Error
      : type === 'warning'
      ? NotificationType.Warning
      : NotificationType.Success;

  void Haptics.notification({ type: notificationType }).catch(() => {});
}

/**
 * 滑块切换档位时的微弱刻度震动
 */
export function triggerHapticSelection(enabled: boolean = hapticsEnabledFlag): void {
  if (!enabled) return;

  if (!isNativeApp()) {
    fallbackWebVibrate(6);
    return;
  }

  void Haptics.selectionChanged().catch(() => {
    void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
  });
}

/**
 * 按记忆评分区分触觉手感：
 * - 1 忘记：偏沉重提示 (Heavy)
 * - 2 模糊：中等反馈 (Medium)
 * - 3 记得：轻快确认 (Light)
 * - 4 简单：愉悦成功反馈 (Success)
 */
export function triggerRatingHaptic(
  rating: ReviewRating,
  enabled: boolean = hapticsEnabledFlag
): void {
  if (!enabled) return;
  if (rating === 1) {
    triggerHapticImpact('heavy', enabled);
  } else if (rating === 2) {
    triggerHapticImpact('medium', enabled);
  } else if (rating === 3) {
    triggerHapticImpact('light', enabled);
  } else {
    triggerHapticNotification('success', enabled);
  }
}

/**
 * 注册 Android 物理/手势返回键拦截器（Web / iOS 安全返回空卸载函数）
 */
export function subscribeNativeBackButton(
  handler: () => void | Promise<void>
): () => void {
  if (!isNativeApp() || getNativePlatform() !== 'android') {
    return () => {};
  }

  let disposed = false;
  let handle: PluginListenerHandle | null = null;

  void CapacitorApp.addListener('backButton', () => {
    void handler();
  })
    .then((listener) => {
      if (disposed) {
        void listener.remove();
      } else {
        handle = listener;
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (handle) {
      void handle.remove();
      handle = null;
    }
  };
}

/**
 * 注册 App 前后台切换事件监听（用于同步、刷新本地复习通知等）
 */
export function subscribeNativeAppStateChange(
  handler: (isActive: boolean) => void
): () => void {
  if (!isNativeApp()) {
    return () => {};
  }

  let disposed = false;
  let handle: PluginListenerHandle | null = null;

  void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
    handler(isActive);
  })
    .then((listener) => {
      if (disposed) {
        void listener.remove();
      } else {
        handle = listener;
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (handle) {
      void handle.remove();
      handle = null;
    }
  };
}

export async function exitNativeApp(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await CapacitorApp.exitApp();
  } catch {
    // ignore
  }
}
