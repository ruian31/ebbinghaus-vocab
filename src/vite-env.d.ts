/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface EbbinghausDesktopPrefs {
  closeToTray: boolean;
  launchAtLogin: boolean;
}

interface EbbinghausDesktopBridge {
  readonly isElectron: true;
  readonly platform: string;
  getAppVersion: () => Promise<string>;
  getPrefs: () => Promise<EbbinghausDesktopPrefs>;
  updatePrefs: (partial: Partial<EbbinghausDesktopPrefs>) => Promise<EbbinghausDesktopPrefs>;
  showWindow: () => Promise<void>;
  hideToTray: () => Promise<void>;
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
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
