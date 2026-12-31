import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import './index.css';
import App from './App';
import { installModalOriginTracker } from './lib/ui/modalOrigin';
import { initPwaInstallCapture } from './lib/platform/appInstall';
import { isElectronApp, queryNativeSystemDarkMode } from './lib/platform/native';

installModalOriginTracker();
initPwaInstallCapture();
void queryNativeSystemDarkMode();

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (Capacitor.isNativePlatform() || isElectronApp()) {
    // 原生 App / Electron 桌面端直接从本地打包资产读取资源，清理可能残留的旧 PWA Service Worker，防止升级客户端后继续加载旧缓存
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
    if ('caches' in window) {
      void caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((k) => k.startsWith('workbox-') || k.includes('precache'))
              .map((k) => caches.delete(k))
          )
        )
        .catch(() => {});
    }
  } else if (import.meta.env.PROD) {
    const SW_RELOAD_GUARD_KEY = 'ebbinghaus_sw_reloaded_at';
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloadedForUpdate = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloadedForUpdate) return;
      // 仅在刚打开页面的前 10 秒内自动刷新，避免打断进行中的背词或测验
      if (typeof performance !== 'undefined' && performance.now() > 10_000) return;
      try {
        const lastReload = Number(sessionStorage.getItem(SW_RELOAD_GUARD_KEY) || '0');
        if (Date.now() - lastReload < 30_000) return;
        sessionStorage.setItem(SW_RELOAD_GUARD_KEY, String(Date.now()));
      } catch {
        // 忽略受限环境下的 sessionStorage 异常
      }
      reloadedForUpdate = true;
      window.location.reload();
    });

    window.addEventListener('load', () => {
      void navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then((reg) => {
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
          reg.addEventListener('updatefound', () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                installing.postMessage({ type: 'SKIP_WAITING' });
              }
            });
          });
          void reg.update().catch(() => {});
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
              void reg.update().catch(() => {});
            }
          });
        })
        .catch(() => {});
    });
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
