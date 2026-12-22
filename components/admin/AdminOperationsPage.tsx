import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Bell,
  Bot,
  History,
  Megaphone,
  PhoneCall,
  Radio,
  RefreshCw,
  RotateCcw,
  Send,
  Sliders,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  adminFetch,
  uploadAdminAppRelease,
  type AdminAnnouncementItem,
  type AdminBotConfigItem,
  type AdminBotPromptVersionItem,
  type AdminCallLogItem,
  type AdminLiveKitRoomItem,
  type AdminPushStatsData,
  type MobileAppVersionData,
  type PlatformFlagsData,
} from './adminApi';
import { ConfirmDialog, ErrorState, Modal } from './ui';

type OpsTab = 'announcements' | 'flags' | 'app_version' | 'bots' | 'calls' | 'push';

export const AdminOperationsPage: React.FC<{
  permissions: string[];
  withReauth: <T>(fn: () => Promise<T>) => Promise<T | null>;
  onToast: (t: { kind: 'success' | 'error' | 'info'; title: string; body?: string }) => void;
}> = ({ permissions, withReauth, onToast }) => {
  const perms = new Set(permissions);
  const canAnnounce = perms.has('announcements:send');
  const canFlags = perms.has('flags:write');
  const canRooms = perms.has('rooms:manage');

  const initialTab: OpsTab = canAnnounce
    ? 'announcements'
    : canFlags
      ? 'flags'
      : 'calls';
  const [tab, setTab] = useState<OpsTab>(initialTab);
  const [busy, setBusy] = useState(false);

  // Announcements state
  const [announcements, setAnnouncements] = useState<AdminAnnouncementItem[]>([]);
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annSeverity, setAnnSeverity] = useState<'info' | 'warning' | 'critical'>('info');
  const [annSegment, setAnnSegment] = useState<'all' | 'verified' | 'staff' | 'active_7d'>('all');
  const [annLinkUrl, setAnnLinkUrl] = useState('');
  const [annSendPush, setAnnSendPush] = useState(false);
  const [annScheduleInput, setAnnScheduleInput] = useState('');
  const [annPreview, setAnnPreview] = useState<{
    estimatedUsers: number;
    pushSubscriptionCount: number;
    webPushConfigured: boolean;
    fcmConfigured: boolean;
  } | null>(null);
  const [annConfirmOpen, setAnnConfirmOpen] = useState(false);

  // Feature Flags state
  const [flags, setFlags] = useState<PlatformFlagsData | null>(null);

  // App Version Control state
  const [appVer, setAppVer] = useState<MobileAppVersionData | null>(null);
  const [apkFile, setApkFile] = useState<File | null>(null);
  const [apkUploading, setApkUploading] = useState(false);

  // Bots state
  const [bots, setBots] = useState<AdminBotConfigItem[]>([]);
  const [editingBot, setEditingBot] = useState<AdminBotConfigItem | null>(null);
  const [botVersions, setBotVersions] = useState<AdminBotPromptVersionItem[]>([]);
  const [botChangeNote, setBotChangeNote] = useState('');

  // Calls & LiveKit state
  const [callLogs, setCallLogs] = useState<AdminCallLogItem[]>([]);
  const [liveRooms, setLiveRooms] = useState<{
    configured: boolean;
    rooms: AdminLiveKitRoomItem[];
    error: string | null;
  } | null>(null);
  const [endLiveTarget, setEndLiveTarget] = useState<string | null>(null);

  // Push stats state
  const [pushStats, setPushStats] = useState<AdminPushStatsData | null>(null);

  const loadAnnouncements = useCallback(async () => {
    if (!canAnnounce) return;
    const res = await adminFetch<{ items: AdminAnnouncementItem[] }>('/api/admin/announcements');
    setAnnouncements(res.items);
  }, [canAnnounce]);

  const loadFlags = useCallback(async () => {
    if (!canFlags) return;
    const data = await adminFetch<PlatformFlagsData>('/api/admin/ops/flags');
    setFlags(data);
  }, [canFlags]);

  const loadAppVersion = useCallback(async () => {
    if (!canFlags) return;
    const data = await adminFetch<MobileAppVersionData>('/api/admin/ops/app-version');
    setAppVer(data);
  }, [canFlags]);

  const loadBots = useCallback(async () => {
    if (!canFlags) return;
    const res = await adminFetch<{ bots: AdminBotConfigItem[] }>('/api/admin/ops/bots');
    setBots(res.bots);
  }, [canFlags]);

  const loadCallsAndLiveKit = useCallback(async () => {
    if (!canRooms) return;
    const [callsRes, lkRes] = await Promise.all([
      adminFetch<{ items: AdminCallLogItem[] }>('/api/admin/ops/calls?pageSize=25'),
      adminFetch<{ configured: boolean; rooms: AdminLiveKitRoomItem[]; error: string | null }>(
        '/api/admin/ops/livekit'
      ),
    ]);
    setCallLogs(callsRes.items);
    setLiveRooms(lkRes);
  }, [canRooms]);

  const loadPushStats = useCallback(async () => {
    if (!canAnnounce) return;
    const stats = await adminFetch<AdminPushStatsData>('/api/admin/ops/push');
    setPushStats(stats);
  }, [canAnnounce]);

  useEffect(() => {
    if (tab === 'announcements') void loadAnnouncements();
    else if (tab === 'flags') void loadFlags();
    else if (tab === 'app_version') void loadAppVersion();
    else if (tab === 'bots') void loadBots();
    else if (tab === 'calls') void loadCallsAndLiveKit();
    else if (tab === 'push') void loadPushStats();
  }, [tab, loadAnnouncements, loadFlags, loadAppVersion, loadBots, loadCallsAndLiveKit, loadPushStats]);

  const handlePreviewAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const preview = await adminFetch<typeof annPreview>('/api/admin/announcements/preview', {
        method: 'POST',
        body: JSON.stringify({ segment: annSegment }),
      });
      setAnnPreview(preview);
      setAnnConfirmOpen(true);
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Preview failed', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleSendAnnouncement = async () => {
    setBusy(true);
    try {
      const res = await withReauth(() =>
        adminFetch('/api/admin/announcements', {
          method: 'POST',
          body: JSON.stringify({
            title: annTitle.trim(),
            body: annBody.trim(),
            severity: annSeverity,
            segment: annSegment,
            linkUrl: annLinkUrl.trim(),
            sendPush: annSendPush,
            scheduledFor: annScheduleInput ? new Date(annScheduleInput).getTime() : null,
            confirmed: true,
          }),
        })
      );
      if (res) {
        onToast({ kind: 'success', title: annScheduleInput ? 'Announcement scheduled' : 'Announcement published' });
        setAnnConfirmOpen(false);
        setAnnTitle('');
        setAnnBody('');
        setAnnScheduleInput('');
        await loadAnnouncements();
      }
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Announcement failed', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveFlags = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!flags) return;
    setBusy(true);
    try {
      const res = await withReauth(() =>
        adminFetch<PlatformFlagsData>('/api/admin/ops/flags', {
          method: 'PUT',
          body: JSON.stringify(flags),
        })
      );
      if (res) {
        setFlags(res);
        onToast({ kind: 'success', title: 'Feature flags & limits saved' });
      }
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Could not save flags', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAppVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appVer) return;
    setBusy(true);
    try {
      const res = await withReauth(() =>
        adminFetch<MobileAppVersionData>('/api/admin/ops/app-version', {
          method: 'PUT',
          body: JSON.stringify(appVer),
        })
      );
      if (res) {
        setAppVer(res);
        onToast({ kind: 'success', title: 'Mobile app version config saved' });
      }
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Save failed', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleUploadApkRelease = async () => {
    if (!appVer || !apkFile) return;
    if (!apkFile.name.toLowerCase().endsWith('.apk')) {
      onToast({ kind: 'error', title: 'Invalid file', body: 'Select an Android .apk file.' });
      return;
    }
    setApkUploading(true);
    try {
      const res = await withReauth(() =>
        uploadAdminAppRelease(apkFile, {
          latest: appVer.latest,
          minSupported: appVer.minSupported,
          versionCode: appVer.versionCode ?? null,
          notes: appVer.notes,
        })
      );
      if (res) {
        setAppVer(res);
        setApkFile(null);
        onToast({
          kind: res.manifestMismatchWarning ? 'error' : 'success',
          title: res.manifestMismatchWarning
            ? `Published as v${res.latest} (matched APK)`
            : `Published ChezaDM v${res.latest}`,
          body:
            res.manifestMismatchWarning ||
            'Users will now be prompted to download the uploaded APK.',
        });
      }
    } catch (err: any) {
      onToast({ kind: 'error', title: 'APK upload failed', body: err?.message });
    } finally {
      setApkUploading(false);
    }
  };

  const openBotEditor = async (bot: AdminBotConfigItem) => {
    setEditingBot({ ...bot });
    setBotChangeNote('');
    try {
      const res = await adminFetch<{ versions: AdminBotPromptVersionItem[] }>(
        `/api/admin/ops/bots/${encodeURIComponent(bot.botType)}/versions`
      );
      setBotVersions(res.versions);
    } catch {
      setBotVersions([]);
    }
  };

  const handleSaveBot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBot) return;
    setBusy(true);
    try {
      await adminFetch(`/api/admin/ops/bots/${encodeURIComponent(editingBot.botType)}`, {
        method: 'PUT',
        body: JSON.stringify({
          enabled: editingBot.enabled,
          systemPrompt: editingBot.systemPrompt,
          dailyQuotaPerUser: editingBot.dailyQuotaPerUser,
          changeNote: botChangeNote.trim() || 'Updated via Admin Console',
        }),
      });
      onToast({ kind: 'success', title: `Updated ${editingBot.displayName}` });
      setEditingBot(null);
      await loadBots();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Bot update failed', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleRollbackBot = async (versionId: string, versionNum: number) => {
    if (!editingBot) return;
    setBusy(true);
    try {
      await adminFetch(
        `/api/admin/ops/bots/${encodeURIComponent(editingBot.botType)}/rollback/${encodeURIComponent(
          versionId
        )}`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      onToast({ kind: 'success', title: `Rolled back ${editingBot.displayName} to v${versionNum}` });
      setEditingBot(null);
      await loadBots();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Rollback failed', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleEndLiveKitRoom = async () => {
    if (!endLiveTarget) return;
    setBusy(true);
    try {
      await adminFetch(`/api/admin/ops/livekit/${encodeURIComponent(endLiveTarget)}/end`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      onToast({ kind: 'success', title: `Ended LiveKit room ${endLiveTarget}` });
      setEndLiveTarget(null);
      await loadCallsAndLiveKit();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Could not end room', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handlePrunePush = async () => {
    setBusy(true);
    try {
      const res = await adminFetch<{ checkedCount: number; removedCount: number }>(
        '/api/admin/ops/push/prune',
        { method: 'POST', body: JSON.stringify({}) }
      );
      onToast({
        kind: 'success',
        title: `Pruned ${res.removedCount} invalid subscription(s)`,
        body: `Checked ${res.checkedCount} total records`,
      });
      await loadPushStats();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Prune failed', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const visibleTabs: Array<[OpsTab, string, React.ReactNode, boolean]> = [
    ['announcements', 'Announcements', <Megaphone key="a" className="w-3.5 h-3.5" />, canAnnounce],
    ['flags', 'Feature Flags', <Sliders key="f" className="w-3.5 h-3.5" />, canFlags],
    ['app_version', 'Mobile Version', <Smartphone key="v" className="w-3.5 h-3.5" />, canFlags],
    ['bots', 'AI Bots', <Bot key="b" className="w-3.5 h-3.5" />, canFlags],
    ['calls', 'Calls & LiveKit', <PhoneCall key="c" className="w-3.5 h-3.5" />, canRooms],
    ['push', 'Push Subscriptions', <Bell key="p" className="w-3.5 h-3.5" />, canAnnounce],
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-100 tracking-tight">Operations & Runtime Controls</h1>
        <p className="text-xs text-slate-400 mt-1">
          Broadcast banners & push, toggle platform flags, manage mobile APK versions, configure AI bots, and inspect LiveKit calls.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {visibleTabs
          .filter(([, , , ok]) => ok)
          .map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                tab === id
                  ? 'bg-sky-600/20 text-sky-300 border border-sky-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-slate-800 bg-[#11192B]'
              }`}
            >
              {icon}
              <span>{label}</span>
            </button>
          ))}
      </div>

      {/* Announcements */}
      {tab === 'announcements' && canAnnounce && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handlePreviewAnnouncement}
            className="lg:col-span-5 rounded-2xl border border-slate-800 bg-[#11192B] p-5 space-y-3 text-xs"
          >
            <h2 className="text-sm font-bold text-slate-100">Compose Announcement</h2>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Title</label>
              <input
                type="text"
                required
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="Scheduled upgrade tonight"
                className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Message</label>
              <textarea
                rows={3}
                required
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                placeholder="Keep it clear and concise…"
                className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Severity</label>
                <select
                  value={annSeverity}
                  onChange={(e) => setAnnSeverity(e.target.value as any)}
                  className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-slate-100"
                >
                  <option value="info">Info</option>
                  <option value="warning">Warning</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Audience Segment</label>
                <select
                  value={annSegment}
                  onChange={(e) => setAnnSegment(e.target.value as any)}
                  className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-slate-100"
                >
                  <option value="all">All Registered Users</option>
                  <option value="active_7d">Active (7d)</option>
                  <option value="verified">Verified Users</option>
                  <option value="staff">Staff Only</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Schedule For (Optional)</label>
              <input
                type="datetime-local"
                value={annScheduleInput}
                onChange={(e) => setAnnScheduleInput(e.target.value)}
                className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-slate-300">
              <input
                type="checkbox"
                checked={annSendPush}
                onChange={(e) => setAnnSendPush(e.target.checked)}
              />
              <span>Also send Web Push / FCM notification</span>
            </label>
            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Preview & Confirm Send</span>
            </button>
          </form>

          <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-[#11192B] p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-100">Recent Announcements</h2>
            <div className="divide-y divide-slate-800 text-xs">
              {announcements.length === 0 ? (
                <p className="text-slate-500 py-6 text-center">No announcements yet.</p>
              ) : (
                announcements.map((a) => (
                  <div key={a.id} className="py-3 flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-slate-100">
                        {a.title}{' '}
                        <span className="ml-1 px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300">
                          {a.status} · {a.segment}
                        </span>
                      </p>
                      <p className="text-slate-300 mt-0.5">{a.body}</p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {a.sendPush ? `Push sent: ${a.pushSentCount}` : 'In-app banner only'} ·{' '}
                        {new Date(a.createdAt).toLocaleString()}
                      </p>
                    </div>
                    {a.status !== 'archived' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await adminFetch(`/api/admin/announcements/${encodeURIComponent(a.id)}/archive`, {
                            method: 'POST',
                            body: JSON.stringify({}),
                          });
                          await loadAnnouncements();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 text-[11px] text-slate-300 hover:bg-white/5 shrink-0"
                      >
                        <Archive className="w-3 h-3" />
                        <span>Archive</span>
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Feature Flags */}
      {tab === 'flags' && flags && (
        <form
          onSubmit={handleSaveFlags}
          className="rounded-2xl border border-slate-800 bg-[#11192B] p-5 space-y-5 text-xs max-w-3xl"
        >
          <div className="space-y-3 border-b border-slate-800 pb-4">
            <h2 className="text-sm font-bold text-slate-100">Maintenance Mode</h2>
            <div className="flex flex-wrap gap-5">
              <label className="inline-flex items-center gap-2 text-slate-200">
                <input
                  type="checkbox"
                  checked={flags.maintenanceMode}
                  onChange={(e) => setFlags({ ...flags, maintenanceMode: e.target.checked })}
                />
                <span>Enable Maintenance Mode</span>
              </label>
              <label className="inline-flex items-center gap-2 text-slate-200">
                <input
                  type="checkbox"
                  checked={flags.maintenanceReadOnly}
                  onChange={(e) => setFlags({ ...flags, maintenanceReadOnly: e.target.checked })}
                />
                <span>Read-only option (allow reads, block writes)</span>
              </label>
            </div>
            <input
              type="text"
              value={flags.maintenanceMessage}
              onChange={(e) => setFlags({ ...flags, maintenanceMessage: e.target.value })}
              aria-label="Maintenance banner message"
              className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-b border-slate-800 pb-4">
            <label className="inline-flex items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={flags.tipsEnabled}
                onChange={(e) => setFlags({ ...flags, tipsEnabled: e.target.checked })}
              />
              <span>Tips Enabled</span>
            </label>
            <label className="inline-flex items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={flags.themeStoreEnabled}
                onChange={(e) => setFlags({ ...flags, themeStoreEnabled: e.target.checked })}
              />
              <span>Theme Store Enabled</span>
            </label>
            <label className="inline-flex items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={flags.newSignupsEnabled}
                onChange={(e) => setFlags({ ...flags, newSignupsEnabled: e.target.checked })}
              />
              <span>New Signups Enabled</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Min Tip (KES)</label>
              <input
                type="number"
                min={1}
                value={flags.minTipKes}
                onChange={(e) => setFlags({ ...flags, minTipKes: Number(e.target.value) })}
                className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Max Tip (KES)</label>
              <input
                type="number"
                min={10}
                value={flags.maxTipKes}
                onChange={(e) => setFlags({ ...flags, maxTipKes: Number(e.target.value) })}
                className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Platform Fee (%)</label>
              <input
                type="number"
                step="0.1"
                min={0}
                max={30}
                value={flags.platformFeePercent}
                onChange={(e) => setFlags({ ...flags, platformFeePercent: Number(e.target.value) })}
                className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Message Expiry (Hours)</label>
              <input
                type="number"
                min={1}
                max={720}
                value={flags.messageExpiryHours}
                onChange={(e) => setFlags({ ...flags, messageExpiryHours: Number(e.target.value) })}
                className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">OTP Requests / 10 min</label>
              <input
                type="number"
                min={1}
                max={100}
                value={flags.otpMaxPer10Min}
                onChange={(e) => setFlags({ ...flags, otpMaxPer10Min: Number(e.target.value) })}
                className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 font-semibold text-white"
          >
            Save Feature Flags (Re-auth required)
          </button>
        </form>
      )}

      {/* App Version Control */}
      {tab === 'app_version' && appVer && (
        <div className="space-y-4 max-w-2xl">
          <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-100">Upload Latest Android Release (.apk)</h2>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                  appVer.uploadedReleaseId && appVer.uploadedFilePresent !== false
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : appVer.uploadedReleaseId && appVer.uploadedFilePresent === false
                      ? 'bg-rose-500/20 text-rose-300'
                      : 'bg-slate-800 text-slate-300'
                }`}
              >
                {appVer.uploadedReleaseId
                  ? appVer.uploadedFilePresent === false
                    ? 'Upload Missing'
                    : 'Uploaded APK Active'
                  : `Source: ${appVer.source}`}
              </span>
            </div>
            <p className="text-slate-400">
              Upload a signed release APK directly. It updates <span className="font-mono text-slate-300">/api/android-release</span>,{' '}
              <span className="font-mono text-slate-300">/api/app-version</span>, and the in-app update banner immediately.
            </p>
            {appVer.uploadedReleaseId && appVer.uploadedFilePresent === false && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-200 text-[11px]">
                The previously uploaded APK file is missing from the server disk (likely cleared after a restart/deploy). Re-upload the APK below so users can download it directly instead of seeing an error or fallback.
              </div>
            )}
            {appVer.ephemeralStorageWarning && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-200 text-[11px]">
                This host looks like Render without a persistent disk (<span className="font-mono">RELEASES_DIR</span>). Uploaded APKs may be cleared on restart — attach a persistent disk or re-upload after redeploys.
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Latest Version (semver)</label>
                <input
                  type="text"
                  required
                  placeholder="2.5.3"
                  value={appVer.latest}
                  onChange={(e) => setAppVer({ ...appVer, latest: e.target.value })}
                  className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Version Code (Android)</label>
                <input
                  type="number"
                  min={1}
                  placeholder="5"
                  value={appVer.versionCode ?? ''}
                  onChange={(e) =>
                    setAppVer({
                      ...appVer,
                      versionCode: e.target.value ? Number.parseInt(e.target.value, 10) || null : null,
                    })
                  }
                  className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Min Supported Version</label>
                <input
                  type="text"
                  required
                  placeholder="2.5.1"
                  value={appVer.minSupported}
                  onChange={(e) => setAppVer({ ...appVer, minSupported: e.target.value })}
                  className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 font-mono text-slate-100"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Release Notes</label>
              <textarea
                rows={3}
                value={appVer.notes}
                onChange={(e) => setAppVer({ ...appVer, notes: e.target.value })}
                className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
              <input
                type="file"
                accept=".apk,application/vnd.android.package-archive"
                onChange={(e) => setApkFile(e.target.files?.[0] || null)}
                className="block w-full text-[11px] text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-800 file:text-slate-100 hover:file:bg-slate-700"
              />
              <button
                type="button"
                disabled={!apkFile || apkUploading || busy}
                onClick={() => void handleUploadApkRelease()}
                className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 font-semibold text-white"
              >
                <Upload className="w-3.5 h-3.5" />
                {apkUploading ? 'Uploading APK...' : 'Upload & Publish APK'}
              </button>
            </div>
            {apkFile && (
              <p className="text-[11px] text-slate-400">
                Selected: <span className="font-mono text-slate-200">{apkFile.name}</span> ({(apkFile.size / (1024 * 1024)).toFixed(2)} MB)
              </p>
            )}
            {appVer.manifestMismatchWarning && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-200 text-[11px]">
                {appVer.manifestMismatchWarning}
              </div>
            )}
            {appVer.uploadedReleaseId && (
              <div className="rounded-xl border border-slate-700/70 bg-[#0B111E] p-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="space-y-0.5 min-w-0">
                  <div className="font-semibold text-slate-200 truncate">
                    Current upload: {appVer.fileName || `ChezaDM-v${appVer.latest}.apk`}
                    {appVer.fileSize ? ` · ${(appVer.fileSize / (1024 * 1024)).toFixed(2)} MB` : ''}
                  </div>
                  {appVer.manifestVersionName && (
                    <div className="text-emerald-300 font-mono truncate">
                      APK manifest: v{appVer.manifestVersionName}
                      {appVer.manifestVersionCode ? ` (build ${appVer.manifestVersionCode})` : ''}
                    </div>
                  )}
                  {appVer.sha256 && (
                    <div className="font-mono text-slate-400 truncate">
                      SHA-256: {appVer.sha256.slice(0, 16)}…{appVer.sha256.slice(-8)}
                    </div>
                  )}
                </div>
                <a
                  href={appVer.apkUrl}
                  download={appVer.fileName || undefined}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 font-semibold"
                >
                  Test Download
                </a>
              </div>
            )}
          </div>

          <form
            onSubmit={handleSaveAppVersion}
            className="rounded-2xl border border-slate-800 bg-[#11192B] p-5 space-y-4 text-xs"
          >
            <h3 className="text-sm font-bold text-slate-100">Or Save External Release URL</h3>
            {appVer.uploadedReleaseId && (
              <p className="text-[11px] text-amber-200/90">
                An uploaded APK is currently active (<span className="font-mono">{appVer.apkUrl}</span>). Only change this field if you want to replace it with an external link.
              </p>
            )}
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">APK Download URL (https:// or uploaded path)</label>
              <input
                type="text"
                required
                value={appVer.apkUrl}
                onChange={(e) => setAppVer({ ...appVer, apkUrl: e.target.value })}
                className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 font-mono text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={busy || apkUploading}
              className="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 font-semibold text-white"
            >
              Save Mobile Version Settings
            </button>
          </form>
        </div>
      )}

      {/* AI Bots */}
      {tab === 'bots' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {bots.map((b) => (
            <div
              key={b.botType}
              className="rounded-2xl border border-slate-800 bg-[#11192B] p-4 space-y-3 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-100">{b.displayName}</h3>
                    <span className="font-mono text-[10px] text-slate-400">{b.botType}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                        b.enabled
                          ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                          : 'bg-rose-500/10 text-rose-300 border-rose-500/25'
                      }`}
                    >
                      {b.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Quota: {b.dailyQuotaPerUser}/user/day · Today: {b.stats.callsToday} · 7d:{' '}
                    {b.stats.calls7d} · Total: {b.stats.totalCalls}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void openBotEditor(b)}
                  className="px-3 py-1.5 rounded-xl border border-slate-700 font-semibold text-slate-200 hover:bg-white/5"
                >
                  Configure
                </button>
              </div>
              <p className="text-[11px] text-slate-300 bg-[#0B111E] rounded-xl p-2.5 border border-slate-800 line-clamp-3">
                {b.systemPrompt}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Calls & LiveKit */}
      {tab === 'calls' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <Radio className="w-4 h-4 text-emerald-400" />
                Active LiveKit Rooms
              </h2>
              <button
                type="button"
                onClick={() => void loadCallsAndLiveKit()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 text-slate-200"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Refresh</span>
              </button>
            </div>

            {liveRooms && !liveRooms.configured ? (
              <p className="text-slate-400">
                LiveKit credentials are not configured on this server.
              </p>
            ) : liveRooms?.error ? (
              <ErrorState message={liveRooms.error} />
            ) : !liveRooms || liveRooms.rooms.length === 0 ? (
              <p className="text-slate-500 py-3">No active LiveKit call rooms right now.</p>
            ) : (
              <div className="divide-y divide-slate-800">
                {liveRooms.rooms.map((lr) => (
                  <div key={lr.name} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-mono font-semibold text-slate-100">{lr.name}</p>
                      <p className="text-[11px] text-slate-400">
                        {lr.numParticipants} participants · {lr.numPublishers} publishers
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEndLiveTarget(lr.name)}
                      className="px-3 py-1 rounded-lg bg-rose-600/20 border border-rose-500/35 text-rose-300 font-semibold"
                    >
                      End Room
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4 space-y-3 text-xs">
            <h2 className="text-sm font-bold text-slate-100">Recent Call Logs</h2>
            <div className="divide-y divide-slate-800">
              {callLogs.length === 0 ? (
                <p className="text-slate-500 py-4 text-center">No call logs recorded.</p>
              ) : (
                callLogs.map((c) => (
                  <div key={c.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-100">
                        {c.kind.toUpperCase()} · {c.roomName}{' '}
                        <span className="font-mono text-[10px] text-slate-400">({c.roomId})</span>
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Caller: @{c.callerUsername || c.callerId} · {c.participantCount} participants ·{' '}
                        {c.durationSec}s
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300">
                        {c.status}
                      </span>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        {new Date(c.startedAt).toLocaleString()}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Push Subscriptions */}
      {tab === 'push' && pushStats && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4">
              <p className="text-slate-400">Total Subscriptions</p>
              <p className="text-2xl font-bold text-slate-100 mt-1">{pushStats.totalSubscriptions}</p>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4">
              <p className="text-slate-400">Unique Users</p>
              <p className="text-2xl font-bold text-slate-100 mt-1">{pushStats.uniqueUsers}</p>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4">
              <p className="text-slate-400">Invalid Endpoints</p>
              <p className="text-2xl font-bold text-amber-300 mt-1">{pushStats.invalidSyntaxCount}</p>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4 flex items-center justify-between">
              <div>
                <p className="text-slate-400">VAPID / FCM</p>
                <p className="font-semibold text-slate-200 mt-1">
                  {pushStats.vapidConfigured ? 'WebPush On' : 'WebPush Off'} ·{' '}
                  {pushStats.fcmConfigured ? 'FCM On' : 'FCM Off'}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePrunePush()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600/20 border border-rose-500/35 text-rose-300 font-semibold"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Prune Invalid</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4 divide-y divide-slate-800">
            {pushStats.recent.map((s) => (
              <div key={s.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-slate-200">{s.endpointHost}</span> · User{' '}
                  <span className="font-mono text-slate-400">{s.userId}</span>
                </div>
                <span className={s.validFormat ? 'text-emerald-400' : 'text-rose-400'}>
                  {s.validFormat ? 'Valid' : 'Invalid'} · {s.userAgent}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Announcement Preview & Confirm Modal */}
      <Modal
        open={annConfirmOpen}
        onClose={() => setAnnConfirmOpen(false)}
        title="Confirm Announcement Broadcast"
        subtitle="Review recipient estimate before sending"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4 text-xs">
          <div className="rounded-xl border border-slate-800 bg-[#0B111E] p-3.5 space-y-1.5">
            <p className="font-bold text-slate-100">{annTitle}</p>
            <p className="text-slate-300">{annBody}</p>
            {annPreview && (
              <p className="text-sky-300 pt-1">
                Segment <strong>{annSegment}</strong>: ~{annPreview.estimatedUsers} users ·{' '}
                {annSendPush ? `${annPreview.pushSubscriptionCount} push endpoints` : 'Banner only'}
              </p>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAnnConfirmOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-700 text-slate-300"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSendAnnouncement()}
              className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 font-semibold text-white"
            >
              {busy ? 'Sending…' : 'Confirm & Publish'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Bot Config & Prompt Version History Modal */}
      <Modal
        open={Boolean(editingBot)}
        onClose={() => setEditingBot(null)}
        title={editingBot ? `Configure ${editingBot.displayName}` : 'Bot Settings'}
        maxWidthClass="max-w-2xl"
      >
        {editingBot && (
          <div className="space-y-5 text-xs">
            <form onSubmit={handleSaveBot} className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <label className="inline-flex items-center gap-2 text-slate-200 font-semibold">
                  <input
                    type="checkbox"
                    checked={editingBot.enabled}
                    onChange={(e) => setEditingBot({ ...editingBot, enabled: e.target.checked })}
                  />
                  <span>Bot Enabled</span>
                </label>
                <div className="flex items-center gap-2">
                  <label className="text-slate-400">Daily quota / user:</label>
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    value={editingBot.dailyQuotaPerUser}
                    onChange={(e) =>
                      setEditingBot({
                        ...editingBot,
                        dailyQuotaPerUser: Number.parseInt(e.target.value, 10) || 0,
                      })
                    }
                    className="w-24 rounded-xl bg-[#0B111E] border border-slate-700 px-2.5 py-1.5 text-slate-100"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">System Prompt</label>
                <textarea
                  rows={4}
                  required
                  value={editingBot.systemPrompt}
                  onChange={(e) => setEditingBot({ ...editingBot, systemPrompt: e.target.value })}
                  className="w-full rounded-xl bg-[#0B111E] border border-slate-700 p-3 text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Version Change Note</label>
                <input
                  type="text"
                  value={botChangeNote}
                  onChange={(e) => setBotChangeNote(e.target.value)}
                  placeholder="e.g., Tightened Kenyan Sheng tone"
                  className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-slate-100"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 font-semibold text-white"
                >
                  Save Bot Version
                </button>
              </div>
            </form>

            <div className="space-y-2 border-t border-slate-800 pt-3">
              <h3 className="font-semibold text-slate-300 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5" />
                Prompt Version History ({botVersions.length})
              </h3>
              <div className="rounded-xl border border-slate-800 bg-[#0B111E] divide-y divide-slate-800/80 max-h-52 overflow-y-auto">
                {botVersions.map((v) => (
                  <div key={v.id} className="p-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-200">
                        v{v.versionNumber} · {v.changeNote || 'Snapshot'}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">{v.systemPrompt}</p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRollbackBot(v.id, v.versionNumber)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 text-[11px] text-slate-200 shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Rollback</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(endLiveTarget)}
        onClose={() => setEndLiveTarget(null)}
        onConfirm={handleEndLiveKitRoom}
        title="End Active LiveKit Room"
        description={`Disconnect all participants and terminate LiveKit room "${endLiveTarget}"?`}
        confirmLabel="End Room"
        destructive
        busy={busy}
      />
    </div>
  );
};
