/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_SUPABASE_TABLE?: string;
  readonly VITE_SUPABASE_PROFILE_ID?: string;
  readonly VITE_DICT_REMOTE_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
