import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ThemeMode } from '../../types/vocab';
import {
  getCachedNativeSystemDarkMode,
  isNativeSystemDarkModeSupported,
  queryNativeSystemDarkMode,
  subscribeNativeSystemDarkMode,
  syncNativeStatusBar,
  syncNativeThemeMode,
} from '../../lib/platform/native';
import {
  clearThemeTransitionOrigin,
  runThemeTransition,
  waitForThemeTransitionIdle,
} from '../../lib/ui/themeTransition';

function getSystemPrefersDark(): boolean {
  const nativeDark = getCachedNativeSystemDarkMode();
  if (nativeDark !== null) {
    return nativeDark;
  }
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveIsDark(theme: ThemeMode): boolean {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  return getSystemPrefersDark();
}

export function applyThemeToDocument(dark: boolean, syncBar: boolean = true): void {
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', dark ? '#0b0d11' : '#f6f7f9');
  }
  if (syncBar) {
    void syncNativeStatusBar(dark);
  }
}

export function useTheme(theme: ThemeMode, enabled: boolean = true): boolean {
  const [systemDark, setSystemDark] = useState<boolean>(() => getSystemPrefersDark());
  const isDark = theme === 'dark' || (theme === 'system' && systemDark);
  const initializedRef = useRef(false);
  const prevDarkRef = useRef<boolean | null>(null);

  useEffect(() => {
    let active = true;
    const applySystemDark = (dark: boolean) => {
      if (active) {
        setSystemDark(dark);
      }
    };

    const unsubNative = subscribeNativeSystemDarkMode(applySystemDark);
    void queryNativeSystemDarkMode().then((nativeDark) => {
      if (nativeDark !== null) {
        applySystemDark(nativeDark);
      }
    });

    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return () => {
        active = false;
        unsubNative();
      };
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => {
      // Android 原生端已通过 ThemeSyncPlugin 读取真实系统深浅色，忽略受应用级 nightMode 影响的 WebView matchMedia 变更
      if (isNativeSystemDarkModeSupported()) return;
      applySystemDark(event.matches);
    };
    if (!isNativeSystemDarkModeSupported()) {
      applySystemDark(media.matches);
    }
    media.addEventListener('change', onChange);
    return () => {
      active = false;
      unsubNative();
      media.removeEventListener('change', onChange);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const sync = () => {
      if (cancelled) return;
      void syncNativeThemeMode(theme);
    };
    if (isNativeSystemDarkModeSupported()) {
      // 新版原生插件仅持久化偏好并在 onStop 延后提交系统级夜间模式，无前台闪屏风险
      sync();
    } else {
      // 兼容旧版 APK：待主题过渡动画完全结束后再通知原生层，避免动画中途触发配置变更
      void waitForThemeTransitionIdle().then(sync);
    }
    return () => {
      cancelled = true;
    };
  }, [theme, enabled]);

  useLayoutEffect(() => {
    if (!enabled) return;

    if (!initializedRef.current) {
      initializedRef.current = true;
      prevDarkRef.current = isDark;
      clearThemeTransitionOrigin();
      applyThemeToDocument(isDark);
      return;
    }

    if (prevDarkRef.current === isDark) {
      // 实际明暗未变化（例如浅色系统下从「浅色」切到「跟随系统」），无需全屏切换动画
      clearThemeTransitionOrigin();
      return;
    }

    prevDarkRef.current = isDark;

    // 若用户点击切换已由 useSettings 直接在 View Transition 回调内原子提交 DOM 与 React 状态，则不重复触发过渡
    if (
      typeof document !== 'undefined' &&
      document.documentElement.classList.contains('dark') === isDark
    ) {
      return;
    }

    // 过渡期间仅同步更新 DOM 与 meta，原生状态栏颜色延后到动画完成再切换，避免 Android 系统栏重绘打断过渡帧
    runThemeTransition(
      () => {
        applyThemeToDocument(isDark, false);
      },
      () => {
        void syncNativeStatusBar(isDark);
      }
    );
  }, [isDark, enabled]);

  return isDark;
}
