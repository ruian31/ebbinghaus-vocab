import { useCallback, useEffect, useState } from 'react';
import type { ThemeMode, UserSettings } from '../types/vocab';
import { DEFAULT_SETTINGS } from '../lib/ebbinghaus';
import { loadSettings, saveSettings } from '../lib/db';

function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem('ebbinghaus-theme');
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SETTINGS.theme;
}

export function useSettings() {
  const [settings, setSettings] = useState<UserSettings>(() => ({
    ...DEFAULT_SETTINGS,
    theme: getInitialTheme(),
  }));
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    loadSettings().then((s) => {
      if (active) {
        setSettings(s);
        try {
          localStorage.setItem('ebbinghaus-theme', s.theme);
        } catch {
          // ignore storage errors
        }
        setLoaded(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const updateSettings = useCallback(async (partial: Partial<UserSettings>) => {
    const next = await saveSettings(partial);
    setSettings(next);
    return next;
  }, []);

  return { settings, loaded, updateSettings };
}
