import { useCallback, useEffect, useState } from 'react';
import type { UserSettings } from '../types/vocab';
import { DEFAULT_SETTINGS } from '../lib/ebbinghaus';
import { loadSettings, saveSettings } from '../lib/db';

export function useSettings() {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    loadSettings().then((s) => {
      if (active) {
        setSettings(s);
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
