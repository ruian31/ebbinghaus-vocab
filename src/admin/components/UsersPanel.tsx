import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  RefreshCw,
  Search,
  ShieldBan,
  Sparkles,
} from 'lucide-react';
import {
  PAYLOAD_WARNING_BYTES,
  fetchAdminUsers,
  formatBytes,
  formatDateTime,
  formatNumber,
} from '../lib/adminApi';
import { resolveBookLabel, type AdminBookInfo } from '../lib/bookCatalog';
import type { AdminUserListResponse, AdminUserSortBy } from '../types';

interface UsersPanelProps {
  accessToken: string;
  bookMap: Record<string, AdminBookInfo>;
  initialSyncFilter?: 'all' | 'synced' | 'unsynced' | 'warning';
  refreshSignal: number;
  onSelectUser: (userId: string) => void;
}

const SORT_OPTIONS: Array<{ key: AdminUserSortBy; label: string }> = [
  { key: 'created_at', label: '注册时间' },
  { key: 'last_synced_at', label: '最后同步' },
  { key: 'last_sign_in_at', label: '最后登录' },
  { key: 'learned_word_count', label: '已学词数' },
  { key: 'total_review_count', label: '总复习数' },
  { key: 'payload_bytes', label: '快照体积' },
];

export function UsersPanel({
  accessToken,
  bookMap,
  initialSyncFilter = 'all',
  refreshSignal,
  onSelectUser,
}: UsersPanelProps) {
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'banned'>('all');
  const [syncFilter, setSyncFilter] = useState<'all' | 'synced' | 'unsynced' | 'warning'>(
    initialSyncFilter
  );
  const [sortBy, setSortBy] = useState<AdminUserSortBy>('created_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [data, setData] = useState<AdminUserListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSyncFilter(initialSyncFilter);
    setPage(1);
  }, [initialSyncFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminUsers(accessToken, {
        search: debouncedSearch,
        status: statusFilter,
        sync: syncFilter,
        sortBy,
        sortDir,
        page,
        pageSize,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载用户列表失败');
    } finally {
      setLoading(false);
    }
  }, [accessToken, debouncedSearch, statusFilter, syncFilter, sortBy, sortDir, page]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers, refreshSignal]);

  const handleSortClick = (column: AdminUserSortBy) => {
    if (sortBy === column) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(column);
      setSortDir('desc');
    }
    setPage(1);
  };

  const totalPages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            用户管理
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            共 {formatNumber(data?.total ?? 0)} 位匹配用户 · 点击任意行打开隐私友好详情与运维操作
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadUsers()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 self-start rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50 sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          刷新列表
        </button>
      </div>

      {/* 搜索与筛选工具栏 */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索用户名、邮箱或用户 UUID..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pr-3 pl-9 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'all' | 'active' | 'banned');
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="all">全部账号状态</option>
              <option value="active">仅正常账号</option>
              <option value="banned">仅已封禁账号</option>
            </select>

            <select
              value={syncFilter}
              onChange={(e) => {
                setSyncFilter(e.target.value as 'all' | 'synced' | 'unsynced' | 'warning');
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="all">全部同步状态</option>
              <option value="synced">已有云同步</option>
              <option value="unsynced">尚未云同步</option>
              <option value="warning">体积预警 (≥ 3.5MB)</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as AdminUserSortBy);
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  按{opt.label}排序
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
                setPage(1);
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              title="切换升序/降序"
            >
              {sortDir === 'desc' ? (
                <>
                  <ArrowDown className="h-3.5 w-3.5" />
                  降序
                </>
              ) : (
                <>
                  <ArrowUp className="h-3.5 w-3.5" />
                  升序
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* 用户数据表 */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <th className="px-4 py-3 font-medium">用户</th>
                <th className="px-3 py-3 font-medium">状态与云同步</th>
                <th className="px-3 py-3 font-medium">在学词书 / 测评</th>
                <th className="px-3 py-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSortClick('learned_word_count')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    已学 / 掌握
                    {sortBy === 'learned_word_count' &&
                      (sortDir === 'desc' ? (
                        <ArrowDown className="h-3 w-3" />
                      ) : (
                        <ArrowUp className="h-3 w-3" />
                      ))}
                  </button>
                </th>
                <th className="px-3 py-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSortClick('total_review_count')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    总复习 / 活跃天
                    {sortBy === 'total_review_count' &&
                      (sortDir === 'desc' ? (
                        <ArrowDown className="h-3 w-3" />
                      ) : (
                        <ArrowUp className="h-3 w-3" />
                      ))}
                  </button>
                </th>
                <th className="px-3 py-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSortClick('payload_bytes')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    快照体积
                    {sortBy === 'payload_bytes' &&
                      (sortDir === 'desc' ? (
                        <ArrowDown className="h-3 w-3" />
                      ) : (
                        <ArrowUp className="h-3 w-3" />
                      ))}
                  </button>
                </th>
                <th className="px-4 py-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSortClick('created_at')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    注册 / 最后同步
                    {sortBy === 'created_at' &&
                      (sortDir === 'desc' ? (
                        <ArrowDown className="h-3 w-3" />
                      ) : (
                        <ArrowUp className="h-3 w-3" />
                      ))}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {loading && !data ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={7} className="px-4 py-4">
                      <div className="h-5 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                    </td>
                  </tr>
                ))
              ) : data && data.items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-slate-400">
                    未找到符合条件的用户
                  </td>
                </tr>
              ) : (
                data?.items.map((user) => {
                  const isWarn = user.payloadBytes >= PAYLOAD_WARNING_BYTES;
                  return (
                    <tr
                      key={user.userId}
                      onClick={() => onSelectUser(user.userId)}
                      className="cursor-pointer transition hover:bg-indigo-50/40 dark:hover:bg-slate-800/50"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                              <span className="max-w-[160px] truncate">{user.username}</span>
                              {user.hasEncryptedAiConfig && (
                                <span
                                  title="已开启端到端加密 AI 配置同步"
                                  className="inline-flex items-center rounded bg-violet-500/10 px-1 py-0.5 text-[10px] font-medium text-violet-600 dark:text-violet-300"
                                >
                                  <Sparkles className="mr-0.5 h-2.5 w-2.5" />
                                  AI
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                              {user.userId.slice(0, 8)}…
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {user.isBanned ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/12 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:text-rose-300">
                              <ShieldBan className="h-3 w-3" />
                              已封禁
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-emerald-500/12 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                              正常
                            </span>
                          )}

                          {user.hasSynced ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/12 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:text-sky-300">
                              <Cloud className="h-3 w-3" />
                              已同步
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                              <CloudOff className="h-3 w-3" />
                              未同步
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-3 py-3">
                        <div className="max-w-[200px] truncate text-slate-700 dark:text-slate-200">
                          {user.hasSynced ? resolveBookLabel(user.activeBookId, bookMap) : '—'}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          {user.estimatedVocab != null
                            ? `词汇量 ≈ ${formatNumber(user.estimatedVocab)}${
                                user.placementLevel ? ` · ${user.placementLevel}` : ''
                              }`
                            : user.installedBookCount > 0
                              ? `已装 ${user.installedBookCount} 本词书`
                              : '未测评'}
                        </div>
                      </td>

                      <td className="px-3 py-3 text-right tabular-nums">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {formatNumber(user.learnedWordCount)}
                        </div>
                        <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                          已掌 {formatNumber(user.masteredWordCount)}
                        </div>
                      </td>

                      <td className="px-3 py-3 text-right tabular-nums">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {formatNumber(user.totalReviewCount)}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {formatNumber(user.activeDayCount)} 天
                          {user.lastStudyDate ? ` · ${user.lastStudyDate}` : ''}
                        </div>
                      </td>

                      <td className="px-3 py-3 text-right tabular-nums">
                        <div
                          className={`inline-flex items-center gap-1 font-medium ${
                            isWarn
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {isWarn && <AlertTriangle className="h-3.5 w-3.5" />}
                          {user.hasSynced ? formatBytes(user.payloadBytes) : '—'}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right tabular-nums">
                        <div className="text-slate-700 dark:text-slate-300">
                          {formatDateTime(user.createdAt)}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          同步：{formatDateTime(user.lastSyncedAt)}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* 分页条 */}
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
