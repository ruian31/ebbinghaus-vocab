import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { isNativeApp } from './native';

export interface AndroidApkDownloadProgressEvent {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

export interface AndroidApkDownloadState {
  status: 'none' | 'partial' | 'downloaded';
  filePath: string;
  transferred: number;
  total: number;
}

export interface AndroidAppUpdatePlugin {
  getAppVersion(): Promise<{ versionName: string; versionCode: number }>;
  canInstallPackages(): Promise<{ granted: boolean }>;
  openInstallPermissionSettings(): Promise<{ opened: boolean }>;
  getDownloadState(options: {
    filename?: string;
    expectedSize?: number;
  }): Promise<AndroidApkDownloadState>;
  downloadApk(options: {
    url: string;
    filename?: string;
    expectedSize?: number;
    version?: string;
  }): Promise<{ filePath: string; size: number }>;
  cancelDownload(): Promise<{ cancelled: boolean }>;
  installApk(options: { filePath: string }): Promise<{ launched: boolean; needsPermission?: boolean }>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (event: AndroidApkDownloadProgressEvent) => void
  ): Promise<PluginListenerHandle>;
}

const AndroidAppUpdate = registerPlugin<AndroidAppUpdatePlugin>('AppUpdate');

export function isAndroidNativeUpdateAvailable(): boolean {
  if (!isNativeApp()) return false;
  try {
    return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('AppUpdate');
  } catch {
    return false;
  }
}

export async function getAndroidNativeVersion(): Promise<string | null> {
  if (!isAndroidNativeUpdateAvailable()) return null;
  try {
    const res = await AndroidAppUpdate.getAppVersion();
    const raw = typeof res?.versionName === 'string' ? res.versionName.trim() : '';
    return raw || null;
  } catch {
    return null;
  }
}

export async function getAndroidApkDownloadState(
  filename?: string,
  expectedSize?: number
): Promise<AndroidApkDownloadState | null> {
  if (!isAndroidNativeUpdateAvailable()) return null;
  try {
    const res = await AndroidAppUpdate.getDownloadState({ filename, expectedSize });
    if (!res || typeof res.status !== 'string') return null;
    return {
      status:
        res.status === 'downloaded' || res.status === 'partial' ? res.status : 'none',
      filePath: typeof res.filePath === 'string' ? res.filePath : '',
      transferred: Math.max(0, Number(res.transferred) || 0),
      total: Math.max(0, Number(res.total) || 0),
    };
  } catch {
    return null;
  }
}

export async function subscribeAndroidDownloadProgress(
  listener: (event: AndroidApkDownloadProgressEvent) => void
): Promise<() => void> {
  if (!isAndroidNativeUpdateAvailable()) return () => {};
  try {
    const handle = await AndroidAppUpdate.addListener('downloadProgress', listener);
    return () => {
      void handle.remove().catch(() => {});
    };
  } catch {
    return () => {};
  }
}

export async function downloadAndroidApk(
  url: string,
  filename?: string,
  expectedSize?: number,
  version?: string
): Promise<{ filePath: string; size: number }> {
  if (!isAndroidNativeUpdateAvailable()) {
    throw new Error('当前 Android 客户端版本暂不支持应用内下载，请前往浏览器下载安装包');
  }
  return AndroidAppUpdate.downloadApk({ url, filename, expectedSize, version });
}

export async function cancelAndroidApkDownload(): Promise<void> {
  if (!isAndroidNativeUpdateAvailable()) return;
  try {
    await AndroidAppUpdate.cancelDownload();
  } catch {
    // ignore
  }
}

export async function installAndroidApk(
  filePath: string
): Promise<{ launched: boolean; needsPermission: boolean }> {
  if (!isAndroidNativeUpdateAvailable()) {
    throw new Error('当前 Android 客户端版本暂不支持直接调起安装');
  }
  const res = await AndroidAppUpdate.installApk({ filePath });
  return {
    launched: Boolean(res?.launched),
    needsPermission: Boolean(res?.needsPermission),
  };
}

export async function canAndroidInstallPackages(): Promise<boolean> {
  if (!isAndroidNativeUpdateAvailable()) return false;
  try {
    const res = await AndroidAppUpdate.canInstallPackages();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function openAndroidInstallPermissionSettings(): Promise<boolean> {
  if (!isAndroidNativeUpdateAvailable()) return false;
  try {
    const res = await AndroidAppUpdate.openInstallPermissionSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}
