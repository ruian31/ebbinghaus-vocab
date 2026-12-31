import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw, Search } from 'lucide-react';
import {
  fetchAuditLogs,
  formatBytes,
  formatDateTime,
  formatNumber,
  getAuditActionLabel,
} from '../lib/adminApi';
import type { AdminAuditLogItem, AdminAuditLogsResponse } from '../types';

interface AuditLogsPanelProps {
  accessToken: string;
  onSelectUser: (userId: string) => void;
}

const ACTION_OPTIONS = [
  { value: 'all', label: '全部操作类型' },
  { value: 'reset_password', label: '重置密码' },
  { value: 'ban_user', label: '封禁账号' },
  { value: 'unban_user', label: '解封账号' },
  { value: 'export_snapshot', label: '导出快照' },
  { value: 'backfill_summaries', label: '校准摘要' },
] as const;

function formatAuditDetail(log: AdminAuditLogItem): string {
  const detail = log.detail || {};
  const parts: string[] = [];
  if (typeof detail.reason === 'string' && detail.reason.trim()) {
    parts.push(`原因：${detail.reason.trim()}`);
  }
  if (typeof detail.duration === 'string' && detail.duration !== 'none') {
    parts.push(`时长：${detail.duration === '876000h' ? '永久' : detail.duration}`);
  }
  if (typeof detail.exportBytes === 'number') {
    parts.push(`导出体积：${formatBytes(detail.exportBytes)}`);
  }
  if (typeof detail.wordCount === 'number' || typeof detail.reviewLogCount === 'number') {
    parts.push(
      `词条 ${formatNumber(Number(detail.wordCount || 0))} / 日志 ${formatNumber(
        Number(detail.reviewLogCount || 0)
      )}`
    );
  }
  if (typeof detail.userSummariesBackfilled === 'number') {
    parts.push(
      `回填注册用户 ${formatNumber(detail.userSummariesBackfilled)} / 口令空间 ${formatNumber(
        Number(detail.passphraseSummariesBackfilled || 0)
      )}`
    );
  }
  return parts.length > 0 ? parts.join(' · ') : '—';
}

const TONE_CLASS_MAP = {
  indigo: 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300',
  amber: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  emerald: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  rose: 'bg-rose-500/12 text-rose-700 dark:text-rose-300',
  slate: 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
} as const;

export function AuditLogsPanel({ accessToken, onSelectUser }: AuditLogsPanelProps) {
  const [actionFilter, setActionFilter] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [data, setData] = useState<AdminAuditLogsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAuditLogs(accessToken, {
        action: actionFilter,
        search: debouncedSearch,
        page,
        pageSize,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载审计日志失败');
    } finally {
      setLoading(false);
    }
  }, [accessToken, actionFilter, debouncedSearch, page]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            审计日志
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            共 {formatNumber(data?.total ?? 0)} 条管理员操作轨迹（重置密码不记录任何密码明文）
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadLogs()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 self-start rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50 sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          刷新日志
        </button>
      </div>

      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="搜索操作管理员或目标用户名..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pr-3 pl-9 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
        <select
          value={actionFilter}
          onChange={(e) => {
            setActionFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
        >
          {ACTION_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <th className="px-4 py-3 font-medium">时间</th>
                <th className="px-3 py-3 font-medium">操作动作</th>
                <th className="px-3 py-3 font-medium">执行管理员</th>
                <th className="px-3 py-3 font-medium">目标用户</th>
                <th className="px-3 py-3 font-medium">操作详情</th>
                <th className="px-4 py-3 text-right font-medium">来源 IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {loading && !data ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={6} className="px-4 py-4">
                      <div className="h-5 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                    </td>
                  </tr>
                ))
              ) : data && data.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                    暂无审计日志记录
                  </td>
                </tr>
              ) : (
                data?.items.map((log) => {
                  const badge = getAuditActionLabel(log.action);
                  return (
                    <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-300">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                            TONE_CLASS_MAP[badge.tone]
                          }`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-medium text-slate-800 dark:text-slate-200">
                        {log.actorUsername}
                      </td>
                      <td className="px-3 py-3">
                        {log.targetUserId ? (
                          <button
                            type="button"
                            onClick={() => onSelectUser(log.targetUserId!)}
                            className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                          >
                            {log.targetUsername || log.targetUserId.slice(0, 8)}
                          </button>
                        ) : (
                          <span className="text-slate-400">全局任务</span>
                        )}
                      </td>
                      <td className="max-w-sm px-3 py-3 text-slate-600 dark:text-slate-300">
                        {formatAuditDetail(log)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[11px] text-slate-400">
                        {log.ipAddress || '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <div>
            第 <span className="font-medium text-slate-800 dark:text-slate-200">{page}</span> /{' '}
            {totalPages} 页 · 共 {formatNumber(data?.total ?? 0)} 条
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              上一页
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              下一页
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
