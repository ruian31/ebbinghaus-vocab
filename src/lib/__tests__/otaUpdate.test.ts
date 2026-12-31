import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyPendingOtaNow,
  checkForOtaUpdate,
  confirmOtaBundleReady,
  getOtaUpdateSnapshot,
  initOtaRuntime,
  resetOtaStoreForTests,
  rollbackOtaToBuiltIn,
} from '../platform/otaUpdate';

function installMockElectronOta(overrides: Partial<EbbinghausDesktopOtaBridge> = {}) {
  const baseState: DesktopOtaState = {
    supported: true,
    platform: 'electron',
    nativeVersion: '1.3.0',
    nativeApiVersion: 1,
    builtInBundleHash: '111111111111',
    builtInBundleVersion: '1.3.0-ota.1',
    currentBundleHash: '111111111111',
    currentBundleVersion: '1.3.0-ota.1',
    pendingBundleHash: null,
    pendingBundleVersion: null,
    isUsingOta: false,
    rolledBackFrom: null,
    lastCheckedAt: null,
  };

  const otaBridge: EbbinghausDesktopOtaBridge = {
    getState: vi.fn(async () => baseState),
    checkAndDownload: vi.fn(async () => ({
      status: 'up-to-date' as const,
      state: baseState,
    })),
    applyNow: vi.fn(async () => ({ ok: true, state: { ...baseState, isUsingOta: true } })),
    confirmReady: vi.fn(async () => baseState),
    rollbackToBuiltIn: vi.fn(async () => ({ ok: true, state: baseState })),
    ...overrides,
  };

  (globalThis as unknown as { window: Partial<Window> }).window = {
    ebbinghausDesktop: {
      isElectron: true,
      platform: 'linux',
      getAppVersion: async () => '1.3.0',
      getPrefs: async () => ({ closeToTray: true, launchAtLogin: false }),
      updatePrefs: async () => ({ closeToTray: true, launchAtLogin: false }),
      showWindow: async () => {},
      hideToTray: async () => {},
      ota: otaBridge,
    },
  };

  return { baseState, otaBridge };
}

describe('frontend otaUpdate bridge', () => {
  const origWindow = globalThis.window;

  beforeEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
    resetOtaStoreForTests();
  });

  afterEach(() => {
    if (origWindow === undefined) {
      delete (globalThis as unknown as { window?: unknown }).window;
    } else {
      (globalThis as unknown as { window: Window }).window = origWindow;
    }
    resetOtaStoreForTests();
  });

  it('stays unsupported and no-ops cleanly on Web browser', async () => {
    const snap = await initOtaRuntime();
    expect(snap.supported).toBe(false);
    expect(snap.platform).toBe('web');

    const checkSnap = await checkForOtaUpdate({ silent: false });
    expect(checkSnap.status).toBe('idle');

    expect(await applyPendingOtaNow()).toMatchObject({ ok: false });
    expect(await rollbackOtaToBuiltIn()).toMatchObject({ ok: false });
  });

  it('tracks silent download ready state, manual check errors, confirmReady, and applyNow on Electron', async () => {
    const pendingState: DesktopOtaState = {
      supported: true,
      platform: 'electron',
      nativeVersion: '1.3.0',
      nativeApiVersion: 1,
      builtInBundleHash: '111111111111',
      builtInBundleVersion: '1.3.0-ota.1',
      currentBundleHash: '111111111111',
      currentBundleVersion: '1.3.0-ota.1',
      pendingBundleHash: '222222222222',
      pendingBundleVersion: '1.3.0-ota.2',
      isUsingOta: false,
      rolledBackFrom: null,
      lastCheckedAt: Date.now(),
    };

    const { otaBridge } = installMockElectronOta({
      checkAndDownload: vi.fn(async () => ({
        status: 'ready' as const,
        state: pendingState,
      })),
      applyNow: vi.fn(async () => ({
        ok: true,
        state: {
          ...pendingState,
          currentBundleHash: '222222222222',
          currentBundleVersion: '1.3.0-ota.2',
          pendingBundleHash: null,
          pendingBundleVersion: null,
          isUsingOta: true,
        },
      })),
    });
    resetOtaStoreForTests();

    const initSnap = await initOtaRuntime();
    expect(initSnap.supported).toBe(true);
    expect(initSnap.platform).toBe('electron');

    await confirmOtaBundleReady();
    expect(otaBridge.confirmReady).toHaveBeenCalledTimes(1);

    const silentSnap = await checkForOtaUpdate({ silent: true });
    expect(silentSnap.status).toBe('ready');
    expect(silentSnap.pendingBundleHash).toBe('222222222222');

    // 30 分钟冷却内再次静默检查不会重复发起网络请求
    await checkForOtaUpdate({ silent: true });
    expect(otaBridge.checkAndDownload).toHaveBeenCalledTimes(1);

    // 手动应用热更新
    const applyRes = await applyPendingOtaNow();
    expect(applyRes.ok).toBe(true);
    expect(getOtaUpdateSnapshot().isUsingOta).toBe(true);
    expect(getOtaUpdateSnapshot().pendingBundleHash).toBeNull();
  });

  it('swallows silent check errors without polluting UI status', async () => {
    installMockElectronOta({
      checkAndDownload: vi.fn(async () => ({
        status: 'error' as const,
        errorMessage: '网络超时',
      })),
    });
    resetOtaStoreForTests();

    const silentRes = await checkForOtaUpdate({ silent: true });
    expect(silentRes.status).toBe('idle');
    expect(silentRes.errorMessage).toBeNull();

    const manualRes = await checkForOtaUpdate({ silent: false });
    expect(manualRes.status).toBe('error');
    expect(manualRes.errorMessage).toBe('网络超时');
  });
});
