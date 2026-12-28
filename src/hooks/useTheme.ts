import { useEffect, useRef, useState } from 'react';
import type { ThemeMode } from '../types/vocab';
import { syncNativeStatusBar } from '../lib/native';
import {
  clearThemeTransitionOrigin,
  runThemeTransition,
} from '../lib/themeTransition';

function getSystemPrefersDark(): boolean {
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

function applyThemeToDocument(dark: boolean): void {
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', dark ? '#0b0d11' : '#f6f7f9');
  }
  void syncNativeStatusBar(dark);
}

export function useTheme(theme: ThemeMode, enabled: boolean = true): boolean {
  const [systemDark, setSystemDark] = useState<boolean>(() => getSystemPrefersDark());
  const isDark = theme === 'dark' || (theme === 'system' && systemDark);
  const initializedRef = useRef(false);
  const prevDarkRef = useRef<boolean | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => {
      setSystemDark(event.matches);
    };
    setSystemDark(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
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
    runThemeTransition(() => {
      applyThemeToDocument(isDark);
    });
  }, [isDark, enabled]);

  return isDark;
}
