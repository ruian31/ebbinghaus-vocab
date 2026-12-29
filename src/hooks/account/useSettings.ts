import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { ThemeMode, UserSettings } from '../../types/vocab';
import { DEFAULT_SETTINGS } from '../../lib/learning/ebbinghaus';
import { loadSettings, saveSettings } from '../../lib/storage/db';
import { isLiquidGlassEnabled, setLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { syncNativeStatusBar } from '../../lib/platform/native';
import {
  clearThemeTransitionOrigin,
  runThemeTransition,
  waitForThemeTransitionIdle,
} from '../../lib/ui/themeTransition';
import { applyThemeToDocument, resolveIsDark } from '../platform/useTheme';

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
    const partialKeys = Object.keys(partial) as Array<keyof UserSettings>;
    const isPureThemeUpdate = partialKeys.length === 1 && partial.theme !== undefined;

    // 主题切换立即乐观更新，不等 IndexedDB / WebCrypto 异步落盘，保证点击零延迟响应
    if (partial.theme !== undefined) {
      const nextTheme = partial.theme;
      try {
        localStorage.setItem('ebbinghaus-theme', nextTheme);
      } catch {
        // ignore storage errors
      }

      const commitThemeState = () => {
        setSettings((prev) => (prev.theme === nextTheme ? prev : { ...prev, theme: nextTheme }));
      };

      const nextIsDark = resolveIsDark(nextTheme);
      const currentDomDark =
        typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

      if (isPureThemeUpdate && typeof document !== 'undefined' && nextIsDark !== currentDomDark) {
        // 立刻在点击同帧发起 View Transition，将 .dark 与 React 控件态合并进单次新快照，
        // 消除点击后先重绘一帧再截屏的起步延迟与旧快照图标提前跳变。
        runThemeTransition(
          () => {
            applyThemeToDocument(nextIsDark, false);
            try {
              flushSync(commitThemeState);
            } catch {
              commitThemeState();
            }
          },
          () => {
            void syncNativeStatusBar(nextIsDark);
          }
        );
      } else {
        if (isPureThemeUpdate) {
          clearThemeTransitionOrigin();
        }
        commitThemeState();
      }
    }

    const runSave = saveQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        if (isPureThemeUpdate) {
          // 主题已写入内存态与 localStorage，将 IndexedDB 与 WebCrypto 加密落盘延后到过渡动画完成后执行，
          // 避免动画期间抢占主线程与存储 IPC
          await waitForThemeTransitionIdle();
        }
        return saveSettings(partial);
      });
    saveQueueRef.current = runSave;

    const next = await runSave;
    if (typeof partial.liquidGlass === 'boolean') {
      setLiquidGlassEnabled(partial.liquidGlass);
    }
    if (saveQueueRef.current === runSave) {
      if (isPureThemeUpdate) {
        // 纯主题切换已通过乐观更新写入内存态；跳过用 IndexedDB 深拷贝对象覆盖 state，
        // 避免动画中途因 installedBookIds/intervalsHours 等引用变化触发整树二次重绘与卡顿
        setSettings((prev) => (prev.theme === next.theme ? prev : { ...prev, theme: next.theme }));
      } else {
        setSettings(next);
      }
    }
    return next;
  }, []);

  return { settings, loaded, updateSettings, reloadSettings };
}
