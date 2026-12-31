import type {
  AdminActor,
  AdminAuditLogsResponse,
  AdminBackfillResponse,
  AdminOverviewResponse,
  AdminUserDetailResponse,
  AdminUserListResponse,
  AdminUserSortBy,
} from '../types';

export const PAYLOAD_LIMIT_BYTES = 5 * 1024 * 1024;
export const PAYLOAD_WARNING_BYTES = Math.round(PAYLOAD_LIMIT_BYTES * 0.7);

export class AdminApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'AdminApiError';
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(
  path: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers,
    });
  } catch {
    throw new AdminApiError('网络请求失败，请检查网络连接后重试', 0);
  }

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // non-json response
  }

  if (!res.ok) {
    const errObj =
      data && typeof data === 'object' && 'error' in data
        ? (data as { error?: { message?: string; code?: string } }).error
        : undefined;
    throw new AdminApiError(
      errObj?.message || `请求失败 (${res.status})`,
      res.status,
      errObj?.code
    );
  }

  return data as T;
}

export async function fetchAdminMe(accessToken: string): Promise<{ actor: AdminActor }> {
  return requestJson('/api/admin/me', accessToken);
}

export async function fetchAdminOverview(
  accessToken: string,
  days: number
): Promise<AdminOverviewResponse> {
  return requestJson(`/api/admin/overview?days=${encodeURIComponent(String(days))}`, accessToken);
}

export interface ListUsersParams {
  search?: string;
  status?: 'all' | 'active' | 'banned';
  sync?: 'all' | 'synced' | 'unsynced' | 'warning';
  sortBy?: AdminUserSortBy;
  sortDir?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export async function fetchAdminUsers(
  accessToken: string,
  params: ListUsersParams
): Promise<AdminUserListResponse> {
  const query = new URLSearchParams();
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.status && params.status !== 'all') query.set('status', params.status);
  if (params.sync && params.sync !== 'all') query.set('sync', params.sync);
  if (params.sortBy) query.set('sortBy', params.sortBy);
  if (params.sortDir) query.set('sortDir', params.sortDir);
  query.set('page', String(params.page ?? 1));
  query.set('pageSize', String(params.pageSize ?? 20));
  return requestJson(`/api/admin/users?${query.toString()}`, accessToken);
}

export async function fetchAdminUserDetail(
  accessToken: string,
  userId: string,
  days = 30
): Promise<AdminUserDetailResponse> {
  return requestJson(
    `/api/admin/users/${encodeURIComponent(userId)}?days=${encodeURIComponent(String(days))}`,
    accessToken
  );
}

export async function resetUserPassword(
  accessToken: string,
  userId: string,
  newPassword: string,
  reason: string
): Promise<{ ok: boolean; username: string; updatedAt: string }> {
  return requestJson(`/api/admin/users/${encodeURIComponent(userId)}/reset-password`, accessToken, {
    method: 'POST',
    body: JSON.stringify({ newPassword, reason }),
  });
}

export async function updateUserBanStatus(
  accessToken: string,
  userId: string,
  payload: { banned: boolean; duration?: string; reason?: string }
): Promise<{ ok: boolean; username: string; isBanned: boolean; bannedUntil: string | null }> {
  return requestJson(`/api/admin/users/${encodeURIComponent(userId)}/ban`, accessToken, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function downloadUserSnapshot(
  accessToken: string,
  userId: string,
  fallbackUsername: string
): Promise<{ filename: string; bytes: number }> {
  const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/export`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!res.ok) {
    let message = `导出快照失败 (${res.status})`;
    try {
      const errData = (await res.json()) as { error?: { message?: string } };
      if (errData?.error?.message) message = errData.error.message;
    } catch {
      // ignore
    }
    throw new AdminApiError(message, res.status);
  }

  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') || '';
  const match = /filename="([^"]+)"/i.exec(disposition);
  const filename =
    match?.[1] ||
    `ebbinghaus-snapshot-${fallbackUsername || userId}-${new Date().toISOString().slice(0, 10)}.json`;

  const objectUrl = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }

  return { filename, bytes: blob.size };
}

export async function fetchAuditLogs(
  accessToken: string,
  params: { action?: string; search?: string; page?: number; pageSize?: number }
): Promise<AdminAuditLogsResponse> {
  const query = new URLSearchParams();
  if (params.action && params.action !== 'all') query.set('action', params.action);
  if (params.search?.trim()) query.set('search', params.search.trim());
  query.set('page', String(params.page ?? 1));
  query.set('pageSize', String(params.pageSize ?? 20));
  return requestJson(`/api/admin/audit-logs?${query.toString()}`, accessToken);
}

export async function triggerAdminBackfill(
  accessToken: string
): Promise<AdminBackfillResponse> {
  return requestJson('/api/admin/backfill', accessToken, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function formatBytes(bytes: number): string {
  const value = Math.max(0, Number(bytes) || 0);
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatNumber(n: number | null | undefined): string {
  const val = Number(n ?? 0);
  if (!Number.isFinite(val)) return '0';
  return val.toLocaleString('zh-CN');
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatShortDate(dateStr: string): string {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${Number(parts[1])}/${Number(parts[2])}`;
  }
  return dateStr;
}

export function generateTempPassword(length = 12): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

export function getAuditActionLabel(action: string): {
  label: string;
  tone: 'indigo' | 'amber' | 'emerald' | 'rose' | 'slate';
} {
  switch (action) {
    case 'reset_password':
      return { label: '重置密码', tone: 'amber' };
    case 'ban_user':
      return { label: '封禁账号', tone: 'rose' };
    case 'unban_user':
      return { label: '解封账号', tone: 'emerald' };
    case 'export_snapshot':
      return { label: '导出快照', tone: 'indigo' };
    case 'backfill_summaries':
      return { label: '校准摘要', tone: 'slate' };
    default:
      return { label: action || '未知操作', tone: 'slate' };
  }
}
