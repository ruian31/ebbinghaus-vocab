import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import {
  getPwaInstallSnapshot,
  getPwaInstallStrategy,
  getRuntimeInstallEnvironment,
  promptPwaInstall,
  resolveAndroidApkDownload,
  subscribePwaInstall,
} from '../../lib/platform/appInstall';

export function usePwaInstall() {
  const store = useSyncExternalStore(
    subscribePwaInstall,
    getPwaInstallSnapshot,
    getPwaInstallSnapshot
  );
  const [prompting, setPrompting] = useState(false);

  const env = useMemo(() => {
    const base = getRuntimeInstallEnvironment();
    return {
      ...base,
      isStandalone: base.isStandalone || store.isStandalone,
    };
  }, [store.isStandalone]);

  const strategy = useMemo(
    () =>
      getPwaInstallStrategy({
        env,
        hasDeferredPrompt: store.hasDeferredPrompt,
        justInstalled: store.justInstalled,
      }),
    [env, store.hasDeferredPrompt, store.justInstalled]
  );

  const apkDownload = useMemo(() => resolveAndroidApkDownload(), []);

  const triggerPrompt = useCallback(async () => {
    if (prompting || !store.hasDeferredPrompt) {
      return 'unavailable' as const;
    }
    setPrompting(true);
    try {
      return await promptPwaInstall();
    } finally {
      setPrompting(false);
    }
  }, [prompting, store.hasDeferredPrompt]);

  return {
    env,
    strategy,
    apkDownload,
    prompting,
    isNative: env.isNative,
    isDesktopApp: env.isDesktopApp,
    isInstalled: strategy === 'installed',
    canOneClickInstall: strategy === 'prompt',
    showWebInstallEntry: !env.isNative && !env.isDesktopApp && strategy !== 'installed',
    triggerPrompt,
  };
}
