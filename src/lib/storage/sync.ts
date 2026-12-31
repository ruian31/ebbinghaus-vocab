import type {
  ActiveBookUnitsMap,
  EncryptedAiConfigBlob,
  PlacementResult,
  ReviewLog,
  SyncPayload,
  UserSettings,
  WordItem,
  WordRootCacheMap,
} from '../../types/vocab';
import { isValidEncryptedAiConfigBlob } from '../ai';
import { isValidPlacementResult } from '../placement/placement';
import { mergeWordRootAnalyses } from '../dicts/wordRoots';
import {
  mergeWordUnitKeys,
  normalizeActiveBookUnits,
  pruneActiveBookUnits,
} from '../dicts/bookUnits';

export { mergeWordRootAnalyses };

const GIST_FILENAME = 'ebbinghaus-vocab-sync.json';
const STARTER_BOOK_ID = 'starter-core';
const NO_BOOK_ID = 'none';
export const SYNC_REQUEST_TIMEOUT_MS = 15_000;

export async function fetchWithTimeout(
  input: string,
  init: RequestInit = {},
  timeoutMs = SYNC_REQUEST_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      const secs = Math.max(1, Math.round(timeoutMs / 1000));
      throw new Error(`云端同步请求超时（${secs} 秒），请检查网络或代理后重试`);
    }
    if (err instanceof TypeError) {
      throw new Error('网络连接失败，无法访问同步服务器，请检查网络或代理设置');
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export interface SyncDataSnapshot {
  words: WordItem[];
  reviewLogs: ReviewLog[];
  progressResetAt?: number;
  encryptedAiConfig?: EncryptedAiConfigBlob | null;
  placementResult?: PlacementResult | null;
  wordRootAnalyses?: WordRootCacheMap | null;
}

export interface BookSyncState {
  installedBookIds: string[];
  activeBookId: string;
  activeBookUnits?: ActiveBookUnitsMap;
  bookStateUpdatedAt: number;
}

export interface RemoteBookSyncState {
  installedBookIds?: string[];
  activeBookId?: string;
  activeBookUnits?: ActiveBookUnitsMap;
  bookStateUpdatedAt?: number;
  exportedAt?: number;
}

export type AccountSyncStrategy =
  | 'merge'
  | 'claim-local'
  | 'replace-from-remote'
  | 'reset-empty-remote';

export interface ResolveAccountSyncStrategyInput {
  localOwnerKey: string | null;
  targetOwnerKey: string;
  hasRemoteData: boolean;
  /** 是否为应用冷启动时恢复的既有会话（用于兼容旧版已登录用户，避免覆盖离线进度） */
  isExistingSessionBootstrap: boolean;
  /** 本地是否记录过已同步时间戳 */
  hasPreviousSync: boolean;
}

export interface SyncResult {
  words: WordItem[];
  reviewLogs: ReviewLog[];
  syncedAt: number;
  installedBookIds: string[];
  activeBookId: string;
  activeBookUnits?: ActiveBookUnitsMap;
  bookStateUpdatedAt: number;
  progressResetAt: number;
  encryptedAiConfig?: EncryptedAiConfigBlob | null;
  placementResult?: PlacementResult | null;
  wordRootAnalyses?: WordRootCacheMap;
  /** 为 true 时表示本轮同步应使用远端快照原子替换本地，而非与本地残余数据合并 */
  replacedLocal?: boolean;
  strategy?: AccountSyncStrategy;
}

/**
 * 判断远端账号快照是否已包含真实业务数据（已学/自定义词、复习记录、选书、测验、AI 词根或加密 AI 配置）。
 * 全新注册或未写入任何有效数据的空壳快照返回 false，便于新账号认领游客本地试背数据。
 */
export function hasRemoteAccountData(remote?: SyncPayload | null): boolean {
  if (!remote || typeof remote !== 'object') return false;
  if (Array.isArray(remote.words) && remote.words.length > 0) return true;
  if (Array.isArray(remote.reviewLogs) && remote.reviewLogs.length > 0) return true;
  if (typeof remote.progressResetAt === 'number' && remote.progressResetAt > 0) return true;
  if (typeof remote.bookStateUpdatedAt === 'number' && remote.bookStateUpdatedAt > 0) return true;
  if (
    Array.isArray(remote.installedBookIds) &&
    remote.installedBookIds.some((id) => {
      const cleaned = String(id || '').trim();
      return Boolean(cleaned) && cleaned !== STARTER_BOOK_ID && cleaned !== 'all' && cleaned !== NO_BOOK_ID;
    })
  ) {
    return true;
  }
  const activeBook = typeof remote.activeBookId === 'string' ? remote.activeBookId.trim() : '';
  if (activeBook && activeBook !== NO_BOOK_ID && activeBook !== STARTER_BOOK_ID) {
    return true;
  }
  if (
    remote.activeBookUnits &&
    Object.keys(normalizeActiveBookUnits(remote.activeBookUnits)).length > 0
  ) {
    return true;
  }
  if (isValidPlacementResult(remote.placementResult)) return true;
  if (remote.wordRootAnalyses && Object.keys(remote.wordRootAnalyses).length > 0) return true;
  if (isValidEncryptedAiConfigBlob(remote.encryptedAiConfig)) return true;
  return false;
}

/**
 * 账号同步策略决策（方案 1：退出即清场、账号不混本地）：
 * - 同一账号持续同步 / 旧版已登录老用户升级冷启动 -> 双向 LWW 合并 (merge)
 * - 首次登录已有云端数据的老账号 -> 直接用云端快照接管本地，绝不把本地残余混入云端 (replace-from-remote)
 * - 游客首次注册或登录空账号 -> 认领并上传本地游客进度 (claim-local)
 * - 异常残留其他账号本地数据时登录空账号 -> 清空本地避免跨账号串账 (reset-empty-remote)
 */
export function resolveAccountSyncStrategy(
  input: ResolveAccountSyncStrategyInput
): AccountSyncStrategy {
  if (input.localOwnerKey && input.localOwnerKey === input.targetOwnerKey) {
    return 'merge';
  }
  if (!input.localOwnerKey && input.isExistingSessionBootstrap && input.hasPreviousSync) {
    return 'merge';
  }
  if (input.hasRemoteData) {
    return 'replace-from-remote';
  }
  if (!input.localOwnerKey) {
    return 'claim-local';
  }
  return 'reset-empty-remote';
}

/**
 * 选书测验结果 LWW 合并（按 testedAt 保留较新一次测评报告，实现跨端回看推荐）
 */
export function mergePlacementResult(
  local?: PlacementResult | null,
  remote?: PlacementResult | null
): PlacementResult | null {
  const validLocal = isValidPlacementResult(local) ? local : null;
  const validRemote = isValidPlacementResult(remote) ? remote : null;
  if (!validLocal && !validRemote) return null;
  if (!validLocal) return validRemote;
  if (!validRemote) return validLocal;
  return validRemote.testedAt > validLocal.testedAt ? validRemote : validLocal;
}

/**
 * 端到端加密 AI 配置 LWW 合并：
 * - 服务端仅流转密文 Blob，不接触明文 Key
 * - 任一端有有效密文时保留较新 updatedAt 的版本，避免未解锁设备把远端密文抹掉
 */
export function mergeEncryptedAiConfig(
  local?: EncryptedAiConfigBlob | null,
  remote?: EncryptedAiConfigBlob | null
): EncryptedAiConfigBlob | undefined {
  const validLocal = isValidEncryptedAiConfigBlob(local) ? local : undefined;
  const validRemote = isValidEncryptedAiConfigBlob(remote) ? remote : undefined;
  if (!validLocal && !validRemote) return undefined;
  if (!validLocal) return validRemote;
  if (!validRemote) return validLocal;
  return validRemote.updatedAt > validLocal.updatedAt ? validRemote : validLocal;
}

/**
 * 瘦身过滤：云同步只上传「已学过/复习过的单词 + 用户自定义单词 + 删除墓碑」，
 * 不把静态大词书里尚未碰过的数千个新词反复上传到云端，极大降低同步体积。
 */
export function extractSyncableWords(words: WordItem[]): WordItem[] {
  return words.filter(
    (w) =>
      w.deleted ||
      w.status !== 'new' ||
      w.reviewCount > 0 ||
      w.inSessionRetry ||
      !w.id.startsWith('dict-')
  );
}

function normalizeBookIds(ids?: string[]): string[] {
  const cleaned = (ids || [])
    .map((id) => String(id || '').trim())
    .filter((id) => Boolean(id) && id !== 'all' && id !== NO_BOOK_ID);
  return Array.from(new Set([STARTER_BOOK_ID, ...cleaned]));
}

function normalizeBookState(
  installedBookIds: string[] | undefined,
  activeBookId: string | undefined,
  bookStateUpdatedAt: number,
  activeBookUnits?: ActiveBookUnitsMap
): BookSyncState {
  const normalizedInstalled = normalizeBookIds(installedBookIds);
  const rawActive = (activeBookId || '').trim();
  let normalizedActive: string;

  if (!rawActive) {
    normalizedActive = STARTER_BOOK_ID;
  } else if (rawActive === NO_BOOK_ID) {
    normalizedActive = NO_BOOK_ID;
  } else if (rawActive === 'all') {
    normalizedActive = 'all';
  } else {
    const parts = Array.from(
      new Set(
        rawActive
          .split(',')
          .map((id) => id.trim())
          .filter((id) => Boolean(id) && id !== NO_BOOK_ID)
      )
    );
    if (parts.length === 0) {
      normalizedActive = NO_BOOK_ID;
    } else if (parts.includes('all')) {
      normalizedActive = 'all';
    } else {
      normalizedActive = parts.length === 1 ? parts[0] : parts.sort().join(',');
      for (const id of parts) {
        if (!normalizedInstalled.includes(id)) {
          normalizedInstalled.push(id);
        }
      }
    }
  }

  const prunedUnits = pruneActiveBookUnits(activeBookUnits, normalizedInstalled);

  return {
    installedBookIds: normalizedInstalled,
    activeBookId: normalizedActive,
    ...(Object.keys(prunedUnits).length > 0 ? { activeBookUnits: prunedUnits } : {}),
    bookStateUpdatedAt: Math.max(0, bookStateUpdatedAt || 0),
  };
}

/**
 * 词书状态 LWW 合并（基于 bookStateUpdatedAt）：
 * - 任一设备选用/切换/卸载词书时更新 bookStateUpdatedAt，较新的一侧胜出（支持跨端同步卸载）
 * - 兼容旧版未携带 bookStateUpdatedAt 的云端快照，以及新设备默认 'none'（未选词书）登录老账号的平滑接管
 */
export function mergeBookState(
  local: BookSyncState,
  remote?: RemoteBookSyncState | null
): BookSyncState {
  const normLocal = normalizeBookState(
    local.installedBookIds,
    local.activeBookId,
    local.bookStateUpdatedAt,
    local.activeBookUnits
  );

  if (!remote || (!Array.isArray(remote.installedBookIds) && !remote.activeBookId)) {
    return normLocal;
  }

  const remoteInstalled = normalizeBookIds(remote.installedBookIds);
  const remoteActive = (remote.activeBookId || '').trim() || STARTER_BOOK_ID;
  const remoteUnits = normalizeActiveBookUnits(remote.activeBookUnits);
  const remoteHasChosenBook = remoteActive !== NO_BOOK_ID;
  const remoteHasNonDefault =
    remoteInstalled.some((id) => id !== STARTER_BOOK_ID) ||
    (remoteHasChosenBook && remoteActive !== STARTER_BOOK_ID) ||
    Object.keys(remoteUnits).length > 0;

  const localTs = normLocal.bookStateUpdatedAt;
  const remoteTs =
    typeof remote.bookStateUpdatedAt === 'number' && remote.bookStateUpdatedAt > 0
      ? remote.bookStateUpdatedAt
      : remoteHasNonDefault || (normLocal.activeBookId === NO_BOOK_ID && remoteHasChosenBook)
      ? Math.max(1, remote.exportedAt || 1)
      : 0;

  if (remoteTs > localTs) {
    return normalizeBookState(remoteInstalled, remoteActive, remoteTs, remoteUnits);
  }

  if (localTs > remoteTs) {
    return normLocal;
  }

  // 双端均为 0（极早期旧数据或新装未操作）：优先保留任意一端已选中的真实词书
  if (localTs === 0 && remoteTs === 0) {
    const unionBooks = normalizeBookIds([...normLocal.installedBookIds, ...remoteInstalled]);
    const active =
      normLocal.activeBookId !== NO_BOOK_ID && normLocal.activeBookId !== STARTER_BOOK_ID
        ? normLocal.activeBookId
        : remoteHasChosenBook
        ? remoteActive
        : normLocal.activeBookId;
    const mergedUnits =
      Object.keys(normLocal.activeBookUnits || {}).length > 0
        ? normLocal.activeBookUnits
        : remoteUnits;
    return normalizeBookState(unionBooks, active, 0, mergedUnits);
  }

  return normLocal;
}

function hasWordLearningProgress(w: WordItem): boolean {
  return (
    w.status !== 'new' ||
    w.stage > 0 ||
    w.reviewCount > 0 ||
    w.lapseCount > 0 ||
    w.inSessionRetry ||
    w.nextReviewAt > 0 ||
    w.lastReviewedAt !== null
  );
}

/**
 * 单词级 Last-Write-Wins 合并：
 * - 按 id 合并，保留 updatedAt 较新的记录（含 deleted 墓碑标记，防误恢复）
 * - 合并双方的 bookIds，确保不同设备上添加的词书归属不丢失
 * - 支持 progressResetAt 水位线：丢弃 <= effectiveResetAt 的旧复习日志，并复位重置前的旧学习进度（保留词条本身与助记）
 * - reviewLogs 按 id 去重并按 reviewedAt 排序
 */
export function mergeSyncData(
  local: SyncDataSnapshot,
  remote: SyncDataSnapshot
): { words: WordItem[]; reviewLogs: ReviewLog[]; progressResetAt: number } {
  const effectiveResetAt = Math.max(local.progressResetAt || 0, remote.progressResetAt || 0);
  const wordMap = new Map<string, WordItem>();

  for (const w of local.words) {
    wordMap.set(w.id, w);
  }
  for (const r of remote.words) {
    const existing = wordMap.get(r.id);
    if (!existing) {
      wordMap.set(r.id, r);
    } else {
      const winner = r.updatedAt > existing.updatedAt ? r : existing;
      const mergedBooks = Array.from(
        new Set([...(existing.bookIds || []), ...(r.bookIds || [])])
      );
      const mergedUnitIds = mergeWordUnitKeys(existing.unitIds, r.unitIds);
      wordMap.set(r.id, {
        ...winner,
        bookIds: mergedBooks.length > 0 ? mergedBooks : winner.bookIds,
        ...(mergedUnitIds ? { unitIds: mergedUnitIds } : {}),
      });
    }
  }

  const mergedWords = Array.from(wordMap.values()).map((w) => {
    if (effectiveResetAt <= 0 || !hasWordLearningProgress(w)) {
      return w;
    }
    const progressTime = w.lastReviewedAt ?? w.updatedAt;
    if (progressTime <= effectiveResetAt) {
      return {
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
        status: 'new' as const,
        updatedAt: Math.max(w.updatedAt, effectiveResetAt),
      };
    }
    return w;
  });

  const logMap = new Map<string, ReviewLog>();
  for (const l of local.reviewLogs) {
    if (effectiveResetAt > 0 && l.reviewedAt <= effectiveResetAt) continue;
    logMap.set(l.id, l);
  }
  for (const l of remote.reviewLogs) {
    if (effectiveResetAt > 0 && l.reviewedAt <= effectiveResetAt) continue;
    const existing = logMap.get(l.id);
    if (!existing) {
      logMap.set(l.id, l);
    } else if (!existing.deleted && l.deleted) {
      logMap.set(l.id, { ...existing, deleted: true });
    }
  }

  const mergedLogs = Array.from(logMap.values())
    .sort((a, b) => a.reviewedAt - b.reviewedAt)
    .slice(-5000); // 保持体积精简

  return {
    words: mergedWords,
    reviewLogs: mergedLogs,
    progressResetAt: effectiveResetAt,
  };
}

export const MIN_SYNC_KEY_LENGTH = 12;

/**
 * 生成高强度随机同步口令（形如 ev-xxxx-xxxx-xxxx-xxxx，23 位字符，便于抄写/复制）
 */
export function generateSyncPassphrase(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]);
  return `ev-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}-${chars.slice(12, 16).join('')}`;
}

export const SUPABASE_SETUP_SQL = `-- 在 Supabase Dashboard -> SQL Editor 运行一次即可（同时支持用户名登录与口令同步）：
create table if not exists public.ebbinghaus_user_sync (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.ebbinghaus_user_sync enable row level security;
revoke all on table public.ebbinghaus_user_sync from anon, public;
grant usage on schema public to authenticated;
grant select, insert, update on table public.ebbinghaus_user_sync to authenticated;
create policy "ebbinghaus_user_sync_select_own" on public.ebbinghaus_user_sync
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "ebbinghaus_user_sync_insert_own" on public.ebbinghaus_user_sync
  for insert to authenticated with check ((select auth.uid()) = user_id and pg_catalog.pg_column_size(payload) <= 5242880);
create policy "ebbinghaus_user_sync_update_own" on public.ebbinghaus_user_sync
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and pg_catalog.pg_column_size(payload) <= 5242880);

-- 可选：防枚举口令同步模式（免注册）
create table if not exists public.ebbinghaus_sync (
  id text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.ebbinghaus_sync enable row level security;

-- 禁止前端直接查表枚举，强制通过防枚举 RPC 按精确口令（SHA-256）读写
create or replace function public.ebbinghaus_pull_sync(p_sync_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := trim(coalesce(p_sync_key, ''));
  v_id text;
  v_payload jsonb;
begin
  if length(v_key) < 12 then
    raise exception 'SYNC_KEY_TOO_SHORT: 同步口令长度至少 12 位' using errcode = '22023';
  end if;
  v_id := encode(pg_catalog.sha256(pg_catalog.convert_to(v_key, 'UTF8')), 'hex');
  select s.payload into v_payload from public.ebbinghaus_sync as s where s.id = v_id;
  return v_payload;
end;
$$;

create or replace function public.ebbinghaus_push_sync(p_sync_key text, p_payload jsonb)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := trim(coalesce(p_sync_key, ''));
  v_id text;
  v_now timestamptz := now();
begin
  if length(v_key) < 12 then
    raise exception 'SYNC_KEY_TOO_SHORT: 同步口令长度至少 12 位' using errcode = '22023';
  end if;
  if p_payload is null or pg_catalog.pg_column_size(p_payload) > 5242880 then
    raise exception 'INVALID_PAYLOAD: 同步数据无效或超过 5MB 上限' using errcode = '22023';
  end if;
  v_id := encode(pg_catalog.sha256(pg_catalog.convert_to(v_key, 'UTF8')), 'hex');
  insert into public.ebbinghaus_sync (id, payload, updated_at)
  values (v_id, p_payload, v_now)
  on conflict (id) do update
  set payload = excluded.payload, updated_at = excluded.updated_at;
  return v_now;
end;
$$;

grant execute on function public.ebbinghaus_pull_sync(text) to anon, authenticated;
grant execute on function public.ebbinghaus_push_sync(text, jsonb) to anon, authenticated;`;

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

/**
 * 构造 Supabase PostgREST 请求头：
 * - 新版 sb_publishable_... 不是 JWT，仅需传递 apikey（不可放入 Authorization: Bearer）
 * - 旧版 JWT anon key (eyJ...) 同时传递 apikey 与 Authorization: Bearer
 */
export function buildSupabaseHeaders(apiKey: string): Record<string, string> {
  const trimmed = apiKey.trim();
  const headers: Record<string, string> = {
    apikey: trimmed,
    'Content-Type': 'application/json',
  };
  if (trimmed.split('.').length === 3) {
    headers.Authorization = `Bearer ${trimmed}`;
  }
  return headers;
}

function mergeWithRemotePayload(
  settings: UserSettings,
  localData: SyncDataSnapshot,
  remotePayload: SyncPayload | null | undefined
): {
  merged: { words: WordItem[]; reviewLogs: ReviewLog[]; progressResetAt: number };
  bookState: BookSyncState;
  encryptedAiConfig: EncryptedAiConfigBlob | null;
  placementResult: PlacementResult | null;
  wordRootAnalyses: WordRootCacheMap;
  nextPayload: SyncPayload;
  now: number;
} {
  const localSnapshot: SyncDataSnapshot = {
    words: localData.words,
    reviewLogs: localData.reviewLogs,
    progressResetAt: localData.progressResetAt ?? settings.progressResetAt ?? 0,
  };

  const remoteSnapshot: SyncDataSnapshot =
    remotePayload && typeof remotePayload === 'object'
      ? {
          words: remotePayload.words || [],
          reviewLogs: remotePayload.reviewLogs || [],
          progressResetAt: remotePayload.progressResetAt || 0,
        }
      : { words: [], reviewLogs: [], progressResetAt: 0 };

  const merged = mergeSyncData(localSnapshot, remoteSnapshot);
  const bookState = mergeBookState(
    {
      installedBookIds: settings.installedBookIds,
      activeBookId: settings.activeBookId,
      activeBookUnits: settings.activeBookUnits,
      bookStateUpdatedAt: settings.bookStateUpdatedAt || 0,
    },
    remotePayload && typeof remotePayload === 'object'
      ? {
          installedBookIds: remotePayload.installedBookIds,
          activeBookId: remotePayload.activeBookId,
          activeBookUnits: remotePayload.activeBookUnits,
          bookStateUpdatedAt: remotePayload.bookStateUpdatedAt,
          exportedAt: remotePayload.exportedAt,
        }
      : null
  );

  const mergedEncryptedAiConfig = mergeEncryptedAiConfig(
    localData.encryptedAiConfig,
    remotePayload && typeof remotePayload === 'object' ? remotePayload.encryptedAiConfig : null
  );

  const mergedPlacementResult = mergePlacementResult(
    localData.placementResult,
    remotePayload && typeof remotePayload === 'object' ? remotePayload.placementResult : null
  );

  const mergedWordRootAnalyses = mergeWordRootAnalyses(
    localData.wordRootAnalyses,
    remotePayload && typeof remotePayload === 'object' ? remotePayload.wordRootAnalyses : null
  );
  const hasWordRootAnalyses = Object.keys(mergedWordRootAnalyses).length > 0;

  const now = Date.now();
  const nextPayload: SyncPayload = {
    version: 1,
    exportedAt: now,
    words: extractSyncableWords(merged.words),
    reviewLogs: merged.reviewLogs,
    installedBookIds: bookState.installedBookIds,
    activeBookId: bookState.activeBookId,
    ...(bookState.activeBookUnits && Object.keys(bookState.activeBookUnits).length > 0
      ? { activeBookUnits: bookState.activeBookUnits }
      : {}),
    bookStateUpdatedAt: bookState.bookStateUpdatedAt,
    progressResetAt: merged.progressResetAt,
    ...(mergedEncryptedAiConfig ? { encryptedAiConfig: mergedEncryptedAiConfig } : {}),
    ...(mergedPlacementResult ? { placementResult: mergedPlacementResult } : {}),
    ...(hasWordRootAnalyses ? { wordRootAnalyses: mergedWordRootAnalyses } : {}),
  };

  return {
    merged,
    bookState,
    encryptedAiConfig: mergedEncryptedAiConfig ?? null,
    placementResult: mergedPlacementResult,
    wordRootAnalyses: mergedWordRootAnalyses,
    nextPayload,
    now,
  };
}

/**
 * 通过 Supabase 防枚举 RPC 双向同步（服务端 SHA-256 哈希口令，无法枚举其他用户数据）
 */
export async function syncWithSupabase(
  settings: UserSettings,
  localData: SyncDataSnapshot
): Promise<SyncResult> {
  const baseUrl = normalizeBaseUrl(settings.supabaseUrl);
  const apiKey = settings.supabaseAnonKey.trim();
  const syncKey = settings.supabaseProfileId.trim();

  if (!baseUrl || !apiKey) {
    throw new Error('请先填写 Supabase Project URL 和 Publishable / Anon Key');
  }
  if (syncKey.length < MIN_SYNC_KEY_LENGTH) {
    throw new Error(`请填写至少 ${MIN_SYNC_KEY_LENGTH} 位的专属同步口令（手机电脑填同一个）`);
  }

  const headers = buildSupabaseHeaders(apiKey);

  // 1. 拉取远端快照（防枚举 RPC，仅返回精确匹配口令哈希的记录）
  const pullRes = await fetchWithTimeout(`${baseUrl}/rest/v1/rpc/ebbinghaus_pull_sync`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_sync_key: syncKey }),
  });
  if (!pullRes.ok) {
    const errText = await pullRes.text();
    throw new Error(`Supabase 读取失败 (${pullRes.status}): ${errText.slice(0, 120)}`);
  }

  const remotePayload = (await pullRes.json()) as SyncPayload | null;
  const { merged, bookState, encryptedAiConfig, placementResult, wordRootAnalyses, nextPayload, now } =
    mergeWithRemotePayload(settings, localData, remotePayload);

  // 2. 写回合并后的最新快照（仅上传瘦身后的学习进度与自定义词）
  const pushBody = JSON.stringify({
    p_sync_key: syncKey,
    p_payload: nextPayload,
  });

  const pushRes = await fetchWithTimeout(`${baseUrl}/rest/v1/rpc/ebbinghaus_push_sync`, {
    method: 'POST',
    headers,
    body: pushBody,
    // 浏览器切后台或关闭标签时尽量保活完成上传（规范上限 64KB，预留安全余量）
    keepalive: pushBody.length < 48_000,
  });

  if (!pushRes.ok) {
    const errText = await pushRes.text();
    throw new Error(`Supabase 写入失败 (${pushRes.status}): ${errText.slice(0, 120)}`);
  }

  return {
    ...merged,
    ...bookState,
    encryptedAiConfig,
    placementResult,
    wordRootAnalyses,
    syncedAt: now,
  };
}

export interface AccountSyncOptions {
  localOwnerKey?: string | null;
  isExistingSessionBootstrap?: boolean;
}

function buildRemoteTakeoverResult(
  remotePayload: SyncPayload | null | undefined,
  strategy: 'replace-from-remote' | 'reset-empty-remote'
): SyncResult {
  const now = Date.now();
  if (strategy === 'reset-empty-remote' || !remotePayload || typeof remotePayload !== 'object') {
    return {
      words: [],
      reviewLogs: [],
      installedBookIds: [STARTER_BOOK_ID],
      activeBookId: NO_BOOK_ID,
      bookStateUpdatedAt: 0,
      progressResetAt: 0,
      encryptedAiConfig: null,
      placementResult: null,
      wordRootAnalyses: {},
      syncedAt: now,
      replacedLocal: true,
      strategy,
    };
  }

  const normalizedData = mergeSyncData(
    { words: [], reviewLogs: [], progressResetAt: 0 },
    {
      words: remotePayload.words || [],
      reviewLogs: remotePayload.reviewLogs || [],
      progressResetAt: remotePayload.progressResetAt || 0,
    }
  );
  const remoteBookTs =
    typeof remotePayload.bookStateUpdatedAt === 'number' && remotePayload.bookStateUpdatedAt > 0
      ? remotePayload.bookStateUpdatedAt
      : remotePayload.exportedAt || 0;
  const bookState = normalizeBookState(
    remotePayload.installedBookIds,
    remotePayload.activeBookId || NO_BOOK_ID,
    remoteBookTs,
    remotePayload.activeBookUnits
  );

  return {
    ...normalizedData,
    ...bookState,
    encryptedAiConfig: isValidEncryptedAiConfigBlob(remotePayload.encryptedAiConfig)
      ? remotePayload.encryptedAiConfig
      : null,
    placementResult: isValidPlacementResult(remotePayload.placementResult)
      ? remotePayload.placementResult
      : null,
    wordRootAnalyses: mergeWordRootAnalyses(null, remotePayload.wordRootAnalyses),
    syncedAt: now,
    replacedLocal: true,
    strategy,
  };
}

/**
 * 通过 Supabase Auth 登录会话双向同步（严格基于 auth.uid() RLS，每人仅读写自己的一行数据）
 */
export async function syncWithSupabaseAccount(
  settings: UserSettings,
  localData: SyncDataSnapshot,
  auth: { accessToken: string; userId: string },
  options?: AccountSyncOptions
): Promise<SyncResult> {
  const baseUrl = normalizeBaseUrl(settings.supabaseUrl);
  const apiKey = settings.supabaseAnonKey.trim();

  if (!baseUrl || !apiKey) {
    throw new Error('请先填写 Supabase Project URL 和 Publishable / Anon Key');
  }
  if (!auth.accessToken || !auth.userId) {
    throw new Error('请先登录用户名后再同步云端数据');
  }

  const headers: Record<string, string> = {
    apikey: apiKey,
    Authorization: `Bearer ${auth.accessToken}`,
    'Content-Type': 'application/json',
  };

  // 1. 拉取当前登录用户专属记录
  const getRes = await fetchWithTimeout(
    `${baseUrl}/rest/v1/ebbinghaus_user_sync?user_id=eq.${encodeURIComponent(auth.userId)}&select=payload`,
    { headers }
  );
  if (!getRes.ok) {
    const errText = await getRes.text();
    throw new Error(`Supabase 账号读取失败 (${getRes.status}): ${errText.slice(0, 120)}`);
  }

  const rows = (await getRes.json()) as Array<{ payload?: SyncPayload }>;
  const remotePayload = rows[0]?.payload;

  const targetOwnerKey = `account:${auth.userId}`;
  const strategy: AccountSyncStrategy = options
    ? resolveAccountSyncStrategy({
        localOwnerKey: options.localOwnerKey ?? null,
        targetOwnerKey,
        hasRemoteData: hasRemoteAccountData(remotePayload),
        isExistingSessionBootstrap: Boolean(options.isExistingSessionBootstrap),
        hasPreviousSync: Boolean(settings.lastSyncedAt && settings.lastSyncedAt > 0),
      })
    : 'merge';

  if (strategy === 'replace-from-remote' || strategy === 'reset-empty-remote') {
    return buildRemoteTakeoverResult(remotePayload, strategy);
  }

  const { merged, bookState, encryptedAiConfig, placementResult, wordRootAnalyses, nextPayload, now } =
    mergeWithRemotePayload(settings, localData, remotePayload);

  // 2. 写回合并后的最新快照（仅上传瘦身后的学习进度与自定义词）
  const pushBody = JSON.stringify({
    user_id: auth.userId,
    payload: nextPayload,
    updated_at: new Date(now).toISOString(),
  });

  const upsertRes = await fetchWithTimeout(`${baseUrl}/rest/v1/ebbinghaus_user_sync`, {
    method: 'POST',
    headers: {
      ...headers,
      Prefer: 'resolution=merge-duplicates',
    },
    body: pushBody,
    keepalive: pushBody.length < 48_000,
  });

  if (!upsertRes.ok) {
    const errText = await upsertRes.text();
    throw new Error(`Supabase 账号写入失败 (${upsertRes.status}): ${errText.slice(0, 120)}`);
  }

  return {
    ...merged,
    ...bookState,
    encryptedAiConfig,
    placementResult,
    wordRootAnalyses,
    syncedAt: now,
    replacedLocal: false,
    strategy,
  };
}

/**
 * 通过 GitHub Gist API 双向同步（永不休眠备选）
 */
export async function syncWithGist(
  settings: UserSettings,
  localData: SyncDataSnapshot
): Promise<SyncResult & { gistId: string }> {
  const token = settings.gistToken.trim();
  if (!token) {
    throw new Error('请先填写 GitHub Personal Access Token（勾选 gist 权限）');
  }

  const headers: HeadersInit = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
  };

  let gistId = settings.gistId.trim();
  let remotePayload: SyncPayload | null = null;

  // 1. 如果已有 gistId，则拉取远端数据
  if (gistId) {
    const getRes = await fetchWithTimeout(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
      headers,
    });
    if (!getRes.ok) {
      throw new Error(`读取 Gist 失败 (${getRes.status})，请检查 Gist ID 和 Token`);
    }
    const gist = (await getRes.json()) as {
      files?: Record<string, { content?: string }>;
    };
    const raw = gist.files?.[GIST_FILENAME]?.content;
    if (raw) {
      remotePayload = JSON.parse(raw) as SyncPayload;
    }
  }

  const { merged, bookState, encryptedAiConfig, placementResult, wordRootAnalyses, nextPayload, now } =
    mergeWithRemotePayload(settings, localData, remotePayload);

  // 2. 更新或自动新建私有 Gist
  if (gistId) {
    const patchRes = await fetchWithTimeout(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        files: {
          [GIST_FILENAME]: { content: JSON.stringify(nextPayload) },
        },
      }),
    });
    if (!patchRes.ok) {
      throw new Error(`更新 Gist 失败 (${patchRes.status})`);
    }
  } else {
    const createRes = await fetchWithTimeout('https://api.github.com/gists', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        description: 'Ebbinghaus Vocab Sync Data',
        public: false,
        files: {
          [GIST_FILENAME]: { content: JSON.stringify(nextPayload) },
        },
      }),
    });
    if (!createRes.ok) {
      throw new Error(`创建私有 Gist 失败 (${createRes.status})，请确认 Token 有 gist 权限`);
    }
    const created = (await createRes.json()) as { id: string };
    gistId = created.id;
  }

  return {
    ...merged,
    ...bookState,
    encryptedAiConfig,
    placementResult,
    wordRootAnalyses,
    syncedAt: now,
    gistId,
  };
}
