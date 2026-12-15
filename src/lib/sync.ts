import type { ReviewLog, SyncPayload, UserSettings, WordItem } from '../types/vocab';

const GIST_FILENAME = 'ebbinghaus-vocab-sync.json';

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

/**
 * 单词级 Last-Write-Wins 合并：
 * - 按 id 合并，保留 updatedAt 较新的记录（含 deleted 墓碑标记，防误恢复）
 * - 合并双方的 bookIds，确保不同设备上添加的词书归属不丢失
 * - reviewLogs 按 id 去重并按 reviewedAt 排序
 */
export function mergeSyncData(
  local: { words: WordItem[]; reviewLogs: ReviewLog[] },
  remote: { words: WordItem[]; reviewLogs: ReviewLog[] }
): { words: WordItem[]; reviewLogs: ReviewLog[] } {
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
      wordMap.set(r.id, {
        ...winner,
        bookIds: mergedBooks.length > 0 ? mergedBooks : winner.bookIds,
      });
    }
  }

  const logMap = new Map<string, ReviewLog>();
  for (const l of local.reviewLogs) {
    logMap.set(l.id, l);
  }
  for (const l of remote.reviewLogs) {
    if (!logMap.has(l.id)) {
      logMap.set(l.id, l);
    }
  }

  const mergedLogs = Array.from(logMap.values())
    .sort((a, b) => a.reviewedAt - b.reviewedAt)
    .slice(-5000); // 保持体积精简

  return {
    words: Array.from(wordMap.values()),
    reviewLogs: mergedLogs,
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

/**
 * 通过 Supabase 防枚举 RPC 双向同步（服务端 SHA-256 哈希口令，无法枚举其他用户数据）
 */
export async function syncWithSupabase(
  settings: UserSettings,
  localData: { words: WordItem[]; reviewLogs: ReviewLog[] }
): Promise<{ words: WordItem[]; reviewLogs: ReviewLog[]; syncedAt: number }> {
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
  const pullRes = await fetch(`${baseUrl}/rest/v1/rpc/ebbinghaus_pull_sync`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_sync_key: syncKey }),
  });
  if (!pullRes.ok) {
    const errText = await pullRes.text();
    throw new Error(`Supabase 读取失败 (${pullRes.status}): ${errText.slice(0, 120)}`);
  }

  const remotePayload = (await pullRes.json()) as SyncPayload | null;
  const merged =
    remotePayload && typeof remotePayload === 'object'
      ? mergeSyncData(localData, {
          words: remotePayload.words || [],
          reviewLogs: remotePayload.reviewLogs || [],
        })
      : localData;

  // 2. 写回合并后的最新快照（仅上传瘦身后的学习进度与自定义词）
  const now = Date.now();
  const nextPayload: SyncPayload = {
    version: 1,
    exportedAt: now,
    words: extractSyncableWords(merged.words),
    reviewLogs: merged.reviewLogs,
    installedBookIds: settings.installedBookIds,
    activeBookId: settings.activeBookId,
  };

  const pushBody = JSON.stringify({
    p_sync_key: syncKey,
    p_payload: nextPayload,
  });

  const pushRes = await fetch(`${baseUrl}/rest/v1/rpc/ebbinghaus_push_sync`, {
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

  return { ...merged, syncedAt: now };
}

/**
 * 通过 Supabase Auth 登录会话双向同步（严格基于 auth.uid() RLS，每人仅读写自己的一行数据）
 */
export async function syncWithSupabaseAccount(
  settings: UserSettings,
  localData: { words: WordItem[]; reviewLogs: ReviewLog[] },
  auth: { accessToken: string; userId: string }
): Promise<{ words: WordItem[]; reviewLogs: ReviewLog[]; syncedAt: number }> {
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
  const getRes = await fetch(
    `${baseUrl}/rest/v1/ebbinghaus_user_sync?user_id=eq.${encodeURIComponent(auth.userId)}&select=payload`,
    { headers }
  );
  if (!getRes.ok) {
    const errText = await getRes.text();
    throw new Error(`Supabase 账号读取失败 (${getRes.status}): ${errText.slice(0, 120)}`);
  }

  const rows = (await getRes.json()) as Array<{ payload?: SyncPayload }>;
  const remotePayload = rows[0]?.payload;
  const merged =
    remotePayload && typeof remotePayload === 'object'
      ? mergeSyncData(localData, {
          words: remotePayload.words || [],
          reviewLogs: remotePayload.reviewLogs || [],
        })
      : localData;

  // 2. 写回合并后的最新快照（仅上传瘦身后的学习进度与自定义词）
  const now = Date.now();
  const nextPayload: SyncPayload = {
    version: 1,
    exportedAt: now,
    words: extractSyncableWords(merged.words),
    reviewLogs: merged.reviewLogs,
    installedBookIds: settings.installedBookIds,
    activeBookId: settings.activeBookId,
  };

  const pushBody = JSON.stringify({
    user_id: auth.userId,
    payload: nextPayload,
    updated_at: new Date(now).toISOString(),
  });

  const upsertRes = await fetch(`${baseUrl}/rest/v1/ebbinghaus_user_sync`, {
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

  return { ...merged, syncedAt: now };
}

/**
 * 通过 GitHub Gist API 双向同步（永不休眠备选）
 */
export async function syncWithGist(
  settings: UserSettings,
  localData: { words: WordItem[]; reviewLogs: ReviewLog[] }
): Promise<{
  words: WordItem[];
  reviewLogs: ReviewLog[];
  syncedAt: number;
  gistId: string;
}> {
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
  let remoteData: { words: WordItem[]; reviewLogs: ReviewLog[] } | null = null;

  // 1. 如果已有 gistId，则拉取远端数据
  if (gistId) {
    const getRes = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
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
      const parsed = JSON.parse(raw) as SyncPayload;
      remoteData = {
        words: parsed.words || [],
        reviewLogs: parsed.reviewLogs || [],
      };
    }
  }

  const merged = remoteData ? mergeSyncData(localData, remoteData) : localData;
  const now = Date.now();
  const payload: SyncPayload = {
    version: 1,
    exportedAt: now,
    words: extractSyncableWords(merged.words),
    reviewLogs: merged.reviewLogs,
    installedBookIds: settings.installedBookIds,
    activeBookId: settings.activeBookId,
  };

  // 2. 更新或自动新建私有 Gist
  if (gistId) {
    const patchRes = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        files: {
          [GIST_FILENAME]: { content: JSON.stringify(payload) },
        },
      }),
    });
    if (!patchRes.ok) {
      throw new Error(`更新 Gist 失败 (${patchRes.status})`);
    }
  } else {
    const createRes = await fetch('https://api.github.com/gists', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        description: 'Ebbinghaus Vocab Sync Data',
        public: false,
        files: {
          [GIST_FILENAME]: { content: JSON.stringify(payload) },
        },
      }),
    });
    if (!createRes.ok) {
      throw new Error(`创建私有 Gist 失败 (${createRes.status})，请确认 Token 有 gist 权限`);
    }
    const created = (await createRes.json()) as { id: string };
    gistId = created.id;
  }

  return { ...merged, syncedAt: now, gistId };
}
