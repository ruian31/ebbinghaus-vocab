import { useCallback, useEffect, useRef, useState } from 'react';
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
  const saveQueueRef = useRef<Promise<unknown>>(Promise.resolve());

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
    // 主题切换立即乐观更新，不等 IndexedDB / WebCrypto 异步落盘，保证点击零延迟响应
    if (partial.theme !== undefined) {
      const nextTheme = partial.theme;
      try {
        localStorage.setItem('ebbinghaus-theme', nextTheme);
      } catch {
        // ignore storage errors
      }
      setSettings((prev) => (prev.theme === nextTheme ? prev : { ...prev, theme: nextTheme }));
    }

    const runSave = saveQueueRef.current
      .catch(() => undefined)
      .then(() => saveSettings(partial));
    saveQueueRef.current = runSave;

    const next = await runSave;
    if (typeof partial.liquidGlass === 'boolean') {
      setLiquidGlassEnabled(partial.liquidGlass);
    }
    if (saveQueueRef.current === runSave) {
      setSettings(next);
    }
    return next;
  }, []);

  return { settings, loaded, updateSettings, reloadSettings };
}
