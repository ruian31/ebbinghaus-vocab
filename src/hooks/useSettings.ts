import { useCallback, useEffect, useState } from 'react';
import type { ThemeMode, UserSettings } from '../types/vocab';
import { DEFAULT_SETTINGS } from '../lib/ebbinghaus';
import { loadSettings, saveSettings } from '../lib/db';
import { isLiquidGlassEnabled, setLiquidGlassEnabled } from '../lib/liquidGlassMode';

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
    liquidGlass: isLiquidGlassEnabled(),
  }));
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    loadSettings().then((s) => {
      if (active) {
        const glassOn = s.liquidGlass ?? true;
        setLiquidGlassEnabled(glassOn);
        setSettings({ ...s, liquidGlass: glassOn });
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

  const reloadSettings = useCallback(async () => {
    const s = await loadSettings();
    const glassOn = s.liquidGlass ?? true;
    setLiquidGlassEnabled(glassOn);
    setSettings({ ...s, liquidGlass: glassOn });
    try {
      localStorage.setItem('ebbinghaus-theme', s.theme);
    } catch {
      // ignore storage errors
    }
    return s;
  }, []);

  const updateSettings = useCallback(async (partial: Partial<UserSettings>) => {
    const next = await saveSettings(partial);
    if (typeof partial.liquidGlass === 'boolean') {
      setLiquidGlassEnabled(partial.liquidGlass);
    }
    setSettings(next);
    return next;
  }, []);

  return { settings, loaded, updateSettings, reloadSettings };
}
