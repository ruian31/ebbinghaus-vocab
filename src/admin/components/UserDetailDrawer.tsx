import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Copy,
  Download,
  KeyRound,
  LockOpen,
  RefreshCw,
  ShieldBan,
  Sparkles,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  PAYLOAD_LIMIT_BYTES,
  PAYLOAD_WARNING_BYTES,
  downloadUserSnapshot,
  fetchAdminUserDetail,
  formatBytes,
  formatDateTime,
  formatNumber,
  formatShortDate,
  generateTempPassword,
  getAuditActionLabel,
  resetUserPassword,
  updateUserBanStatus,
} from '../lib/adminApi';
import { resolveBookLabel, type AdminBookInfo } from '../lib/bookCatalog';
import type { AdminActor, AdminUserDetailResponse } from '../types';

interface UserDetailDrawerProps {
  userId: string | null;
  accessToken: string;
  actor: AdminActor;
  resolvedDark: boolean;
  bookMap: Record<string, AdminBookInfo>;
  onClose: () => void;
  onUserMutated: () => void;
}

const BAN_DURATIONS = [
  { value: '24h', label: '封禁 24 小时' },
  { value: '168h', label: '封禁 7 天' },
  { value: '720h', label: '封禁 30 天' },
  { value: '876000h', label: '永久封禁' },
] as const;

export function UserDetailDrawer({
  userId,
  accessToken,
  actor,
  resolvedDark,
  bookMap,
  onClose,
  onUserMutated,
}: UserDetailDrawerProps) {
  const [detail, setDetail] = useState<AdminUserDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'emerald' | 'rose'; text: string } | null>(null);

  // 重置密码面板
  const [showResetForm, setShowResetForm] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [resetReason, setResetReason] = useState('');
  const [copiedPwd, setCopiedPwd] = useState(false);

  // 封禁面板
  const [showBanForm, setShowBanForm] = useState(false);
  const [banDuration, setBanDuration] = useState<string>('876000h');
  const [banReason, setBanReason] = useState('');

  const [busyAction, setBusyAction] = useState<'reset' | 'ban' | 'export' | null>(null);

  const loadDetail = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminUserDetail(accessToken, userId, 30);
      setDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载用户详情失败');
    } finally {
      setLoading(false);
    }
  }, [accessToken, userId]);

  useEffect(() => {
    if (!userId) {
      setDetail(null);
      setNotice(null);
      setShowResetForm(false);
      setShowBanForm(false);
      return;
    }
    setNotice(null);
    setShowResetForm(false);
    setShowBanForm(false);
    void loadDetail();
  }, [userId, loadDetail]);

  useEffect(() => {
    if (!userId) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [userId, onClose]);

  if (!userId) return null;

  const isSelf = userId === actor.userId;
  const user = detail?.user;
  const payloadPct = user
    ? Math.min(100, Math.round((user.payloadBytes / PAYLOAD_LIMIT_BYTES) * 100))
    : 0;
  const isPayloadWarn = Boolean(user && user.payloadBytes >= PAYLOAD_WARNING_BYTES);

  const handleOpenReset = () => {
    setNewPassword(generateTempPassword(12));
    setResetReason('');
    setCopiedPwd(false);
    setShowBanForm(false);
    setShowResetForm(true);
  };

  const handleCopyPassword = async () => {
    if (!newPassword) return;
    try {
      await navigator.clipboard.writeText(newPassword);
      setCopiedPwd(true);
      window.setTimeout(() => setCopiedPwd(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleConfirmResetPassword = async () => {
    if (newPassword.length < 6) {
      setNotice({ tone: 'rose', text: '临时密码至少需要 6 位字符' });
      return;
    }
    setBusyAction('reset');
    setNotice(null);
    try {
      await resetUserPassword(accessToken, userId, newPassword, resetReason.trim());
      setShowResetForm(false);
      setNotice({
        tone: 'emerald',
        text: '临时密码已重置生效（已写入审计日志，密码明文未落库），请通过安全渠道告知用户。',
      });
      onUserMutated();
      await loadDetail();
    } catch (err) {
      setNotice({
        tone: 'rose',
        text: err instanceof Error ? err.message : '重置密码失败',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmBanToggle = async (targetBanned: boolean) => {
    setBusyAction('ban');
    setNotice(null);
    try {
      await updateUserBanStatus(accessToken, userId, {
        banned: targetBanned,
        duration: targetBanned ? banDuration : undefined,
        reason: banReason.trim(),
      });
      setShowBanForm(false);
      setBanReason('');
      setNotice({
        tone: 'emerald',
        text: targetBanned ? '已封禁该账号并记入审计日志。' : '已解除该账号封禁状态并记入审计日志。',
      });
      onUserMutated();
      await loadDetail();
    } catch (err) {
      setNotice({
        tone: 'rose',
        text: err instanceof Error ? err.message : '更新封禁状态失败',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportSnapshot = async () => {
    setBusyAction('export');
    setNotice(null);
    try {
      const res = await downloadUserSnapshot(accessToken, userId, user?.username || userId);
      setNotice({
        tone: 'emerald',
        text: `已导出云端快照 ${res.filename}（${formatBytes(res.bytes)}），并写入审计日志。`,
      });
      await loadDetail();
    } catch (err) {
      setNotice({
        tone: 'rose',
        text: err instanceof Error ? err.message : '导出快照失败',
      });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs"
        onClick={onClose}
      />

      <div className="relative z-10 flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl dark:bg-slate-900">
        {/* 顶栏 */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">
                {user?.username || '用户详情'}
              </h2>
              {user?.isBanned && (
                <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:text-rose-300">
                  已封禁
                </span>
              )}
              {isSelf && (
                <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                  当前管理员
                </span>
              )}
            </div>
            <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
              {userId}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadDetail()}
              disabled={loading}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-500 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
              title="刷新详情"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-500 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
              aria-label="关闭"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 内容滚动区 */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {notice && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs ${
                notice.tone === 'emerald'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
              }`}
            >
              {notice.text}
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}

          {loading && !detail ? (
            <div className="space-y-3">
              <div className="h-24 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
              <div className="h-44 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
            </div>
          ) : user ? (
            <>
              {/* 运维操作栏 */}
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    账号运维操作
                  </span>
                  <span className="text-[11px] text-slate-400">所有操作自动写入审计日志</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isSelf || busyAction !== null}
                    onClick={handleOpenReset}
                    title={isSelf ? '不能在此重置当前登录管理员自身密码' : '为用户生成临时密码'}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-amber-500" />
                    重置密码
                  </button>

                  {user.isBanned ? (
                    <button
                      type="button"
                      disabled={isSelf || busyAction !== null}
                      onClick={() => void handleConfirmBanToggle(false)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-45 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                    >
                      <LockOpen className="h-3.5 w-3.5" />
                      {busyAction === 'ban' ? '解封中...' : '解除封禁'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isSelf || busyAction !== null}
                      onClick={() => {
                        setShowResetForm(false);
                        setShowBanForm(true);
                      }}
                      title={isSelf ? '不允许封禁自身账号' : '禁止该用户登录'}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-medium text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-rose-900/60 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/40"
                    >
                      <ShieldBan className="h-3.5 w-3.5" />
                      封禁账号
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={!user.hasSynced || busyAction !== null}
                    onClick={() => void handleExportSnapshot()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5 text-indigo-500" />
                    {busyAction === 'export' ? '导出中...' : '导出云端快照 JSON'}
                  </button>
                </div>

                {/* 内联重置密码表单 */}
                {showResetForm && (
                  <div className="mt-4 space-y-3 rounded-xl border border-amber-200 bg-white p-3.5 dark:border-amber-900/60 dark:bg-slate-900">
                    <div className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                      为 {user.username} 设置临时密码
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="输入 6~128 位临时密码"
                        className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950"
                      />
                      <button
                        type="button"
                        onClick={() => setNewPassword(generateTempPassword(12))}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                      >
                        随机生成
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyPassword()}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                      >
                        {copiedPwd ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                            已复制
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            复制
                          </>
                        )}
                      </button>
                    </div>
                    <input
                      type="text"
                      value={resetReason}
                      onChange={(e) => setResetReason(e.target.value)}
                      placeholder="备注原因（可选，如：用户忘密申请重置，将写入审计日志）"
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowResetForm(false)}
                        className="rounded-lg px-3 py-1.5 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        disabled={busyAction === 'reset'}
                        onClick={() => void handleConfirmResetPassword()}
                        className="rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-amber-500 disabled:opacity-50"
                      >
                        {busyAction === 'reset' ? '提交中...' : '确认重置密码'}
                      </button>
                    </div>
                  </div>
                )}

                {/* 内联封禁表单 */}
                {showBanForm && (
                  <div className="mt-4 space-y-3 rounded-xl border border-rose-200 bg-white p-3.5 dark:border-rose-900/60 dark:bg-slate-900">
                    <div className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                      封禁账号 {user.username}
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <select
                        value={banDuration}
                        onChange={(e) => setBanDuration(e.target.value)}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-950"
                      >
                        {BAN_DURATIONS.map((d) => (
                          <option key={d.value} value={d.value}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={banReason}
                        onChange={(e) => setBanReason(e.target.value)}
                        placeholder="封禁原因（可选，写入审计日志）"
                        className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowBanForm(false)}
                        className="rounded-lg px-3 py-1.5 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        disabled={busyAction === 'ban'}
                        onClick={() => void handleConfirmBanToggle(true)}
                        className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-rose-500 disabled:opacity-50"
                      >
                        {busyAction === 'ban' ? '提交中...' : '确认封禁'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 基础信息与学习指标 */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <MiniStat label="已学词数" value={formatNumber(user.learnedWordCount)} />
                <MiniStat label="已掌握" value={formatNumber(user.masteredWordCount)} />
                <MiniStat label="累计复习" value={formatNumber(user.totalReviewCount)} />
                <MiniStat label="活跃天数" value={`${formatNumber(user.activeDayCount)} 天`} />
              </div>

              {/* 账号元数据与同步体积健康 */}
              <div className="rounded-2xl border border-slate-200/80 p-4 dark:border-slate-800">
                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <MetaRow label="注册时间" value={formatDateTime(user.createdAt)} />
                  <MetaRow label="最后登录" value={formatDateTime(user.lastSignInAt)} />
                  <MetaRow label="最后云同步" value={formatDateTime(user.lastSyncedAt)} />
                  <MetaRow
                    label="最近复习日"
                    value={user.lastStudyDate || formatDateTime(user.lastReviewedAt)}
                  />
                  <MetaRow label="自定义词条" value={`${formatNumber(user.customWordCount)} 词`} />
                  <MetaRow
                    label="AI 加密同步"
                    value={
                      user.hasEncryptedAiConfig ? (
                        <span className="inline-flex items-center gap-1 text-violet-600 dark:text-violet-300">
                          <Sparkles className="h-3 w-3" />
                          已启用（仅密文存储）
                        </span>
                      ) : (
                        '未启用'
                      )
                    }
                  />
                  {user.isBanned && (
                    <MetaRow
                      label="封禁截止"
                      value={formatDateTime(user.bannedUntil)}
                    />
                  )}
                </div>

                {/* 5MB 同步体积条 */}
                <div className="mt-4 border-t border-slate-100 pt-3.5 dark:border-slate-800">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                      {isPayloadWarn && <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />}
                      云端快照体积健康度
                    </span>
                    <span className="tabular-nums text-slate-500 dark:text-slate-400">
                      {formatBytes(user.payloadBytes)} / 5.00 MB ({payloadPct}%)
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all ${
                        payloadPct >= 85
                          ? 'bg-rose-500'
                          : isPayloadWarn
                            ? 'bg-amber-500'
                            : 'bg-indigo-500'
                      }`}
                      style={{ width: `${Math.max(user.hasSynced ? 2 : 0, payloadPct)}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* 近 30 天复习曲线 */}
              <div className="rounded-2xl border border-slate-200/80 p-4 dark:border-slate-800">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    近 30 天每日复习次数
                  </h3>
                  <span className="text-[11px] text-slate-400">仅展示聚合计数，不展示具体词条</span>
                </div>
                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={detail?.dailyActivity || []}
                      margin={{ top: 6, right: 6, left: -18, bottom: 0 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke={resolvedDark ? '#1e293b' : '#e2e8f0'}
                        vertical={false}
                      />
                      <XAxis
                        dataKey="date"
                        tickFormatter={formatShortDate}
                        tick={{ fontSize: 10, fill: resolvedDark ? '#94a3b8' : '#64748b' }}
                        tickLine={false}
                        axisLine={false}
                        minTickGap={16}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 10, fill: resolvedDark ? '#94a3b8' : '#64748b' }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: resolvedDark ? '#0f172a' : '#ffffff',
                          borderColor: resolvedDark ? '#334155' : '#e2e8f0',
                          borderRadius: '10px',
                          fontSize: '12px',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="reviews"
                        name="复习次数"
                        stroke="#6366f1"
                        fill="#6366f1"
                        fillOpacity={resolvedDark ? 0.25 : 0.16}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* 词书与水平测验 */}
              <div className="rounded-2xl border border-slate-200/80 p-4 dark:border-slate-800">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <BookOpen className="h-3.5 w-3.5 text-indigo-500" />
                  词书与词汇量测评
                </div>
                <div className="mt-3 space-y-2.5 text-xs">
                  <div>
                    <span className="text-slate-500">当前在学：</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {resolveBookLabel(user.activeBookId, bookMap)}
                    </span>
                  </div>
                  <div>
                    <div className="mb-1.5 text-slate-500">
                      已安装词书（{user.installedBookIds.length} 本）：
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {user.installedBookIds.length === 0 ? (
                        <span className="text-slate-400">暂无</span>
                      ) : (
                        user.installedBookIds.map((id) => (
                          <span
                            key={id}
                            className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          >
                            {bookMap[id]?.name || id}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                  {detail?.placementResult && (
                    <div className="mt-2 rounded-xl bg-indigo-50/70 p-3 dark:bg-indigo-950/30">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-indigo-800 dark:text-indigo-200">
                          估算词汇量：{formatNumber(detail.placementResult.estimatedVocab)} 词（
                          {detail.placementResult.levelLabel}）
                        </span>
                        <span className="text-[11px] text-indigo-600/80 dark:text-indigo-300/80">
                          {formatDateTime(
                            new Date(detail.placementResult.testedAt).toISOString()
                          )}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                        {detail.placementResult.levelSummary} · 答对{' '}
                        {detail.placementResult.correctCount}/{detail.placementResult.questionCount}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* 该用户近期关联审计日志 */}
              <div className="rounded-2xl border border-slate-200/80 p-4 dark:border-slate-800">
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  最近关联审计记录
                </h3>
                {!detail?.recentAuditLogs || detail.recentAuditLogs.length === 0 ? (
                  <p className="mt-2.5 text-xs text-slate-400">暂无管理员操作记录</p>
                ) : (
                  <ul className="mt-3 divide-y divide-slate-100 text-xs dark:divide-slate-800">
                    {detail.recentAuditLogs.map((log) => {
                      const badge = getAuditActionLabel(log.action);
                      return (
                        <li key={log.id} className="flex items-start justify-between gap-3 py-2">
                          <div>
                            <span className="font-medium text-slate-800 dark:text-slate-200">
                              {badge.label}
                            </span>
                            <span className="mx-1.5 text-slate-400">by</span>
                            <span className="text-slate-600 dark:text-slate-300">
                              {log.actorUsername}
                            </span>
                            {typeof log.detail?.reason === 'string' && log.detail.reason && (
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                原因：{log.detail.reason}
                              </div>
                            )}
                          </div>
                          <span className="shrink-0 tabular-nums text-[11px] text-slate-400">
                            {formatDateTime(log.createdAt)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/60">
      <div className="text-[11px] text-slate-500 dark:text-slate-400">{label}</div>
      <div className="mt-1 text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
        {value}
      </div>
    </div>
  );
}

function MetaRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-slate-500 dark:text-slate-400">{label}</span>
      <span className="text-right font-medium tabular-nums text-slate-800 dark:text-slate-200">
        {value}
      </span>
    </div>
  );
}
