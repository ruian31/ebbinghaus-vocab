import Dexie, { type Table } from 'dexie';
import type { ReviewLog, UserSettings, WordItem } from '../types/vocab';
import { clamp, DEFAULT_SETTINGS } from './ebbinghaus';
import {
  generateNonExtractableLocalKey,
  isLocalSealedApiKey,
  sealLocalApiKeyWithKey,
  unsealLocalApiKeyWithKey,
} from './aiCrypto';
import { normalizeAiConfig } from './aiMnemonic';
import { DEFAULT_SHORTCUTS } from './shortcuts';
import { mergeSyncData } from './sync';
import { createSeedData } from '../data/seedWords';

type LocalChangeListener = (options: { immediate: boolean }) => void;
const localChangeListeners = new Set<LocalChangeListener>();

/**
 * 通知云同步模块：本地学习数据已发生变化（用于防抖自动上传或本轮结束后立即上传）
 */
export function notifyLocalDataChanged(options?: { immediate?: boolean }): void {
  const payload = { immediate: Boolean(options?.immediate) };
  for (const listener of localChangeListeners) {
    listener(payload);
  }
}

export function subscribeLocalDataChanged(listener: LocalChangeListener): () => void {
  localChangeListeners.add(listener);
  return () => {
    localChangeListeners.delete(listener);
  };
}

interface MetaRecord {
  key: string;
  value: unknown;
}

export interface CompactDictEntryRecord {
  w: string;
  m: string;
  p?: string;
  s?: string;
  r?: string;
  rs?: string[];
  e?: string;
  ec?: string;
}

export interface CachedDictRecord {
  bookId: string;
  version: string;
  entries: CompactDictEntryRecord[];
  updatedAt: number;
}

class EbbinghausDB extends Dexie {
  words!: Table<WordItem, string>;
  reviewLogs!: Table<ReviewLog, string>;
  meta!: Table<MetaRecord, string>;
  dictCache!: Table<CachedDictRecord, string>;

  constructor() {
    super('EbbinghausVocabDB');
    this.version(1).stores({
      words: 'id, word, status, nextReviewAt, updatedAt',
      reviewLogs: 'id, wordId, reviewedAt, dateKey',
      meta: 'key',
    });
    this.version(2).stores({
      words: 'id, word, status, nextReviewAt, updatedAt',
      reviewLogs: 'id, wordId, reviewedAt, dateKey',
      meta: 'key',
      dictCache: 'bookId, updatedAt',
    });
  }
}

export const db = new EbbinghausDB();

const SETTINGS_KEY = 'user_settings';
const SEEDED_KEY = 'db_seeded_v1';
const LOCAL_AI_DEVICE_KEY_META = 'ai_local_device_key_v1';

let cachedLocalDeviceKey: CryptoKey | null = null;

async function getOrCreateLocalAiDeviceKey(): Promise<CryptoKey | null> {
  if (cachedLocalDeviceKey) return cachedLocalDeviceKey;
  if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
    return null;
  }
  try {
    const existing = await db.meta.get(LOCAL_AI_DEVICE_KEY_META);
    if (existing?.value && typeof CryptoKey !== 'undefined' && existing.value instanceof CryptoKey) {
      cachedLocalDeviceKey = existing.value;
      return cachedLocalDeviceKey;
    }
    const created = await generateNonExtractableLocalKey();
    await db.meta.put({ key: LOCAL_AI_DEVICE_KEY_META, value: created });
    cachedLocalDeviceKey = created;
    return created;
  } catch {
    return null;
  }
}

async function sealAiKeyForStorage(plaintext: string): Promise<string> {
  const cleaned = plaintext.trim();
  if (!cleaned) return '';
  if (isLocalSealedApiKey(cleaned)) return cleaned;
  const key = await getOrCreateLocalAiDeviceKey();
  if (!key) return cleaned;
  try {
    return await sealLocalApiKeyWithKey(cleaned, key);
  } catch {
    return cleaned;
  }
}

async function unsealAiKeyFromStorage(stored: string): Promise<string> {
  const trimmed = stored.trim();
  if (!trimmed) return '';
  if (!isLocalSealedApiKey(trimmed)) return trimmed;
  const key = await getOrCreateLocalAiDeviceKey();
  if (!key) return '';
  try {
    return await unsealLocalApiKeyWithKey(trimmed, key);
  } catch {
    return '';
  }
}

let initPromise: Promise<void> | null = null;

export function ensureInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      const seeded = await db.meta.get(SEEDED_KEY);
      if (!seeded) {
        const count = await db.words.count();
        if (count === 0) {
          const { words, logs } = createSeedData();
          await db.transaction('rw', db.words, db.reviewLogs, db.meta, async () => {
            await db.words.bulkPut(words);
            await db.reviewLogs.bulkPut(logs);
            await db.meta.put({ key: SEEDED_KEY, value: true });
          });
        } else {
          await db.meta.put({ key: SEEDED_KEY, value: true });
        }
      }
    })();
  }
  return initPromise;
}

type LegacySavedSettings = Partial<UserSettings> & {
  dailyNewLimit?: number;
  dailyReviewLimit?: number;
};

function resolveDailyLimit(saved: LegacySavedSettings): number {
  if (typeof saved.dailyLimit === 'number' && Number.isFinite(saved.dailyLimit) && saved.dailyLimit > 0) {
    return clamp(Math.round(saved.dailyLimit), 10, 300);
  }
  const hasLegacyNew = typeof saved.dailyNewLimit === 'number' && Number.isFinite(saved.dailyNewLimit);
  const hasLegacyReview =
    typeof saved.dailyReviewLimit === 'number' && Number.isFinite(saved.dailyReviewLimit);
  if (hasLegacyNew || hasLegacyReview) {
    const legacyNew = hasLegacyNew ? saved.dailyNewLimit! : 20;
    const legacyReview = hasLegacyReview ? saved.dailyReviewLimit! : 80;
    // 旧版默认组合 (20 新词 + 80 复习) 平滑迁移至新版默认 60 词（对应 20 新词上限，节奏自然衔接）
    if (legacyNew === 20 && legacyReview === 80) {
      return DEFAULT_SETTINGS.dailyLimit;
    }
    return clamp(Math.round(legacyNew + legacyReview), 10, 300);
  }
  return DEFAULT_SETTINGS.dailyLimit;
}

export async function loadSettings(): Promise<UserSettings> {
  const row = await db.meta.get(SETTINGS_KEY);
  if (!row || !row.value || typeof row.value !== 'object') {
    return {
      ...DEFAULT_SETTINGS,
      shortcuts: { ...DEFAULT_SHORTCUTS },
      aiConfig: normalizeAiConfig(DEFAULT_SETTINGS.aiConfig),
    };
  }
  const saved = row.value as LegacySavedSettings;
  const { dailyNewLimit: _legacyNew, dailyReviewLimit: _legacyReview, ...restSaved } = saved;
  void _legacyNew;
  void _legacyReview;
  const rawAiConfig = normalizeAiConfig(saved.aiConfig);
  const unsealedApiKey = await unsealAiKeyFromStorage(rawAiConfig.apiKey);

  const merged: UserSettings = {
    ...DEFAULT_SETTINGS,
    ...restSaved,
    dailyLimit: resolveDailyLimit(saved),
    shortcuts: {
      ...DEFAULT_SHORTCUTS,
      ...(saved.shortcuts || {}),
    },
    aiConfig: {
      ...rawAiConfig,
      apiKey: unsealedApiKey,
    },
    aiSyncEnabled: Boolean(saved.aiSyncEnabled),
    aiSyncPassphrase: typeof saved.aiSyncPassphrase === 'string' ? saved.aiSyncPassphrase : '',
    pendingRemoteEncryptedAiConfig: saved.pendingRemoteEncryptedAiConfig ?? null,
  };

  // 若旧版仍以明文存盘，则静默升级为本机不可导出密钥加密存储
  if (rawAiConfig.apiKey && !isLocalSealedApiKey(rawAiConfig.apiKey) && unsealedApiKey) {
    const sealed = await sealAiKeyForStorage(unsealedApiKey);
    if (sealed !== rawAiConfig.apiKey) {
      await db.meta
        .put({
          key: SETTINGS_KEY,
          value: {
            ...merged,
            aiConfig: {
              ...merged.aiConfig,
              apiKey: sealed,
            },
          },
        })
        .catch(() => {});
    }
  }

  // 若本地尚未填过 Supabase 地址与密钥且环境变量已预置，则静默补齐默认端点（不强制开启云同步）
  if (
    DEFAULT_SETTINGS.supabaseUrl &&
    DEFAULT_SETTINGS.supabaseAnonKey &&
    !saved.supabaseUrl?.trim() &&
    !saved.supabaseAnonKey?.trim()
  ) {
    merged.supabaseUrl = DEFAULT_SETTINGS.supabaseUrl;
    merged.supabaseAnonKey = DEFAULT_SETTINGS.supabaseAnonKey;
    merged.supabaseTable = saved.supabaseTable?.trim() || DEFAULT_SETTINGS.supabaseTable;
  }

  if (merged.supabaseProfileId === 'personal-default') {
    merged.supabaseProfileId = DEFAULT_SETTINGS.supabaseProfileId;
  }

  // 老用户如果之前已保存 >=12 位同步口令且未显式选过模式，默认延续口令模式不打断使用
  if (!saved.supabaseAuthMode) {
    merged.supabaseAuthMode =
      merged.supabaseProfileId.trim().length >= 12 ? 'passphrase' : 'account';
  }

  return merged;
}

export async function saveSettings(partial: Partial<UserSettings>): Promise<UserSettings> {
  const current = await loadSettings();
  const next: UserSettings = {
    ...current,
    ...partial,
    aiConfig: normalizeAiConfig(partial.aiConfig ?? current.aiConfig),
  };
  const sealedApiKey = await sealAiKeyForStorage(next.aiConfig.apiKey);
  const toPersist: UserSettings = {
    ...next,
    aiConfig: {
      ...next.aiConfig,
      apiKey: sealedApiKey,
    },
  };
  await db.meta.put({ key: SETTINGS_KEY, value: toPersist });
  try {
    localStorage.setItem('ebbinghaus-theme', next.theme);
  } catch {
    // ignore storage errors
  }
  return next;
}

export async function replaceAllData(
  words: WordItem[],
  reviewLogs: ReviewLog[]
): Promise<void> {
  await db.transaction('rw', db.words, db.reviewLogs, async () => {
    await db.words.clear();
    await db.reviewLogs.clear();
    if (words.length > 0) await db.words.bulkPut(words);
    if (reviewLogs.length > 0) await db.reviewLogs.bulkPut(reviewLogs);
  });
  notifyLocalDataChanged({ immediate: true });
}

/**
 * 事务级安全合并写入：同步网络请求返回时，与本地最新 IndexedDB 再做一次 LWW 合并，
 * 避免后台自动同步期间用户刚刚点击评分的记录被旧快照覆盖；
 * 同时基于 progressResetAt 水位线清理重置前的旧日志，防止历史记录复活。
 */
export async function mergeAndCommitSyncedData(
  syncedWords: WordItem[],
  syncedLogs: ReviewLog[],
  remoteProgressResetAt: number = 0
): Promise<number> {
  let effectiveResetAt = Math.max(0, remoteProgressResetAt || 0);

  await db.transaction('rw', db.words, db.reviewLogs, db.meta, async () => {
    const [freshWords, freshLogs, settingsRow] = await Promise.all([
      db.words.toArray(),
      db.reviewLogs.toArray(),
      db.meta.get(SETTINGS_KEY),
    ]);
    const localResetAt =
      settingsRow && settingsRow.value && typeof settingsRow.value === 'object'
        ? Number((settingsRow.value as Partial<UserSettings>).progressResetAt || 0)
        : 0;

    const merged = mergeSyncData(
      { words: freshWords, reviewLogs: freshLogs, progressResetAt: localResetAt },
      { words: syncedWords, reviewLogs: syncedLogs, progressResetAt: remoteProgressResetAt }
    );
    effectiveResetAt = merged.progressResetAt;

    if (effectiveResetAt > 0) {
      await db.reviewLogs.where('reviewedAt').belowOrEqual(effectiveResetAt).delete();
    }
    if (merged.words.length > 0) await db.words.bulkPut(merged.words);
    if (merged.reviewLogs.length > 0) await db.reviewLogs.bulkPut(merged.reviewLogs);
  });

  return effectiveResetAt;
}

export async function resetLearningProgress(): Promise<number> {
  const now = Date.now();
  await db.transaction('rw', db.words, db.reviewLogs, db.meta, async () => {
    const [all, settingsRow] = await Promise.all([
      db.words.toArray(),
      db.meta.get(SETTINGS_KEY),
    ]);
    const resetWords: WordItem[] = all.map((w) => ({
      ...w,
      stage: 0,
      ease: 1.0,
      stabilityHours: 12,
      nextReviewAt: 0,
      lastReviewedAt: null,
      reviewCount: 0,
      lapseCount: 0,
      inSessionRetry: false,
      retryRemaining: 0,
      retryTarget: 0,
      status: 'new',
      updatedAt: now,
    }));
    if (resetWords.length > 0) {
      await db.words.bulkPut(resetWords);
    }
    await db.reviewLogs.clear();

    const savedSettings =
      settingsRow && settingsRow.value && typeof settingsRow.value === 'object'
        ? (settingsRow.value as LegacySavedSettings)
        : {};
    const { dailyNewLimit: _legacyNew, dailyReviewLimit: _legacyReview, ...restSaved } = savedSettings;
    void _legacyNew;
    void _legacyReview;
    await db.meta.put({
      key: SETTINGS_KEY,
      value: {
        ...DEFAULT_SETTINGS,
        ...restSaved,
        dailyLimit: resolveDailyLimit(savedSettings),
        progressResetAt: now,
      },
    });
  });
  notifyLocalDataChanged({ immediate: true });
  return now;
}
