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

export const SUPABASE_SETUP_SQL = `-- 在 Supabase Dashboard -> SQL Editor 运行一次即可：
create table if not exists public.ebbinghaus_sync (
  id text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.ebbinghaus_sync enable row level security;

grant usage on schema public to anon, authenticated;
grant select, insert, update on table public.ebbinghaus_sync to anon, authenticated;

create policy "ebbinghaus_sync_select"
  on public.ebbinghaus_sync for select
  to anon, authenticated
  using (length(trim(id)) >= 6);

create policy "ebbinghaus_sync_insert"
  on public.ebbinghaus_sync for insert
  to anon, authenticated
  with check (length(trim(id)) >= 6);

create policy "ebbinghaus_sync_update"
  on public.ebbinghaus_sync for update
  to anon, authenticated
  using (length(trim(id)) >= 6)
  with check (length(trim(id)) >= 6);`;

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
 * 通过 Supabase PostgREST 双向同步
 */
export async function syncWithSupabase(
  settings: UserSettings,
  localData: { words: WordItem[]; reviewLogs: ReviewLog[] }
): Promise<{ words: WordItem[]; reviewLogs: ReviewLog[]; syncedAt: number }> {
  const baseUrl = normalizeBaseUrl(settings.supabaseUrl);
  const apiKey = settings.supabaseAnonKey.trim();
  const table = settings.supabaseTable.trim() || 'ebbinghaus_sync';
  const profileId = settings.supabaseProfileId.trim() || 'personal-default';

  if (!baseUrl || !apiKey) {
    throw new Error('请先填写 Supabase Project URL 和 Publishable / Anon Key');
  }
  if (profileId.length < 6) {
    throw new Error('同步标识 ID 长度至少 6 位（例如 ryan-vocab-sync）');
  }

  const headers = buildSupabaseHeaders(apiKey);

  // 1. 拉取远端快照
  const getRes = await fetch(
    `${baseUrl}/rest/v1/${encodeURIComponent(table)}?id=eq.${encodeURIComponent(profileId)}&select=payload`,
    { headers }
  );
  if (!getRes.ok) {
    const errText = await getRes.text();
    throw new Error(`Supabase 读取失败 (${getRes.status}): ${errText.slice(0, 120)}`);
  }

  const rows = (await getRes.json()) as Array<{ payload?: SyncPayload }>;
  const remotePayload = rows[0]?.payload;
  const merged = remotePayload
    ? mergeSyncData(localData, {
        words: remotePayload.words || [],
        reviewLogs: remotePayload.reviewLogs || [],
      })
    : localData;

  // 2. 写回合并后的最新快照 (upsert，仅上传瘦身后的学习进度与自定义词)
  const now = Date.now();
  const nextPayload: SyncPayload = {
    version: 1,
    exportedAt: now,
    words: extractSyncableWords(merged.words),
    reviewLogs: merged.reviewLogs,
    installedBookIds: settings.installedBookIds,
    activeBookId: settings.activeBookId,
  };

  const upsertRes = await fetch(`${baseUrl}/rest/v1/${encodeURIComponent(table)}`, {
    method: 'POST',
    headers: {
      ...headers,
      Prefer: 'resolution=merge-duplicates',
    },
    body: JSON.stringify({
      id: profileId,
      payload: nextPayload,
      updated_at: new Date(now).toISOString(),
    }),
  });

  if (!upsertRes.ok) {
    const errText = await upsertRes.text();
    throw new Error(`Supabase 写入失败 (${upsertRes.status}): ${errText.slice(0, 120)}`);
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
