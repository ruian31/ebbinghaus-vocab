import { useEffect } from 'react';
import type { ThemeMode } from '../types/vocab';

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
    };

    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme, enabled]);
}
