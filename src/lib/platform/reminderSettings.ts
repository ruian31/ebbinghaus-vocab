import { Capacitor, registerPlugin } from '@capacitor/core';
import { getNativePlatform, isNativeApp } from './native';
import { REMINDER_CHANNEL_ID } from './reminders';

export type AndroidVendorKey =
  | 'xiaomi'
  | 'huawei'
  | 'honor'
  | 'oppo'
  | 'vivo'
  | 'meizu'
  | 'samsung'
  | 'generic';

export type AutoStartPermissionState = 'granted' | 'denied' | 'unknown';

export type OpenSettingsTarget =
  | 'notifications'
  | 'channel'
  | 'dialog'
  | 'vendor-battery'
  | 'system-battery'
  | 'autostart'
  | 'exact-alarm'
  | 'app-details'
  | 'none';

export interface AndroidReminderKeepAliveStatus {
  available: boolean;
  manufacturer: AndroidVendorKey;
  apiLevel: number;
  notificationsGranted: boolean;
  batteryOptimizationIgnored: boolean;
  exactAlarmGranted: boolean;
  exactAlarmSupported: boolean;
  autoStartState: AutoStartPermissionState;
  channelHighImportance: boolean;
  channelLockscreenVisible: boolean;
  hasAutoStartPage: boolean;
  hasVendorBatteryPage: boolean;
}

export interface OpenSettingsResult {
  opened: boolean;
  target: OpenSettingsTarget;
}

export interface VendorKeepAliveGuide {
  vendorLabel: string;
  batteryTitle: string;
  batteryHint: string;
  autoStartTitle: string;
  autoStartHint: string;
  autoStartFallbackHint: string;
  bannerHint: string;
}

interface ReminderSettingsPluginRaw {
  getStatus(): Promise<{
    manufacturer?: string;
    apiLevel?: number;
    notificationsGranted?: boolean;
    batteryOptimizationIgnored?: boolean;
    exactAlarmGranted?: boolean;
    exactAlarmSupported?: boolean;
    autoStartState?: string;
    channelHighImportance?: boolean;
    channelLockscreenVisible?: boolean;
    hasAutoStartPage?: boolean;
    hasVendorBatteryPage?: boolean;
  }>;
  openNotificationSettings(): Promise<{ opened?: boolean; target?: string }>;
  openReminderChannelSettings(options?: {
    channelId?: string;
  }): Promise<{ opened?: boolean; target?: string }>;
  openBatteryOptimizationSettings(options?: {
    preferVendorPage?: boolean;
  }): Promise<{ opened?: boolean; target?: string }>;
  openAutoStartSettings(): Promise<{ opened?: boolean; target?: string }>;
  openExactAlarmSettings(): Promise<{ opened?: boolean; target?: string }>;
  openAppDetailsSettings(): Promise<{ opened?: boolean; target?: string }>;
}

const ReminderSettingsNative = registerPlugin<ReminderSettingsPluginRaw>('ReminderSettings');

const STORAGE_KEY_AUTOSTART_CONFIRMED = 'ebbinghaus_reminder_autostart_confirmed_v1';

const VALID_VENDORS: ReadonlySet<AndroidVendorKey> = new Set([
  'xiaomi',
  'huawei',
  'honor',
  'oppo',
  'vivo',
  'meizu',
  'samsung',
  'generic',
]);

const VALID_TARGETS: ReadonlySet<OpenSettingsTarget> = new Set([
  'notifications',
  'channel',
  'dialog',
  'vendor-battery',
  'system-battery',
  'autostart',
  'exact-alarm',
  'app-details',
  'none',
]);

export function normalizeAndroidVendor(raw?: string): AndroidVendorKey {
  if (!raw || typeof raw !== 'string') return 'generic';
  const normalized = raw.trim().toLowerCase();
  if (VALID_VENDORS.has(normalized as AndroidVendorKey)) {
    return normalized as AndroidVendorKey;
  }
  if (normalized.includes('xiaomi') || normalized.includes('redmi') || normalized.includes('poco')) {
    return 'xiaomi';
  }
  if (normalized.includes('honor')) return 'honor';
  if (normalized.includes('huawei')) return 'huawei';
  if (normalized.includes('oppo') || normalized.includes('oneplus') || normalized.includes('realme')) {
    return 'oppo';
  }
  if (normalized.includes('vivo') || normalized.includes('iqoo')) return 'vivo';
  if (normalized.includes('meizu')) return 'meizu';
  if (normalized.includes('samsung')) return 'samsung';
  return 'generic';
}

function normalizeAutoStartState(raw?: string): AutoStartPermissionState {
  if (raw === 'granted' || raw === 'denied') {
    return raw;
  }
  return 'unknown';
}

function normalizeOpenTarget(raw?: string): OpenSettingsTarget {
  if (raw && VALID_TARGETS.has(raw as OpenSettingsTarget)) {
    return raw as OpenSettingsTarget;
  }
  return 'none';
}

export function getVendorKeepAliveGuide(vendor: AndroidVendorKey): VendorKeepAliveGuide {
  switch (vendor) {
    case 'xiaomi':
      return {
        vendorLabel: '小米 / HyperOS',
        batteryTitle: '省电策略无限制',
        batteryHint: '省电策略选「无限制」',
        autoStartTitle: '允许自启动',
        autoStartHint: '在自启动管理中勾选本应用',
        autoStartFallbackHint: '在应用详情中开启「自启动」并设省电策略为「无限制」',
        bannerHint: '开启「悬浮通知」与「锁屏通知」',
      };
    case 'huawei':
      return {
        vendorLabel: '华为 / HarmonyOS',
        batteryTitle: '忽略电池优化',
        batteryHint: '电池优化设为「不允许」',
        autoStartTitle: '手动管理启动',
        autoStartHint: '关闭自动管理，开启自启动与后台活动',
        autoStartFallbackHint: '在应用详情 → 应用启动管理中开启自启动与后台活动',
        bannerHint: '确认「横幅」与「锁屏通知」已开启',
      };
    case 'honor':
      return {
        vendorLabel: '荣耀 / MagicOS',
        batteryTitle: '忽略电池优化',
        batteryHint: '电池优化设为「不允许」',
        autoStartTitle: '手动管理启动',
        autoStartHint: '关闭自动管理，开启自启动与后台活动',
        autoStartFallbackHint: '在应用详情 → 应用启动管理中开启自启动与后台活动',
        bannerHint: '确认「横幅」与「锁屏通知」已开启',
      };
    case 'oppo':
      return {
        vendorLabel: 'OPPO / 一加 / 真我',
        batteryTitle: '后台无限制',
        batteryHint: '耗电管理设为「允许完全后台行为」',
        autoStartTitle: '允许自启动',
        autoStartHint: '在自启动列表中开启本应用',
        autoStartFallbackHint: '在应用详情 → 耗电管理中开启完全后台行为与自启动',
        bannerHint: '确认「横幅」与「锁屏通知」已开启',
      };
    case 'vivo':
      return {
        vendorLabel: 'vivo / iQOO',
        batteryTitle: '允许后台高耗电',
        batteryHint: '在耗电管理中允许后台高耗电',
        autoStartTitle: '允许自启动',
        autoStartHint: '在自启动管理中勾选本应用',
        autoStartFallbackHint: '在应用详情 → 电池/权限管理中开启高耗电与自启动',
        bannerHint: '确认「悬浮」与「锁屏通知」已开启',
      };
    case 'meizu':
      return {
        vendorLabel: '魅族 / Flyme',
        batteryTitle: '允许后台运行',
        batteryHint: '取消系统电池优化限制',
        autoStartTitle: '允许自启动',
        autoStartHint: '在权限管理中开启本应用自启动',
        autoStartFallbackHint: '在应用详情 → 权限管理中开启后台运行与自启动',
        bannerHint: '检查悬浮与锁屏通知开关',
      };
    case 'samsung':
      return {
        vendorLabel: '三星 One UI',
        batteryTitle: '电池不受限制',
        batteryHint: '应用电池设为「不受限制」',
        autoStartTitle: '移出休眠列表',
        autoStartHint: '确认未被加入休眠应用列表',
        autoStartFallbackHint: '在应用详情 → 电池中选择「不受限制」',
        bannerHint: '检查「弹出窗口」与锁屏通知开关',
      };
    default:
      return {
        vendorLabel: 'Android',
        batteryTitle: '电池无限制',
        batteryHint: '忽略电池优化，避免休眠拦截',
        autoStartTitle: '允许自启动',
        autoStartHint: '在系统自启动管理中开启本应用',
        autoStartFallbackHint: '在应用详情中检查「电池 → 不受限制」与自启动',
        bannerHint: '检查横幅弹窗与锁屏显示开关',
      };
  }
}

export function isAutoStartReady(
  status: AndroidReminderKeepAliveStatus | null,
  manuallyConfirmed = false
): boolean {
  if (!status || !status.available) return true;
  if (status.autoStartState === 'granted') return true;
  if (status.autoStartState === 'denied') return false;
  if (status.manufacturer === 'generic') return true;
  return manuallyConfirmed;
}

export function isKeepAliveRecommendedReady(
  status: AndroidReminderKeepAliveStatus | null,
  autoStartManuallyConfirmed = false
): boolean {
  if (!status || !status.available) return true;
  if (!status.batteryOptimizationIgnored) return false;
  if (!isAutoStartReady(status, autoStartManuallyConfirmed)) return false;
  return true;
}

export function isAutoStartManuallyConfirmed(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY_AUTOSTART_CONFIRMED) === '1';
  } catch {
    return false;
  }
}

export function setAutoStartManuallyConfirmed(confirmed: boolean): void {
  try {
    if (confirmed) {
      window.localStorage.setItem(STORAGE_KEY_AUTOSTART_CONFIRMED, '1');
    } else {
      window.localStorage.removeItem(STORAGE_KEY_AUTOSTART_CONFIRMED);
    }
  } catch {
    // ignore storage errors
  }
}

export function isAndroidReminderSettingsAvailable(): boolean {
  if (!isNativeApp() || getNativePlatform() !== 'android') {
    return false;
  }
  try {
    return Capacitor.isPluginAvailable('ReminderSettings');
  } catch {
    return false;
  }
}

export async function getAndroidReminderKeepAliveStatus(): Promise<AndroidReminderKeepAliveStatus | null> {
  if (!isAndroidReminderSettingsAvailable()) {
    return null;
  }
  try {
    const res = await ReminderSettingsNative.getStatus();
    const apiLevel = Number(res?.apiLevel) || 0;
    const exactAlarmSupported =
      typeof res?.exactAlarmSupported === 'boolean'
        ? res.exactAlarmSupported
        : apiLevel >= 31;
    return {
      available: true,
      manufacturer: normalizeAndroidVendor(res?.manufacturer),
      apiLevel,
      notificationsGranted: Boolean(res?.notificationsGranted),
      batteryOptimizationIgnored: Boolean(res?.batteryOptimizationIgnored),
      exactAlarmGranted: exactAlarmSupported ? Boolean(res?.exactAlarmGranted) : true,
      exactAlarmSupported,
      autoStartState: normalizeAutoStartState(res?.autoStartState),
      channelHighImportance:
        typeof res?.channelHighImportance === 'boolean' ? res.channelHighImportance : true,
      channelLockscreenVisible:
        typeof res?.channelLockscreenVisible === 'boolean' ? res.channelLockscreenVisible : true,
      hasAutoStartPage: Boolean(res?.hasAutoStartPage),
      hasVendorBatteryPage: Boolean(res?.hasVendorBatteryPage),
    };
  } catch {
    return null;
  }
}

export async function openAndroidNotificationSettings(): Promise<OpenSettingsResult> {
  if (!isAndroidReminderSettingsAvailable()) {
    return { opened: false, target: 'none' };
  }
  try {
    const res = await ReminderSettingsNative.openNotificationSettings();
    return {
      opened: Boolean(res?.opened),
      target: normalizeOpenTarget(res?.target),
    };
  } catch {
    return { opened: false, target: 'none' };
  }
}

export async function openAndroidReminderChannelSettings(
  channelId: string = REMINDER_CHANNEL_ID
): Promise<OpenSettingsResult> {
  if (!isAndroidReminderSettingsAvailable()) {
    return { opened: false, target: 'none' };
  }
  try {
    const res = await ReminderSettingsNative.openReminderChannelSettings({ channelId });
    return {
      opened: Boolean(res?.opened),
      target: normalizeOpenTarget(res?.target),
    };
  } catch {
    return { opened: false, target: 'none' };
  }
}

export async function openAndroidBatteryOptimizationSettings(
  preferVendorPage = false
): Promise<OpenSettingsResult> {
  if (!isAndroidReminderSettingsAvailable()) {
    return { opened: false, target: 'none' };
  }
  try {
    const res = await ReminderSettingsNative.openBatteryOptimizationSettings({
      preferVendorPage,
    });
    return {
      opened: Boolean(res?.opened),
      target: normalizeOpenTarget(res?.target),
    };
  } catch {
    return { opened: false, target: 'none' };
  }
}

export async function openAndroidAutoStartSettings(): Promise<OpenSettingsResult> {
  if (!isAndroidReminderSettingsAvailable()) {
    return { opened: false, target: 'none' };
  }
  try {
    const res = await ReminderSettingsNative.openAutoStartSettings();
    return {
      opened: Boolean(res?.opened),
      target: normalizeOpenTarget(res?.target),
    };
  } catch {
    return { opened: false, target: 'none' };
  }
}

export async function openAndroidExactAlarmSettings(): Promise<OpenSettingsResult> {
  if (!isAndroidReminderSettingsAvailable()) {
    return { opened: false, target: 'none' };
  }
  try {
    const res = await ReminderSettingsNative.openExactAlarmSettings();
    return {
      opened: Boolean(res?.opened),
      target: normalizeOpenTarget(res?.target),
    };
  } catch {
    return { opened: false, target: 'none' };
  }
}

export async function openAndroidAppDetailsSettings(): Promise<OpenSettingsResult> {
  if (!isAndroidReminderSettingsAvailable()) {
    return { opened: false, target: 'none' };
  }
  try {
    const res = await ReminderSettingsNative.openAppDetailsSettings();
    return {
      opened: Boolean(res?.opened),
      target: normalizeOpenTarget(res?.target),
    };
  } catch {
    return { opened: false, target: 'none' };
  }
}
