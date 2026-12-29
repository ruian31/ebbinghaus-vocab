import Dexie, { type Table } from 'dexie';
import type {
  PlacementResult,
  ReviewLog,
  SavedWordRootAnalysis,
  UserSettings,
  WordItem,
  WordRootCacheMap,
} from '../../types/vocab';
import { clamp, DEFAULT_SETTINGS } from '../learning/ebbinghaus';
import {
  generateNonExtractableLocalKey,
  isLocalSealedApiKey,
  normalizeAiConfig,
  sealLocalApiKeyWithKey,
  unsealLocalApiKeyWithKey,
} from '../ai';
import { isValidPlacementResult } from '../placement/placement';
import { DEFAULT_SHORTCUTS } from '../ui/shortcuts';
import { mergeSyncData } from './sync';
import { normalizeActiveBookUnits } from '../dicts/bookUnits';
import {
  mergeWordRootAnalyses,
  normalizeLookupWord,
  sanitizeSavedWordRootAnalysis,
  sanitizeWordRootCacheMap,
} from '../dicts/wordRoots';
import { createDemoData, createSeedData } from '../../data/seedWords';

type LocalChangeListener = (options: { immediate: boolean }) => void;
const localChangeListeners = new Set<LocalChangeListener>();

type PlacementResultListener = (result: PlacementResult | null) => void;
const placementResultListeners = new Set<PlacementResultListener>();

type WordsClearedListener = () => void;
const wordsClearedListeners = new Set<WordsClearedListener>();

export function subscribeWordsTableCleared(listener: WordsClearedListener): () => void {
  wordsClearedListeners.add(listener);
  return () => {
    wordsClearedListeners.delete(listener);
  };
}

function notifyWordsTableCleared(): void {
  for (const listener of wordsClearedListeners) {
    listener();
  }
}

export function subscribePlacementResultChanged(listener: PlacementResultListener): () => void {
  placementResultListeners.add(listener);
  return () => {
    placementResultListeners.delete(listener);
  };
}

function notifyPlacementResultChanged(result: PlacementResult | null): void {
  for (const listener of placementResultListeners) {
    listener(result);
  }
}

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
  /** 教材所属单元 ID（如 'b1-u1'） */
  u?: string;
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
const ONBOARDING_STATUS_KEY = 'onboarding_status_v1';
const DEMO_MODE_KEY = 'demo_mode_v1';
const LOCAL_AI_DEVICE_KEY_META = 'ai_local_device_key_v1';
const PLACEMENT_RESULT_KEY = 'placement_result_v1';
const WORD_ROOT_ANALYSES_KEY = 'word_root_analyses_v1';
const EXTRA_QUEUE_STORAGE_KEY = 'ebbinghaus-extra-queue-v1';

export type OnboardingStatus = 'pending' | 'completed';

export interface InitResult {
  isFirstLaunch: boolean;
  needsOnboarding: boolean;
  demoModeActive: boolean;
  /** URL 请求了 ?demo=1，但本地已存在真实学习记录，需二次确认后再覆盖 */
  pendingDemoConfirm: boolean;
}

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

let initPromise: Promise<InitResult> | null = null;

function clearPersistedExtraQueueStorage(): void {
  try {
    localStorage.removeItem(EXTRA_QUEUE_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

async function applyDemoDataInTransaction(): Promise<void> {
  const { words, logs } = createDemoData();
  await db.transaction('rw', db.words, db.reviewLogs, db.meta, async () => {
    await db.words.clear();
    await db.reviewLogs.clear();
    await db.words.bulkPut(words);
    await db.reviewLogs.bulkPut(logs);
    await db.meta.put({ key: SEEDED_KEY, value: true });
    await db.meta.put({ key: DEMO_MODE_KEY, value: true });
    await db.meta.put({ key: ONBOARDING_STATUS_KEY, value: 'completed' });

    const settingsRow = await db.meta.get(SETTINGS_KEY);
    const saved =
      settingsRow && settingsRow.value && typeof settingsRow.value === 'object'
        ? (settingsRow.value as LegacySavedSettings)
        : {};
    await db.meta.put({
      key: SETTINGS_KEY,
      value: {
        ...DEFAULT_SETTINGS,
        ...saved,
        dailyLimit: resolveDailyLimit(saved),
        activeBookId: 'starter-core',
        activeBookUnits: {},
        installedBookIds: ['starter-core'],
      },
    });
  });
  clearPersistedExtraQueueStorage();
  notifyWordsTableCleared();
}

export function ensureInitialized(options?: { requestDemo?: boolean }): Promise<InitResult> {
  const requestDemo = Boolean(options?.requestDemo);
  if (!initPromise) {
    initPromise = (async (): Promise<InitResult> => {
      const [seeded, onboardingRow, demoRow, settingsRow, wordCount, logCount] = await Promise.all([
        db.meta.get(SEEDED_KEY),
        db.meta.get(ONBOARDING_STATUS_KEY),
        db.meta.get(DEMO_MODE_KEY),
        db.meta.get(SETTINGS_KEY),
        db.words.count(),
        db.reviewLogs.count(),
      ]);

      const isBrandNew = !seeded && wordCount === 0 && logCount === 0;

      if (isBrandNew) {
        if (requestDemo) {
          await applyDemoDataInTransaction();
          return {
            isFirstLaunch: true,
            needsOnboarding: false,
            demoModeActive: true,
            pendingDemoConfirm: false,
          };
        }

        const { words, logs } = createSeedData();
        await db.transaction('rw', db.words, db.reviewLogs, db.meta, async () => {
          await db.words.bulkPut(words);
          if (logs.length > 0) {
            await db.reviewLogs.bulkPut(logs);
          }
          await db.meta.put({ key: SEEDED_KEY, value: true });
          await db.meta.put({ key: DEMO_MODE_KEY, value: false });
          await db.meta.put({
            key: ONBOARDING_STATUS_KEY,
            value: settingsRow ? 'completed' : 'pending',
          });
          // 全新用户默认不预选词书，引导其先做水平测试或自主挑书（同时仍预置 36 词供一键试背体验）
          if (!settingsRow) {
            await db.meta.put({
              key: SETTINGS_KEY,
              value: {
                ...DEFAULT_SETTINGS,
                activeBookId: 'none',
                installedBookIds: ['starter-core'],
                bookStateUpdatedAt: 0,
              },
            });
          }
        });

        return {
          isFirstLaunch: true,
          needsOnboarding: !settingsRow,
          demoModeActive: false,
          pendingDemoConfirm: false,
        };
      }

      if (!seeded) {
        await db.meta.put({ key: SEEDED_KEY, value: true });
      }

      let onboardingStatus: OnboardingStatus;
      if (onboardingRow?.value === 'pending' || onboardingRow?.value === 'completed') {
        onboardingStatus = onboardingRow.value;
      } else {
        // 存量老用户升级后默认视为已完成引导，避免突然弹出欢迎窗打断复习
        onboardingStatus = 'completed';
        await db.meta.put({ key: ONBOARDING_STATUS_KEY, value: 'completed' });
      }

      const demoModeActive = Boolean(demoRow?.value);

      if (requestDemo) {
        if (demoModeActive || logCount === 0) {
          await applyDemoDataInTransaction();
          return {
            isFirstLaunch: false,
            needsOnboarding: false,
            demoModeActive: true,
            pendingDemoConfirm: false,
          };
        }
        return {
          isFirstLaunch: false,
          needsOnboarding: onboardingStatus === 'pending',
          demoModeActive: false,
          pendingDemoConfirm: true,
        };
      }

      return {
        isFirstLaunch: false,
        needsOnboarding: onboardingStatus === 'pending',
        demoModeActive,
        pendingDemoConfirm: false,
      };
    })();
  }
  return initPromise;
}

export async function markOnboardingCompleted(): Promise<void> {
  await db.meta.put({ key: ONBOARDING_STATUS_KEY, value: 'completed' });
}

export async function loadPlacementResult(): Promise<PlacementResult | null> {
  try {
    const row = await db.meta.get(PLACEMENT_RESULT_KEY);
    if (isValidPlacementResult(row?.value)) {
      return row.value;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export async function savePlacementResult(
  result: PlacementResult | null,
  options?: { notifySync?: boolean }
): Promise<PlacementResult | null> {
  if (result && isValidPlacementResult(result)) {
    await db.meta.put({ key: PLACEMENT_RESULT_KEY, value: result });
    notifyPlacementResultChanged(result);
    if (options?.notifySync !== false) {
      notifyLocalDataChanged({ immediate: true });
    }
    return result;
  }
  await db.meta.delete(PLACEMENT_RESULT_KEY);
  notifyPlacementResultChanged(null);
  return null;
}

let cachedWordRootAnalyses: WordRootCacheMap | null = null;

export function getCachedWordRootAnalyses(): WordRootCacheMap | null {
  return cachedWordRootAnalyses;
}

export function resetWordRootAnalysesCache(): void {
  cachedWordRootAnalyses = null;
}

export async function loadWordRootAnalyses(): Promise<WordRootCacheMap> {
  if (cachedWordRootAnalyses) {
    return cachedWordRootAnalyses;
  }
  try {
    const row = await db.meta.get(WORD_ROOT_ANALYSES_KEY);
    cachedWordRootAnalyses = sanitizeWordRootCacheMap(row?.value);
    return cachedWordRootAnalyses;
  } catch {
    return {};
  }
}

export async function saveWordRootAnalyses(
  incoming: WordRootCacheMap,
  options?: { notifySync?: boolean; replace?: boolean }
): Promise<WordRootCacheMap> {
  const next = options?.replace
    ? sanitizeWordRootCacheMap(incoming)
    : mergeWordRootAnalyses(await loadWordRootAnalyses(), incoming);
  await db.meta.put({ key: WORD_ROOT_ANALYSES_KEY, value: next });
  cachedWordRootAnalyses = next;
  if (options?.notifySync !== false) {
    notifyLocalDataChanged({ immediate: true });
  }
  return next;
}

export async function saveWordRootAnalysis(
  entry: SavedWordRootAnalysis,
  options?: { notifySync?: boolean }
): Promise<SavedWordRootAnalysis | null> {
  const clean = sanitizeSavedWordRootAnalysis(entry);
  if (!clean) return null;
  const key = normalizeLookupWord(clean.word);
  if (!key) return null;
  const current = await loadWordRootAnalyses();
  const next = mergeWordRootAnalyses(current, { [key]: clean });
  await db.meta.put({ key: WORD_ROOT_ANALYSES_KEY, value: next });
  cachedWordRootAnalyses = next;
  if (options?.notifySync !== false) {
    notifyLocalDataChanged({ immediate: true });
  }
  return clean;
}

export async function isDemoModeActive(): Promise<boolean> {
  const row = await db.meta.get(DEMO_MODE_KEY);
  return Boolean(row?.value);
}

/**
 * 载入视频录制 / 功能展示演示数据（不触发云同步上传，避免污染真实云端账号）
 */
export async function enableDemoModeData(): Promise<void> {
  await applyDemoDataInTransaction();
}

/**
 * 退出演示模式并恢复为干净零进度初始词库（不触发云同步上传）
 */
export async function exitDemoModeToCleanSeed(): Promise<void> {
  const { words } = createSeedData();
  await db.transaction('rw', db.words, db.reviewLogs, db.meta, async () => {
    await db.words.clear();
    await db.reviewLogs.clear();
    await db.words.bulkPut(words);
    await db.meta.put({ key: DEMO_MODE_KEY, value: false });
    await db.meta.put({ key: ONBOARDING_STATUS_KEY, value: 'completed' });

    const settingsRow = await db.meta.get(SETTINGS_KEY);
    const saved =
      settingsRow && settingsRow.value && typeof settingsRow.value === 'object'
        ? (settingsRow.value as LegacySavedSettings)
        : {};
    await db.meta.put({
      key: SETTINGS_KEY,
      value: {
        ...DEFAULT_SETTINGS,
        ...saved,
        dailyLimit: resolveDailyLimit(saved),
        activeBookId: 'starter-core',
        activeBookUnits: {},
        installedBookIds: ['starter-core'],
      },
    });
  });
  clearPersistedExtraQueueStorage();
  notifyWordsTableCleared();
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

  const rawShortcuts = {
    ...DEFAULT_SHORTCUTS,
    ...(saved.shortcuts || {}),
  };
  // 存量用户若此前把 KeyM / KeyE 自定义绑定给了其他动作，新增 master / roots 时自动避让防冲突
  if (!saved.shortcuts?.master) {
    const usedByOthers = new Set(
      Object.entries(rawShortcuts)
        .filter(([k]) => k !== 'master')
        .map(([, v]) => v)
    );
    if (usedByOthers.has(rawShortcuts.master)) {
      const fallback = ['KeyK', 'KeyX', 'KeyD', 'KeyV'].find((c) => !usedByOthers.has(c)) ?? '';
      rawShortcuts.master = fallback;
    }
  }
  if (!saved.shortcuts?.roots) {
    const usedByOthers = new Set(
      Object.entries(rawShortcuts)
        .filter(([k]) => k !== 'roots')
        .map(([, v]) => v)
    );
    if (usedByOthers.has(rawShortcuts.roots)) {
      const fallback = ['KeyE', 'KeyG', 'KeyD', 'KeyW', 'KeyV'].find((c) => !usedByOthers.has(c)) ?? '';
      rawShortcuts.roots = fallback;
    }
  }

  const rawStudyMode = saved.studyMode;
  const studyMode =
    rawStudyMode === 'recall' || rawStudyMode === 'listen' || rawStudyMode === 'spell'
      ? rawStudyMode
      : DEFAULT_SETTINGS.studyMode;

  const merged: UserSettings = {
    ...DEFAULT_SETTINGS,
    ...restSaved,
    activeBookUnits: normalizeActiveBookUnits(saved.activeBookUnits),
    studyMode,
    dailyLimit: resolveDailyLimit(saved),
    shortcuts: rawShortcuts,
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
    activeBookUnits: normalizeActiveBookUnits(partial.activeBookUnits ?? current.activeBookUnits),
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
  await db.transaction('rw', db.words, db.reviewLogs, db.meta, async () => {
    await db.words.clear();
    await db.reviewLogs.clear();
    await db.meta.put({ key: DEMO_MODE_KEY, value: false });
    if (words.length > 0) await db.words.bulkPut(words);
    if (reviewLogs.length > 0) await db.reviewLogs.bulkPut(reviewLogs);
  });
  notifyWordsTableCleared();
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
    await db.meta.put({ key: DEMO_MODE_KEY, value: false });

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
