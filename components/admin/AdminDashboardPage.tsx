import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  Bell,
  DollarSign,
  Flag,
  MessageSquare,
  PhoneCall,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { adminFetch, type AdminDashboardData, type DashboardDailyPoint } from './adminApi';
import { ErrorState } from './ui';

function formatKes(kobo: number): string {
  const kes = (Number(kobo || 0) / 100);
  return `KES ${kes.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

const MiniBarChart: React.FC<{
  title: string;
  subtitle: string;
  data: DashboardDailyPoint[];
  bars: Array<{
    key: keyof DashboardDailyPoint;
    label: string;
    color: string;
    formatValue?: (val: number) => string;
  }>;
}> = ({ title, subtitle, data, bars }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const maxVal = useMemo(() => {
    let max = 1;
    for (const point of data) {
      for (const bar of bars) {
        const val = Number(point[bar.key] || 0);
        if (val > max) max = val;
      }
    }
    return max;
  }, [data, bars]);

  const width = Math.max(360, data.length * 20);
  const height = 140;
  const padY = 14;
  const usableH = height - padY * 2;
  const slotW = width / Math.max(1, data.length);
  const barW = Math.max(3, (slotW - 4) / bars.length);

  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
          <p className="text-[11px] text-slate-400">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          {bars.map((b) => (
            <span key={String(b.key)} className="inline-flex items-center gap-1.5 text-slate-300">
              <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: b.color }} />
              <span>{b.label}</span>
            </span>
          ))}
        </div>
      </div>

      <div className="relative overflow-x-auto">
        <svg
          role="img"
          aria-label={title}
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-36 min-w-[300px]"
        >
          <title>{title}</title>
          <line x1={0} y1={height - padY} x2={width} y2={height - padY} stroke="#1E293B" strokeWidth={1} />
          <line x1={0} y1={padY + usableH / 2} x2={width} y2={padY + usableH / 2} stroke="#1E293B" strokeDasharray="3 3" strokeWidth={1} />

          {data.map((point, idx) => {
            const xBase = idx * slotW + 2;
            const isHovered = hoveredIdx === idx;
            return (
              <g
                key={point.date}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <rect
                  x={idx * slotW}
                  y={0}
                  width={slotW}
                  height={height}
                  fill={isHovered ? 'rgba(56,189,248,0.08)' : 'transparent'}
                />
                {bars.map((b, bIdx) => {
                  const val = Number(point[b.key] || 0);
                  const barH = val > 0 ? Math.max(3, (val / maxVal) * usableH) : 1;
                  return (
                    <rect
                      key={String(b.key)}
                      x={xBase + bIdx * barW}
                      y={height - padY - barH}
                      width={Math.max(2, barW - 1)}
                      height={barH}
                      rx={2}
                      fill={b.color}
                      opacity={val > 0 ? (isHovered ? 1 : 0.85) : 0.2}
                    />
                  );
                })}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="flex items-center justify-between text-[11px] text-slate-400 min-h-[18px]">
        <span>{data[0]?.date || ''}</span>
        {hovered ? (
          <span className="text-slate-200 font-medium">
            {hovered.date}:{' '}
            {bars
              .map((b) => {
                const raw = Number(hovered[b.key] || 0);
                return `${b.label} ${b.formatValue ? b.formatValue(raw) : raw.toLocaleString()}`;
              })
              .join(' · ')}
          </span>
        ) : (
          <span>Hover bars for daily breakdown</span>
        )}
        <span>{data[data.length - 1]?.date || ''}</span>
      </div>
    </div>
  );
};

export const AdminDashboardPage: React.FC<{
  onNavigate?: (section: 'users' | 'rooms' | 'audit') => void;
}> = ({ onNavigate }) => {
  const [days, setDays] = useState<number>(30);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMetrics = useCallback(
    async (forceRefresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ days: String(days) });
        if (fromDate) qs.set('from', fromDate);
        if (toDate) qs.set('to', toDate);
        if (forceRefresh) qs.set('refresh', '1');
        const res = await adminFetch<AdminDashboardData>(`/api/admin/dashboard?${qs.toString()}`);
        setData(res);
      } catch (err: any) {
        setError(err?.message || 'Failed to load dashboard metrics.');
      } finally {
        setLoading(false);
      }
    },
    [days, fromDate, toDate]
  );

  useEffect(() => {
    void loadMetrics(false);
  }, [loadMetrics]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100 tracking-tight">Operations Dashboard</h1>
          <p className="text-xs text-slate-400 mt-1">
            Platform growth, activity, reliability, and revenue metrics (cached 60s server-side).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-800 bg-[#11192B] p-1">
            {[7, 14, 30, 90].map((preset) => {
              const active = !fromDate && !toDate && days === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setFromDate('');
                    setToDate('');
                    setDays(preset);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                    active ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {preset}d
                </button>
              );
            })}
          </div>

          <input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-xl bg-[#11192B] border border-slate-800 px-2.5 py-1.5 text-xs text-slate-200"
          />
          <input
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded-xl bg-[#11192B] border border-slate-800 px-2.5 py-1.5 text-xs text-slate-200"
          />
          <button
            type="button"
            onClick={() => void loadMetrics(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-800 bg-[#11192B] hover:bg-white/5 text-xs font-semibold text-slate-200"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error ? (
        <ErrorState message={error} onRetry={() => void loadMetrics(true)} />
      ) : loading && !data ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-28 rounded-2xl border border-slate-800 bg-[#11192B]" />
          ))}
        </div>
      ) : data ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => onNavigate?.('users')}
              className="text-left rounded-2xl border border-slate-800 bg-[#11192B] hover:border-slate-700 p-4 transition-colors"
            >
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-xs font-semibold uppercase tracking-wider">Total Users</span>
                <Users className="w-4 h-4 text-sky-400" />
              </div>
              <p className="text-2xl font-bold text-slate-100 mt-2">
                {data.kpis.totalUsers.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                +{data.kpis.newSignups7d} (7d) · {data.kpis.anonymousUsers} guest ·{' '}
                {(data.kpis.totalUsers + data.kpis.anonymousUsers).toLocaleString()} total
              </p>
            </button>

            <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-xs font-semibold uppercase tracking-wider">Activity & Sessions</span>
                <Activity className="w-4 h-4 text-emerald-400" />
              </div>
              <p className="text-2xl font-bold text-slate-100 mt-2">
                {data.kpis.activeSessions.toLocaleString()}{' '}
                <span className="text-sm font-normal text-slate-400">sessions</span>
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                DAU: <strong className="text-slate-200">{data.kpis.dau.toLocaleString()}</strong> · WAU:{' '}
                <strong className="text-slate-200">{data.kpis.wau.toLocaleString()}</strong> · MAU:{' '}
                <strong className="text-slate-200">{data.kpis.mau.toLocaleString()}</strong>
              </p>
            </div>

            <button
              type="button"
              onClick={() => onNavigate?.('rooms')}
              className="text-left rounded-2xl border border-slate-800 bg-[#11192B] hover:border-slate-700 p-4 transition-colors"
            >
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-xs font-semibold uppercase tracking-wider">Active Rooms</span>
                <MessageSquare className="w-4 h-4 text-indigo-400" />
              </div>
              <p className="text-2xl font-bold text-slate-100 mt-2">
                {data.kpis.activeRooms.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                {data.kpis.totalRooms.toLocaleString()} total · {data.kpis.expiredRooms} expired ·{' '}
                {data.kpis.onlineRoomsNow} online now
              </p>
            </button>

            <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-xs font-semibold uppercase tracking-wider">Messages & Calls</span>
                <PhoneCall className="w-4 h-4 text-cyan-400" />
              </div>
              <p className="text-2xl font-bold text-slate-100 mt-2">
                {data.kpis.messagesAllTime.toLocaleString()}{' '}
                <span className="text-sm font-normal text-slate-400">msgs</span>
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                {data.kpis.messagesInRange} in {data.range.days}d ·{' '}
                {data.kpis.callsAllTime.toLocaleString()} calls ·{' '}
                <Bell className="w-3 h-3 inline text-amber-400" /> {data.kpis.pushSubscriptions} push
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-xs font-semibold uppercase tracking-wider">Open Reports</span>
                <Flag className={`w-4 h-4 ${data.kpis.openReports > 0 ? 'text-amber-400' : 'text-slate-500'}`} />
              </div>
              <p className="text-2xl font-bold text-slate-100 mt-2">
                {data.kpis.openReports.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                Inspect user reports via the Users or Rooms views
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-xs font-semibold uppercase tracking-wider">Failed Webhooks</span>
                <AlertOctagon className={`w-4 h-4 ${data.kpis.failedWebhooks > 0 ? 'text-rose-400' : 'text-emerald-400'}`} />
              </div>
              <p className="text-2xl font-bold text-slate-100 mt-2">
                {data.kpis.failedWebhooks.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                Out of {data.kpis.totalWebhooks.toLocaleString()} stored Paystack events
              </p>
            </div>

            {data.revenue ? (
              <div className="sm:col-span-2 rounded-2xl border border-emerald-500/25 bg-emerald-950/15 p-4">
                <div className="flex items-center justify-between text-emerald-300">
                  <span className="text-xs font-semibold uppercase tracking-wider">
                    Revenue (Tips · Platform Fees · Themes)
                  </span>
                  <DollarSign className="w-4 h-4" />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3">
                  <div>
                    <p className="text-[11px] text-slate-400">All-Time Total</p>
                    <p className="text-base font-bold text-slate-100">{formatKes(data.revenue.totalKobo)}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-400">Tips ({data.range.days}d / Total)</p>
                    <p className="text-sm font-semibold text-slate-200">
                      {formatKes(data.revenue.rangeTipsKobo)}
                    </p>
                    <p className="text-[10px] text-slate-500">{formatKes(data.revenue.tipsKobo)} all-time</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-400">Fees & Passes</p>
                    <p className="text-sm font-semibold text-slate-200">
                      {formatKes(data.revenue.rangePlatformFeeKobo)}
                    </p>
                    <p className="text-[10px] text-slate-500">{formatKes(data.revenue.platformFeeKobo)} all-time</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-400">Wallets / Top-ups</p>
                    <p className="text-sm font-semibold text-slate-200">
                      {formatKes(data.revenue.walletBalanceKobo)}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {data.revenue.walletsCount} wallets · {formatKes(data.revenue.topupsKobo)} topped up
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="sm:col-span-2 rounded-2xl border border-slate-800 bg-[#11192B] p-4 flex items-center gap-3 text-xs text-slate-400">
                <ShieldAlert className="w-5 h-5 text-slate-500 shrink-0" />
                <span>Revenue totals require the payments:read permission.</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <MiniBarChart
              title="Messages & Calls per Day"
              subtitle={`${data.range.fromDate} to ${data.range.toDate} (UTC)`}
              data={data.series}
              bars={[
                { key: 'messages', label: 'Messages', color: '#38BDF8' },
                { key: 'calls', label: 'Calls', color: '#34D399' },
              ]}
            />
            <MiniBarChart
              title="New Signups per Day"
              subtitle={`Registered accounts created (${data.range.fromDate} – ${data.range.toDate})`}
              data={data.series}
              bars={[{ key: 'signups', label: 'Signups', color: '#818CF8' }]}
            />
            {data.revenue && (
              <div className="lg:col-span-2">
                <MiniBarChart
                  title="Daily Revenue Breakdown (KES)"
                  subtitle="Tips volume vs Platform Fees & Store Sales"
                  data={data.series}
                  bars={[
                    {
                      key: 'tipsKobo',
                      label: 'Tips',
                      color: '#10B981',
                      formatValue: formatKes,
                    },
                    {
                      key: 'platformRevenueKobo',
                      label: 'Platform & Store',
                      color: '#F59E0B',
                      formatValue: formatKes,
                    },
                  ]}
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100">Recent Users</h3>
                <button
                  type="button"
                  onClick={() => onNavigate?.('users')}
                  className="text-[11px] font-semibold text-sky-400 hover:underline"
                >
                  View all
                </button>
              </div>
              <div className="divide-y divide-slate-800/80">
                {(data.recentUsers || []).map((u) => (
                  <div key={u.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-200 truncate">
                        {u.name || u.username || u.id}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {u.username ? `@${u.username}` : 'Guest account'} · {u.role}
                      </p>
                    </div>
                    <span className="text-[10px] text-slate-500 shrink-0">
                      {new Date(u.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                ))}
                {(!data.recentUsers || data.recentUsers.length === 0) && (
                  <p className="py-4 text-xs text-slate-500">No users recorded yet.</p>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100">Recent Rooms</h3>
                <button
                  type="button"
                  onClick={() => onNavigate?.('rooms')}
                  className="text-[11px] font-semibold text-sky-400 hover:underline"
                >
                  View all
                </button>
              </div>
              <div className="divide-y divide-slate-800/80">
                {(data.recentRooms || []).map((r) => (
                  <div key={r.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-200 truncate">
                        {r.name || r.id}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {r.isDirect ? 'Direct' : r.type} · {r.memberCount} member{r.memberCount === 1 ? '' : 's'}
                      </p>
                    </div>
                    <span className="text-[10px] text-slate-500 shrink-0">
                      {new Date(r.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                ))}
                {(!data.recentRooms || data.recentRooms.length === 0) && (
                  <p className="py-4 text-xs text-slate-500">No rooms created yet.</p>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100">Recent Admin Activity</h3>
                {data.recentAudit && (
                  <button
                    type="button"
                    onClick={() => onNavigate?.('audit')}
                    className="text-[11px] font-semibold text-sky-400 hover:underline"
                  >
                    Audit log
                  </button>
                )}
              </div>
              {data.recentAudit ? (
                <div className="divide-y divide-slate-800/80">
                  {data.recentAudit.map((entry) => (
                    <div key={entry.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-200 truncate">{entry.action}</p>
                        <p className="text-[11px] text-slate-400 truncate">
                          {entry.actorUsername || 'system'} → {entry.targetType}:{entry.targetId}
                        </p>
                      </div>
                      <span className="text-[10px] text-slate-500 shrink-0">
                        {new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  ))}
                  {data.recentAudit.length === 0 && (
                    <p className="py-4 text-xs text-slate-500">No audit events recorded yet.</p>
                  )}
                </div>
              ) : (
                <p className="py-4 text-xs text-slate-500">
                  Requires audit:read permission to view recent staff activity.
                </p>
              )}
            </div>
          </div>

          <p className="text-[11px] text-slate-500 text-right">
            Snapshot fetched at {new Date(data.cachedAt).toLocaleTimeString()} ({data.cacheTtlSec}s cache · {data.kpis.totalThemes} catalog themes)
          </p>
        </>
      ) : null}
    </div>
  );
};
