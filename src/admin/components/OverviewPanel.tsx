import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Database,
  HardDrive,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  PAYLOAD_LIMIT_BYTES,
  PAYLOAD_WARNING_BYTES,
  fetchAdminOverview,
  formatBytes,
  formatDateTime,
  formatNumber,
  formatShortDate,
  triggerAdminBackfill,
} from '../lib/adminApi';
import type { AdminBookInfo } from '../lib/bookCatalog';
import type { AdminOverviewResponse } from '../types';

interface OverviewPanelProps {
  accessToken: string;
  resolvedDark: boolean;
  bookMap: Record<string, AdminBookInfo>;
  onOpenUser: (userId: string) => void;
  onJumpToWarningUsers: () => void;
}

const DAY_OPTIONS = [7, 30, 90] as const;

export function OverviewPanel({
  accessToken,
  resolvedDark,
  bookMap,
  onOpenUser,
  onJumpToWarningUsers,
}: OverviewPanelProps) {
  const [days, setDays] = useState<number>(30);
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [backfilling, setBackfilling] = useState(false);
  const [backfillNotice, setBackfillNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminOverview(accessToken, days);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载总览看板失败');
    } finally {
      setLoading(false);
    }
  }, [accessToken, days]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleBackfill = async () => {
    setBackfilling(true);
    setBackfillNotice(null);
    try {
      const res = await triggerAdminBackfill(accessToken);
      setBackfillNotice(
        `摘要校准完成：已回填 ${res.result.userSummariesBackfilled} 位注册用户与 ${res.result.passphraseSummariesBackfilled} 个口令同步空间`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : '执行摘要校准失败');
    } finally {
      setBackfilling(false);
    }
  };

  const chartColors = useMemo(
    () => ({
      grid: resolvedDark ? '#1e293b' : '#e2e8f0',
      axis: resolvedDark ? '#94a3b8' : '#64748b',
      tooltipBg: resolvedDark ? '#0f172a' : '#ffffff',
      tooltipBorder: resolvedDark ? '#334155' : '#e2e8f0',
      tooltipText: resolvedDark ? '#f1f5f9' : '#0f172a',
    }),
    [resolvedDark]
  );

  const topBooksChartData = useMemo(() => {
    if (!data) return [];
    return data.topBooks.slice(0, 10).map((item) => ({
      ...item,
      name: bookMap[item.bookId]?.name || item.bookId,
    }));
  }, [data, bookMap]);

  const syncRate = useMemo(() => {
    if (!data || data.kpis.totalUsers === 0) return '0%';
    return `${Math.round((data.kpis.syncedUsers / data.kpis.totalUsers) * 100)}%`;
  }, [data]);

  return (
    <div className="space-y-6">
      {/* 顶部标题与操作栏 */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            总览看板
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            基于 Supabase 云同步摘要表实时聚合（客户端零埋点）
            {data?.generatedAt ? ` · 更新于 ${formatDateTime(data.generatedAt)}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900">
            {DAY_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setDays(option)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  days === option
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                近 {option} 天
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void handleBackfill()}
            disabled={backfilling || loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            title="从原表重算所有用户的轻量摘要统计"
          >
            <RotateCcw className={`h-3.5 w-3.5 ${backfilling ? 'animate-spin' : ''}`} />
            {backfilling ? '校准中...' : '校准摘要'}
          </button>

          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
        </div>
      </div>

      {backfillNotice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          {backfillNotice}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-32 animate-pulse rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            />
          ))}
        </div>
      ) : data ? (
        <>
          {/* 核心 KPI 卡片 */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              icon={<Users className="h-4.5 w-4.5 text-indigo-600 dark:text-indigo-400" />}
              iconBg="bg-indigo-50 dark:bg-indigo-500/15"
              title="注册用户总数"
              value={formatNumber(data.kpis.totalUsers)}
              subLines={[
                `今日 +${formatNumber(data.kpis.newUsersToday)} · 近7日 +${formatNumber(data.kpis.newUsers7d)}`,
                `已开启云同步 ${formatNumber(data.kpis.syncedUsers)} (${syncRate}) · 封禁 ${formatNumber(data.kpis.bannedUsers)}`,
              ]}
            />
            <KpiCard
              icon={<Activity className="h-4.5 w-4.5 text-emerald-600 dark:text-emerald-400" />}
              iconBg="bg-emerald-50 dark:bg-emerald-500/15"
              title="学习活跃 DAU / WAU"
              value={`${formatNumber(data.kpis.dauToday)} / ${formatNumber(data.kpis.wau)}`}
              subLines={[
                `昨日 DAU ${formatNumber(data.kpis.dauYesterday)} · MAU ${formatNumber(data.kpis.mau)}`,
                `今日复习 ${formatNumber(data.kpis.reviewsToday)} 次 · 近7日 ${formatNumber(data.kpis.reviews7d)} 次`,
              ]}
            />
            <KpiCard
              icon={<BookOpen className="h-4.5 w-4.5 text-sky-600 dark:text-sky-400" />}
              iconBg="bg-sky-50 dark:bg-sky-500/15"
              title="累计掌握词数"
              value={formatNumber(data.kpis.totalMasteredWords)}
              subLines={[
                `累计学习词条 ${formatNumber(data.kpis.totalLearnedWords)} · 总复习 ${formatNumber(data.kpis.totalReviews)}`,
                `完成水平测验 ${formatNumber(data.kpis.placementUsers)} 人 · AI加密同步 ${formatNumber(data.kpis.aiSyncUsers)} 人`,
              ]}
            />
            <KpiCard
              icon={
                <HardDrive
                  className={`h-4.5 w-4.5 ${
                    data.kpis.payloadWarningUsers > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-violet-600 dark:text-violet-400'
                  }`}
                />
              }
              iconBg={
                data.kpis.payloadWarningUsers > 0
                  ? 'bg-amber-50 dark:bg-amber-500/15'
                  : 'bg-violet-50 dark:bg-violet-500/15'
              }
              title="同步健康与存储"
              value={formatBytes(data.kpis.totalPayloadBytes)}
              subLines={[
                `24h 内同步 ${formatNumber(data.kpis.synced24h)} 人 · 单人最大 ${formatBytes(data.kpis.maxPayloadBytes)}`,
                `超 3.5MB 预警账号：${formatNumber(data.kpis.payloadWarningUsers)} 人`,
              ]}
              action={
                data.kpis.payloadWarningUsers > 0 ? (
                  <button
                    type="button"
                    onClick={onJumpToWarningUsers}
                    className="text-[11px] font-medium text-amber-600 hover:underline dark:text-amber-400"
                  >
                    查看预警用户 →
                  </button>
                ) : undefined
              }
            />
          </div>

          {/* 第一行主图表：注册趋势 + 活跃与复习趋势 */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <ChartCard
              title="用户规模与新增注册趋势"
              subtitle={`近 ${days} 天每日新增（柱）与累计总用户（线）`}
            >
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={data.registrationTrend}
                    margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
                    <XAxis
                      dataKey="date"
                      tickFormatter={formatShortDate}
                      tick={{ fontSize: 11, fill: chartColors.axis }}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={18}
                    />
                    <YAxis
                      yAxisId="left"
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: chartColors.axis }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: chartColors.axis }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: chartColors.tooltipBg,
                        borderColor: chartColors.tooltipBorder,
                        borderRadius: '12px',
                        fontSize: '12px',
                        color: chartColors.tooltipText,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar
                      yAxisId="left"
                      dataKey="newUsers"
                      name="每日新增"
                      fill="#6366f1"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={24}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="cumulativeUsers"
                      name="累计用户"
                      stroke="#10b981"
                      strokeWidth={2}
                      dot={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              title="学习活跃 DAU 与复习量趋势"
              subtitle={`近 ${days} 天按复习日志统计的活跃人数与每日复习次数`}
            >
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={data.activityTrend}
                    margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
                    <XAxis
                      dataKey="date"
                      tickFormatter={formatShortDate}
                      tick={{ fontSize: 11, fill: chartColors.axis }}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={18}
                    />
                    <YAxis
                      yAxisId="left"
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: chartColors.axis }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: chartColors.axis }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: chartColors.tooltipBg,
                        borderColor: chartColors.tooltipBorder,
                        borderRadius: '12px',
                        fontSize: '12px',
                        color: chartColors.tooltipText,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Area
                      yAxisId="left"
                      type="monotone"
                      dataKey="reviews"
                      name="每日复习次数"
                      stroke="#0ea5e9"
                      fill="#0ea5e9"
                      fillOpacity={resolvedDark ? 0.2 : 0.14}
                      strokeWidth={2}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="dau"
                      name="活跃人数 (DAU)"
                      stroke="#f59e0b"
                      strokeWidth={2}
                      dot={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          </div>

          {/* 第二行：热门词书 Top 10 + 三个分布小图 */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="xl:col-span-7">
              <ChartCard
                title="热门词书 Top 10"
                subtitle="按当前在学人数与累计安装人数排序"
              >
                {topBooksChartData.length === 0 ? (
                  <EmptyChartHint text="暂无已同步词书数据" />
                ) : (
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={topBooksChartData}
                        layout="vertical"
                        margin={{ top: 4, right: 16, left: 10, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} horizontal={false} />
                        <XAxis
                          type="number"
                          allowDecimals={false}
                          tick={{ fontSize: 11, fill: chartColors.axis }}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          type="category"
                          dataKey="name"
                          width={118}
                          tick={{ fontSize: 11, fill: chartColors.axis }}
                          tickLine={false}
                          axisLine={false}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: chartColors.tooltipBg,
                            borderColor: chartColors.tooltipBorder,
                            borderRadius: '12px',
                            fontSize: '12px',
                            color: chartColors.tooltipText,
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Bar
                          dataKey="installedCount"
                          name="已安装人数"
                          fill="#94a3b8"
                          radius={[0, 4, 4, 0]}
                          barSize={10}
                        />
                        <Bar
                          dataKey="activeCount"
                          name="当前在学人数"
                          fill="#6366f1"
                          radius={[0, 4, 4, 0]}
                          barSize={10}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </ChartCard>
            </div>

            <div className="space-y-4 xl:col-span-5">
              <ChartCard
                title="水平测验词汇量分布"
                subtitle={`共 ${formatNumber(data.kpis.placementUsers)} 位用户有云端测评报告`}
              >
                <div className="h-32 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.vocabDistribution}
                      margin={{ top: 4, right: 6, left: -18, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 10, fill: chartColors.axis }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 10, fill: chartColors.axis }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: chartColors.tooltipBg,
                          borderColor: chartColors.tooltipBorder,
                          borderRadius: '10px',
                          fontSize: '12px',
                          color: chartColors.tooltipText,
                        }}
                      />
                      <Bar dataKey="count" name="人数" fill="#8b5cf6" radius={[4, 4, 0, 0]} maxBarSize={32} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>

              <ChartCard
                title="活跃学习天数分布"
                subtitle="基于去重后的云端复习打卡天数"
              >
                <div className="h-32 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.activeDaysDistribution}
                      margin={{ top: 4, right: 6, left: -18, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 10, fill: chartColors.axis }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 10, fill: chartColors.axis }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: chartColors.tooltipBg,
                          borderColor: chartColors.tooltipBorder,
                          borderRadius: '10px',
                          fontSize: '12px',
                          color: chartColors.tooltipText,
                        }}
                      />
                      <Bar dataKey="count" name="人数" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={32} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>
            </div>
          </div>

          {/* 第三行：Payload 体积分布与 Top 占用 + 口令同步空间汇总 */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="xl:col-span-5">
              <ChartCard
                title="云端快照体积分布（上限 5MB）"
                subtitle="超过 3.5MB（70%）将标记为预警"
              >
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.payloadBuckets}
                      margin={{ top: 6, right: 6, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 10, fill: chartColors.axis }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: chartColors.axis }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: chartColors.tooltipBg,
                          borderColor: chartColors.tooltipBorder,
                          borderRadius: '10px',
                          fontSize: '12px',
                          color: chartColors.tooltipText,
                        }}
                      />
                      <Bar dataKey="count" name="账号数" radius={[4, 4, 0, 0]} maxBarSize={36}>
                        {data.payloadBuckets.map((entry, idx) => (
                          <Cell
                            key={entry.label}
                            fill={idx === data.payloadBuckets.length - 1 ? '#f59e0b' : '#3b82f6'}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                {/* 口令同步空间聚合卡片（隐私友好：仅聚合统计） */}
                <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                      <KeyRound className="h-3.5 w-3.5 text-indigo-500" />
                      免注册口令同步空间（仅汇总）
                    </div>
                    <span className="text-[11px] text-slate-400">不展示哈希与明细</span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
                    <div>
                      <div className="text-[11px] text-slate-500">空间总数</div>
                      <div className="mt-0.5 font-semibold tabular-nums">
                        {formatNumber(data.passphraseStats.totalSpaces)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">7日 / 30日活跃</div>
                      <div className="mt-0.5 font-semibold tabular-nums">
                        {formatNumber(data.passphraseStats.active7d)} /{' '}
                        {formatNumber(data.passphraseStats.active30d)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">总体积 / 最大</div>
                      <div className="mt-0.5 font-semibold tabular-nums">
                        {formatBytes(data.passphraseStats.totalPayloadBytes)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">体积预警</div>
                      <div
                        className={`mt-0.5 font-semibold tabular-nums ${
                          data.passphraseStats.warningSpaces > 0
                            ? 'text-amber-600 dark:text-amber-400'
                            : ''
                        }`}
                      >
                        {formatNumber(data.passphraseStats.warningSpaces)} 个
                      </div>
                    </div>
                  </div>
                </div>
              </ChartCard>
            </div>

            <div className="xl:col-span-7">
              <ChartCard
                title="快照体积占用 Top 10 账号"
                subtitle="监控接近 5MB 同步写入上限的活跃账号，点击行可查看详情"
              >
                {data.payloadWarnings.length === 0 ? (
                  <EmptyChartHint text="暂无已同步账号" />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <th className="py-2 pr-3 font-medium">用户名</th>
                          <th className="px-3 py-2 font-medium">占用体积 / 上限占比</th>
                          <th className="px-3 py-2 text-right font-medium">已学词 / 复习</th>
                          <th className="py-2 pl-3 text-right font-medium">最后同步</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                        {data.payloadWarnings.map((item) => {
                          const pct = Math.min(
                            100,
                            Math.round((item.payloadBytes / PAYLOAD_LIMIT_BYTES) * 100)
                          );
                          const isWarn = item.payloadBytes >= PAYLOAD_WARNING_BYTES;
                          return (
                            <tr
                              key={item.userId}
                              onClick={() => onOpenUser(item.userId)}
                              className="cursor-pointer transition hover:bg-slate-50 dark:hover:bg-slate-800/50"
                            >
                              <td className="py-2.5 pr-3 font-medium text-slate-800 dark:text-slate-200">
                                <div className="flex items-center gap-1.5">
                                  {isWarn && (
                                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                                  )}
                                  <span className="max-w-[140px] truncate">{item.username}</span>
                                </div>
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="flex items-center gap-2">
                                  <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                                    <div
                                      className={`h-full rounded-full ${
                                        pct >= 85
                                          ? 'bg-rose-500'
                                          : isWarn
                                            ? 'bg-amber-500'
                                            : 'bg-indigo-500'
                                      }`}
                                      style={{ width: `${Math.max(4, pct)}%` }}
                                    />
                                  </div>
                                  <span className="tabular-nums text-slate-600 dark:text-slate-300">
                                    {formatBytes(item.payloadBytes)} ({pct}%)
                                  </span>
                                </div>
                              </td>
                              <td className="px-3 py-2.5 text-right tabular-nums text-slate-600 dark:text-slate-300">
                                {formatNumber(item.learnedWordCount)} /{' '}
                                {formatNumber(item.totalReviewCount)}
                              </td>
                              <td className="py-2.5 pl-3 text-right tabular-nums text-slate-500 dark:text-slate-400">
                                {formatDateTime(item.updatedAt)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </ChartCard>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-slate-200/70 bg-white px-4 py-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            <Database className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>
              所有聚合指标均由 Supabase 触发器在用户云同步写入时自动更新；如历史数据有偏差，可点击右上角「校准摘要」重新回填。
            </span>
            <Sparkles className="ml-auto hidden h-3.5 w-3.5 shrink-0 text-indigo-400 sm:block" />
          </div>
        </>
      ) : null}
    </div>
  );
}

function KpiCard({
  icon,
  iconBg,
  title,
  value,
  subLines,
  action,
}: {
  icon: React.ReactNode;
  iconBg: string;
  title: string;
  value: string;
  subLines: string[];
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{title}</span>
        <div className={`flex h-8 w-8 items-center justify-center rounded-xl ${iconBg}`}>{icon}</div>
      </div>
      <div className="mt-2.5 text-2xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-slate-100">
        {value}
      </div>
      <div className="mt-2 space-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
        {subLines.map((line) => (
          <div key={line} className="truncate">
            {line}
          </div>
        ))}
      </div>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

function ChartCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
        {subtitle && (
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{subtitle}</p>
        )}
      </div>
      {children}
    </div>
  );
}

function EmptyChartHint({ text }: { text: string }) {
  return (
    <div className="flex h-48 items-center justify-center text-xs text-slate-400 dark:text-slate-500">
      {text}
    </div>
  );
}
