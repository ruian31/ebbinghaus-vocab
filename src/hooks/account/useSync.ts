import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { EncryptedAiConfigBlob, UserSettings } from '../../types/vocab';
import {
  type AiConfigKeySource,
  decryptAiConfig,
  encryptAiConfig,
  isAiConfigReady,
  loadAccountVaultSecret,
  MIN_AI_SYNC_PASSPHRASE_LENGTH,
  normalizeAiConfig,
} from '../../lib/ai';
import {
  clearLastLocalMutationAt,
  db,
  getLastLocalMutationAt,
  loadPlacementResult,
  loadSettings,
  loadSyncOwnerKey,
  loadWordRootAnalyses,
  mergeAndCommitSyncedData,
  replaceLocalWithSyncedData,
  savePlacementResult,
  saveSyncOwnerKey,
  saveWordRootAnalyses,
  subscribeLocalDataChanged,
} from '../../lib/storage/db';
import { DEFAULT_SETTINGS } from '../../lib/learning/ebbinghaus';
import type { AuthSessionOrigin } from './useSupabaseAuth';
import {
  downloadMissingSyncedBooks,
  parseActiveBookIds,
  reconcileRemovedBooksAndFindMissing,
} from '../../lib/dicts/dictLoader';
import { areActiveBookUnitsEqual } from '../../lib/dicts/bookUnits';
import { getSupabaseClient } from '../../lib/storage/supabaseClient';
import { subscribeNativeAppStateChange } from '../../lib/platform/native';
import {
  MIN_SYNC_KEY_LENGTH,
  type SyncResult,
  syncWithGist,
  syncWithSupabase,
  syncWithSupabaseAccount,
} from '../../lib/storage/sync';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error';
export interface SyncRunOutcome {
  ok: boolean;
  alreadySyncing?: boolean;
  error?: string;
}
type SyncMode = 'manual' | 'startup' | 'auto-push' | 'resume';

const AUTO_SYNC_DEBOUNCE_MS = 4000;
const RESUME_PULL_COOLDOWN_MS = 30_000;
const AUTH_SESSION_TIMEOUT_MS = 8000;

async function resolveLatestSessionWithTimeout(
  promise: Promise<{ data: { session: Session | null } }>,
  fallback: Session | null
): Promise<Session | null> {
  let timer: number | null = null;
  try {
    const timeout = new Promise<null>((resolve) => {
      timer = window.setTimeout(() => resolve(null), AUTH_SESSION_TIMEOUT_MS);
    });
    const res = await Promise.race([promise, timeout]);
    return res ? res.data.session ?? fallback : fallback;
  } catch {
    return fallback;
  } finally {
    if (timer !== null) {
      window.clearTimeout(timer);
    }
  }
}

function resolveAiSyncSecret(
  settings: UserSettings,
  accountUserId?: string | null
): { secret: string; keySource: AiConfigKeySource } | null {
  if (settings.syncProvider === 'supabase') {
    const mode = settings.supabaseAuthMode || 'account';
    if (mode === 'passphrase') {
      const key = settings.supabaseProfileId.trim();
      return key.length >= MIN_SYNC_KEY_LENGTH
        ? { secret: key, keySource: 'passphrase' }
        : null;
    }
    const accountSecret = loadAccountVaultSecret(accountUserId);
    if (accountSecret) {
      return { secret: accountSecret, keySource: 'account' };
    }
  } else if (settings.syncProvider === 'gist') {
    const token = settings.gistToken.trim();
    if (token.length >= MIN_AI_SYNC_PASSPHRASE_LENGTH) {
      return { secret: token, keySource: 'gist' };
    }
  }

  // 兼容旧版自定义口令
  const legacyCustom = (settings.aiSyncPassphrase || '').trim();
  if (legacyCustom.length >= MIN_AI_SYNC_PASSPHRASE_LENGTH) {
    return {
      secret: legacyCustom,
      keySource: 'custom',
    };
  }
  return null;
}

interface UseSyncOptions {
  /** 应用与设置均初始化完成后，启动时自动静默同步一次 */
  autoSyncReady?: boolean;
  /** Supabase 用户名登录会话（仅 account 模式使用） */
  authSession?: Session | null;
  /** 当前账号会话来源，用于区分冷启动恢复旧会话与本次新登录/注册 */
  authSessionOrigin?: AuthSessionOrigin;
  /** 同步写入本地数据库后回调（用于刷新学习队列等视图；force 表示需强制重置当前加练队列） */
  onSynced?: (options?: { force?: boolean }) => void;
}

export function useSync(
  settings: UserSettings,
  updateSettings: (partial: Partial<UserSettings>) => Promise<UserSettings>,
  options?: UseSyncOptions
) {
  const authSession = options?.authSession ?? null;
  const authSessionOrigin = options?.authSessionOrigin ?? null;
  const authMode = settings.supabaseAuthMode || 'account';

  const [status, setStatus] = useState<SyncStatus>(
    settings.syncProvider !== 'none' && settings.lastSyncedAt ? 'synced' : 'idle'
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const autoSyncedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef(false);
  const inFlightPromiseRef = useRef<Promise<SyncRunOutcome> | null>(null);
  const pendingResyncRef = useRef(false);
  const dirtyRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const lastCompletedAtRef = useRef<number>(settings.lastSyncedAt ?? 0);
  const mountedRef = useRef(true);
  const onSyncedRef = useRef(options?.onSynced);
  onSyncedRef.current = options?.onSynced;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const hasSupabaseEndpoint = Boolean(
    settings.supabaseUrl.trim() && settings.supabaseAnonKey.trim()
  );

  const isConfigured =
    (settings.syncProvider === 'supabase' &&
      hasSupabaseEndpoint &&
      (authMode === 'account'
        ? Boolean(authSession?.access_token && authSession?.user?.id)
        : settings.supabaseProfileId.trim().length >= MIN_SYNC_KEY_LENGTH)) ||
    (settings.syncProvider === 'gist' && Boolean(settings.gistToken.trim()));

  useEffect(() => {
    if (settings.lastSyncedAt && settings.lastSyncedAt > lastCompletedAtRef.current) {
      lastCompletedAtRef.current = settings.lastSyncedAt;
    }
    if (status === 'idle' && isConfigured && settings.lastSyncedAt) {
      setStatus('synced');
    } else if (!isConfigured && status === 'synced') {
      setStatus('idle');
    }
  }, [isConfigured, settings.lastSyncedAt, status]);

  const runSync = useCallback(
    async (mode: SyncMode): Promise<SyncRunOutcome> => {
      if (settings.syncProvider === 'none') {
        const msg = '请先在「设置 → 同步数据」中配置 Supabase 或 GitHub Gist';
        if (mode === 'manual') {
          setErrorMessage(msg);
          setStatus('error');
        }
        return { ok: false, error: msg };
      }

      if (mode !== 'manual' && !isConfigured) {
        return { ok: false };
      }

      if (inFlightRef.current) {
        // 手动重复点击不追加二次排队，避免连续转两倍时间；后台自动同步仍保留补传
        if (mode !== 'manual') {
          pendingResyncRef.current = true;
        }
        return { ok: false, alreadySyncing: true };
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const msg = '当前设备处于离线状态，无法连接云端';
        dirtyRef.current = true;
        if (mode === 'manual') {
          setErrorMessage(msg);
          setStatus('error');
        }
        return { ok: false, error: msg };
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

      const executeSync = async (): Promise<SyncRunOutcome> => {
        let outcome: SyncRunOutcome = { ok: false };
        try {
          const [
            words,
            reviewLogs,
            freshSettings,
            localPlacementResult,
            localWordRootAnalyses,
            localOwnerKey,
          ] = await Promise.all([
            db.words.toArray(),
            db.reviewLogs.toArray(),
            loadSettings(),
            loadPlacementResult(),
            loadWordRootAnalyses(),
            loadSyncOwnerKey(),
          ]);

          const effectiveSettings: UserSettings = {
            ...settings,
            installedBookIds: freshSettings.installedBookIds,
            activeBookId: freshSettings.activeBookId,
            activeBookUnits: freshSettings.activeBookUnits,
            bookStateUpdatedAt: freshSettings.bookStateUpdatedAt,
            progressResetAt: freshSettings.progressResetAt,
            lastSyncedAt: freshSettings.lastSyncedAt,
            aiConfig: freshSettings.aiConfig,
            aiSyncEnabled: freshSettings.aiSyncEnabled,
            aiSyncPassphrase: freshSettings.aiSyncPassphrase,
            pendingRemoteEncryptedAiConfig: freshSettings.pendingRemoteEncryptedAiConfig,
          };

          let latestAccountSession: Session | null = authSession;
          if (effectiveSettings.syncProvider === 'supabase' && authMode === 'account') {
            const client = getSupabaseClient(
              effectiveSettings.supabaseUrl,
              effectiveSettings.supabaseAnonKey
            );
            latestAccountSession = client
              ? await resolveLatestSessionWithTimeout(client.auth.getSession(), authSession)
              : authSession;
          }
          const activeAccountUserId = latestAccountSession?.user?.id ?? null;

          let localEncryptedAiConfig: EncryptedAiConfigBlob | null =
            effectiveSettings.pendingRemoteEncryptedAiConfig ?? null;
          const aiSecret = resolveAiSyncSecret(effectiveSettings, activeAccountUserId);
          if (
            effectiveSettings.aiSyncEnabled &&
            isAiConfigReady(effectiveSettings.aiConfig) &&
            aiSecret
          ) {
            try {
              localEncryptedAiConfig = await encryptAiConfig(
                effectiveSettings.aiConfig,
                aiSecret.secret,
                aiSecret.keySource
              );
            } catch {
              // 若加密失败则不阻断主学习进度同步
            }
          }

          const localSnapshot = {
            words,
            reviewLogs,
            progressResetAt: effectiveSettings.progressResetAt,
            encryptedAiConfig: localEncryptedAiConfig,
            placementResult: localPlacementResult,
            wordRootAnalyses: localWordRootAnalyses,
          };

          let syncResult: SyncResult | null = null;
          let nextGistId: string | undefined;

          if (effectiveSettings.syncProvider === 'supabase') {
            if (authMode === 'account') {
              if (!latestAccountSession?.access_token || !latestAccountSession.user?.id) {
                throw new Error('请先在「设置 → 同步与数据」登录用户名后再同步');
              }
              syncResult = await syncWithSupabaseAccount(
                effectiveSettings,
                localSnapshot,
                {
                  accessToken: latestAccountSession.access_token,
                  userId: latestAccountSession.user.id,
                },
                {
                  localOwnerKey,
                  isExistingSessionBootstrap: authSessionOrigin === 'bootstrap',
                }
              );
            } else {
              syncResult = await syncWithSupabase(effectiveSettings, localSnapshot);
            }
          } else if (effectiveSettings.syncProvider === 'gist') {
            const gistRes = await syncWithGist(effectiveSettings, localSnapshot);
            syncResult = gistRes;
            nextGistId = gistRes.gistId;
          }

          if (syncResult) {
            const isRemoteTakeover = Boolean(syncResult.replacedLocal);
            const effectiveResetAt = isRemoteTakeover
              ? await replaceLocalWithSyncedData(
                  syncResult.words,
                  syncResult.reviewLogs,
                  syncResult.progressResetAt
                )
              : await mergeAndCommitSyncedData(
                  syncResult.words,
                  syncResult.reviewLogs,
                  syncResult.progressResetAt
                );

            if (isRemoteTakeover) {
              await savePlacementResult(syncResult.placementResult ?? null, { notifySync: false });
              await saveWordRootAnalyses(syncResult.wordRootAnalyses ?? {}, {
                notifySync: false,
                replace: true,
              });
            } else {
              // 同步最新选书测验结果（按 testedAt LWW，避免循环触发再次上传）
              if (
                syncResult.placementResult &&
                (!localPlacementResult ||
                  syncResult.placementResult.testedAt > localPlacementResult.testedAt)
              ) {
                await savePlacementResult(syncResult.placementResult, { notifySync: false });
              }

              // 同步独立缓存的 AI 词根词缀拆解结果（按单词 LWW 合并，不触发重复上传）
              if (
                syncResult.wordRootAnalyses &&
                Object.keys(syncResult.wordRootAnalyses).length > 0
              ) {
                await saveWordRootAnalyses(syncResult.wordRootAnalyses, { notifySync: false });
              }
            }

            if (effectiveSettings.syncProvider === 'supabase' && authMode === 'account' && activeAccountUserId) {
              await saveSyncOwnerKey(`account:${activeAccountUserId}`);
            }

            const { removedIds, missingIds } = await reconcileRemovedBooksAndFindMissing(
              isRemoteTakeover ? ['starter-core'] : effectiveSettings.installedBookIds,
              syncResult.installedBookIds
            );

            const settingsPatch: Partial<UserSettings> = {
              lastSyncedAt: syncResult.syncedAt,
              installedBookIds: syncResult.installedBookIds,
              activeBookId: syncResult.activeBookId,
              activeBookUnits: syncResult.activeBookUnits ?? {},
              bookStateUpdatedAt: syncResult.bookStateUpdatedAt,
              progressResetAt: effectiveResetAt,
            };
            if (nextGistId !== undefined) {
              settingsPatch.gistId = nextGistId;
            }

            // 若云端返回了更新版本的加密 AI 配置（或切换账号接管），按当前登录/口令/Gist 密钥全自动解密
            const remoteEncAi = syncResult.encryptedAiConfig;
            const localAiUpdatedAt = effectiveSettings.aiConfig.updatedAt || 0;
            const shouldApplyRemoteAi =
              Boolean(remoteEncAi) &&
              (isRemoteTakeover || (remoteEncAi?.updatedAt ?? 0) > localAiUpdatedAt);

            if (shouldApplyRemoteAi && remoteEncAi) {
              const candidateSecrets: string[] = [];
              const accountSecret = loadAccountVaultSecret(activeAccountUserId);
              if (accountSecret) candidateSecrets.push(accountSecret);
              if (effectiveSettings.supabaseProfileId.trim().length >= MIN_SYNC_KEY_LENGTH) {
                candidateSecrets.push(effectiveSettings.supabaseProfileId.trim());
              }
              if (effectiveSettings.gistToken.trim().length >= MIN_AI_SYNC_PASSPHRASE_LENGTH) {
                candidateSecrets.push(effectiveSettings.gistToken.trim());
              }
              if (effectiveSettings.aiSyncPassphrase.trim().length >= MIN_AI_SYNC_PASSPHRASE_LENGTH) {
                candidateSecrets.push(effectiveSettings.aiSyncPassphrase.trim());
              }

              let unlocked = false;
              for (const candidate of candidateSecrets) {
                try {
                  const decrypted = await decryptAiConfig(remoteEncAi, candidate);
                  settingsPatch.aiConfig = normalizeAiConfig(decrypted);
                  settingsPatch.aiSyncEnabled = true;
                  settingsPatch.pendingRemoteEncryptedAiConfig = null;
                  unlocked = true;
                  break;
                } catch {
                  // 继续尝试下一个候选密钥
                }
              }
              if (!unlocked) {
                settingsPatch.pendingRemoteEncryptedAiConfig = remoteEncAi;
              }
            } else if (isRemoteTakeover) {
              settingsPatch.pendingRemoteEncryptedAiConfig = null;
              if (effectiveSettings.aiSyncEnabled) {
                settingsPatch.aiConfig = normalizeAiConfig(DEFAULT_SETTINGS.aiConfig);
                settingsPatch.aiSyncEnabled = false;
              }
            } else if (
              effectiveSettings.pendingRemoteEncryptedAiConfig &&
              (!remoteEncAi || localAiUpdatedAt >= remoteEncAi.updatedAt)
            ) {
              settingsPatch.pendingRemoteEncryptedAiConfig = null;
            }

            await updateSettings(settingsPatch);
            lastCompletedAtRef.current = syncResult.syncedAt;
            if (!dirtyRef.current && !pendingResyncRef.current) {
              clearLastLocalMutationAt();
            }

            const activeIds = parseActiveBookIds(effectiveSettings.activeBookId);
            const activeBookAffectedByRemoval =
              removedIds.length > 0 &&
              (!activeIds || activeIds.some((id) => removedIds.includes(id)));

            const unitsChanged = !areActiveBookUnitsEqual(
              syncResult.activeBookUnits,
              effectiveSettings.activeBookUnits
            );

            const stateChanged =
              isRemoteTakeover ||
              syncResult.activeBookId !== effectiveSettings.activeBookId ||
              unitsChanged ||
              effectiveResetAt > (effectiveSettings.progressResetAt || 0) ||
              removedIds.length > 0;

            const forceRefreshQueue =
              isRemoteTakeover ||
              syncResult.activeBookId !== effectiveSettings.activeBookId ||
              unitsChanged ||
              effectiveResetAt > (effectiveSettings.progressResetAt || 0) ||
              activeBookAffectedByRemoval;

            // 背词过程中的后台推送不重置当前卡片队列；启动/手动/回前台或词书/重置/账号接管时刷新队列
            if (mode !== 'auto-push' || stateChanged) {
              onSyncedRef.current?.({ force: forceRefreshQueue });
            }

            // 后台静默补齐本机缺失的远端已选词书，下载完成后刷新待学队列
            if (missingIds.length > 0) {
              void downloadMissingSyncedBooks(missingIds).then((installed) => {
                if (mountedRef.current && installed.length > 0) {
                  onSyncedRef.current?.({ force: isRemoteTakeover });
                }
              });
            }
          }

          setErrorMessage(null);
          setStatus('synced');
          outcome = { ok: true };
        } catch (err) {
          const message = err instanceof Error ? err.message : '同步失败，请检查网络或配置';
          dirtyRef.current = true;
          setStatus('error');
          setErrorMessage(message);
          outcome = { ok: false, error: message };
        } finally {
          inFlightRef.current = false;
          inFlightPromiseRef.current = null;
        }

        if (pendingResyncRef.current) {
          pendingResyncRef.current = false;
          void runSync('auto-push');
        }

        return outcome;
      };

      const task = executeSync();
      inFlightPromiseRef.current = task;
      return task;
    },
    [settings, authMode, authSession, authSessionOrigin, isConfigured, updateSettings]
  );

  const runSyncRef = useRef(runSync);
  runSyncRef.current = runSync;

  const triggerManualSync = useCallback(() => runSyncRef.current('manual'), []);
  const triggerSync = useCallback(async () => (await runSyncRef.current('manual')).ok, []);

  // 1. 启动完成或刚完成用户名登录时，自动静默同步一次
  const syncIdentityKey =
    settings.syncProvider === 'supabase'
      ? authMode === 'account'
        ? authSession?.user?.id
          ? `account:${authSession.user.id}`
          : null
        : settings.supabaseProfileId.trim().length >= MIN_SYNC_KEY_LENGTH
        ? `passphrase:${settings.supabaseProfileId.trim()}`
        : null
      : settings.syncProvider === 'gist' && settings.gistToken.trim()
      ? `gist:${settings.gistId || 'new'}`
      : null;

  useEffect(() => {
    if (!options?.autoSyncReady || !isConfigured || !syncIdentityKey) return;
    if (autoSyncedKeyRef.current === syncIdentityKey) return;
    autoSyncedKeyRef.current = syncIdentityKey;
    void runSyncRef.current('startup');
  }, [options?.autoSyncReady, isConfigured, syncIdentityKey]);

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
        void runSyncRef.current('auto-push');
      } else {
        debounceTimerRef.current = window.setTimeout(() => {
          debounceTimerRef.current = null;
          void runSyncRef.current('auto-push');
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
  }, [isConfigured]);

  // 3. 切后台/锁屏时若还有未上传进度立即同步；切回前台超过 30 秒自动拉取远端进度；断网恢复自动补传
  useEffect(() => {
    if (!isConfigured) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (dirtyRef.current) {
          void runSyncRef.current('auto-push');
        }
      } else if (document.visibilityState === 'visible') {
        const elapsed = Date.now() - lastCompletedAtRef.current;
        if (dirtyRef.current || elapsed >= RESUME_PULL_COOLDOWN_MS) {
          void runSyncRef.current('resume');
        }
      }
    };

    const handleOnline = () => {
      if (dirtyRef.current) {
        void runSyncRef.current('auto-push');
      }
    };

    const unsubscribeNativeState = subscribeNativeAppStateChange((isActive) => {
      if (!isActive) {
        if (dirtyRef.current) {
          void runSyncRef.current('auto-push');
        }
      } else {
        const elapsed = Date.now() - lastCompletedAtRef.current;
        if (dirtyRef.current || elapsed >= RESUME_PULL_COOLDOWN_MS) {
          void runSyncRef.current('resume');
        }
      }
    });

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);
    return () => {
      unsubscribeNativeState();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
    };
  }, [isConfigured]);

  const providerLabel =
    settings.syncProvider === 'supabase'
      ? settings.developerMode
        ? 'Supabase'
        : '云端'
      : settings.syncProvider === 'gist'
      ? 'GitHub Gist'
      : '本地离线';

  const flushBeforeSignOut = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    if (!isConfigured || settings.syncProvider !== 'supabase' || authMode !== 'account') {
      return { ok: true };
    }

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    if (inFlightPromiseRef.current) {
      await inFlightPromiseRef.current.catch(() => undefined);
    }

    const currentAccountKey = authSession?.user?.id ? `account:${authSession.user.id}` : null;
    const localOwnerKey = await loadSyncOwnerKey();
    const isForeignLocalData = Boolean(
      localOwnerKey && currentAccountKey && localOwnerKey !== currentAccountKey
    );

    const lastMutationAt = getLastLocalMutationAt();
    const syncedAt = Math.max(lastCompletedAtRef.current, settings.lastSyncedAt ?? 0);
    const hadPendingLocalChanges =
      !isForeignLocalData &&
      (dirtyRef.current || pendingResyncRef.current || (lastMutationAt > 0 && lastMutationAt > syncedAt));

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (!hadPendingLocalChanges) {
        return { ok: true };
      }
      return {
        ok: false,
        error: '当前处于离线状态且有未同步的学习进度，请联网同步后再退出，以免丢失进度',
      };
    }

    if (hadPendingLocalChanges || !syncedAt) {
      const res = await runSyncRef.current('auto-push');
      if (res.ok) {
        return { ok: true };
      }
      if (!hadPendingLocalChanges) {
        dirtyRef.current = false;
        return { ok: true };
      }
      return {
        ok: false,
        error: res.error
          ? `退出前同步失败（${res.error}），已中止退出以保护未上传的学习进度`
          : '退出前同步失败，已中止退出以保护未上传的学习进度',
      };
    }

    return { ok: true };
  }, [isConfigured, settings.syncProvider, settings.lastSyncedAt, authMode, authSession?.user?.id]);

  const resetSyncStateAfterSignOut = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    pendingResyncRef.current = false;
    dirtyRef.current = false;
    autoSyncedKeyRef.current = null;
    lastCompletedAtRef.current = 0;
    setErrorMessage(null);
    setStatus('idle');
  }, []);

  return {
    status,
    errorMessage,
    isConfigured,
    providerLabel,
    triggerSync,
    triggerManualSync,
    flushBeforeSignOut,
    resetSyncStateAfterSignOut,
  };
}
