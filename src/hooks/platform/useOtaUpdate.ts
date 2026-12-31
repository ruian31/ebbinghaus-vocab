import { useEffect, useSyncExternalStore } from 'react';
import {
  applyPendingOtaNow,
  checkForOtaUpdate,
  confirmOtaBundleReady,
  getOtaUpdateSnapshot,
  initOtaRuntime,
  rollbackOtaToBuiltIn,
  subscribeOtaUpdate,
} from '../../lib/platform/otaUpdate';

const SILENT_STARTUP_CHECK_DELAY_MS = 5000;

/**
 * 前端 OTA 热更新 Hook：
 * - 后台静默下载，零弹窗零打扰，下次冷启动自动生效
 * - 仅在设置页「客户端与关于」手动触发检查时提供「立即生效」操作
 */
export function useOtaUpdate(options?: { enableSilentCheck?: boolean }) {
  const enableSilentCheck = Boolean(options?.enableSilentCheck);
  const state = useSyncExternalStore(
    subscribeOtaUpdate,
    getOtaUpdateSnapshot,
    getOtaUpdateSnapshot
  );

  useEffect(() => {
    if (!state.supported) return;
    void initOtaRuntime();
  }, [state.supported]);

  useEffect(() => {
    if (!enableSilentCheck || !state.supported) return;

    const timer = window.setTimeout(() => {
      void checkForOtaUpdate({ silent: true });
    }, SILENT_STARTUP_CHECK_DELAY_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkForOtaUpdate({ silent: true });
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [enableSilentCheck, state.supported]);

  return {
    ...state,
    confirmReady: confirmOtaBundleReady,
    checkForOtaUpdate,
    applyNow: applyPendingOtaNow,
    rollbackToBuiltIn: rollbackOtaToBuiltIn,
  };
}
