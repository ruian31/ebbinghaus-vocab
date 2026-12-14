import { useCallback, useState } from 'react';
import type { UserSettings } from '../types/vocab';
import { db, replaceAllData } from '../lib/db';
import { syncWithGist, syncWithSupabase } from '../lib/sync';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

export function useSync(
  settings: UserSettings,
  updateSettings: (partial: Partial<UserSettings>) => Promise<UserSettings>
) {
  const [status, setStatus] = useState<SyncStatus>(
    settings.syncProvider !== 'none' && settings.lastSyncedAt ? 'synced' : 'idle'
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isConfigured =
    (settings.syncProvider === 'supabase' &&
      Boolean(settings.supabaseUrl.trim() && settings.supabaseAnonKey.trim())) ||
    (settings.syncProvider === 'gist' && Boolean(settings.gistToken.trim()));

  const triggerSync = useCallback(async () => {
    if (settings.syncProvider === 'none') {
      setErrorMessage('请先在「同步设置」中配置 Supabase 或 GitHub Gist');
      setStatus('error');
      return false;
    }

    setStatus('syncing');
    setErrorMessage(null);

    try {
      const [words, reviewLogs] = await Promise.all([
        db.words.toArray(),
        db.reviewLogs.toArray(),
      ]);

      if (settings.syncProvider === 'supabase') {
        const res = await syncWithSupabase(settings, { words, reviewLogs });
        await replaceAllData(res.words, res.reviewLogs);
        await updateSettings({ lastSyncedAt: res.syncedAt });
      } else if (settings.syncProvider === 'gist') {
        const res = await syncWithGist(settings, { words, reviewLogs });
        await replaceAllData(res.words, res.reviewLogs);
        await updateSettings({
          lastSyncedAt: res.syncedAt,
          gistId: res.gistId,
        });
      }

      setStatus('synced');
      return true;
    } catch (err) {
      setStatus('error');
      setErrorMessage(err instanceof Error ? err.message : '同步失败，请检查网络或配置');
      return false;
    }
  }, [settings, updateSettings]);

  const providerLabel =
    settings.syncProvider === 'supabase'
      ? 'Supabase'
      : settings.syncProvider === 'gist'
      ? 'GitHub Gist'
      : '本地离线';

  return {
    status,
    errorMessage,
    isConfigured,
    providerLabel,
    triggerSync,
  };
}
