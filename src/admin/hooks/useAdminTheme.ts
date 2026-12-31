import { useEffect, useState } from 'react';

export type AdminThemeMode = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'ebbinghaus-admin-theme';

function readSavedTheme(): AdminThemeMode {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    if (val === 'light' || val === 'dark' || val === 'system') return val;
  } catch {
    // ignore
  }
  return 'system';
}

export function useAdminTheme() {
  const [theme, setTheme] = useState<AdminThemeMode>(() => readSavedTheme());
  const [resolvedDark, setResolvedDark] = useState<boolean>(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark');
    }
    return false;
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // ignore
    }

    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && Boolean(media?.matches));
      document.documentElement.classList.toggle('dark', dark);
      setResolvedDark(dark);
    };

    apply();
    if (theme === 'system' && media) {
      media.addEventListener('change', apply);
      return () => media.removeEventListener('change', apply);
    }
    return undefined;
  }, [theme]);

  const cycleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : prev === 'dark' ? 'system' : 'light'));
  };

  return { theme, resolvedDark, setTheme, cycleTheme };
}
