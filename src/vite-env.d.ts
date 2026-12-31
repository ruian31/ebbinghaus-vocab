/// <reference types="vite/client" />

declare const __APP_VERSION__: string;
declare const __APP_NATIVE_API_VERSION__: number;

interface EbbinghausDesktopPrefs {
  closeToTray: boolean;
  launchAtLogin: boolean;
}

type DesktopUpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'error';

type DesktopUpdateMode = 'electron-auto' | 'electron-direct';

interface DesktopUpdateProgress {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

interface DesktopUpdateReleasePayload {
  version: string;
  tagName: string;
  name: string;
  notes: string;
  publishedAt: string;
  htmlUrl: string;
  assetName?: string;
  assetSize?: number;
  assetUrl?: string;
}

interface DesktopUpdateState {
  status: DesktopUpdateStatus;
  mode: DesktopUpdateMode;
  currentVersion: string;
  platform: string;
  isPackaged: boolean;
  userInitiated?: boolean;
  release: DesktopUpdateReleasePayload | null;
  progress: DesktopUpdateProgress | null;
  downloadedFilePath: string | null;
  errorMessage: string | null;
}

interface EbbinghausDesktopUpdaterBridge {
  getState: () => Promise<DesktopUpdateState>;
  check: (options?: { forceRefresh?: boolean; userInitiated?: boolean }) => Promise<DesktopUpdateState>;
  download: () => Promise<DesktopUpdateState>;
  cancelDownload: () => Promise<DesktopUpdateState>;
  installAndRestart: () => Promise<{ ok: boolean; error?: string }>;
  openDownloadedFile: () => Promise<{ ok: boolean; error?: string }>;
  showDownloadedInFolder: () => Promise<{ ok: boolean }>;
  onStateChange: (listener: (state: DesktopUpdateState) => void) => () => void;
}

interface DesktopOtaState {
  supported: boolean;
  platform: 'electron' | 'android' | 'web';
  nativeVersion: string;
  nativeApiVersion: number;
  builtInBundleHash: string | null;
  builtInBundleVersion: string | null;
  currentBundleHash: string | null;
  currentBundleVersion: string | null;
  pendingBundleHash: string | null;
  pendingBundleVersion: string | null;
  isUsingOta: boolean;
  rolledBackFrom: string | null;
  lastCheckedAt: number | null;
}

interface DesktopOtaManifestSummary {
  bundleVersion: string;
  bundleHash: string;
  minNativeVersion: string;
  nativeApiVersion: number;
  size?: number;
  publishedAt?: string;
  notes?: string[];
}

interface DesktopOtaCheckResult {
  status: 'up-to-date' | 'ready' | 'requires-native-update' | 'error';
  manifest?: DesktopOtaManifestSummary;
  errorMessage?: string;
  state?: DesktopOtaState;
}

interface EbbinghausDesktopOtaBridge {
  getState: () => Promise<DesktopOtaState | null>;
  checkAndDownload: (options?: {
    manifestUrl?: string;
    force?: boolean;
  }) => Promise<DesktopOtaCheckResult>;
  applyNow: () => Promise<{ ok: boolean; error?: string; state?: DesktopOtaState }>;
  confirmReady: () => Promise<DesktopOtaState | null>;
  rollbackToBuiltIn: () => Promise<{ ok: boolean; error?: string; state?: DesktopOtaState }>;
}

interface EbbinghausDesktopBridge {
  readonly isElectron: true;
  readonly platform: string;
  getAppVersion: () => Promise<string>;
  getPrefs: () => Promise<EbbinghausDesktopPrefs>;
  updatePrefs: (partial: Partial<EbbinghausDesktopPrefs>) => Promise<EbbinghausDesktopPrefs>;
  showWindow: () => Promise<void>;
  hideToTray: () => Promise<void>;
  updater?: EbbinghausDesktopUpdaterBridge;
  ota?: EbbinghausDesktopOtaBridge;
}

interface Window {
  ebbinghausDesktop?: EbbinghausDesktopBridge;
}

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_SUPABASE_TABLE?: string;
  readonly VITE_SUPABASE_PROFILE_ID?: string;
  readonly VITE_DICT_REMOTE_BASE_URL?: string;
  readonly VITE_ANDROID_APK_URL?: string;
  readonly VITE_SITE_URL?: string;
  readonly VITE_OTA_MANIFEST_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
