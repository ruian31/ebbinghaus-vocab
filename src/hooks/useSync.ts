import { useCallback, useEffect, useRef, useState } from 'react';
import type { UserSettings } from '../types/vocab';
import { db, mergeAndCommitSyncedData, subscribeLocalDataChanged } from '../lib/db';
import { MIN_SYNC_KEY_LENGTH, syncWithGist, syncWithSupabase } from '../lib/sync';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error';
type SyncMode = 'manual' | 'startup' | 'auto-push' | 'resume';

const AUTO_SYNC_DEBOUNCE_MS = 4000;
const RESUME_PULL_COOLDOWN_MS = 30_000;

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
  const inFlightRef = useRef(false);
  const pendingResyncRef = useRef(false);
  const dirtyRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const lastCompletedAtRef = useRef<number>(settings.lastSyncedAt ?? 0);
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
    if (settings.lastSyncedAt && settings.lastSyncedAt > lastCompletedAtRef.current) {
      lastCompletedAtRef.current = settings.lastSyncedAt;
    }
    if (status === 'idle' && settings.syncProvider !== 'none' && settings.lastSyncedAt) {
      setStatus('synced');
    }
  }, [settings.syncProvider, settings.lastSyncedAt, status]);

  const runSync = useCallback(
    async (mode: SyncMode): Promise<boolean> => {
      if (settings.syncProvider === 'none') {
        if (mode === 'manual') {
          setErrorMessage('请先在「设置 → 同步与数据」中配置 Supabase 或 GitHub Gist');
          setStatus('error');
        }
        return false;
      }

      if (mode !== 'manual' && !isConfigured) {
        return false;
      }

      if (inFlightRef.current) {
        pendingResyncRef.current = true;
        return false;
      }

      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      inFlightRef.current = true;
      dirtyRef.current = false;
      setStatus('syncing');
      if (mode === 'manual') {
        setErrorMessage(null);
      }

      let ok = false;
      try {
        const [words, reviewLogs] = await Promise.all([
          db.words.toArray(),
          db.reviewLogs.toArray(),
        ]);

        if (settings.syncProvider === 'supabase') {
          const res = await syncWithSupabase(settings, { words, reviewLogs });
          await mergeAndCommitSyncedData(res.words, res.reviewLogs);
          await updateSettings({ lastSyncedAt: res.syncedAt });
          lastCompletedAtRef.current = res.syncedAt;
        } else if (settings.syncProvider === 'gist') {
          const res = await syncWithGist(settings, { words, reviewLogs });
          await mergeAndCommitSyncedData(res.words, res.reviewLogs);
          await updateSettings({
            lastSyncedAt: res.syncedAt,
            gistId: res.gistId,
          });
          lastCompletedAtRef.current = res.syncedAt;
        }

        // 背词过程中的后台推送不重置当前卡片队列；仅启动/手动/回前台时刷新队列
        if (mode !== 'auto-push') {
          onSyncedRef.current?.();
        }
        setErrorMessage(null);
        setStatus('synced');
        ok = true;
      } catch (err) {
        dirtyRef.current = true;
        setStatus('error');
        setErrorMessage(err instanceof Error ? err.message : '同步失败，请检查网络或配置');
      } finally {
        inFlightRef.current = false;
      }

      if (pendingResyncRef.current) {
        pendingResyncRef.current = false;
        void runSync('auto-push');
      }

      return ok;
    },
    [settings, isConfigured, updateSettings]
  );

  const triggerSync = useCallback(() => runSync('manual'), [runSync]);

  // 1. 启动后自动同步一次，保证手机/电脑打开即自动拉取最新学习进度
  useEffect(() => {
    if (!options?.autoSyncReady || !isConfigured || autoSyncedRef.current) return;
    autoSyncedRef.current = true;
    void runSync('startup');
  }, [options?.autoSyncReady, isConfigured, runSync]);

  // 2. 背词、改助记、编辑词库后：4 秒防抖自动静默上传；本轮背完最后一个词时立即上传
  useEffect(() => {
    if (!isConfigured) return;

    const unsubscribe = subscribeLocalDataChanged(({ immediate }) => {
      dirtyRef.current = true;
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      if (immediate) {
        void runSync('auto-push');
      } else {
        debounceTimerRef.current = window.setTimeout(() => {
          debounceTimerRef.current = null;
          void runSync('auto-push');
        }, AUTO_SYNC_DEBOUNCE_MS);
      }
    });

    return () => {
      unsubscribe();
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [isConfigured, runSync]);

  // 3. 切后台/锁屏时若还有未上传进度立即同步；切回前台超过 30 秒自动拉取远端进度；断网恢复自动补传
  useEffect(() => {
    if (!isConfigured) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (dirtyRef.current) {
          void runSync('auto-push');
        }
      } else if (document.visibilityState === 'visible') {
        const elapsed = Date.now() - lastCompletedAtRef.current;
        if (dirtyRef.current || elapsed >= RESUME_PULL_COOLDOWN_MS) {
          void runSync('resume');
        }
      }
    };

    const handleOnline = () => {
      if (dirtyRef.current) {
        void runSync('auto-push');
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
    };
  }, [isConfigured, runSync]);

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
