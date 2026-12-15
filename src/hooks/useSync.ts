import { useCallback, useEffect, useRef, useState } from 'react';
import type { UserSettings } from '../types/vocab';
import { db, replaceAllData } from '../lib/db';
import { MIN_SYNC_KEY_LENGTH, syncWithGist, syncWithSupabase } from '../lib/sync';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

interface UseSyncOptions {
  /** 应用与设置均初始化完成后，启动时自动静默同步一次 */
  autoSyncReady?: boolean;
  /** 同步写入本地数据库后回调（用于刷新学习队列等视图） */
  onSynced?: () => void;
}

export function useSync(
  settings: UserSettings,
  updateSettings: (partial: Partial<UserSettings>) => Promise<UserSettings>,
  options?: UseSyncOptions
) {
  const [status, setStatus] = useState<SyncStatus>(
    settings.syncProvider !== 'none' && settings.lastSyncedAt ? 'synced' : 'idle'
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const autoSyncedRef = useRef(false);
  const onSyncedRef = useRef(options?.onSynced);
  onSyncedRef.current = options?.onSynced;

  const isConfigured =
    (settings.syncProvider === 'supabase' &&
      Boolean(
        settings.supabaseUrl.trim() &&
          settings.supabaseAnonKey.trim() &&
          settings.supabaseProfileId.trim().length >= MIN_SYNC_KEY_LENGTH
      )) ||
    (settings.syncProvider === 'gist' && Boolean(settings.gistToken.trim()));

  useEffect(() => {
    if (status === 'idle' && settings.syncProvider !== 'none' && settings.lastSyncedAt) {
      setStatus('synced');
    }
  }, [settings.syncProvider, settings.lastSyncedAt, status]);

  const triggerSync = useCallback(async () => {
    if (settings.syncProvider === 'none') {
      setErrorMessage('请先在「设置 → 同步与数据」中配置 Supabase 或 GitHub Gist');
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

      onSyncedRef.current?.();
      setStatus('synced');
      return true;
    } catch (err) {
      setStatus('error');
      setErrorMessage(err instanceof Error ? err.message : '同步失败，请检查网络或配置');
      return false;
    }
  }, [settings, updateSettings]);

  // 启动后自动同步一次，保证手机/电脑打开即自动拉取最新学习进度
  useEffect(() => {
    if (!options?.autoSyncReady || !isConfigured || autoSyncedRef.current) return;
    autoSyncedRef.current = true;
    void triggerSync();
  }, [options?.autoSyncReady, isConfigured, triggerSync]);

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
