import { useEffect } from 'react';
import type { ThemeMode } from '../types/vocab';
import { syncNativeStatusBar } from '../lib/native';

export function useTheme(theme: ThemeMode, enabled: boolean = true) {
  useEffect(() => {
    if (!enabled) return;
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: dark)');

    const apply = () => {
      const isDark = theme === 'dark' || (theme === 'system' && media.matches);
      root.classList.toggle('dark', isDark);
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) {
        metaTheme.setAttribute('content', isDark ? '#0b0d11' : '#f6f7f9');
      }
      void syncNativeStatusBar(isDark);
    };

    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme, enabled]);
}
