import Dexie, { type Table } from 'dexie';
import type { ReviewLog, UserSettings, WordItem } from '../types/vocab';
import { DEFAULT_SETTINGS } from './ebbinghaus';
import { DEFAULT_SHORTCUTS } from './shortcuts';
import { createSeedData } from '../data/seedWords';

interface MetaRecord {
  key: string;
  value: unknown;
}

class EbbinghausDB extends Dexie {
  words!: Table<WordItem, string>;
  reviewLogs!: Table<ReviewLog, string>;
  meta!: Table<MetaRecord, string>;

  constructor() {
    super('EbbinghausVocabDB');
    this.version(1).stores({
      words: 'id, word, status, nextReviewAt, updatedAt',
      reviewLogs: 'id, wordId, reviewedAt, dateKey',
      meta: 'key',
    });
  }
}

export const db = new EbbinghausDB();

const SETTINGS_KEY = 'user_settings';
const SEEDED_KEY = 'db_seeded_v1';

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

export async function loadSettings(): Promise<UserSettings> {
  const row = await db.meta.get(SETTINGS_KEY);
  if (!row || !row.value || typeof row.value !== 'object') {
    return { ...DEFAULT_SETTINGS, shortcuts: { ...DEFAULT_SHORTCUTS } };
  }
  const saved = row.value as Partial<UserSettings>;
  const merged: UserSettings = {
    ...DEFAULT_SETTINGS,
    ...saved,
    shortcuts: {
      ...DEFAULT_SHORTCUTS,
      ...(saved.shortcuts || {}),
    },
  };

  // 若本地尚未配置任何云端凭据且环境变量已预置 Supabase，则自动接管为默认同步配置
  const shouldHydrateEnvSupabase =
    DEFAULT_SETTINGS.syncProvider === 'supabase' &&
    (!saved.syncProvider || saved.syncProvider === 'none') &&
    !saved.supabaseUrl?.trim() &&
    !saved.supabaseAnonKey?.trim();

  if (shouldHydrateEnvSupabase) {
    merged.syncProvider = 'supabase';
    merged.supabaseUrl = DEFAULT_SETTINGS.supabaseUrl;
    merged.supabaseAnonKey = DEFAULT_SETTINGS.supabaseAnonKey;
    merged.supabaseTable = saved.supabaseTable?.trim() || DEFAULT_SETTINGS.supabaseTable;
    merged.supabaseProfileId =
      !saved.supabaseProfileId?.trim() || saved.supabaseProfileId === 'personal-default'
        ? DEFAULT_SETTINGS.supabaseProfileId
        : saved.supabaseProfileId;
  } else if (merged.supabaseProfileId === 'personal-default') {
    merged.supabaseProfileId = DEFAULT_SETTINGS.supabaseProfileId;
  }

  return merged;
}

export async function saveSettings(partial: Partial<UserSettings>): Promise<UserSettings> {
  const current = await loadSettings();
  const next: UserSettings = { ...current, ...partial };
  await db.meta.put({ key: SETTINGS_KEY, value: next });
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
}

export async function resetLearningProgress(): Promise<void> {
  const now = Date.now();
  const all = await db.words.toArray();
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
    status: 'new',
    updatedAt: now,
  }));
  await db.transaction('rw', db.words, db.reviewLogs, async () => {
    await db.words.bulkPut(resetWords);
    await db.reviewLogs.clear();
  });
}
