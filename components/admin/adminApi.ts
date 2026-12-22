import type { User, UserRole, UserStatus } from '../../types';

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

function readCookie(name: string): string {
  if (typeof document === 'undefined') return '';
  const parts = document.cookie ? document.cookie.split(';') : [];
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() !== name) continue;
    const raw = part.slice(idx + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return '';
}

let lastKnownCsrfToken = '';

const ADMIN_SESSION_EXPIRED_EVENT = 'chezadm:admin-session-expired';

function emitAdminSessionExpired(message: string): void {
  lastKnownCsrfToken = '';
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<{ message: string }>(ADMIN_SESSION_EXPIRED_EVENT, {
      detail: {
        message: message || 'Your admin session expired. Please sign in again.',
      },
    })
  );
}

export function onAdminSessionExpired(handler: (message: string) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (ev: Event) => {
    const detail = (ev as CustomEvent<{ message?: string }>).detail;
    handler(detail?.message || 'Your admin session expired. Please sign in again.');
  };
  window.addEventListener(ADMIN_SESSION_EXPIRED_EVENT, listener);
  return () => window.removeEventListener(ADMIN_SESSION_EXPIRED_EVENT, listener);
}

export async function adminFetch<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const isMutating = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';

  const headers: Record<string, string> = {
    'X-Requested-With': 'ChezaDM',
    ...(options.headers ? (options.headers as Record<string, string>) : {}),
  };

  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (isMutating) {
    const csrf = readCookie('chezadm_csrf') || lastKnownCsrfToken;
    if (csrf) {
      headers['X-CSRF-Token'] = csrf;
    }
  }

  const res = await fetch(path, {
    ...options,
    method,
    credentials: 'include',
    cache: 'no-store',
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (typeof data.csrfToken === 'string' && data.csrfToken) {
    lastKnownCsrfToken = data.csrfToken;
  }
  if (!res.ok) {
    const errorMessage =
      typeof data.error === 'string' ? data.error : `Request failed (${res.status})`;
    if (res.status === 401) {
      lastKnownCsrfToken = '';
      // Wrong password inside ReauthModal also returns 401 on /api/admin/reauth;
      // keep the modal open for that case instead of triggering a full session redirect.
      const isReauthPasswordCheck = path === '/api/admin/reauth' || path.startsWith('/api/admin/reauth?');
      if (!isReauthPasswordCheck) {
        emitAdminSessionExpired(errorMessage);
      }
    }
    throw new AdminApiError(
      errorMessage,
      res.status,
      typeof data.code === 'string' ? data.code : undefined
    );
  }

  return data as T;
}

export async function adminDownloadCsv(path: string, fallbackFilename: string): Promise<void> {
  const res = await fetch(path, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers: { 'X-Requested-With': 'ChezaDM' },
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const errorMessage =
      typeof data.error === 'string' ? data.error : `Export failed (${res.status})`;
    if (res.status === 401) {
      emitAdminSessionExpired(errorMessage);
    }
    throw new AdminApiError(errorMessage, res.status);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fallbackFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function uploadAdminAppRelease(
  file: File,
  meta: {
    latest: string;
    minSupported?: string;
    versionCode?: number | null;
    notes?: string;
  }
): Promise<MobileAppVersionData> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'ChezaDM',
    'Content-Type': file.type || 'application/vnd.android.package-archive',
    'X-Release-Version': encodeURIComponent(meta.latest.trim()),
    'X-Release-Filename': encodeURIComponent(file.name),
  };
  if (meta.minSupported?.trim()) {
    headers['X-Release-Min-Version'] = encodeURIComponent(meta.minSupported.trim());
  }
  if (typeof meta.versionCode === 'number' && Number.isInteger(meta.versionCode) && meta.versionCode > 0) {
    headers['X-Release-Version-Code'] = String(meta.versionCode);
  }
  if (meta.notes !== undefined) {
    headers['X-Release-Notes'] = encodeURIComponent(meta.notes.trim());
  }
  const csrf = readCookie('chezadm_csrf') || lastKnownCsrfToken;
  if (csrf) {
    headers['X-CSRF-Token'] = csrf;
  }

  const res = await fetch('/api/admin/ops/app-version/upload', {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers,
    body: file,
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const errorMessage =
      typeof data.error === 'string' ? data.error : `Upload failed (${res.status})`;
    if (res.status === 401) {
      emitAdminSessionExpired(errorMessage);
    }
    throw new AdminApiError(
      errorMessage,
      res.status,
      typeof data.code === 'string' ? data.code : undefined
    );
  }
  return data as unknown as MobileAppVersionData;
}

export interface AdminMeResponse {
  user: User;
  role: Exclude<UserRole, 'user'>;
  status: UserStatus;
  permissions: string[];
  lastAuthAt: number;
  csrfToken: string;
}

export interface StaffMember {
  id: string;
  name: string;
  username: string;
  email: string;
  role: Exclude<UserRole, 'user'>;
  status: UserStatus;
  mustChangePassword: boolean;
  totpEnabled: boolean;
  lastSeen: number;
  lastAuthAt: number;
  createdAt: number;
  updatedAt: number;
}

export interface AuditEntry {
  id: string;
  at: number;
  actorId: string;
  actorUsername: string;
  action: string;
  targetType: string;
  targetId: string;
  beforeJson: string | null;
  afterJson: string | null;
  ip: string;
  userAgent: string;
  requestId: string;
}

export interface DashboardDailyPoint {
  date: string;
  signups: number;
  messages: number;
  calls: number;
  tipsKobo: number;
  platformRevenueKobo: number;
}

export interface AdminDashboardData {
  range: {
    days: number;
    from: number;
    to: number;
    fromDate: string;
    toDate: string;
  };
  kpis: {
    totalUsers: number;
    anonymousUsers: number;
    suspendedUsers: number;
    bannedUsers: number;
    newSignups7d: number;
    newSignups30d: number;
    dau: number;
    wau: number;
    mau: number;
    activeSessions: number;
    totalRooms: number;
    activeRooms: number;
    expiredRooms: number;
    archivedRooms: number;
    liveBroadcastRooms: number;
    onlineRoomsNow: number;
    pushSubscriptions: number;
    failedWebhooks: number;
    totalWebhooks: number;
    openReports: number;
    messagesInRange: number;
    callsInRange: number;
    messagesAllTime: number;
    callsAllTime: number;
    totalThemes: number;
  };
  revenue: {
    tipsKobo: number;
    topupsKobo: number;
    platformFeeKobo: number;
    themeSalesKobo: number;
    totalKobo: number;
    rangeTipsKobo: number;
    rangePlatformFeeKobo: number;
    rangeThemeSalesKobo: number;
    walletsCount: number;
    walletBalanceKobo: number;
  } | null;
  recentUsers: Array<{
    id: string;
    name: string;
    username: string;
    role: UserRole;
    isAnonymous: boolean;
    createdAt: number;
  }>;
  recentRooms: Array<{
    id: string;
    name: string;
    type: 'PRIVATE' | 'GROUP';
    isDirect: boolean;
    isArchived: boolean;
    memberCount: number;
    createdAt: number;
  }>;
  recentAudit: Array<{
    id: string;
    at: number;
    actorUsername: string;
    action: string;
    targetType: string;
    targetId: string;
  }> | null;
  series: DashboardDailyPoint[];
  cachedAt: number;
  cacheTtlSec: number;
}

export interface AdminUserListItem {
  id: string;
  name: string;
  username: string;
  maskedEmail: string;
  maskedPhone: string;
  hasEmail: boolean;
  hasPhone: boolean;
  role: UserRole;
  status: UserStatus;
  isAnonymous: boolean;
  isVerified: boolean;
  totpEnabled: boolean;
  lastSeen: number;
  createdAt: number;
}

export interface AdminUserDetail {
  profile: {
    id: string;
    name: string;
    username: string;
    maskedEmail: string;
    maskedPhone: string;
    hasEmail: boolean;
    hasPhone: boolean;
    location: string;
    bio: string;
    vibe: string;
    avatarUrl: string;
    isAnonymous: boolean;
    role: UserRole;
    status: UserStatus;
    mustChangePassword: boolean;
    totpEnabled: boolean;
    isVerified: boolean;
    premiumExpiresAt: number;
    failedLogins: number;
    lockedUntil: number;
    lastSeen: number;
    lastAuthAt: number;
    createdAt: number;
    updatedAt: number;
  };
  counts: {
    friends: number;
    rooms: number;
    messages: number;
    pushSubscriptions: number;
    passkeys: number;
    activeSessions: number;
  };
  linkedProviders: Array<{ provider: string; createdAt: number }>;
  sessions: Array<{
    sessionIdPrefix: string;
    clientType: string;
    createdAt: number;
    lastActiveAt: number;
    expiresAt: number;
    revokedAt: number | null;
    isActive: boolean;
  }>;
  wallet: {
    currency: string;
    balanceKobo: number;
    totalReceivedKobo: number;
    totalSentKobo: number;
    totalWithdrawnKobo: number;
    payoutMethod: string;
    maskedPayoutAccount: string;
  } | null;
  purchases: Array<{
    id: string;
    reference: string;
    kind: string;
    provider: string;
    itemType: string;
    itemId: string;
    amountKobo: number;
    currency: string;
    status: string;
    channel: string;
    createdAt: number;
  }>;
  reportsAgainst: Array<{
    id: string;
    reporterId: string;
    reporterUsername: string;
    roomId: string | null;
    reason: string;
    details: string;
    status: string;
    hasAttachedMessage: boolean;
    createdAt: number;
  }>;
}

export interface RevealedUserPii {
  id: string;
  email: string;
  phone: string;
}

export interface ReportMessagePreview {
  reportId: string;
  reportedId: string;
  roomId: string | null;
  messageId: string | null;
  content: string;
  senderName: string;
  senderUsername: string;
  timestamp: number;
  type: string;
}

export interface AdminRoomListItem {
  id: string;
  joinCode: string;
  name: string;
  type: 'PRIVATE' | 'GROUP';
  isDirect: boolean;
  isBroadcast: boolean;
  requiresApproval: boolean;
  isArchived: boolean;
  archivedAt: number | null;
  ownerId: string;
  ownerName: string;
  ownerUsername: string;
  memberCount: number;
  onlineCount: number;
  openReportCount: number;
  createdAt: number;
  expiresAt: number;
}

export interface AdminRoomDetail {
  room: {
    id: string;
    joinCode: string;
    name: string;
    type: 'PRIVATE' | 'GROUP';
    isDirect: boolean;
    isBroadcast: boolean;
    requiresApproval: boolean;
    allowMemberApproval: boolean;
    isArchived: boolean;
    archivedAt: number | null;
    ownerId: string;
    ownerName: string;
    ownerUsername: string;
    onlineCount: number;
    createdAt: number;
    expiresAt: number;
  };
  members: Array<{
    userId: string;
    name: string;
    username: string;
    avatarUrl: string;
    role: UserRole;
    status: UserStatus;
    isOwner: boolean;
    isRoomAdmin: boolean;
    joinedAt: number;
  }>;
  reports: Array<{
    id: string;
    reporterId: string;
    reporterUsername: string;
    reportedId: string;
    reportedUsername: string;
    reason: string;
    details: string;
    status: string;
    hasAttachedMessage: boolean;
    createdAt: number;
  }>;
}

import type { ThemeCatalogStatus, ThemeCatalogTier, ThemeTokens } from '../../shared/themes';

export interface AdminThemeItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  status: ThemeCatalogStatus;
  tier: ThemeCatalogTier;
  priceKesSubunits: number;
  isFree: boolean;
  isFounderEdition: boolean;
  featured: boolean;
  sortOrder: number;
  startsAt: number | null;
  endsAt: number | null;
  maxSupply: number | null;
  soldCount: number;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  tokens: ThemeTokens;
  ownerCount?: number;
  purchaseCount?: number;
}

export interface AdminThemeVersionItem {
  id: string;
  themeId: string;
  versionNumber: number;
  name: string;
  description: string;
  status: ThemeCatalogStatus;
  tier: ThemeCatalogTier;
  priceKesSubunits: number;
  isFree: boolean;
  isFounderEdition: boolean;
  tokens: ThemeTokens;
  changeNote: string;
  createdBy: string;
  createdAt: number;
}

export interface ThemeEntitlementRow {
  id: string;
  userId: string;
  userName: string;
  userUsername: string;
  maskedEmail: string;
  source: string;
  grantedBy: string | null;
  grantedByUsername: string | null;
  reason: string;
  reference: string | null;
  createdAt: number;
}

export interface AdminUserThemesSummary {
  selectedThemeId: string;
  entitlements: Array<{
    id: string;
    themeId: string;
    slug: string;
    name: string;
    tier: string;
    priceKesSubunits: number;
    status: string;
    source: string;
    grantedBy: string | null;
    grantedByUsername: string | null;
    reason: string;
    reference: string | null;
    createdAt: number;
  }>;
  catalogThemes: Array<{
    id: string;
    slug: string;
    name: string;
    tier: string;
    status: string;
    isFree: boolean;
    priceKesSubunits: number;
  }>;
}

export interface AdminPaymentTransactionItem {
  id: string;
  reference: string;
  kind: string;
  provider: string;
  itemType: string;
  itemId: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  recipientId: string;
  recipientName: string;
  recipientUsername: string;
  roomId: string | null;
  amountKobo: number;
  refundedKobo: number;
  refundStatus: string;
  currency: string;
  status: string;
  channel: string;
  note: string;
  creditedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface AdminPaymentTransactionDetail {
  transaction: AdminPaymentTransactionItem;
  timeline: Array<{ at: number; stage: string; detail: string; status: string }>;
  refunds: Array<{
    id: string;
    reference: string;
    idempotencyKey: string;
    amountKobo: number;
    currency: string;
    reason: string;
    status: string;
    paystackRefundId: string;
    requestedBy: string;
    requestedByUsername: string;
    createdAt: number;
  }>;
  webhooks: Array<{
    id: string;
    eventType: string;
    status: string;
    errorMessage: string;
    receivedAt: number;
    reprocessedCount: number;
  }>;
  ledgerEntries: Array<{
    id: string;
    userId: string;
    txType: string;
    direction: string;
    amountKobo: number;
    status: string;
    createdAt: number;
  }>;
}

export interface AdminWebhookEventItem {
  id: string;
  eventType: string;
  reference: string;
  status: string;
  errorMessage: string;
  payloadJson: string;
  receivedAt: number;
  processedAt: number | null;
  reprocessedCount: number;
  lastReprocessedAt: number | null;
  lastReprocessedBy: string | null;
}

export interface ReconciliationMismatchItem {
  reference: string;
  transactionId: string | null;
  mismatchType: string;
  localStatus: string;
  localAmountKobo: number;
  paystackStatus: string;
  paystackAmountKobo: number;
  detail: string;
}

export interface AdminPaymentSettingsData {
  platformFeePercent: number;
  largePayoutThresholdKes: number;
  paystackTransfersEnabled: boolean;
  paystackConfigured: boolean;
  updatedAt: number;
  updatedBy: string;
}

export interface AdminRevenueReportData {
  totals: {
    grossTipsKobo: number;
    grossTopupsKobo: number;
    grossPurchasesKobo: number;
    platformStoreKobo: number;
    refundedTotalKobo: number;
    netVolumeKobo: number;
  };
  byTransactionKind: Array<{
    kind: string;
    provider: string;
    count: number;
    grossKobo: number;
    refundedKobo: number;
  }>;
  byRevenueItem: Array<{
    itemType: string;
    source: string;
    count: number;
    grossKobo: number;
  }>;
}

export interface AdminPayoutQueueItem {
  id: string;
  userId: string;
  userName: string;
  userUsername: string;
  reference: string;
  amountKobo: number;
  currency: string;
  payoutMethod: string;
  accountName: string;
  maskedAccountNumber: string;
  status: string;
  approvalStatus: string;
  requiresSecondApproval: boolean;
  firstApprovedBy: string | null;
  firstApprovedByUsername: string | null;
  firstApprovedAt: number | null;
  secondApprovedBy: string | null;
  secondApprovedByUsername: string | null;
  secondApprovedAt: number | null;
  rejectedBy: string | null;
  rejectedByUsername: string | null;
  rejectionReason: string;
  createdAt: number;
}

export interface AdminReportQueueItem {
  id: string;
  targetType: 'user' | 'message' | 'room';
  reporterId: string;
  reporterUsername: string;
  reportedId: string;
  reportedUsername: string;
  reportedUserStatus: string;
  roomId: string | null;
  roomName: string | null;
  messageId: string | null;
  hasAttachedMessage: boolean;
  reason: string;
  details: string;
  status: 'open' | 'in_review' | 'resolved' | 'dismissed';
  assigneeId: string | null;
  assigneeUsername: string | null;
  outcome: string;
  resolutionNote: string;
  reviewedBy: string | null;
  reviewedByUsername: string | null;
  reviewedAt: number | null;
  createdAt: number;
}

export interface AdminAnnouncementItem {
  id: string;
  title: string;
  body: string;
  severity: 'info' | 'warning' | 'critical';
  linkUrl: string;
  segment: 'all' | 'verified' | 'staff' | 'active_7d';
  sendPush: boolean;
  pushSentCount: number;
  status: string;
  scheduledFor: number | null;
  publishedAt: number | null;
  expiresAt: number | null;
  createdBy: string;
  createdAt: number;
}

export interface PlatformFlagsData {
  maintenanceMode: boolean;
  maintenanceReadOnly: boolean;
  maintenanceMessage: string;
  tipsEnabled: boolean;
  minTipKes: number;
  maxTipKes: number;
  platformFeePercent: number;
  themeStoreEnabled: boolean;
  messageExpiryHours: number;
  otpMaxPer10Min: number;
  newSignupsEnabled: boolean;
  updatedAt: number;
  updatedBy: string;
}

export interface MobileAppVersionData {
  latest: string;
  minSupported: string;
  apkUrl: string;
  notes: string;
  versionCode?: number | null;
  sha256?: string | null;
  fileSize?: number | null;
  fileName?: string | null;
  uploadedReleaseId?: string | null;
  publishedAt?: number | null;
  ephemeralStorageWarning?: boolean;
  uploadedFilePresent?: boolean;
  manifestVersionName?: string | null;
  manifestVersionCode?: number | null;
  manifestMismatchWarning?: string | null;
  source: 'database' | 'env_default';
  updatedAt: number;
  updatedBy: string;
}

export interface AdminBotConfigItem {
  botType: string;
  displayName: string;
  enabled: boolean;
  systemPrompt: string;
  dailyQuotaPerUser: number;
  updatedBy: string;
  updatedAt: number;
  stats: {
    totalCalls: number;
    callsToday: number;
    calls7d: number;
    quotaBlocked: number;
  };
}

export interface AdminBotPromptVersionItem {
  id: string;
  botType: string;
  versionNumber: number;
  systemPrompt: string;
  enabled: boolean;
  dailyQuotaPerUser: number;
  changeNote: string;
  createdBy: string;
  createdAt: number;
}

export interface AdminCallLogItem {
  id: string;
  roomId: string;
  roomName: string;
  callerId: string;
  callerUsername: string;
  kind: string;
  status: string;
  isDirect: boolean;
  participantCount: number;
  durationSec: number;
  startedAt: number;
  answeredAt: number | null;
  endedAt: number | null;
}

export interface AdminLiveKitRoomItem {
  sid: string;
  name: string;
  numParticipants: number;
  numPublishers: number;
  creationTime: number;
  activeRecording: boolean;
}

export interface AdminPushStatsData {
  totalSubscriptions: number;
  uniqueUsers: number;
  invalidSyntaxCount: number;
  vapidConfigured: boolean;
  fcmConfigured: boolean;
  recent: Array<{
    id: string;
    userId: string;
    endpointHost: string;
    userAgent: string;
    validFormat: boolean;
    updatedAt: number;
  }>;
}

export interface AdminSystemStatusData {
  connectivity: {
    ok: boolean;
    engine: 'postgres' | 'sqlite';
    latencyMs: number;
    error: string | null;
  };
  databaseSize: {
    usedBytes: number | null;
    usedMb: number | null;
    limitMb: number;
    percentUsed: number | null;
    warningThresholdPct: number;
    criticalThresholdPct: number;
    status: 'ok' | 'warning' | 'critical' | 'unknown';
    source: string;
  };
  tableCounts: Array<{ table: string; count: number }>;
  backup: {
    configured: boolean;
    status: 'ok' | 'warning' | 'error' | 'skipped';
    workflow: string;
    repo: string | null;
    lastRunId: number | null;
    lastRunStatus: string | null;
    conclusion: string | null;
    lastRunAt: number | null;
    htmlUrl: string | null;
    message: string;
  };
  build: {
    buildId: string;
    shortCommit: string;
    version: string;
    nodeVersion: string;
    environment: string;
    uptimeSec: number;
    checkedAt: number;
  };
}

export type DbBackupMode = 'full' | 'lightweight';
export type DbRestoreMode = 'merge' | 'replace';
export type DbMaintenanceAction =
  | 'prune_expired_sessions'
  | 'prune_expired_moments'
  | 'prune_used_otps'
  | 'vacuum_analyze'
  | 'integrity_check';

export interface StoredDbBackupMeta {
  id: string;
  filename: string;
  createdAt: number;
  createdBy: string;
  createdById: string;
  engine: 'postgres' | 'sqlite';
  mode: DbBackupMode;
  appVersion: string;
  note: string;
  tableCount: number;
  totalRows: number;
  sizeBytes: number;
  uncompressedBytes: number;
  checksumSha256: string;
  tables: string[];
  kind: 'manual' | 'pre_restore';
}

export interface DbTableHealthInfo {
  table: string;
  rowCount: number;
  hasBinaryColumns: boolean;
  deadTuples: number | null;
}

export interface AdminDbOpsOverview {
  engine: 'postgres' | 'sqlite';
  ephemeralStorageWarning: boolean;
  backupsDirLabel: string;
  maxRestoreUploadMb: number;
  backups: StoredDbBackupMeta[];
  tables: DbTableHealthInfo[];
  cleanupCandidates: {
    expiredSessions: number;
    expiredMoments: number;
    usedOrExpiredOtps: number;
  };
}

export interface DbBackupVerifyResult {
  ok: boolean;
  id: string;
  checksumMatch: boolean;
  expectedSha256: string;
  actualSha256: string;
  engine: string;
  formatVersion: number;
  tableCount: number;
  totalRows: number;
  unknownTables: string[];
  error: string | null;
}

export interface DbMaintenanceResult {
  action: DbMaintenanceAction;
  ok: boolean;
  affectedRows: number;
  durationMs: number;
  summary: string;
  details?: Record<string, unknown>;
}

export interface DbRestoreResult {
  ok: boolean;
  mode: DbRestoreMode;
  durationMs: number;
  tablesRestored: number;
  rowsInserted: number;
  rowsSkipped: number;
  tablesCleared: number;
  preRestoreBackupId: string | null;
  skippedUnknownTables: string[];
}

export async function adminDownloadFile(path: string, fallbackFilename: string): Promise<void> {
  const res = await fetch(path, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers: { 'X-Requested-With': 'ChezaDM' },
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const errorMessage =
      typeof data.error === 'string' ? data.error : `Download failed (${res.status})`;
    if (res.status === 401) {
      emitAdminSessionExpired(errorMessage);
    }
    throw new AdminApiError(
      errorMessage,
      res.status,
      typeof data.code === 'string' ? data.code : undefined
    );
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/i);
  const filename = match?.[1] || fallbackFilename;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function uploadDbRestoreArchive(
  file: File,
  mode: DbRestoreMode,
  confirmPhrase: string
): Promise<DbRestoreResult> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'ChezaDM',
    'Content-Type': file.name.endsWith('.gz') ? 'application/gzip' : 'application/json',
    'X-Restore-Mode': mode,
    'X-Restore-Confirm': confirmPhrase.trim(),
  };
  const csrf = readCookie('chezadm_csrf') || lastKnownCsrfToken;
  if (csrf) {
    headers['X-CSRF-Token'] = csrf;
  }

  const res = await fetch('/api/admin/system/db/restore/upload', {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers,
    body: file,
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const errorMessage =
      typeof data.error === 'string' ? data.error : `Restore failed (${res.status})`;
    if (res.status === 401) {
      emitAdminSessionExpired(errorMessage);
    }
    throw new AdminApiError(
      errorMessage,
      res.status,
      typeof data.code === 'string' ? data.code : undefined
    );
  }
  return data as unknown as DbRestoreResult;
}

