import React, { createContext, useContext, useState, useEffect, ReactNode, useRef, useCallback, useMemo } from 'react';
import {
  User,
  Room,
  RoomJoinRequest,
  RoomLastMessageSummary,
  RoomMemberSummary,
  RoomResource,
  Message,
  MessageType,
  RoomType,
  BotType,
  MessageStatus,
  ThemeType,
  ChatUserProfile,
  FriendRequestSummary,
  FriendSummary,
  FriendRelationshipStatus,
  CommunityUser,
  StarredMessageItem,
  RoomReadReceipt,
  PollData,
  TriviaData,
  SplitData,
  IcebreakerData,
  SoundboardData,
  DuelData,
  TimerData,
  MessageMeta,
  CallData,
  CallLogEntry,
  ScheduledMessage,
  DirectRoomSafetyInfo,
  WalletSummary,
  WalletTransactionItem,
  WalletPayoutMethod,
  PaystackBankOption,
  MonetizationItemType,
  MonetizationPaymentMethod,
  MonetizationPurchaseResponse,
  MonetizationStatus,
  E2eeSyncMode,
} from '../types';
import { generateUUID } from '../utils';

export type SignInResult =
  | {
      requiresTwoFactor: true;
      challengeToken: string;
      methods?: { totp: boolean; passkey: boolean };
      userPreview?: { name?: string; username?: string; avatarUrl?: string };
    }
  | {
      requiresAdminOnboarding: true;
      step: 'CHANGE_PASSWORD' | 'SETUP_2FA';
      challengeToken: string;
      role?: string;
      secret?: string;
      otpauthUri?: string;
      qrDataUrl?: string;
      userPreview?: { name?: string; username?: string; avatarUrl?: string };
    }
  | { requiresTwoFactor: false };

export type AdminPasswordChangeResult =
  | {
      nextStep: 'SETUP_2FA';
      challengeToken: string;
      secret: string;
      otpauthUri: string;
      qrDataUrl: string;
    }
  | {
      nextStep: 'VERIFY_2FA';
      challengeToken: string;
      methods: { totp: boolean; passkey: boolean };
    }
  | { nextStep: 'COMPLETE' };
import { resolveAccentHex, THEMES, THEME_BACKDROP, withAlpha } from '../constants';
import { editChatImage, generateBotResponse, polishDraft } from '../services/geminiService';
import { useNotifications } from './NotificationContext';
import { usePushNotifications, UsePushNotificationsResult } from '../hooks/usePushNotifications';
import { resetChangelogSessionEvaluation } from '../utils/appUpdater';
import {
  E2EE_PREFIX,
  StoredIdentityBundle,
  buildEncryptedMediaEnvelope,
  buildEncryptedMomentReplyEnvelope,
  computeSafetyNumber,
  decryptAndRestoreIdentityBackup,
  decryptEnvelope,
  decryptMessageForRoom,
  encryptIdentityBackup,
  encryptTextForDirectRoom,
  getOrCreateIdentityBundle,
  hasEncryptedPayload,
  isE2eeSupported,
  isEncryptedEnvelope,
  isValidIdentityBundlePayload,
  loadIdentityBundle,
  mergeIdentityBundles,
  saveIdentityBundle,
  serializePublicJwk,
  computePublicJwkFingerprint,
  normalizePublicJwk,
} from '../utils/e2ee';

export interface CallSessionState {
  callId: string;
  roomId: string;
  roomName: string;
  kind: 'audio' | 'video';
  isInitiator: boolean;
  peerName?: string;
  peerUsername?: string;
  peerAvatarUrl?: string;
  isDirect?: boolean;
  isThirdPartyInvite?: boolean;
  answeredByPeer?: boolean;
}

export interface IncomingCallState {
  callId: string;
  roomId: string;
  roomName: string;
  kind: 'audio' | 'video';
  isDirect?: boolean;
  isThirdPartyInvite?: boolean;
  caller: {
    id: string;
    name: string;
    username?: string;
    avatarUrl?: string;
  };
}

export interface OnlineUser {
  id: string;
  name: string;
  username?: string;
  avatarUrl: string;
  vibe?: string;
}

export interface CreateRoomOptions {
  name?: string;
  isBroadcast?: boolean;
  requiresApproval?: boolean;
  allowMemberApproval?: boolean;
  broadcastNote?: string;
}

export interface PendingPermissionState {
  room: Room;
  requestStatus: 'NONE' | 'PENDING' | 'REJECTED';
}

export interface RegisterAccountInput {
  username: string;
  password: string;
  name: string;
  email?: string;
  phone?: string;
  location?: string;
  bio?: string;
  vibe?: string;
  avatarUrl?: string;
  turnstileToken?: string;
}

export interface UpgradeAccountInput {
  username: string;
  password: string;
  name?: string;
  email?: string;
  phone?: string;
  location?: string;
  bio?: string;
  vibe?: string;
  avatarUrl?: string;
}

interface AppContextType {
  currentUser: User | null;
  isRestoringSession: boolean;
  currentRoom: Room | null;
  recentRooms: Room[];
  friends: FriendSummary[];
  incomingFriendRequests: FriendRequestSummary[];
  outgoingFriendRequests: FriendRequestSummary[];
  broadcastRooms: Room[];
  joinRequests: RoomJoinRequest[];
  pendingPermissionRoom: PendingPermissionState | null;
  clearPendingPermission: () => void;
  clearConnectionError: () => void;
  refreshRooms: () => Promise<void>;
  refreshFriends: () => Promise<void>;
  communityUsers: CommunityUser[];
  communityTotalCount: number;
  communityHasMore: boolean;
  communityLoading: boolean;
  fetchCommunityUsers: (opts?: { query?: string; offset?: number; append?: boolean }) => Promise<void>;
  prefetchRoom: (roomId: string) => void;
  isLoadingRoom: boolean;
  joiningRoomCode: string | null;
  sendFriendRequest: (username: string) => Promise<void>;
  respondToFriendRequest: (friendId: string, action: 'accept' | 'decline') => Promise<void>;
  cancelFriendRequest: (friendId: string) => Promise<void>;
  removeFriend: (friendId: string) => Promise<void>;
  openFriendChat: (friendId: string) => Promise<void>;
  ensureDirectRoomId: (friendId: string) => Promise<string | null>;
  getChatProfile: (roomId: string, userId: string) => Promise<ChatUserProfile>;
  getUserProfile: (userId: string, roomId?: string) => Promise<ChatUserProfile>;
  blockedUserIds: string[];
  blockUser: (userId: string) => Promise<void>;
  unblockUser: (userId: string) => Promise<void>;
  clearChatHistory: (roomId: string) => Promise<void>;
  reportUser: (input: {
    userId: string;
    reason: string;
    details?: string;
    roomId?: string;
    alsoBlock?: boolean;
    alsoClearChat?: boolean;
  }) => Promise<void>;
  createGroupWithUser: (groupName: string, targetUserId: string) => Promise<Room | undefined>;
  readReceipts: RoomReadReceipt[];
  roomMembers: RoomMemberSummary[];
  markRoomRead: () => void;
  unreadByRoom: Record<string, number>;
  starredMessages: StarredMessageItem[];
  starredMessageIds: Set<string>;
  refreshStarredMessages: () => Promise<void>;
  toggleStarMessage: (roomId: string, messageId: string) => Promise<boolean>;
  draftsByRoom: Record<string, string>;
  setRoomDraft: (roomId: string, text: string) => void;
  welcomeUser: { name: string; username?: string; avatarUrl?: string } | null;
  dismissWelcome: () => void;
  requestedHomeTab: 'main' | 'friends' | null;
  requestHomeTab: (tab: 'main' | 'friends' | null) => void;
  messages: Message[];
  resources: RoomResource[];
  registerAccount: (input: RegisterAccountInput) => Promise<void>;
  signIn: (username: string, password: string, turnstileToken?: string) => Promise<SignInResult>;
  completeTwoFactorLogin: (challengeToken: string, code: string) => Promise<void>;
  completeAdminPasswordChange: (
    challengeToken: string,
    newPassword: string,
    confirmPassword: string
  ) => Promise<AdminPasswordChangeResult>;
  completeAdminTwoFactorSetup: (
    challengeToken: string,
    code: string
  ) => Promise<{ backupCodes: string[]; sessionPayload: Record<string, unknown> }>;
  finalizePendingAdminSession: (sessionPayload: Record<string, unknown>) => Promise<void>;
  completeStepUpPasskey: (challengeToken: string) => Promise<void>;
  completeOAuthTicket: (ticket: string) => Promise<void>;
  signInWithPasskey: () => Promise<void>;
  refreshCurrentUser: () => Promise<void>;
  requestPasswordResetOtp: (
    email: string,
    turnstileToken?: string
  ) => Promise<{ cooldownSec: number; expiresInMinutes: number; message: string }>;
  verifyPasswordResetOtpCode: (email: string, otp: string) => Promise<void>;
  resetPasswordWithOtp: (email: string, otp: string, newPassword: string) => Promise<void>;
  upgradeAccount: (input: UpgradeAccountInput) => Promise<void>;
  login: (name: string, avatarUrl?: string, turnstileToken?: string) => Promise<void>;
  logout: () => Promise<void>;
  updateUser: (updates: Partial<User>) => Promise<void>;
  createRoom: (type: RoomType, options?: CreateRoomOptions) => Promise<Room | undefined>;
  joinRoom: (roomId: string) => Promise<void>;
  requestJoinRoom: (roomId: string, message?: string) => Promise<void>;
  respondJoinRequest: (roomId: string, requestId: string, action: 'approve' | 'reject') => Promise<void>;
  addMemberToRoom: (roomId: string, target: { username?: string; userId?: string }) => Promise<void>;
  endRoomSession: (roomId?: string) => Promise<void>;
  updateBroadcastSettings: (input: {
    isBroadcast?: boolean;
    requiresApproval?: boolean;
    allowMemberApproval?: boolean;
    broadcastNote?: string;
  }) => Promise<void>;
  dropOutRoom: (roomId?: string) => Promise<void>;
  leaveRoom: () => void;
  renameCurrentRoom: (name: string) => Promise<void>;
  sendMessage: (
    content: string,
    type?: MessageType,
    replyTo?: string,
    expiresInSec?: number,
    isSpoiler?: boolean,
    meta?: MessageMeta | null,
    notificationMode?: 'SILENT' | 'URGENT'
  ) => void;
  scheduleMessage: (input: {
    content: string;
    mode: 'SCHEDULED' | 'WHEN_ONLINE';
    sendAt?: number;
    sendWhenOnlineUserId?: string;
    replyTo?: string;
    expiresInSec?: number;
    isSpoiler?: boolean;
  }) => Promise<ScheduledMessage>;
  listScheduledMessages: (roomId: string) => Promise<ScheduledMessage[]>;
  cancelScheduledMessage: (roomId: string, scheduledId: string) => Promise<void>;
  forwardMessage: (messageId: string, targetRoomId: string) => Promise<void>;
  editMessage: (messageId: string, newContent: string) => void;
  deleteMessage: (messageId: string) => void;
  togglePin: (messageId: string) => void;
  createPoll: (question: string, options: string[]) => void;
  voteOnPoll: (messageId: string, optionId: string) => void;
  launchTrivia: (input: {
    category: string;
    question: string;
    options: string[];
    correctIndex: number;
    points?: number;
  }) => void;
  submitTriviaAnswer: (messageId: string, optionIndex: number) => void;
  createSplitBill: (title: string, totalAmount: number, currency: string, targetPeople: number) => void;
  toggleSplitPaid: (messageId: string) => void;
  launchIcebreaker: (input: { prompt: string; optionA: string; optionB: string }) => void;
  voteOnIcebreaker: (messageId: string, side: 'A' | 'B') => void;
  sendSoundEffect: (effectId: string, label: string) => void;
  launchDuel: () => void;
  makeDuelMove: (messageId: string, cellIndex: number) => void;
  launchTimer: (label: string, durationSec: number) => void;
  controlTimer: (messageId: string, action: 'pause' | 'resume' | 'reset') => void;
  addResource: (input: {
    title: string;
    url: string;
    note?: string;
    announce?: boolean;
    category?: 'link' | 'file' | 'media';
  }) => Promise<void>;
  removeResource: (resourceId: string) => Promise<void>;
  addBotToRoom: (botType: BotType) => Promise<void>;
  removeBotFromRoom: (botType: BotType) => Promise<void>;
  triggerBot: (botType: BotType, prompt: string) => Promise<void>;
  polishMessage: (text: string) => Promise<string>;
  editImageWithAI: (image: string, prompt: string) => Promise<void>;
  addReaction: (messageId: string, emoji: string) => void;
  isRoomAdmin: boolean;
  canApproveRequests: boolean;
  isOnline: boolean;
  wsConnected: boolean;
  onlineUsers: OnlineUser[];
  peers: string[];
  sendTypingSignal: (isTyping: boolean) => void;
  typingUsers: Record<string, string>;
  typingByRoom: Record<string, Record<string, string>>;
  isConnecting: boolean;
  connectionError: string | null;
  theme: ThemeType;
  setAppTheme: (t: ThemeType) => void;
  accentColor: string;
  setAccentTheme: (accent: string) => void;
  chatBg: string;
  setChatBg: (url: string) => Promise<void>;
  togglePinRoom: (roomId: string) => Promise<void>;
  toggleMuteRoom: (roomId: string) => Promise<void>;
  extendRoomExpiry: (roomId: string) => Promise<void>;
  markRoomAsReadById: (roomId: string) => Promise<void>;
  markRoomAsUnreadById: (roomId: string) => Promise<void>;
  updateRoomAppearance: (
    roomId: string,
    updates: { theme?: ThemeType | ''; accentColor?: string; wallpaper?: string }
  ) => Promise<void>;
  updateRoomSharedTheme: (
    roomId: string,
    updates: {
      theme?: ThemeType | '';
      accentColor?: string;
      wallpaper?: string;
      preserveCallerPrefs?: boolean;
    }
  ) => Promise<void>;
  setRoomMemberAdmin: (roomId: string, targetUserId: string, isAdmin: boolean) => Promise<void>;
  fetchPeekMessages: (roomId: string) => Promise<Message[]>;
  quickReplyToRoom: (roomId: string, content: string, extraMeta?: MessageMeta | null) => Promise<Message>;
  initializeTip: (
    recipientId: string,
    amountKes: number,
    note?: string,
    roomId?: string,
    options?: { phone?: string; method?: 'STK_PUSH' | 'CHECKOUT' }
  ) => Promise<{
    configured: boolean;
    mode?: 'STK_PUSH' | 'CHECKOUT';
    status?: 'SUCCESS' | 'PENDING';
    authorizationUrl?: string;
    accessCode?: string;
    reference?: string;
    amountKes: number;
    recipientName: string;
    roomId?: string;
    phone?: string;
    chargeStatus?: string;
    displayText?: string;
    message?: string;
    wallet?: WalletSummary;
  }>;
  sendTipFromWallet: (
    recipientId: string,
    amountKes: number,
    note?: string,
    roomId?: string
  ) => Promise<{
    reference: string;
    amountKes: number;
    recipientName: string;
    wallet: WalletSummary;
  }>;
  verifyPaystackPayment: (reference: string) => Promise<{
    status: 'SUCCESS' | 'PENDING' | 'FAILED';
    alreadyCredited?: boolean;
    kind?: 'TIP' | 'TOPUP' | 'PURCHASE';
    itemType?: MonetizationItemType;
    itemId?: string;
    reference?: string;
    amountKes?: number;
    recipientName?: string;
    message?: string;
    wallet?: WalletSummary;
    user?: User;
    monetization?: MonetizationStatus;
    room?: Room;
  }>;
  wallet: WalletSummary | null;
  walletTransactions: WalletTransactionItem[];
  walletLoading: boolean;
  refreshWallet: () => Promise<WalletSummary | null>;
  monetization: MonetizationStatus | null;
  refreshMonetization: () => Promise<MonetizationStatus | null>;
  purchaseMonetizationItem: (input: {
    itemType: MonetizationItemType;
    itemId: string;
    paymentMethod?: MonetizationPaymentMethod;
    phone?: string;
    roomId?: string;
  }) => Promise<MonetizationPurchaseResponse>;
  applyPurchaseRoomUpdate: (updatedRoom?: Room | null) => void;
  initializeWalletTopup: (
    amountKes: number,
    options?: { phone?: string; method?: 'STK_PUSH' | 'CHECKOUT' }
  ) => Promise<{
    configured: boolean;
    mode?: 'STK_PUSH' | 'CHECKOUT';
    status?: 'SUCCESS' | 'PENDING';
    authorizationUrl?: string;
    reference?: string;
    amountKes: number;
    phone?: string;
    chargeStatus?: string;
    displayText?: string;
    message?: string;
    wallet?: WalletSummary;
  }>;
  listPaystackBanks: () => Promise<PaystackBankOption[]>;
  saveWalletPayoutSettings: (input: {
    method: WalletPayoutMethod;
    accountName: string;
    accountNumber: string;
    bankCode: string;
  }) => Promise<WalletSummary>;
  withdrawWalletFunds: (amountKes: number) => Promise<{
    ok: boolean;
    reference: string;
    status: string;
    wallet: WalletSummary;
  }>;
  authToken: string | null;
  push: UsePushNotificationsResult;
  activeCall: CallSessionState | null;
  activeCallMinimized: boolean;
  setActiveCallMinimized: (minimized: boolean) => void;
  incomingCall: IncomingCallState | null;
  callLogs: CallLogEntry[];
  unseenMissedCalls: number;
  refreshCalls: () => Promise<void>;
  markCallsSeen: () => Promise<void>;
  startCall: (kind: 'audio' | 'video') => void;
  startDirectCall: (friendId: string, kind: 'audio' | 'video') => Promise<void>;
  acceptIncomingCall: () => Promise<void>;
  declineIncomingCall: () => void;
  endActiveCall: () => void;
  upgradeCallToVideo: () => void;
  inviteToActiveCall: (targetUserId: string) => void;
  requestCallToken: (roomId: string, callId?: string) => Promise<{ token: string; url: string; roomName: string }>;
  e2eeSupported: boolean;
  e2eeFingerprint: string | null;
  e2eePublicKey: string | null;
  e2eeHasBackupToRestore: boolean;
  e2eeKeyMismatch: boolean;
  e2eeSyncMode: E2eeSyncMode;
  e2eeHasSyncedKey: boolean;
  e2eeHasPasskeyVault: boolean;
  e2eeHasPasskey: boolean;
  e2eeNeedsUnlock: boolean;
  setE2eeSyncMode: (mode: E2eeSyncMode) => Promise<void>;
  saveE2eePasskeyVault: () => Promise<void>;
  removeE2eePasskeyVault: () => Promise<void>;
  unlockE2eeWithPasskey: () => Promise<void>;
  backupE2eeKey: (passphrase: string) => Promise<void>;
  restoreE2eeKey: (passphrase: string) => Promise<void>;
  rotateE2eeKey: () => Promise<void>;
  getDirectRoomSafetyInfo: (roomId: string) => Promise<DirectRoomSafetyInfo | null>;
  syncDirectRoomKeys: (roomId: string) => Promise<DirectRoomSafetyInfo | null>;
  markChangelogSeenOnServer: (changelogId: string) => void;
}

function buildAuthHeaders(token: string | null, withJson = false): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'ChezaDM',
  };
  if (withJson) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function toRoomLastMessage(msg: Message): RoomLastMessageSummary {
  return {
    id: msg.id,
    senderId: msg.senderId,
    senderName: msg.senderName,
    senderUsername: msg.senderUsername,
    content: msg.content,
    type: msg.type,
    status: msg.status,
    timestamp: msg.timestamp,
    isSpoiler: msg.isSpoiler,
    isBot: msg.isBot,
    meta: msg.meta || null,
    e2eeEncrypted: msg.e2eeEncrypted,
    e2eeError: msg.e2eeError,
    e2eeRawContent: msg.e2eeRawContent,
    e2eeRawMeta: msg.e2eeRawMeta,
  };
}

function computePeerReceiptBounds(
  receipts: RoomReadReceipt[],
  currentUserId: string | null | undefined
): { peerLastDeliveredAt: number; peerLastReadAt: number } {
  let peerLastDeliveredAt = 0;
  let peerLastReadAt = 0;
  for (const r of receipts) {
    if (currentUserId && r.userId === currentUserId) continue;
    const delivered = Math.max(Number(r.lastDeliveredAt || 0), Number(r.lastReadAt || 0));
    const read = Number(r.lastReadAt || 0);
    if (delivered > peerLastDeliveredAt) peerLastDeliveredAt = delivered;
    if (read > peerLastReadAt) peerLastReadAt = read;
  }
  return { peerLastDeliveredAt, peerLastReadAt };
}

function getLatestActiveMessage(msgs: Message[]): RoomLastMessageSummary | null {
  const now = Date.now();
  for (let i = msgs.length - 1; i >= 0; i -= 1) {
    const m = msgs[i];
    if (!m.isDeleted && (!m.expiresAt || m.expiresAt > now)) {
      return toRoomLastMessage(m);
    }
  }
  return null;
}

function sortRoomsByActivity(rooms: Room[]): Room[] {
  return [...rooms].sort((a, b) => {
    const aTime = Math.max(a.lastMessage?.timestamp || 0, a.createdAt);
    const bTime = Math.max(b.lastMessage?.timestamp || 0, b.createdAt);
    return bTime - aTime;
  });
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider = ({ children }: { children: ReactNode }) => {
  const { notify } = useNotifications();
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isRestoringSession, setIsRestoringSession] = useState(true);
  const [currentRoom, setCurrentRoom] = useState<Room | null>(null);
  const [recentRooms, setRecentRooms] = useState<Room[]>([]);
  const [friends, setFriends] = useState<FriendSummary[]>([]);
  const [blockedUserIds, setBlockedUserIds] = useState<string[]>([]);
  const [incomingFriendRequests, setIncomingFriendRequests] = useState<FriendRequestSummary[]>([]);
  const [outgoingFriendRequests, setOutgoingFriendRequests] = useState<FriendRequestSummary[]>([]);
  const [communityUsers, setCommunityUsers] = useState<CommunityUser[]>([]);
  const [communityTotalCount, setCommunityTotalCount] = useState(0);
  const [communityHasMore, setCommunityHasMore] = useState(false);
  const [communityLoading, setCommunityLoading] = useState(false);
  const [starredMessages, setStarredMessages] = useState<StarredMessageItem[]>([]);
  const [draftsByRoom, setDraftsByRoom] = useState<Record<string, string>>({});
  const [welcomeUser, setWelcomeUser] = useState<{
    name: string;
    username?: string;
    avatarUrl?: string;
  } | null>(null);
  const [requestedHomeTab, setRequestedHomeTab] = useState<'main' | 'friends' | null>(null);
  const [broadcastRooms, setBroadcastRooms] = useState<Room[]>([]);
  const [joinRequests, setJoinRequests] = useState<RoomJoinRequest[]>([]);
  const [pendingPermissionRoom, setPendingPermissionRoom] = useState<PendingPermissionState | null>(null);
  const [unreadByRoom, setUnreadByRoom] = useState<Record<string, number>>({});
  const [readReceipts, setReadReceipts] = useState<RoomReadReceipt[]>([]);
  const [roomMembers, setRoomMembers] = useState<RoomMemberSummary[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [resources, setResources] = useState<RoomResource[]>([]);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [wsConnected, setWsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [loadingRoomId, setLoadingRoomId] = useState<string | null>(null);
  const [joiningRoomCode, setJoiningRoomCode] = useState<string | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeType>(() => {
    // Resolve before the first render so the app never paints light and then flips to dark.
    // index.html runs the same lookup pre-paint; this keeps React in step with it.
    try {
      const stored = localStorage.getItem('cheza_theme');
      if (stored && stored in THEMES) return stored as ThemeType;
    } catch {
      // ignore storage errors
    }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  const [accentColor, setAccentColorState] = useState<string>(() => {
    try {
      return localStorage.getItem('cheza_accent_theme') || 'blue';
    } catch {
      return 'blue';
    }
  });
  const [chatBg, setChatBgState] = useState('');
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const [typingByRoom, setTypingByRoom] = useState<Record<string, Record<string, string>>>({});
  const [activeCall, setActiveCall] = useState<CallSessionState | null>(null);
  const [activeCallMinimized, setActiveCallMinimized] = useState(false);
  const [incomingCall, setIncomingCall] = useState<IncomingCallState | null>(null);
  const [callLogs, setCallLogs] = useState<CallLogEntry[]>([]);
  const [unseenMissedCalls, setUnseenMissedCalls] = useState(0);
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [walletTransactions, setWalletTransactions] = useState<WalletTransactionItem[]>([]);
  const [walletLoading, setWalletLoading] = useState(false);
  const [monetization, setMonetization] = useState<MonetizationStatus | null>(null);

  const push = usePushNotifications(authToken, Boolean(currentUser));

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const clientPingTimerRef = useRef<number | null>(null);
  const clientPongTimeoutRef = useRef<number | null>(null);
  const currentRoomIdRef = useRef<string | null>(null);
  const targetRoomIdRef = useRef<string | null>(null);
  const loadingRoomIdRef = useRef<string | null>(null);
  const currentUserRef = useRef<User | null>(null);
  const currentUserIdRef = useRef<string | null>(null);
  const authTokenRef = useRef<string | null>(null);
  const communityLoadedRef = useRef(false);
  const lastCommunityQueryRef = useRef('');
  const onlineUsersRef = useRef<OnlineUser[]>([]);
  const activeCallRef = useRef<CallSessionState | null>(null);
  const currentRoomRef = useRef<Room | null>(null);
  const recentRoomsRef = useRef<Room[]>([]);
  const friendsRef = useRef<FriendSummary[]>([]);
  const messagesRef = useRef<Message[]>([]);
  const fetchRecentRoomsRef = useRef<((token: string | null) => Promise<void>) | null>(null);
  const refreshMonetizationRef = useRef<(() => Promise<MonetizationStatus | null>) | null>(null);
  const broadcastRoomsRef = useRef<Room[]>([]);
  const e2eeBundleRef = useRef<StoredIdentityBundle | null>(null);
  const e2eeInitPromiseRef = useRef<Promise<StoredIdentityBundle | null> | null>(null);
  const syncInFlightByRoomRef = useRef<Map<string, Promise<DirectRoomSafetyInfo | null>>>(new Map());
  const lastAutoSyncAtRef = useRef<Map<string, number>>(new Map());
  const autoSyncDirectRoomRef = useRef<((roomId: string, force?: boolean) => void) | null>(null);
  const [e2eeFingerprint, setE2eeFingerprint] = useState<string | null>(null);
  const [e2eePublicKey, setE2eePublicKey] = useState<string | null>(null);
  const [e2eeHasBackupToRestore, setE2eeHasBackupToRestore] = useState(false);
  const e2eeHasBackupToRestoreRef = useRef(false);
  const [e2eeKeyMismatch, setE2eeKeyMismatch] = useState(false);
  const [e2eeSyncMode, setE2eeSyncModeState] = useState<E2eeSyncMode>('all_devices');
  const e2eeSyncModeRef = useRef<E2eeSyncMode>('all_devices');
  const [e2eeHasSyncedKey, setE2eeHasSyncedKey] = useState(false);
  const [e2eeHasPasskeyVault, setE2eeHasPasskeyVault] = useState(false);
  const e2eeHasPasskeyVaultRef = useRef(false);
  const [e2eeHasPasskey, setE2eeHasPasskey] = useState(false);
  const [e2eeNeedsUnlock, setE2eeNeedsUnlock] = useState(false);
  const e2eeSupported = useMemo(() => isE2eeSupported(), []);
  useEffect(() => {
    e2eeSyncModeRef.current = e2eeSyncMode;
  }, [e2eeSyncMode]);
  useEffect(() => {
    e2eeHasPasskeyVaultRef.current = e2eeHasPasskeyVault;
  }, [e2eeHasPasskeyVault]);
  const presenceOverridesRef = useRef<
    Map<string, { isOnline: boolean; lastSeen?: number; at: number }>
  >(new Map());
  const roomCacheRef = useRef<
    Map<
      string,
      {
        room: Room;
        messages: Message[];
        resources: RoomResource[];
        joinRequests: RoomJoinRequest[];
        readReceipts: RoomReadReceipt[];
        members: RoomMemberSummary[];
        onlineUsers: OnlineUser[];
        cachedAt: number;
      }
    >
  >(new Map());
  const prefetchInFlightRef = useRef<Map<string, Promise<void>>>(new Map());
  const pendingWsJoinRef = useRef<
    Map<string, Array<{ resolve: () => void; reject: (err: Error) => void }>>
  >(new Map());

  const typingTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const resolved = THEMES[theme];
    const root = document.documentElement;
    root.classList.toggle('dark', resolved.isDark);
    root.dataset.theme = theme;
    root.style.colorScheme = resolved.isDark ? 'dark' : 'light';
    root.style.backgroundColor = THEME_BACKDROP[theme];
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_BACKDROP[theme]);
    try {
      localStorage.setItem('cheza_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    const resolvedHex = resolveAccentHex(accentColor, theme);
    const root = document.documentElement;
    root.style.setProperty('--cheza-accent', resolvedHex);
    root.style.setProperty('--cheza-accent-soft', withAlpha(resolvedHex, 0.14));
    root.style.setProperty('--cheza-accent-line', withAlpha(resolvedHex, 0.4));
    root.style.setProperty('--cheza-accent-glow', withAlpha(resolvedHex, 0.6));
  }, [accentColor, theme]);

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  useEffect(() => {
    currentRoomRef.current = currentRoom;
    currentRoomIdRef.current = currentRoom?.id || null;
  }, [currentRoom]);

  useEffect(() => {
    loadingRoomIdRef.current = loadingRoomId;
  }, [loadingRoomId]);

  useEffect(() => {
    recentRoomsRef.current = recentRooms;
  }, [recentRooms]);

  useEffect(() => {
    friendsRef.current = friends;
  }, [friends]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    broadcastRoomsRef.current = broadcastRooms;
  }, [broadcastRooms]);

  useEffect(() => {
    currentUserRef.current = currentUser;
    currentUserIdRef.current = currentUser?.id || null;
  }, [currentUser]);

  useEffect(() => {
    e2eeHasBackupToRestoreRef.current = e2eeHasBackupToRestore;
  }, [e2eeHasBackupToRestore]);

  useEffect(() => {
    authTokenRef.current = authToken;
  }, [authToken]);

  useEffect(() => {
    if (!currentRoom || loadingRoomId === currentRoom.id) return;
    roomCacheRef.current.set(currentRoom.id, {
      room: currentRoom,
      messages,
      resources,
      joinRequests,
      readReceipts,
      members: roomMembers,
      onlineUsers,
      cachedAt: Date.now(),
    });
  }, [currentRoom, messages, resources, joinRequests, readReceipts, roomMembers, onlineUsers, loadingRoomId]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      notify({ kind: 'success', title: 'Back online', body: 'Network connection restored.', skipInbox: true });
    };
    const handleOffline = () => {
      setIsOnline(false);
      notify({ kind: 'error', title: 'Connection lost', body: 'You appear to be offline.', skipInbox: true });
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [notify]);

  const sendWs = useCallback((payload: unknown) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const resolvePeerPublicKeyForRoom = useCallback((roomId: string, explicitRoom?: Room | null): string | undefined => {
    if (explicitRoom?.directParticipant?.e2eePublicKey) {
      return explicitRoom.directParticipant.e2eePublicKey;
    }
    if (currentRoomRef.current?.id === roomId && currentRoomRef.current.directParticipant?.e2eePublicKey) {
      return currentRoomRef.current.directParticipant.e2eePublicKey;
    }
    const recent = recentRoomsRef.current.find((r) => r.id === roomId);
    if (recent?.directParticipant?.e2eePublicKey) {
      return recent.directParticipant.e2eePublicKey;
    }
    const cached = roomCacheRef.current.get(roomId);
    if (cached?.room.directParticipant?.e2eePublicKey) {
      return cached.room.directParticipant.e2eePublicKey;
    }
    const roomObj =
      explicitRoom ||
      (currentRoomRef.current?.id === roomId ? currentRoomRef.current : undefined) ||
      recentRoomsRef.current.find((r) => r.id === roomId) ||
      roomCacheRef.current.get(roomId)?.room;
    const peerId = roomObj?.directParticipant?.id;
    if (peerId) {
      const friend = friendsRef.current.find((f) => f.id === peerId);
      if (friend?.e2eePublicKey) return friend.e2eePublicKey;
    }
    return undefined;
  }, []);

  const ensureE2eeBundle = useCallback(async (): Promise<StoredIdentityBundle | null> => {
    const uid = currentUserIdRef.current;
    if (e2eeBundleRef.current && (!uid || e2eeBundleRef.current.userId === uid)) {
      return e2eeBundleRef.current;
    }
    if (e2eeInitPromiseRef.current) {
      const resolved = await e2eeInitPromiseRef.current;
      if (resolved && (!uid || resolved.userId === uid)) return resolved;
    }
    if (!uid || !isE2eeSupported()) return null;

    const createTask = (async (): Promise<StoredIdentityBundle | null> => {
      try {
        const { bundle } = await getOrCreateIdentityBundle(
          uid,
          currentUserRef.current?.e2eeKeyFingerprint
        );
        if (currentUserIdRef.current !== uid) return null;
        e2eeBundleRef.current = bundle;
        setE2eeFingerprint(bundle.active.fingerprint);
        setE2eePublicKey(serializePublicJwk(bundle.active.publicKeyJwk));
        return bundle;
      } catch {
        return e2eeBundleRef.current;
      }
    })();

    e2eeInitPromiseRef.current = createTask;
    return createTask;
  }, []);

  const decryptMessageItem = useCallback(
    async (msg: Message, roomId: string, explicitPeerPublicKey?: string): Promise<Message> => {
      if (!hasEncryptedPayload(msg)) {
        return msg;
      }
      const bundle = await ensureE2eeBundle();
      const peerKey = explicitPeerPublicKey || resolvePeerPublicKeyForRoom(roomId);
      const myUserId = currentUserIdRef.current || '';
      return decryptMessageForRoom({
        msg,
        roomId,
        myBundle: bundle,
        myUserId,
        peerPublicKey: peerKey,
      });
    },
    [ensureE2eeBundle, resolvePeerPublicKeyForRoom]
  );

  const decryptMessagesBatch = useCallback(
    async (msgs: Message[], roomId: string, explicitRoom?: Room | null): Promise<Message[]> => {
      if (!msgs.length) return msgs;
      const hasAny = msgs.some((m) => hasEncryptedPayload(m));
      if (!hasAny) return msgs;
      await ensureE2eeBundle();
      const peerKey = resolvePeerPublicKeyForRoom(roomId, explicitRoom);
      return Promise.all(msgs.map((m) => decryptMessageItem(m, roomId, peerKey)));
    },
    [decryptMessageItem, ensureE2eeBundle, resolvePeerPublicKeyForRoom]
  );

  const decryptRoomSummary = useCallback(
    async (room: Room): Promise<Room> => {
      const lm = room.lastMessage;
      if (!lm) return room;
      if (!hasEncryptedPayload(lm)) {
        return room;
      }
      const synthetic: Message = {
        id: lm.id,
        roomId: room.id,
        senderId: lm.senderId,
        senderName: lm.senderName,
        senderUsername: lm.senderUsername,
        content: lm.content,
        timestamp: lm.timestamp,
        type: lm.type,
        status: lm.status,
        reactions: {},
        isSpoiler: lm.isSpoiler,
        isBot: lm.isBot,
        meta: lm.meta || null,
        e2eeRawContent: lm.e2eeRawContent,
        e2eeRawMeta: lm.e2eeRawMeta,
      };
      const dec = await decryptMessageItem(synthetic, room.id, room.directParticipant?.e2eePublicKey);
      return {
        ...room,
        lastMessage: {
          ...lm,
          content: dec.content,
          meta: dec.meta ?? lm.meta ?? null,
          e2eeEncrypted: dec.e2eeEncrypted,
          e2eeError: dec.e2eeError,
          e2eeRawContent: dec.e2eeRawContent,
          e2eeRawMeta: dec.e2eeRawMeta,
        },
      };
    },
    [decryptMessageItem]
  );

  const reDecryptActiveState = useCallback(async () => {
    const activeRoom = currentRoomRef.current;
    if (activeRoom && messagesRef.current.length > 0) {
      const decMsgs = await decryptMessagesBatch(messagesRef.current, activeRoom.id, activeRoom);
      if (currentRoomIdRef.current === activeRoom.id) {
        messagesRef.current = decMsgs;
        setMessages(decMsgs);
      }
    }
    if (recentRoomsRef.current.length > 0) {
      const decRooms = await Promise.all(recentRoomsRef.current.map(decryptRoomSummary));
      setRecentRooms(sortRoomsByActivity(decRooms));
    }
    if (roomCacheRef.current.size > 0) {
      const entries = Array.from(roomCacheRef.current.entries());
      await Promise.all(
        entries.map(async ([cachedId, entry]) => {
          const decCachedMsgs = await decryptMessagesBatch(entry.messages, cachedId, entry.room);
          const decCachedRoom = await decryptRoomSummary({
            ...entry.room,
            lastMessage: getLatestActiveMessage(decCachedMsgs) ?? entry.room.lastMessage ?? null,
          });
          roomCacheRef.current.set(cachedId, {
            ...entry,
            room: decCachedRoom,
            messages: decCachedMsgs,
          });
        })
      );
    }
  }, [decryptMessagesBatch, decryptRoomSummary]);

  const reconcileRoomPresence = useCallback((room: Room, fetchedAt = 0): Room => {
    if (!room.isDirect || !room.directParticipant) return room;
    const override = presenceOverridesRef.current.get(room.directParticipant.id);
    if (override && override.at >= fetchedAt) {
      return {
        ...room,
        directParticipant: {
          ...room.directParticipant,
          isOnline: override.isOnline,
          lastSeen: override.isOnline ? undefined : (override.lastSeen ?? room.directParticipant.lastSeen),
        },
      };
    }
    return {
      ...room,
      directParticipant: {
        ...room.directParticipant,
        lastSeen: room.directParticipant.isOnline ? undefined : room.directParticipant.lastSeen,
      },
    };
  }, []);

  const reconcileMembersPresence = useCallback(
    (members: RoomMemberSummary[], fetchedAt = 0): RoomMemberSummary[] =>
      members.map((member) => {
        const override = presenceOverridesRef.current.get(member.id);
        if (override && override.at >= fetchedAt) {
          return {
            ...member,
            isOnline: override.isOnline,
            lastSeen: override.isOnline ? undefined : (override.lastSeen ?? member.lastSeen),
          };
        }
        return {
          ...member,
          lastSeen: member.isOnline ? undefined : member.lastSeen,
        };
      }),
    []
  );

  const reconcileFriendsPresence = useCallback(
    (list: FriendSummary[], fetchedAt = 0): FriendSummary[] =>
      list.map((friend) => {
        const override = presenceOverridesRef.current.get(friend.id);
        if (override && override.at >= fetchedAt) {
          return {
            ...friend,
            isOnline: override.isOnline,
            lastSeen: override.isOnline ? undefined : (override.lastSeen ?? friend.lastSeen),
          };
        }
        return {
          ...friend,
          lastSeen: friend.isOnline ? undefined : friend.lastSeen,
        };
      }),
    []
  );

  const applyUserPresenceUpdate = useCallback(
    (targetUserId: string, isUserOnline: boolean, lastSeen?: number) => {
      const resolvedLastSeen = isUserOnline ? undefined : lastSeen;
      presenceOverridesRef.current.set(targetUserId, {
        isOnline: isUserOnline,
        lastSeen: resolvedLastSeen,
        at: Date.now(),
      });

      setCurrentRoom((prev) =>
        prev && prev.isDirect && prev.directParticipant?.id === targetUserId
          ? {
              ...prev,
              directParticipant: {
                ...prev.directParticipant,
                isOnline: isUserOnline,
                lastSeen: isUserOnline ? undefined : (lastSeen ?? prev.directParticipant.lastSeen),
              },
            }
          : prev
      );
      setRecentRooms((prev) =>
        prev.map((r) =>
          r.isDirect && r.directParticipant?.id === targetUserId
            ? {
                ...r,
                directParticipant: {
                  ...r.directParticipant,
                  isOnline: isUserOnline,
                  lastSeen: isUserOnline ? undefined : (lastSeen ?? r.directParticipant.lastSeen),
                },
              }
            : r
        )
      );
      setFriends((prev) =>
        prev.map((f) =>
          f.id === targetUserId
            ? {
                ...f,
                isOnline: isUserOnline,
                lastSeen: isUserOnline ? undefined : (lastSeen ?? f.lastSeen),
              }
            : f
        )
      );
      setCommunityUsers((prev) =>
        prev.map((u) =>
          u.id === targetUserId
            ? {
                ...u,
                isOnline: isUserOnline,
                lastSeen: isUserOnline ? undefined : (lastSeen ?? u.lastSeen),
              }
            : u
        )
      );
      setRoomMembers((prev) =>
        prev.map((m) =>
          m.id === targetUserId
            ? {
                ...m,
                isOnline: isUserOnline,
                lastSeen: isUserOnline ? undefined : (lastSeen ?? m.lastSeen),
              }
            : m
        )
      );

      for (const [cachedRoomId, entry] of roomCacheRef.current.entries()) {
        const matchDirect =
          entry.room.isDirect && entry.room.directParticipant?.id === targetUserId;
        const matchMember = entry.members.some((m) => m.id === targetUserId);
        if (!matchDirect && !matchMember) continue;
        roomCacheRef.current.set(cachedRoomId, {
          ...entry,
          room:
            matchDirect && entry.room.directParticipant
              ? {
                  ...entry.room,
                  directParticipant: {
                    ...entry.room.directParticipant,
                    isOnline: isUserOnline,
                    lastSeen: isUserOnline
                      ? undefined
                      : (lastSeen ?? entry.room.directParticipant.lastSeen),
                  },
                }
              : entry.room,
          members: matchMember
            ? entry.members.map((m) =>
                m.id === targetUserId
                  ? {
                      ...m,
                      isOnline: isUserOnline,
                      lastSeen: isUserOnline ? undefined : (lastSeen ?? m.lastSeen),
                    }
                  : m
              )
            : entry.members,
        });
      }
    },
    []
  );

  const applyUserPresenceSnapshot = useCallback((onlinePeerIds: string[]) => {
    const onlineSet = new Set(onlinePeerIds);
    const now = Date.now();
    for (const peerId of onlineSet) {
      presenceOverridesRef.current.set(peerId, { isOnline: true, lastSeen: undefined, at: now });
    }

    setCurrentRoom((prev) => {
      if (!prev?.isDirect || !prev.directParticipant) return prev;
      const peerOnline = onlineSet.has(prev.directParticipant.id);
      if (!peerOnline) {
        presenceOverridesRef.current.set(prev.directParticipant.id, {
          isOnline: false,
          lastSeen: prev.directParticipant.lastSeen,
          at: now,
        });
      }
      return {
        ...prev,
        directParticipant: {
          ...prev.directParticipant,
          isOnline: peerOnline,
          lastSeen: peerOnline ? undefined : prev.directParticipant.lastSeen,
        },
      };
    });

    setRecentRooms((prev) =>
      prev.map((r) => {
        if (!r.isDirect || !r.directParticipant) return r;
        const peerOnline = onlineSet.has(r.directParticipant.id);
        if (!peerOnline) {
          presenceOverridesRef.current.set(r.directParticipant.id, {
            isOnline: false,
            lastSeen: r.directParticipant.lastSeen,
            at: now,
          });
        }
        return {
          ...r,
          directParticipant: {
            ...r.directParticipant,
            isOnline: peerOnline,
            lastSeen: peerOnline ? undefined : r.directParticipant.lastSeen,
          },
        };
      })
    );

    setFriends((prev) =>
      prev.map((f) => {
        const peerOnline = onlineSet.has(f.id);
        if (!peerOnline) {
          presenceOverridesRef.current.set(f.id, {
            isOnline: false,
            lastSeen: f.lastSeen,
            at: now,
          });
        }
        return {
          ...f,
          isOnline: peerOnline,
          lastSeen: peerOnline ? undefined : f.lastSeen,
        };
      })
    );

    setCommunityUsers((prev) =>
      prev.map((u) => {
        const peerOnline = onlineSet.has(u.id);
        return {
          ...u,
          isOnline: peerOnline,
          lastSeen: peerOnline ? undefined : u.lastSeen,
        };
      })
    );

    setRoomMembers((prev) =>
      prev.map((m) => {
        if (m.id === currentUserIdRef.current) return { ...m, isOnline: true, lastSeen: undefined };
        const peerOnline = onlineSet.has(m.id);
        return {
          ...m,
          isOnline: peerOnline,
          lastSeen: peerOnline ? undefined : m.lastSeen,
        };
      })
    );

    for (const [cachedRoomId, entry] of roomCacheRef.current.entries()) {
      const nextDirect =
        entry.room.isDirect && entry.room.directParticipant
          ? (() => {
              const peerOnline = onlineSet.has(entry.room.directParticipant.id);
              return {
                ...entry.room,
                directParticipant: {
                  ...entry.room.directParticipant,
                  isOnline: peerOnline,
                  lastSeen: peerOnline ? undefined : entry.room.directParticipant.lastSeen,
                },
              };
            })()
          : entry.room;
      const nextMembers = entry.members.map((m) => {
        if (m.id === currentUserIdRef.current) return { ...m, isOnline: true, lastSeen: undefined };
        const peerOnline = onlineSet.has(m.id);
        return {
          ...m,
          isOnline: peerOnline,
          lastSeen: peerOnline ? undefined : m.lastSeen,
        };
      });
      roomCacheRef.current.set(cachedRoomId, {
        ...entry,
        room: nextDirect,
        members: nextMembers,
      });
    }
  }, []);

  const refreshFriends = useCallback(async () => {
    if (!currentUserIdRef.current) return;
    const requestStartedAt = Date.now();
    const res = await fetch('/api/friends', {
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 403) {
      setFriends([]);
      setIncomingFriendRequests([]);
      setOutgoingFriendRequests([]);
      return;
    }
    if (!res.ok) {
      throw new Error(data.error || 'Could not load friends');
    }
    setFriends(
      Array.isArray(data.friends)
        ? reconcileFriendsPresence(data.friends as FriendSummary[], requestStartedAt)
        : []
    );
    const nextIncoming = Array.isArray(data.incomingRequests)
      ? (data.incomingRequests as FriendRequestSummary[])
      : [];
    const nextOutgoing = Array.isArray(data.outgoingRequests)
      ? (data.outgoingRequests as FriendRequestSummary[])
      : [];
    setIncomingFriendRequests(nextIncoming);
    setOutgoingFriendRequests(nextOutgoing);
    const friendIds = new Set((Array.isArray(data.friends) ? data.friends : []).map((f: FriendSummary) => f.id));
    const incomingIds = new Set(nextIncoming.map((r) => r.id));
    const outgoingIds = new Set(nextOutgoing.map((r) => r.id));
    setCommunityUsers((prev) =>
      prev.map((u) => ({
        ...u,
        relationship: friendIds.has(u.id)
          ? 'FRIEND'
          : incomingIds.has(u.id)
            ? 'INCOMING_REQUEST'
            : outgoingIds.has(u.id)
              ? 'OUTGOING_REQUEST'
              : 'NONE',
      }))
    );
  }, [reconcileFriendsPresence]);

  const fetchCommunityUsers = useCallback(
    async (opts?: { query?: string; offset?: number; append?: boolean }) => {
      if (!currentUserIdRef.current) return;
      const query = typeof opts?.query === 'string' ? opts.query.trim() : lastCommunityQueryRef.current;
      const offset = typeof opts?.offset === 'number' && opts.offset > 0 ? Math.floor(opts.offset) : 0;
      const append = Boolean(opts?.append && offset > 0);
      lastCommunityQueryRef.current = query;
      communityLoadedRef.current = true;
      setCommunityLoading(true);
      try {
        const params = new URLSearchParams();
        if (query) params.set('q', query);
        params.set('limit', '60');
        params.set('offset', String(offset));
        const res = await fetch(`/api/users/directory?${params.toString()}`, {
          credentials: 'include',
          headers: buildAuthHeaders(authTokenRef.current),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Could not load ChezaDM members');
        }
        const incomingList = Array.isArray(data.users) ? (data.users as CommunityUser[]) : [];
        setCommunityUsers((prev) => {
          if (!append) return incomingList;
          const seen = new Set(prev.map((u) => u.id));
          return [...prev, ...incomingList.filter((u) => !seen.has(u.id))];
        });
        setCommunityTotalCount(
          typeof data.totalCount === 'number' ? data.totalCount : incomingList.length
        );
        setCommunityHasMore(Boolean(data.hasMore));
      } finally {
        setCommunityLoading(false);
      }
    },
    []
  );

  const refreshStarredMessages = useCallback(async () => {
    if (!currentUserIdRef.current) return;
    try {
      const res = await fetch('/api/starred', {
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current),
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      const rawItems = Array.isArray(data.items) ? (data.items as StarredMessageItem[]) : [];
      const decItems = await Promise.all(
        rawItems.map(async (item) => {
          if (!isEncryptedEnvelope(item.content) && !isEncryptedEnvelope(item.meta?.e2ee?.encMeta)) {
            return item;
          }
          const dec = await decryptMessageItem(
            {
              id: item.messageId,
              roomId: item.roomId,
              senderId: item.senderId,
              senderName: item.senderName,
              senderUsername: item.senderUsername,
              content: item.content,
              timestamp: item.timestamp,
              type: item.type,
              status: MessageStatus.SENT,
              reactions: {},
              meta: item.meta || null,
            },
            item.roomId
          );
          return {
            ...item,
            content: dec.content,
            meta: dec.meta ?? item.meta ?? null,
            e2eeError: dec.e2eeError,
          };
        })
      );
      setStarredMessages(decItems);
    } catch {
      // ignore transient errors
    }
  }, [decryptMessageItem]);

  const refreshCalls = useCallback(async () => {
    if (!currentUserIdRef.current) return;
    try {
      const res = await fetch('/api/calls', {
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current),
      });
      if (!res.ok) return;
      const data = await res.json();
      setCallLogs(Array.isArray(data.calls) ? data.calls : []);
      setUnseenMissedCalls(typeof data.unseenMissedCount === 'number' ? data.unseenMissedCount : 0);
    } catch {
      // ignore transient errors
    }
  }, []);

  const markCallsSeen = useCallback(async () => {
    if (!currentUserIdRef.current) return;
    setUnseenMissedCalls(0);
    setCallLogs((prev) => prev.map((c) => ({ ...c, seen: true })));
    try {
      await fetch('/api/calls/seen', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current, true),
        body: JSON.stringify({}),
      });
    } catch {
      // ignore
    }
  }, []);

  const refreshBlockedUsers = useCallback(async () => {
    if (!currentUserIdRef.current) return;
    try {
      const res = await fetch('/api/users/blocked', {
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current),
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      if (Array.isArray(data.blockedUserIds)) {
        setBlockedUserIds(data.blockedUserIds);
      }
    } catch {
      // ignore transient errors
    }
  }, []);

  const getUserProfile = useCallback(
    async (userId: string, roomId?: string): Promise<ChatUserProfile> => {
      const endpoint = roomId
        ? `/api/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(userId)}/profile`
        : `/api/users/${encodeURIComponent(userId)}/profile`;
      const res = await fetch(endpoint, {
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not load this profile');
      }
      if (!data.profile || data.profile.id !== userId) {
        throw new Error('Could not load this profile');
      }
      return data.profile as ChatUserProfile;
    },
    []
  );

  const getChatProfile = useCallback(
    async (roomId: string, userId: string): Promise<ChatUserProfile> => {
      return getUserProfile(userId, roomId);
    },
    [getUserProfile]
  );

  const connectWebSocket = useCallback(
    (userId: string, token: string | null) => {
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }

      if (clientPingTimerRef.current) {
        window.clearInterval(clientPingTimerRef.current);
        clientPingTimerRef.current = null;
      }
      if (clientPongTimeoutRef.current) {
        window.clearTimeout(clientPongTimeoutRef.current);
        clientPongTimeoutRef.current = null;
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify(token ? { type: 'AUTH', token } : { type: 'AUTH' }));
        clientPingTimerRef.current = window.setInterval(() => {
          if (wsRef.current !== ws || ws.readyState !== WebSocket.OPEN) return;
          try {
            ws.send(JSON.stringify({ type: 'PING' }));
            if (clientPongTimeoutRef.current) window.clearTimeout(clientPongTimeoutRef.current);
            clientPongTimeoutRef.current = window.setTimeout(() => {
              if (wsRef.current === ws && ws.readyState === WebSocket.OPEN) {
                ws.close();
              }
            }, 6000);
          } catch {
            // ignore
          }
        }, 20_000);
      };

      ws.onmessage = (event) => {
        if (clientPongTimeoutRef.current) {
          window.clearTimeout(clientPongTimeoutRef.current);
          clientPongTimeoutRef.current = null;
        }
        let data: any;
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }

        switch (data.type) {
          case 'PONG': {
            if (Array.isArray(data.onlinePeerIds)) {
              applyUserPresenceSnapshot(data.onlinePeerIds as string[]);
            }
            break;
          }
          case 'AUTH_OK': {
            setWsConnected(true);
            if (Array.isArray(data.onlinePeerIds)) {
              applyUserPresenceSnapshot(data.onlinePeerIds as string[]);
            }
            if (currentRoomIdRef.current) {
              ws.send(JSON.stringify({ type: 'JOIN_ROOM', roomId: currentRoomIdRef.current }));
            }
            break;
          }
          case 'ROOM_STATE': {
            const rawStateRoom = data.room as Room | undefined;
            if (rawStateRoom) {
              const rawIncomingMessages = Array.isArray(data.messages) ? (data.messages as Message[]) : [];
              const incomingReceipts = Array.isArray(data.readReceipts)
                ? (data.readReceipts as RoomReadReceipt[])
                : [];
              const incomingMembersRaw = Array.isArray(data.members)
                ? (data.members as RoomMemberSummary[])
                : [];
              const incomingResources = Array.isArray(data.resources)
                ? (data.resources as RoomResource[])
                : [];
              const incomingJoinRequests = Array.isArray(data.joinRequests)
                ? (data.joinRequests as RoomJoinRequest[])
                : [];
              const incomingOnline = Array.isArray(data.onlineUsers)
                ? (data.onlineUsers as OnlineUser[])
                : [];

              const stateRoom = reconcileRoomPresence(
                rawStateRoom.isDirect &&
                  rawStateRoom.directParticipant &&
                  incomingOnline.some((u) => u.id === rawStateRoom.directParticipant!.id)
                  ? {
                      ...rawStateRoom,
                      directParticipant: {
                        ...rawStateRoom.directParticipant,
                        isOnline: true,
                        lastSeen: undefined,
                      },
                    }
                  : rawStateRoom
              );
              const incomingMembers = reconcileMembersPresence(incomingMembersRaw);

              decryptMessagesBatch(rawIncomingMessages, stateRoom.id, stateRoom)
                .then((incomingMessages) => {
                  const stateLatest = getLatestActiveMessage(incomingMessages);
                  const receiptBounds = computePeerReceiptBounds(
                    incomingReceipts,
                    currentUserIdRef.current
                  );
                  const enrichedStateRoom: Room = {
                    ...stateRoom,
                    lastMessage: stateLatest ?? rawStateRoom.lastMessage ?? null,
                    unreadCount: 0,
                    peerLastDeliveredAt: Math.max(
                      receiptBounds.peerLastDeliveredAt,
                      rawStateRoom.peerLastDeliveredAt || 0
                    ),
                    peerLastReadAt: Math.max(
                      receiptBounds.peerLastReadAt,
                      rawStateRoom.peerLastReadAt || 0
                    ),
                  };

                  roomCacheRef.current.set(enrichedStateRoom.id, {
                    room: enrichedStateRoom,
                    messages: incomingMessages,
                    resources: incomingResources,
                    joinRequests: incomingJoinRequests,
                    readReceipts: incomingReceipts,
                    members: incomingMembers,
                    onlineUsers: incomingOnline,
                    cachedAt: Date.now(),
                  });

                  const waiters = pendingWsJoinRef.current.get(enrichedStateRoom.id);
                  if (waiters) {
                    pendingWsJoinRef.current.delete(enrichedStateRoom.id);
                    waiters.forEach((w) => w.resolve());
                  }

                  const intendedRoomId = targetRoomIdRef.current || currentRoomIdRef.current;
                  if (!intendedRoomId || intendedRoomId === enrichedStateRoom.id) {
                    setCurrentRoom(enrichedStateRoom);
                    setMessages(incomingMessages);
                    setReadReceipts(incomingReceipts);
                    setRoomMembers(incomingMembers);
                    setResources(incomingResources);
                    setJoinRequests(incomingJoinRequests);
                    onlineUsersRef.current = incomingOnline;
                    setOnlineUsers(incomingOnline);
                    setPendingPermissionRoom(null);
                    setLoadingRoomId((prev) => (prev === enrichedStateRoom.id ? null : prev));
                    setJoiningRoomCode((prev) => (prev === enrichedStateRoom.id ? null : prev));
                    setUnreadByRoom((prev) => {
                      if (!prev[enrichedStateRoom.id]) return prev;
                      const next = { ...prev };
                      delete next[enrichedStateRoom.id];
                      return next;
                    });
                    setRecentRooms((prev) =>
                      sortRoomsByActivity(
                        prev.map((r) =>
                          r.id === enrichedStateRoom.id
                            ? {
                                ...enrichedStateRoom,
                                lastMessage: enrichedStateRoom.lastMessage ?? r.lastMessage ?? null,
                                unreadCount: 0,
                                peerLastDeliveredAt: Math.max(
                                  enrichedStateRoom.peerLastDeliveredAt || 0,
                                  r.peerLastDeliveredAt || 0
                                ),
                                peerLastReadAt: Math.max(
                                  enrichedStateRoom.peerLastReadAt || 0,
                                  r.peerLastReadAt || 0
                                ),
                              }
                            : r
                        )
                      )
                    );
                    if (enrichedStateRoom.isDirect) {
                      const hasSyncIssue =
                        !enrichedStateRoom.directParticipant?.e2eePublicKey ||
                        incomingMessages.some((m) => Boolean(m.e2eeError));
                      autoSyncDirectRoomRef.current?.(enrichedStateRoom.id, hasSyncIssue);
                    }
                  }
                })
                .catch(() => {});
            }
            setIsConnecting(false);
            break;
          }
          case 'ROOM_UPDATED': {
            if (data.room) {
              const incomingRoom = data.room as Room;
              const clearPersonal = Boolean(data.clearPersonalTheme);
              if (incomingRoom.id === currentRoomIdRef.current) {
                setCurrentRoom((prev) =>
                  prev
                    ? {
                        ...incomingRoom,
                        isPinned: prev.isPinned,
                        isMuted: prev.isMuted,
                        theme: clearPersonal ? undefined : prev.theme,
                        accentColor: clearPersonal ? undefined : prev.accentColor,
                        wallpaper: clearPersonal ? undefined : prev.wallpaper,
                        peerLastDeliveredAt: Math.max(
                          incomingRoom.peerLastDeliveredAt || 0,
                          prev.peerLastDeliveredAt || 0
                        ),
                        peerLastReadAt: Math.max(
                          incomingRoom.peerLastReadAt || 0,
                          prev.peerLastReadAt || 0
                        ),
                        unreadCount: 0,
                      }
                    : incomingRoom
                );
                if (Array.isArray(data.members)) {
                  setRoomMembers(data.members);
                }
                const uid = currentUserIdRef.current;
                const canMod = Boolean(
                  uid &&
                    (incomingRoom.createdBy === uid ||
                      incomingRoom.adminIds.includes(uid) ||
                      (incomingRoom.allowMemberApproval && !incomingRoom.isDirect))
                );
                if (canMod) {
                  fetch(`/api/rooms/${encodeURIComponent(incomingRoom.id)}/requests`, {
                    credentials: 'include',
                    headers: buildAuthHeaders(authTokenRef.current),
                  })
                    .then((r) => (r.ok ? r.json() : null))
                    .then((reqData) => {
                      if (reqData && Array.isArray(reqData.requests) && currentRoomIdRef.current === incomingRoom.id) {
                        setJoinRequests(reqData.requests);
                      }
                    })
                    .catch(() => {});
                } else {
                  setJoinRequests([]);
                }
              }
              const cachedEntry = roomCacheRef.current.get(incomingRoom.id);
              if (cachedEntry) {
                roomCacheRef.current.set(incomingRoom.id, {
                  ...cachedEntry,
                  room: {
                    ...incomingRoom,
                    isPinned: cachedEntry.room.isPinned,
                    isMuted: cachedEntry.room.isMuted,
                    theme: clearPersonal ? undefined : cachedEntry.room.theme,
                    accentColor: clearPersonal ? undefined : cachedEntry.room.accentColor,
                    wallpaper: clearPersonal ? undefined : cachedEntry.room.wallpaper,
                  },
                  members: Array.isArray(data.members) ? data.members : cachedEntry.members,
                });
              }
              setRecentRooms((prev) =>
                sortRoomsByActivity(
                  prev.map((r) =>
                    r.id === incomingRoom.id
                      ? {
                          ...incomingRoom,
                          isPinned: r.isPinned,
                          isMuted: r.isMuted,
                          theme: clearPersonal ? undefined : r.theme,
                          accentColor: clearPersonal ? undefined : r.accentColor,
                          wallpaper: clearPersonal ? undefined : r.wallpaper,
                          lastMessage: incomingRoom.lastMessage ?? r.lastMessage ?? null,
                          peerLastDeliveredAt: Math.max(
                            incomingRoom.peerLastDeliveredAt || 0,
                            r.peerLastDeliveredAt || 0
                          ),
                          peerLastReadAt: Math.max(
                            incomingRoom.peerLastReadAt || 0,
                            r.peerLastReadAt || 0
                          ),
                          unreadCount:
                            typeof incomingRoom.unreadCount === 'number'
                              ? incomingRoom.unreadCount
                              : r.unreadCount,
                        }
                      : r
                  )
                )
              );
              setBroadcastRooms((prev) =>
                incomingRoom.isBroadcast
                  ? prev.some((r) => r.id === incomingRoom.id)
                    ? prev.map((r) => (r.id === incomingRoom.id ? incomingRoom : r))
                    : [incomingRoom, ...prev]
                  : prev.filter((r) => r.id !== incomingRoom.id)
              );
            }
            break;
          }
          case 'ADDED_TO_ROOM': {
            if (data.room) {
              setRecentRooms((prev) =>
                sortRoomsByActivity([data.room, ...prev.filter((r) => r.id !== data.room.id)])
              );
              notify({
                kind: 'success',
                title: `Added to ${data.room.name}`,
                body: `${data.addedByName || 'Room creator'} added you to this room.`,
                roomId: data.room.id,
              });
            }
            break;
          }
          case 'ROOM_ENDED': {
            const endedId = typeof data.roomId === 'string' ? data.roomId : '';
            if (!endedId) break;
            roomCacheRef.current.delete(endedId);
            setRecentRooms((prev) => prev.filter((r) => r.id !== endedId));
            setBroadcastRooms((prev) => prev.filter((r) => r.id !== endedId));
            if (currentRoomIdRef.current === endedId || targetRoomIdRef.current === endedId) {
              targetRoomIdRef.current = null;
              setLoadingRoomId(null);
              setCurrentRoom(null);
              setMessages([]);
              setReadReceipts([]);
              setRoomMembers([]);
              setResources([]);
              setJoinRequests([]);
              onlineUsersRef.current = [];
              setOnlineUsers([]);
            }
            if (data.endedById !== currentUserIdRef.current) {
              notify({
                kind: 'info',
                title: `${data.roomName || endedId} ended`,
                body: `${data.endedByName || 'The creator'} ended this room session.`,
              });
            }
            break;
          }
          case 'DISCOVER_ROOMS_UPDATED': {
            if (currentUserIdRef.current) {
              fetchRecentRoomsRef.current?.(authTokenRef.current);
            }
            break;
          }
          case 'COMMUNITY_UPDATED': {
            if (currentUserIdRef.current && communityLoadedRef.current) {
              fetchCommunityUsers({ query: lastCommunityQueryRef.current, offset: 0 }).catch(() => {});
            }
            break;
          }
          case 'FRIEND_REQUEST_RECEIVED': {
            notify({
              kind: 'info',
              title: 'New friend request',
              body: `${data.senderName || 'Someone'} wants to connect with you.`,
            });
            refreshFriends().catch((err) => {
              notify({
                kind: 'error',
                title: 'Could not refresh friends',
                body: err?.message || 'Try opening the Friends tab again.',
                skipInbox: true,
              });
            });
            break;
          }
          case 'FRIENDS_UPDATED': {
            refreshFriends().catch((err) => {
              notify({
                kind: 'error',
                title: 'Could not refresh friends',
                body: err?.message || 'Try opening the Friends tab again.',
                skipInbox: true,
              });
            });
            break;
          }
          case 'BLOCK_LIST_UPDATED': {
            if (Array.isArray(data.blockedUserIds)) {
              setBlockedUserIds(data.blockedUserIds);
            }
            break;
          }
          case 'MOMENTS_UPDATED': {
            window.dispatchEvent(new Event('chezadm:moments-updated'));
            break;
          }
          case 'MOMENT_REACTION': {
            window.dispatchEvent(new Event('chezadm:moments-updated'));
            const reactorLabel = data.reactorUsername
              ? `@${data.reactorUsername}`
              : data.reactorName || 'Someone';
            const emoji = typeof data.emoji === 'string' ? data.emoji : '❤️';
            const snippet = typeof data.momentText === 'string' ? data.momentText.trim() : '';
            const mediaType = typeof data.momentMediaType === 'string' ? data.momentMediaType : '';
            notify({
              kind: 'info',
              title: `${reactorLabel} reacted ${emoji} to your status`,
              body: snippet
                ? `"${snippet}"`
                : mediaType.startsWith('video')
                  ? 'On your video status'
                  : mediaType
                    ? 'On your photo status'
                    : 'Tap Moments to see reactions',
            });
            break;
          }
          case 'JOIN_REQUEST_RECEIVED': {
            const reqItem = data.request as RoomJoinRequest | undefined;
            if (!reqItem) break;
            if (data.roomId === currentRoomIdRef.current) {
              setJoinRequests((prev) => [reqItem, ...prev.filter((r) => r.id !== reqItem.id)]);
            }
            notify({
              kind: 'info',
              title: `${reqItem.userName} wants to join`,
              body: reqItem.message
                ? `${data.roomName || data.roomId}: ${reqItem.message}`
                : `Waiting for approval in ${data.roomName || data.roomId}`,
              roomId: data.roomId,
            });
            break;
          }
          case 'JOIN_REQUEST_HANDLED': {
            if (data.roomId === currentRoomIdRef.current && data.requestId) {
              setJoinRequests((prev) => prev.filter((r) => r.id !== data.requestId));
            }
            break;
          }
          case 'JOIN_REQUEST_RESOLVED': {
            if (currentUserIdRef.current) {
              fetchRecentRoomsRef.current?.(authTokenRef.current);
            }
            setPendingPermissionRoom((prev) => {
              if (!prev || prev.room.id !== data.roomId) return prev;
              if (data.status === 'APPROVED') return null;
              return { ...prev, requestStatus: 'REJECTED' };
            });
            notify({
              kind: data.status === 'APPROVED' ? 'success' : 'info',
              title:
                data.status === 'APPROVED'
                  ? `Approved for ${data.roomName || data.roomId}`
                  : `Request declined for ${data.roomName || data.roomId}`,
              body:
                data.status === 'APPROVED'
                  ? 'You now have permission to enter the room.'
                  : 'The room creator declined this request.',
              roomId: data.roomId,
            });
            break;
          }
          case 'APPROVAL_REQUIRED': {
            if (data.room) {
              const reqRoom = data.room as Room;
              roomCacheRef.current.delete(reqRoom.id);
              const waiters = pendingWsJoinRef.current.get(reqRoom.id);
              if (waiters) {
                pendingWsJoinRef.current.delete(reqRoom.id);
                waiters.forEach((w) => w.resolve());
              }
              if (targetRoomIdRef.current === reqRoom.id || currentRoomIdRef.current === reqRoom.id) {
                targetRoomIdRef.current = null;
                setCurrentRoom((prev) => (prev?.id === reqRoom.id ? null : prev));
                setLoadingRoomId(null);
                setJoiningRoomCode(null);
              }
              setPendingPermissionRoom({
                room: reqRoom,
                requestStatus: data.requestStatus || 'NONE',
              });
            }
            setIsConnecting(false);
            break;
          }
          case 'PRESENCE_UPDATE': {
            if (data.roomId === currentRoomIdRef.current && Array.isArray(data.onlineUsers)) {
              const prevIds = new Set(onlineUsersRef.current.map((u) => u.id));
              const nextUsers = data.onlineUsers as OnlineUser[];
              for (const user of nextUsers) {
                if (!prevIds.has(user.id) && user.id !== currentUserIdRef.current) {
                  applyUserPresenceUpdate(user.id, true);
                  notify({
                    kind: 'presence',
                    title: `${user.username ? `@${user.username}` : user.name} joined`,
                    body: `Active in room ${data.roomId}`,
                    roomId: data.roomId,
                    silent: true,
                  });
                }
              }
              onlineUsersRef.current = nextUsers;
              setOnlineUsers(nextUsers);
            }
            break;
          }
          case 'USER_PRESENCE_CHANGED': {
            const targetUserId = typeof data.userId === 'string' ? data.userId : '';
            if (!targetUserId) break;
            const isUserOnline = Boolean(data.isOnline);
            const lastSeen = typeof data.lastSeen === 'number' ? data.lastSeen : undefined;
            applyUserPresenceUpdate(targetUserId, isUserOnline, lastSeen);
            break;
          }
          case 'SCHEDULED_MESSAGE_SENT': {
            const roomId = typeof data.roomId === 'string' ? data.roomId : '';
            const roomName = recentRoomsRef.current.find((room) => room.id === roomId)?.name || 'your chat';
            notify({
              kind: 'success',
              title: 'Scheduled message sent',
              body: `Your message to ${roomName} was delivered.`,
              roomId: roomId || undefined,
              skipInbox: true,
            });
            break;
          }
          case 'BOTS_UPDATED': {
            if (data.roomId === currentRoomIdRef.current && Array.isArray(data.activeBots)) {
              setCurrentRoom((prev) => (prev ? { ...prev, activeBots: data.activeBots } : prev));
            }
            break;
          }
          case 'E2EE_KEY_UPDATED': {
            const targetUserId = typeof data.userId === 'string' ? data.userId : '';
            const nextPubKey = typeof data.publicKey === 'string' ? data.publicKey : '';
            const nextFp = typeof data.fingerprint === 'string' ? data.fingerprint : '';
            if (!targetUserId || !nextPubKey || !nextFp) break;

            setCurrentRoom((prev) =>
              prev && prev.isDirect && prev.directParticipant?.id === targetUserId
                ? {
                    ...prev,
                    directParticipant: {
                      ...prev.directParticipant,
                      e2eePublicKey: nextPubKey,
                      e2eeKeyFingerprint: nextFp,
                    },
                  }
                : prev
            );
            setRecentRooms((prev) =>
              prev.map((r) =>
                r.isDirect && r.directParticipant?.id === targetUserId
                  ? {
                      ...r,
                      directParticipant: {
                        ...r.directParticipant,
                        e2eePublicKey: nextPubKey,
                        e2eeKeyFingerprint: nextFp,
                      },
                    }
                  : r
              )
            );
            setFriends((prev) =>
              prev.map((f) =>
                f.id === targetUserId
                  ? { ...f, e2eePublicKey: nextPubKey, e2eeKeyFingerprint: nextFp }
                  : f
              )
            );
            setRoomMembers((prev) =>
              prev.map((m) =>
                m.id === targetUserId
                  ? { ...m, e2eePublicKey: nextPubKey, e2eeKeyFingerprint: nextFp }
                  : m
              )
            );
            for (const [cachedId, entry] of roomCacheRef.current.entries()) {
              if (entry.room.isDirect && entry.room.directParticipant?.id === targetUserId) {
                roomCacheRef.current.set(cachedId, {
                  ...entry,
                  room: {
                    ...entry.room,
                    directParticipant: {
                      ...entry.room.directParticipant,
                      e2eePublicKey: nextPubKey,
                      e2eeKeyFingerprint: nextFp,
                    },
                  },
                });
              }
            }
            void reDecryptActiveState();
            break;
          }
          case 'E2EE_SYNC_MODE_UPDATED': {
            const nextMode: E2eeSyncMode =
              data.syncMode === 'current_device' ? 'current_device' : 'all_devices';
            setE2eeSyncModeState(nextMode);
            e2eeSyncModeRef.current = nextMode;
            setE2eeHasSyncedKey(Boolean(data.hasE2eeSyncedKey));
            setCurrentUser((prev) =>
              prev
                ? {
                    ...prev,
                    e2eeSyncMode: nextMode,
                    hasE2eeSyncedKey: Boolean(data.hasE2eeSyncedKey),
                  }
                : prev
            );
            break;
          }
          case 'CHAT_MESSAGE': {
            const rawMsg = data.message as Message;
            if (!rawMsg || rawMsg.roomId !== currentRoomIdRef.current) return;

            if (rawMsg.senderId) {
              setTypingByRoom((prev) => {
                const roomMap = prev[rawMsg.roomId];
                if (!roomMap || !roomMap[rawMsg.senderId]) return prev;
                const nextRoomMap = { ...roomMap };
                delete nextRoomMap[rawMsg.senderId];
                const next = { ...prev };
                if (Object.keys(nextRoomMap).length === 0) delete next[rawMsg.roomId];
                else next[rawMsg.roomId] = nextRoomMap;
                return next;
              });
            }

            decryptMessageItem(rawMsg, rawMsg.roomId)
              .then((msg) => {
                setMessages((prev) => {
                  const idx = prev.findIndex((m) => m.id === msg.id);
                  if (idx !== -1) {
                    // Keep decrypted local optimistic content if sender echo arrives
                    const existing = prev[idx];
                    const merged: Message =
                      existing.e2eeEncrypted && !existing.e2eeError && msg.e2eeError
                        ? { ...msg, content: existing.content, meta: existing.meta, e2eeError: undefined }
                        : msg;
                    const next = [...prev];
                    next[idx] = merged;
                    return next;
                  }
                  return [...prev, msg];
                });

                if (msg.e2eeError && currentRoomRef.current?.id === msg.roomId && currentRoomRef.current.isDirect) {
                  autoSyncDirectRoomRef.current?.(msg.roomId, true);
                }

                if (!msg.isDeleted) {
                  const summary = toRoomLastMessage(msg);
                  const isHidden = typeof document !== 'undefined' && document.hidden;
                  setRecentRooms((prev) =>
                    sortRoomsByActivity(
                      prev.map((r) =>
                        r.id === msg.roomId
                          ? {
                              ...r,
                              lastMessage: summary,
                              unreadCount:
                                isHidden && msg.senderId !== currentUserIdRef.current
                                  ? (r.unreadCount || 0) + 1
                                  : 0,
                            }
                          : r
                      )
                    )
                  );
                }

                if (msg.senderId !== currentUserIdRef.current) {
                  const isHidden = document.hidden;
                  const isRoomMuted = Boolean(
                    recentRoomsRef.current.find((r) => r.id === msg.roomId)?.isMuted
                  );
                  const isUrgent = msg.notificationMode === 'URGENT';
                  if (isHidden) {
                    setUnreadByRoom((prev) => ({
                      ...prev,
                      [msg.roomId]: (prev[msg.roomId] || 0) + 1,
                    }));
                  }
                  notify({
                    kind: msg.isBot ? 'bot' : msg.type === MessageType.CALL ? 'missed_call' : 'message',
                    title: msg.senderUsername ? `@${msg.senderUsername}` : msg.senderName,
                    body: msg.e2eeError
                      ? 'Encrypted message'
                      : msg.type === MessageType.TEXT
                        ? msg.content
                        : msg.type === MessageType.CALL
                          ? (() => {
                              try {
                                const c = JSON.parse(msg.content) as CallData;
                                return c.outcome === 'missed'
                                  ? `Missed ${c.kind === 'video' ? 'video' : 'voice'} call`
                                  : `${c.kind === 'video' ? 'Video' : 'Voice'} call`;
                              } catch {
                                return 'Call update';
                              }
                            })()
                          : `Sent ${msg.type.toLowerCase()}`,
                    roomId: msg.roomId,
                    silent:
                      msg.notificationMode === 'SILENT' ||
                      msg.type === MessageType.CALL ||
                      isRoomMuted ||
                      (!isHidden && !isUrgent),
                    skipInbox: !isHidden || msg.type === MessageType.CALL || isRoomMuted,
                    urgent: isUrgent,
                  });
                }
              })
              .catch(() => {});
            break;
          }
          case 'READ_RECEIPT_UPDATED': {
            if (!data.roomId || !data.receipt || typeof data.receipt.userId !== 'string') {
              return;
            }
            const targetRoomId = String(data.roomId);
            const receipt = data.receipt as RoomReadReceipt;
            const isPeerReceipt =
              !currentUserIdRef.current || receipt.userId !== currentUserIdRef.current;
            const receiptDeliveredAt = Math.max(
              Number(receipt.lastDeliveredAt || 0),
              Number(receipt.lastReadAt || 0)
            );
            const receiptReadAt = Number(receipt.lastReadAt || 0);

            if (targetRoomId === currentRoomIdRef.current) {
              setReadReceipts((prev) => [
                ...prev.filter((item) => item.userId !== receipt.userId),
                receipt,
              ]);
            }

            const cached = roomCacheRef.current.get(targetRoomId);
            if (cached) {
              const nextReceipts = [
                ...cached.readReceipts.filter((item) => item.userId !== receipt.userId),
                receipt,
              ];
              roomCacheRef.current.set(targetRoomId, {
                ...cached,
                readReceipts: nextReceipts,
                room: isPeerReceipt
                  ? {
                      ...cached.room,
                      peerLastDeliveredAt: Math.max(
                        cached.room.peerLastDeliveredAt || 0,
                        receiptDeliveredAt
                      ),
                      peerLastReadAt: Math.max(
                        cached.room.peerLastReadAt || 0,
                        receiptReadAt
                      ),
                    }
                  : cached.room,
              });
            }

            if (isPeerReceipt) {
              setRecentRooms((prev) =>
                prev.map((r) =>
                  r.id === targetRoomId
                    ? {
                        ...r,
                        peerLastDeliveredAt: Math.max(
                          r.peerLastDeliveredAt || 0,
                          receiptDeliveredAt
                        ),
                        peerLastReadAt: Math.max(r.peerLastReadAt || 0, receiptReadAt),
                      }
                    : r
                )
              );
            }
            break;
          }
          case 'ROOM_NOTIFICATION': {
            const { roomId, roomName, message } = data;
            if (!roomId || !message) return;
            const rawIncomingMsg = message as Message;
            decryptMessageItem(rawIncomingMsg, roomId)
              .then((incomingMsg) => {
                const cachedEntry = roomCacheRef.current.get(roomId);
                if (cachedEntry && incomingMsg.id && !cachedEntry.messages.some((m) => m.id === incomingMsg.id)) {
                  const nextCachedMsgs = [...cachedEntry.messages, incomingMsg];
                  roomCacheRef.current.set(roomId, {
                    ...cachedEntry,
                    messages: nextCachedMsgs,
                    room: {
                      ...cachedEntry.room,
                      lastMessage: getLatestActiveMessage(nextCachedMsgs),
                    },
                  });
                }
                setUnreadByRoom((prev) => ({
                  ...prev,
                  [roomId]: (prev[roomId] || 0) + 1,
                }));
                const summary = toRoomLastMessage(incomingMsg);
                let roomKnownInList = false;
                setRecentRooms((prev) => {
                  roomKnownInList = prev.some((r) => r.id === roomId);
                  if (!roomKnownInList) return prev;
                  return sortRoomsByActivity(
                    prev.map((r) =>
                      r.id === roomId
                        ? {
                            ...r,
                            lastMessage: summary,
                            unreadCount: (r.unreadCount || 0) + 1,
                          }
                        : r
                    )
                  );
                });
                if (!roomKnownInList && currentUserIdRef.current) {
                  fetchRecentRoomsRef.current?.(authTokenRef.current);
                }
                const preview = incomingMsg.e2eeError
                  ? 'Encrypted message'
                  : incomingMsg.type === MessageType.TEXT
                    ? incomingMsg.meta?.momentReply
                      ? `Status reply: ${incomingMsg.content}`
                      : incomingMsg.content
                    : incomingMsg.type === MessageType.POLL
                      ? 'Created a poll'
                      : incomingMsg.type === MessageType.TRIVIA
                        ? 'Started a trivia challenge'
                        : incomingMsg.type === MessageType.SPLIT
                          ? 'Shared a bill split'
                          : incomingMsg.type === MessageType.ICEBREAKER
                            ? 'Dropped an icebreaker'
                            : incomingMsg.type === MessageType.SOUNDBOARD
                              ? 'Played a sound cue'
                              : incomingMsg.type === MessageType.CALL
                                ? (() => {
                                    try {
                                      const c = JSON.parse(incomingMsg.content) as CallData;
                                      return c.outcome === 'missed'
                                        ? `Missed ${c.kind === 'video' ? 'video' : 'voice'} call`
                                        : `${c.kind === 'video' ? 'Video' : 'Voice'} call`;
                                    } catch {
                                      return 'Call update';
                                    }
                                  })()
                                : `Shared ${String(incomingMsg.type || 'media').toLowerCase()}`;
                const isRoomMuted = Boolean(
                  recentRoomsRef.current.find((r) => r.id === roomId)?.isMuted
                );
                const isUrgent = incomingMsg.notificationMode === 'URGENT';
                notify({
                  kind: incomingMsg.isBot
                    ? 'bot'
                    : incomingMsg.type === MessageType.CALL
                      ? 'missed_call'
                      : 'message',
                  title: `${incomingMsg.senderUsername ? `@${incomingMsg.senderUsername}` : incomingMsg.senderName} · ${roomName || roomId}`,
                  body: preview,
                  roomId,
                  silent:
                    incomingMsg.notificationMode === 'SILENT' ||
                    isRoomMuted ||
                    (!document.hidden && !isUrgent),
                  skipInbox: isRoomMuted,
                  urgent: isUrgent,
                });
              })
              .catch(() => {});
            break;
          }
          case 'MESSAGE_EDIT':
          case 'MESSAGE_DELETE':
          case 'MESSAGE_PIN':
          case 'POLL_VOTE':
          case 'MESSAGE_UPDATED': {
            const rawUpdated = data.message as Message;
            if (!rawUpdated || rawUpdated.roomId !== currentRoomIdRef.current) return;
            decryptMessageItem(rawUpdated, rawUpdated.roomId)
              .then((updated) => {
                if (updated.roomId !== currentRoomIdRef.current) return;
                const nextMsgs = messagesRef.current.map((m) => (m.id === updated.id ? updated : m));
                messagesRef.current = nextMsgs;
                setMessages(nextMsgs);
                const nextSummary = getLatestActiveMessage(nextMsgs);
                setRecentRooms((prev) =>
                  sortRoomsByActivity(
                    prev.map((r) => (r.id === updated.roomId ? { ...r, lastMessage: nextSummary } : r))
                  )
                );
              })
              .catch(() => {});
            break;
          }
          case 'MESSAGES_EXPIRED': {
            if (data.roomId !== currentRoomIdRef.current || !Array.isArray(data.messageIds)) return;
            const expiredSet = new Set<string>(data.messageIds);
            const nextMsgs = messagesRef.current.filter((m) => !expiredSet.has(m.id));
            messagesRef.current = nextMsgs;
            setMessages(nextMsgs);
            const nextSummary = getLatestActiveMessage(nextMsgs);
            setRecentRooms((prev) =>
              sortRoomsByActivity(
                prev.map((r) => (r.id === data.roomId ? { ...r, lastMessage: nextSummary } : r))
              )
            );
            break;
          }
          case 'RESOURCE_ADDED': {
            if (data.roomId === currentRoomIdRef.current && data.resource) {
              setResources((prev) =>
                prev.some((r) => r.id === data.resource.id) ? prev : [data.resource, ...prev]
              );
            }
            break;
          }
          case 'RESOURCE_DELETED': {
            if (data.roomId === currentRoomIdRef.current && data.resourceId) {
              setResources((prev) => prev.filter((r) => r.id !== data.resourceId));
            }
            break;
          }
          case 'REACTION': {
            const { messageId, reactions } = data;
            setMessages((prev) =>
              prev.map((m) => (m.id === messageId ? { ...m, reactions: reactions || {} } : m))
            );
            break;
          }
          case 'TYPING_INDICATOR': {
            const targetRoomId = typeof data.roomId === 'string' ? data.roomId : '';
            const { userId, userName, userUsername, isTyping } = data;
            if (!targetRoomId || !userId || userId === currentUserIdRef.current) return;
            const timerKey = `${targetRoomId}:${userId}`;
            const existingTimer = typingTimersRef.current.get(timerKey);
            if (existingTimer) {
              window.clearTimeout(existingTimer);
              typingTimersRef.current.delete(timerKey);
            }
            if (isTyping) {
              const tid = window.setTimeout(() => {
                typingTimersRef.current.delete(timerKey);
                setTypingByRoom((prev) => {
                  const roomMap = prev[targetRoomId];
                  if (!roomMap || !roomMap[userId]) return prev;
                  const nextRoomMap = { ...roomMap };
                  delete nextRoomMap[userId];
                  const next = { ...prev };
                  if (Object.keys(nextRoomMap).length === 0) delete next[targetRoomId];
                  else next[targetRoomId] = nextRoomMap;
                  return next;
                });
              }, 6000);
              typingTimersRef.current.set(timerKey, tid);
            }
            setTypingByRoom((prev) => {
              const roomMap = { ...(prev[targetRoomId] || {}) };
              if (isTyping) roomMap[userId] = userUsername ? `@${userUsername}` : userName;
              else delete roomMap[userId];
              const next = { ...prev };
              if (Object.keys(roomMap).length === 0) delete next[targetRoomId];
              else next[targetRoomId] = roomMap;
              return next;
            });
            break;
          }
          case 'CALL_INVITE': {
            if (!data.callId || !data.roomId || !data.caller) break;
            if (activeCallRef.current) {
              sendWs({
                type: 'CALL_RESPONSE',
                callId: data.callId,
                roomId: data.roomId,
                action: 'busy',
              });
              break;
            }
            setIncomingCall({
              callId: String(data.callId),
              roomId: String(data.roomId),
              roomName: String(data.roomName || data.roomId),
              kind: data.kind === 'video' ? 'video' : 'audio',
              isDirect: Boolean(data.isDirect),
              isThirdPartyInvite: Boolean(data.isThirdPartyInvite),
              caller: data.caller,
            });
            notify({
              kind: 'call',
              title: `Incoming ${data.kind === 'video' ? 'video' : 'voice'} call`,
              body: `${data.caller.username ? `@${data.caller.username}` : data.caller.name} is calling${
                data.isDirect ? '' : ` in ${data.roomName || data.roomId}`
              }`,
              roomId: data.roomId,
              silent: true,
              skipInbox: true,
            });
            break;
          }
          case 'CALL_RESPONSE': {
            if (!data.callId || !activeCallRef.current || activeCallRef.current.callId !== data.callId) {
              break;
            }
            if (data.action === 'accept') {
              setActiveCall((prev) =>
                prev && prev.callId === data.callId ? { ...prev, answeredByPeer: true } : prev
              );
            } else if (data.action === 'decline' || data.action === 'busy') {
              if (activeCallRef.current.isDirect) {
                notify({
                  kind: 'info',
                  title: data.action === 'busy' ? 'User is busy' : 'Call declined',
                  body: `${data.responder?.name || 'Recipient'} ${
                    data.action === 'busy' ? 'is on another call.' : 'declined the call.'
                  }`,
                  skipInbox: true,
                });
                setActiveCall(null);
                setActiveCallMinimized(false);
              }
            }
            break;
          }
          case 'CALL_UPGRADE_VIDEO': {
            if (!data.callId || !activeCallRef.current || activeCallRef.current.callId !== data.callId) {
              break;
            }
            setActiveCall((prev) =>
              prev && prev.callId === data.callId ? { ...prev, kind: 'video' } : prev
            );
            notify({
              kind: 'info',
              title: 'Switched to video call',
              body: `${data.byName || 'Participant'} turned on video.`,
              skipInbox: true,
            });
            break;
          }
          case 'CALL_PARTICIPANT_INVITED': {
            if (data.targetUser?.name) {
              notify({
                kind: 'success',
                title: 'Call invite sent',
                body: `Ringing ${
                  data.targetUser.username ? `@${data.targetUser.username}` : data.targetUser.name
                }...`,
                skipInbox: true,
              });
            }
            break;
          }
          case 'CALL_MISSED': {
            const callerLabel = data.callerUsername
              ? `@${data.callerUsername}`
              : data.callerName || 'Someone';
            notify({
              kind: 'missed_call',
              title: `Missed ${data.kind === 'video' ? 'video' : 'voice'} call`,
              body: `${callerLabel} tried to call you.`,
              roomId: data.roomId,
            });
            refreshCalls();
            break;
          }
          case 'CALL_LOGS_UPDATED': {
            refreshCalls();
            break;
          }
          case 'CALL_END': {
            const endedCallId = typeof data.callId === 'string' ? data.callId : '';
            setIncomingCall((prev) => (prev && prev.callId === endedCallId ? null : prev));
            setActiveCall((prev) => {
              if (prev && prev.callId === endedCallId) {
                setActiveCallMinimized(false);
                return null;
              }
              return prev;
            });
            if (data.reason === 'timeout') {
              notify({
                kind: 'info',
                title: 'No answer',
                body: 'The call went unanswered.',
                skipInbox: true,
              });
            }
            break;
          }
          case 'USER_UPDATED': {
            if (data.user && data.user.id === currentUserIdRef.current) {
              const nextUser = { ...(currentUserRef.current || {}), ...data.user } as User;
              currentUserRef.current = nextUser;
              setCurrentUser(nextUser);
            }
            if (data.monetization) {
              setMonetization(data.monetization as MonetizationStatus);
            } else {
              refreshMonetizationRef.current?.().catch(() => {});
            }
            break;
          }
          case 'WALLET_UPDATED': {
            if (data.wallet) {
              setWallet(data.wallet as WalletSummary);
            }
            refreshWallet().catch(() => {});
            if (data.event?.kind === 'TIP_RECEIVED') {
              const amt = Number(data.event.amountKes || 0);
              const fromLabel = data.event.senderUsername
                ? `@${data.event.senderUsername}`
                : data.event.senderName || 'Someone';
              notify({
                kind: 'success',
                title: `Tip received: KES ${amt.toLocaleString()}`,
                body: `${fromLabel} sent KES ${amt.toLocaleString()} to your ChezaDM wallet${
                  data.event.note ? `: "${data.event.note}"` : '.'
                }`,
              });
            } else if (data.event?.kind === 'TOPUP') {
              const amt = Number(data.event.amountKes || 0);
              notify({
                kind: 'success',
                title: 'Wallet topped up',
                body: `KES ${amt.toLocaleString()} was added to your wallet.`,
              });
            } else if (data.event?.kind === 'PURCHASE') {
              refreshMonetizationRef.current?.().catch(() => {});
              const itemType = data.event.itemType;
              notify({
                kind: 'success',
                title:
                  itemType === 'VERIFIED_BADGE'
                    ? 'ChezaDM Verified active'
                    : itemType === 'ROOM_BOOST'
                      ? '7-Day Chat Boost active'
                      : itemType === 'BUBBLE_STYLE'
                        ? 'Animated bubble unlocked'
                        : 'Video theme unlocked',
                body:
                  itemType === 'VERIFIED_BADGE'
                    ? 'Your Verified badge, animated bubbles, video themes, and 7-day room boosts are active for 30 days.'
                    : itemType === 'ROOM_BOOST'
                      ? 'This conversation now stays active for 7 days.'
                      : itemType === 'BUBBLE_STYLE'
                        ? 'Your new animated chat bubble is unlocked and active across chats.'
                        : 'Your new looping chat theme is unlocked and ready to apply.',
              });
            } else if (data.event?.kind === 'WITHDRAWAL_SUCCESS') {
              notify({
                kind: 'success',
                title: 'Withdrawal completed',
                body: 'Your Paystack payout was delivered.',
              });
            } else if (data.event?.kind === 'WITHDRAWAL_FAILED') {
              notify({
                kind: 'error',
                title: 'Withdrawal reversed',
                body: 'Your payout failed and funds were returned to your wallet.',
              });
            }
            break;
          }
          case 'ERROR': {
            if (data.error) {
              setConnectionError(data.error);
              notify({ kind: 'error', title: 'Connection issue', body: data.error });
            }
            for (const [pendingId, waiters] of pendingWsJoinRef.current.entries()) {
              pendingWsJoinRef.current.delete(pendingId);
              if (loadingRoomIdRef.current === pendingId && currentRoomIdRef.current === pendingId) {
                targetRoomIdRef.current = null;
                setCurrentRoom(null);
              }
              waiters.forEach((w) => w.reject(new Error(data.error || 'Unable to join room')));
            }
            setLoadingRoomId(null);
            setJoiningRoomCode(null);
            setIsConnecting(false);
            break;
          }
        }
      };

      ws.onclose = () => {
        if (clientPingTimerRef.current) {
          window.clearInterval(clientPingTimerRef.current);
          clientPingTimerRef.current = null;
        }
        if (clientPongTimeoutRef.current) {
          window.clearTimeout(clientPongTimeoutRef.current);
          clientPongTimeoutRef.current = null;
        }
        setWsConnected(false);
        if (currentUserIdRef.current === userId) {
          reconnectTimerRef.current = window.setTimeout(() => {
            if (currentUserIdRef.current === userId) {
              connectWebSocket(userId, authTokenRef.current);
            }
          }, 1500);
        }
      };
    },
    [
      applyUserPresenceSnapshot,
      applyUserPresenceUpdate,
      decryptMessageItem,
      decryptMessagesBatch,
      fetchCommunityUsers,
      notify,
      reconcileMembersPresence,
      reconcileRoomPresence,
      refreshCalls,
      refreshFriends,
    ]
  );

  // Sync device E2EE identity key pair whenever a user signs in or restores session
  useEffect(() => {
    const uid = currentUser?.id;
    if (!uid) {
      e2eeBundleRef.current = null;
      e2eeInitPromiseRef.current = null;
      setE2eeFingerprint(null);
      setE2eePublicKey(null);
      setE2eeHasBackupToRestore(false);
      setE2eeKeyMismatch(false);
      setE2eeSyncModeState('all_devices');
      setE2eeHasSyncedKey(false);
      setE2eeHasPasskeyVault(false);
      setE2eeHasPasskey(false);
      setE2eeNeedsUnlock(false);
      return;
    }
    if (!isE2eeSupported()) return;

    let cancelled = false;
    const initTask = (async (): Promise<StoredIdentityBundle | null> => {
      try {
        const localResult = await getOrCreateIdentityBundle(
          uid,
          currentUser.e2eeKeyFingerprint
        );
        let bundle = localResult.bundle;
        let matchesServer = localResult.matchesServer;
        if (cancelled || currentUserIdRef.current !== uid) return null;

        // Fetch server sync state (mode, encrypted synced key bundle, passkey vault flags)
        const syncRes = await fetch('/api/users/me/e2ee-sync', {
          credentials: 'include',
          headers: buildAuthHeaders(authTokenRef.current),
        });
        const syncData = syncRes.ok ? await syncRes.json().catch(() => ({})) : {};
        if (cancelled || currentUserIdRef.current !== uid) return null;

        const mode: E2eeSyncMode =
          syncData.syncMode === 'current_device'
            ? 'current_device'
            : currentUser.e2eeSyncMode === 'current_device'
              ? 'current_device'
              : 'all_devices';
        setE2eeSyncModeState(mode);
        e2eeSyncModeRef.current = mode;
        const serverHasSynced = Boolean(syncData.hasSyncedBundle);
        const serverHasPasskeyVault = Boolean(syncData.hasPasskeyVault);
        const serverHasPasskey = Boolean(syncData.hasPasskey);
        const serverHasBackup = Boolean(syncData.hasBackup);
        setE2eeHasSyncedKey(serverHasSynced);
        setE2eeHasPasskeyVault(serverHasPasskeyVault);
        e2eeHasPasskeyVaultRef.current = serverHasPasskeyVault;
        setE2eeHasPasskey(serverHasPasskey);

        // If All Devices mode is active and server holds a synced bundle, merge & adopt it automatically
        if (mode === 'all_devices' && syncData.bundle && isValidIdentityBundlePayload(syncData.bundle)) {
          bundle = await mergeIdentityBundles(uid, bundle, syncData.bundle);
          matchesServer =
            !syncData.e2eeKeyFingerprint ||
            bundle.active.fingerprint === syncData.e2eeKeyFingerprint;
        }

        e2eeBundleRef.current = bundle;
        setE2eeFingerprint(bundle.active.fingerprint);
        setE2eePublicKey(serializePublicJwk(bundle.active.publicKeyJwk));

        const serverFingerprint =
          typeof syncData.e2eeKeyFingerprint === 'string'
            ? syncData.e2eeKeyFingerprint
            : currentUser.e2eeKeyFingerprint || '';

        if (!serverFingerprint || !currentUser.e2eePublicKey) {
          // Brand new account without a published server key — publish & optionally sync
          const pubStr = serializePublicJwk(bundle.active.publicKeyJwk);
          if (mode === 'all_devices') {
            const upRes = await fetch('/api/users/me/e2ee-synced-bundle', {
              method: 'PUT',
              credentials: 'include',
              headers: buildAuthHeaders(authTokenRef.current, true),
              body: JSON.stringify({
                bundle: { active: bundle.active, history: bundle.history },
                publishAsActive: true,
              }),
            });
            if (upRes.ok && !cancelled) {
              const upData = await upRes.json().catch(() => ({}));
              if (upData.user) {
                currentUserRef.current = upData.user;
                setCurrentUser(upData.user);
              }
              setE2eeHasSyncedKey(true);
              setE2eeKeyMismatch(false);
              setE2eeHasBackupToRestore(false);
              setE2eeNeedsUnlock(false);
            }
          } else {
            const putRes = await fetch('/api/users/me/e2ee-key', {
              method: 'PUT',
              credentials: 'include',
              headers: buildAuthHeaders(authTokenRef.current, true),
              body: JSON.stringify({
                publicKey: pubStr,
                fingerprint: bundle.active.fingerprint,
              }),
            });
            if (putRes.ok && !cancelled) {
              const putData = await putRes.json().catch(() => ({}));
              if (putData.user) {
                currentUserRef.current = putData.user;
                setCurrentUser(putData.user);
              }
              setE2eeKeyMismatch(false);
              setE2eeHasBackupToRestore(false);
              setE2eeNeedsUnlock(false);
            }
          }
        } else if (!matchesServer || bundle.active.fingerprint !== serverFingerprint) {
          // Local key differs from server active key — NEVER silently overwrite the server key!
          setE2eeKeyMismatch(true);
          setE2eeHasBackupToRestore(serverHasBackup);
          setE2eeNeedsUnlock(true);
        } else {
          // Local key matches server active key!
          setE2eeKeyMismatch(false);
          setE2eeHasBackupToRestore(false);
          setE2eeNeedsUnlock(false);
          // Upgrade path: if All Devices mode is on and server doesn't have a synced bundle yet, upload it seamlessly
          if (mode === 'all_devices' && !serverHasSynced) {
            fetch('/api/users/me/e2ee-synced-bundle', {
              method: 'PUT',
              credentials: 'include',
              headers: buildAuthHeaders(authTokenRef.current, true),
              body: JSON.stringify({
                bundle: { active: bundle.active, history: bundle.history },
              }),
            })
              .then((r) => {
                if (r.ok && !cancelled) {
                  setE2eeHasSyncedKey(true);
                }
              })
              .catch(() => {});
          }
        }

        await reDecryptActiveState();
        return bundle;
      } catch {
        return e2eeBundleRef.current;
      }
    })();

    e2eeInitPromiseRef.current = initTask;

    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, currentUser?.e2eeKeyFingerprint, reDecryptActiveState]);

  useEffect(() => {
    const uid = currentUser?.id;
    if (!uid) {
      presenceOverridesRef.current.clear();
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
      if (clientPingTimerRef.current) {
        window.clearInterval(clientPingTimerRef.current);
        clientPingTimerRef.current = null;
      }
      if (clientPongTimeoutRef.current) {
        window.clearTimeout(clientPongTimeoutRef.current);
        clientPongTimeoutRef.current = null;
      }
      setWsConnected(false);
      setBlockedUserIds([]);
      setWallet(null);
      setWalletTransactions([]);
      setMonetization(null);
      return;
    }

    connectWebSocket(uid, authToken);
    refreshCalls();
    refreshStarredMessages();
    refreshBlockedUsers();
    if (!currentUser.isAnonymous) {
      refreshFriends().catch(() => {});
      refreshWallet().catch(() => {});
      refreshMonetizationRef.current?.().catch(() => {});
    } else {
      setWallet(null);
      setWalletTransactions([]);
      setMonetization(null);
    }
    try {
      const raw = localStorage.getItem(`chezadm_drafts_${uid}`);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        setDraftsByRoom(parsed as Record<string, string>);
      } else {
        setDraftsByRoom({});
      }
    } catch {
      setDraftsByRoom({});
    }

    const syncOrReconnect = () => {
      if (currentUserIdRef.current !== uid) return;
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        connectWebSocket(uid, authTokenRef.current);
      } else if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'PING', sync: true }));
        } catch {
          connectWebSocket(uid, authTokenRef.current);
        }
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncOrReconnect();
      }
    };

    const handlePageLeave = () => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.close(1000, 'page_leave');
        } catch {
          // ignore
        }
      }
    };

    window.addEventListener('online', syncOrReconnect);
    window.addEventListener('pageshow', syncOrReconnect);
    window.addEventListener('beforeunload', handlePageLeave);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('online', syncOrReconnect);
      window.removeEventListener('pageshow', syncOrReconnect);
      window.removeEventListener('beforeunload', handlePageLeave);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (clientPingTimerRef.current) {
        window.clearInterval(clientPingTimerRef.current);
        clientPingTimerRef.current = null;
      }
      if (clientPongTimeoutRef.current) {
        window.clearTimeout(clientPongTimeoutRef.current);
        clientPongTimeoutRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [currentUser?.id, authToken, connectWebSocket, refreshCalls, refreshBlockedUsers]);

  useEffect(() => {
    const hasExpiring = messages.some((m) => typeof m.expiresAt === 'number');
    if (!hasExpiring) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setMessages((prev) => {
        const filtered = prev.filter((m) => !m.expiresAt || m.expiresAt > now);
        return filtered.length === prev.length ? prev : filtered;
      });
    }, 5000);
    return () => window.clearInterval(timer);
  }, [messages]);

  const prefetchRoom = useCallback(
    (roomId: string) => {
      const cleanId = roomId.trim().toUpperCase();
      if (!cleanId || !currentUserIdRef.current) return;
      const existing = roomCacheRef.current.get(cleanId);
      if (existing && Date.now() - existing.cachedAt < 20_000) return;
      if (prefetchInFlightRef.current.has(cleanId)) return;

      const requestStartedAt = Date.now();
      const task = fetch(`/api/rooms/${encodeURIComponent(cleanId)}`, {
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then(async (data) => {
          if (!data?.room) return;
          const prev = roomCacheRef.current.get(cleanId);
          const reconciledRoom = reconcileRoomPresence(data.room as Room, requestStartedAt);
          const rawMsgs = Array.isArray(data.messages) ? (data.messages as Message[]) : prev?.messages || [];
          const decMsgs = await decryptMessagesBatch(rawMsgs, cleanId, reconciledRoom);
          const decRoom = await decryptRoomSummary(reconciledRoom);
          roomCacheRef.current.set(cleanId, {
            room: decRoom,
            messages: decMsgs,
            resources: Array.isArray(data.resources) ? data.resources : prev?.resources || [],
            joinRequests: prev?.joinRequests || [],
            readReceipts: prev?.readReceipts || [],
            members: prev?.members ? reconcileMembersPresence(prev.members, requestStartedAt) : [],
            onlineUsers: prev?.onlineUsers || [],
            cachedAt: Date.now(),
          });
        })
        .catch(() => {})
        .finally(() => {
          prefetchInFlightRef.current.delete(cleanId);
        });

      prefetchInFlightRef.current.set(cleanId, task);
    },
    [decryptMessagesBatch, decryptRoomSummary, reconcileMembersPresence, reconcileRoomPresence]
  );

  const fetchRecentRooms = useCallback(
    async (token: string | null) => {
      try {
        const requestStartedAt = Date.now();
        const headers = buildAuthHeaders(token);
        const [roomsRes, broadcastsRes] = await Promise.all([
          fetch('/api/rooms', { credentials: 'include', headers }),
          fetch('/api/rooms/broadcasts', { credentials: 'include', headers }),
        ]);
        if (roomsRes.ok) {
          const data = await roomsRes.json();
          const prevById = new Map<string, Room>();
          recentRoomsRef.current.forEach((existing) => prevById.set(existing.id, existing));
          const mergedRooms = ((data.rooms || []) as Room[]).map((r) => {
            const reconciled = reconcileRoomPresence(r, requestStartedAt);
            const existing = prevById.get(reconciled.id);
            const peerLastDeliveredAt = Math.max(
              reconciled.peerLastDeliveredAt || 0,
              existing?.peerLastDeliveredAt || 0
            );
            const peerLastReadAt = Math.max(
              reconciled.peerLastReadAt || 0,
              existing?.peerLastReadAt || 0
            );
            if (
              existing?.lastMessage &&
              existing.lastMessage.timestamp > (reconciled.lastMessage?.timestamp || 0)
            ) {
              return {
                ...reconciled,
                lastMessage: existing.lastMessage,
                peerLastDeliveredAt,
                peerLastReadAt,
              };
            }
            return {
              ...reconciled,
              peerLastDeliveredAt,
              peerLastReadAt,
            };
          });
          const decryptedRooms = await Promise.all(mergedRooms.map(decryptRoomSummary));
          const roomsList = sortRoomsByActivity(decryptedRooms);
          setRecentRooms(roomsList);
          const visibleRoomId =
            typeof document !== 'undefined' && !document.hidden
              ? currentRoomIdRef.current
              : null;
          setUnreadByRoom((prev) => {
            const next: Record<string, number> = {};
            for (const room of roomsList) {
              if (room.id === visibleRoomId) continue;
              const serverCount = typeof room.unreadCount === 'number' ? room.unreadCount : 0;
              const existing = prevById.get(room.id);
              const hasNewerLocalMsg =
                existing?.lastMessage &&
                existing.lastMessage.timestamp > (room.lastMessage?.timestamp || 0);
              const resolvedCount = hasNewerLocalMsg
                ? Math.max(serverCount, prev[room.id] || 0)
                : serverCount;
              if (resolvedCount > 0) {
                next[room.id] = resolvedCount;
              }
            }
            return next;
          });
          // Warm up the top few conversations silently so first click feels instantaneous
          roomsList.slice(0, 4).forEach((room) => {
            prefetchRoom(room.id);
          });
        }
        if (broadcastsRes.ok) {
          const bData = await broadcastsRes.json();
          setBroadcastRooms(bData.rooms || []);
        }
      } catch {
        // ignore transient errors
      }
    },
    [decryptRoomSummary, prefetchRoom, reconcileRoomPresence]
  );

  useEffect(() => {
    fetchRecentRoomsRef.current = fetchRecentRooms;
  }, [fetchRecentRooms]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/auth/me', {
          credentials: 'include',
          headers: buildAuthHeaders(null),
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled || !data?.user) return;
        currentUserRef.current = data.user;
        currentUserIdRef.current = data.user.id;
        setCurrentUser(data.user);
        if (data.theme) setTheme(data.theme);
        if (typeof data.chatBg === 'string') setChatBgState(data.chatBg);
        await fetchRecentRooms(null);
      } catch {
        // no active session
      } finally {
        if (!cancelled) setIsRestoringSession(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchRecentRooms]);

  const refreshRooms = useCallback(async () => {
    if (!currentUser) return;
    await fetchRecentRooms(authToken);
  }, [currentUser, authToken, fetchRecentRooms]);

  const sendFriendRequest = async (username: string) => {
    const res = await fetch('/api/friends/requests', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authToken, true),
      body: JSON.stringify({ username }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not send friend request');
    await refreshFriends();
    notify({ kind: 'success', title: 'Friend request sent', body: `Request sent to @${username.replace(/^@+/, '')}.`, skipInbox: true });
  };

  const respondToFriendRequest = async (friendId: string, action: 'accept' | 'decline') => {
    const res = await fetch(`/api/friends/requests/${encodeURIComponent(friendId)}/respond`, {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authToken, true),
      body: JSON.stringify({ action }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not update friend request');
    await refreshFriends();
    notify({
      kind: action === 'accept' ? 'success' : 'info',
      title: action === 'accept' ? 'Friend added' : 'Request declined',
      body: action === 'accept' ? 'You can now start a private chat.' : 'The request was removed.',
      skipInbox: true,
    });
  };

  const cancelFriendRequest = async (friendId: string) => {
    const res = await fetch(`/api/friends/requests/${encodeURIComponent(friendId)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: buildAuthHeaders(authToken),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not cancel friend request');
    await refreshFriends();
    notify({
      kind: 'info',
      title: 'Request cancelled',
      body: 'The outgoing friend request has been withdrawn.',
      skipInbox: true,
    });
  };

  const removeFriend = async (friendId: string) => {
    const res = await fetch(`/api/friends/${encodeURIComponent(friendId)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: buildAuthHeaders(authToken),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not remove friend');
    await refreshFriends();
    notify({
      kind: 'info',
      title: 'Friend removed',
      body: 'Removed from your friends list.',
      skipInbox: true,
    });
  };

  const toggleStarMessage = useCallback(
    async (roomId: string, messageId: string): Promise<boolean> => {
      const res = await fetch(
        `/api/rooms/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(messageId)}/star`,
        {
          method: 'POST',
          credentials: 'include',
          headers: buildAuthHeaders(authTokenRef.current, true),
          body: JSON.stringify({}),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not update starred message');
      }
      const isStarred = Boolean(data.starred);
      await refreshStarredMessages();
      return isStarred;
    },
    [refreshStarredMessages]
  );

  const setRoomDraft = useCallback((roomId: string, text: string) => {
    const cleanId = roomId.trim().toUpperCase();
    if (!cleanId) return;
    setDraftsByRoom((prev) => {
      const next = { ...prev };
      if (!text || !text.trim()) {
        if (!(cleanId in next)) return prev;
        delete next[cleanId];
      } else {
        if (next[cleanId] === text) return prev;
        next[cleanId] = text;
      }
      const uid = currentUserIdRef.current;
      if (uid) {
        try {
          localStorage.setItem(`chezadm_drafts_${uid}`, JSON.stringify(next));
        } catch {
          // ignore storage quota errors
        }
      }
      return next;
    });
  }, []);

  const openFriendChat = async (friendId: string) => {
    const existingDirect = recentRoomsRef.current.find(
      (room) => room.isDirect && room.directParticipant?.id === friendId
    );
    if (existingDirect) {
      await joinRoom(existingDirect.id);
      return;
    }

    const requestStartedAt = Date.now();
    const res = await fetch(`/api/friends/${encodeURIComponent(friendId)}/chat`, {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authToken, true),
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not open friend chat');
    const rawNextRoom = reconcileRoomPresence(data.room as Room, requestStartedAt);
    const rawNextMessages = Array.isArray(data.messages) ? (data.messages as Message[]) : [];
    const nextMessages = await decryptMessagesBatch(rawNextMessages, rawNextRoom.id, rawNextRoom);
    const nextReceipts = Array.isArray(data.readReceipts)
      ? (data.readReceipts as RoomReadReceipt[])
      : [];
    const nextReceiptBounds = computePeerReceiptBounds(nextReceipts, currentUserIdRef.current);
    const nextRoom: Room = {
      ...rawNextRoom,
      lastMessage: getLatestActiveMessage(nextMessages) ?? rawNextRoom.lastMessage ?? null,
      unreadCount: 0,
      peerLastDeliveredAt: Math.max(
        nextReceiptBounds.peerLastDeliveredAt,
        rawNextRoom.peerLastDeliveredAt || 0
      ),
      peerLastReadAt: Math.max(
        nextReceiptBounds.peerLastReadAt,
        rawNextRoom.peerLastReadAt || 0
      ),
    };
    const nextMembers = reconcileMembersPresence(
      Array.isArray(data.members) ? (data.members as RoomMemberSummary[]) : [],
      requestStartedAt
    );
    const nextResources = Array.isArray(data.resources) ? data.resources : [];
    targetRoomIdRef.current = nextRoom.id;
    roomCacheRef.current.set(nextRoom.id, {
      room: nextRoom,
      messages: nextMessages,
      resources: nextResources,
      joinRequests: [],
      readReceipts: nextReceipts,
      members: nextMembers,
      onlineUsers: [],
      cachedAt: Date.now(),
    });
    setLoadingRoomId(null);
    setCurrentRoom(nextRoom);
    setMessages(nextMessages);
    setReadReceipts(nextReceipts);
    setRoomMembers(nextMembers);
    setResources(nextResources);
    setJoinRequests([]);
    setPendingPermissionRoom(null);
    setUnreadByRoom((prev) => {
      if (!prev[nextRoom.id]) return prev;
      const next = { ...prev };
      delete next[nextRoom.id];
      return next;
    });
    setRecentRooms((prev) =>
      sortRoomsByActivity([nextRoom, ...prev.filter((room) => room.id !== nextRoom.id)])
    );
    sendWs({ type: 'JOIN_ROOM', roomId: nextRoom.id });
    if (nextRoom.isDirect) {
      const hasSyncIssue =
        !nextRoom.directParticipant?.e2eePublicKey ||
        nextMessages.some((m) => Boolean(m.e2eeError));
      autoSyncDirectRoomRef.current?.(nextRoom.id, hasSyncIssue);
    }
  };

  const ensureDirectRoomId = async (friendId: string): Promise<string | null> => {
    const cleanFriendId = friendId.trim();
    if (!cleanFriendId || !currentUser) return null;
    const existingDirect = recentRoomsRef.current.find(
      (room) => room.isDirect && room.directParticipant?.id === cleanFriendId
    );
    if (existingDirect) return existingDirect.id;

    const requestStartedAt = Date.now();
    const res = await fetch(`/api/friends/${encodeURIComponent(cleanFriendId)}/chat`, {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.room?.id) return null;

    const rawNextRoom = reconcileRoomPresence(data.room as Room, requestStartedAt);
    const rawNextMessages = Array.isArray(data.messages) ? (data.messages as Message[]) : [];
    const nextMessages = await decryptMessagesBatch(rawNextMessages, rawNextRoom.id, rawNextRoom);
    const nextReceipts = Array.isArray(data.readReceipts)
      ? (data.readReceipts as RoomReadReceipt[])
      : [];
    const nextReceiptBounds = computePeerReceiptBounds(nextReceipts, currentUserIdRef.current);
    const nextRoom: Room = {
      ...rawNextRoom,
      lastMessage: getLatestActiveMessage(nextMessages) ?? rawNextRoom.lastMessage ?? null,
      peerLastDeliveredAt: Math.max(
        nextReceiptBounds.peerLastDeliveredAt,
        rawNextRoom.peerLastDeliveredAt || 0
      ),
      peerLastReadAt: Math.max(
        nextReceiptBounds.peerLastReadAt,
        rawNextRoom.peerLastReadAt || 0
      ),
    };
    const nextMembers = reconcileMembersPresence(
      Array.isArray(data.members) ? (data.members as RoomMemberSummary[]) : [],
      requestStartedAt
    );
    const nextResources = Array.isArray(data.resources) ? data.resources : [];
    roomCacheRef.current.set(nextRoom.id, {
      room: nextRoom,
      messages: nextMessages,
      resources: nextResources,
      joinRequests: [],
      readReceipts: nextReceipts,
      members: nextMembers,
      onlineUsers: [],
      cachedAt: Date.now(),
    });
    setRecentRooms((prev) =>
      sortRoomsByActivity([nextRoom, ...prev.filter((room) => room.id !== nextRoom.id)])
    );
    return nextRoom.id;
  };

  const clearPendingPermission = useCallback(() => {
    setPendingPermissionRoom(null);
  }, []);

  const clearConnectionError = useCallback(() => {
    setConnectionError(null);
  }, []);

  const registerAccount = async (input: RegisterAccountInput) => {
    setIsConnecting(true);
    setConnectionError(null);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(null, true),
        body: JSON.stringify(input),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Registration failed');
      }
      authTokenRef.current = data.token || null;
      currentUserRef.current = data.user;
      currentUserIdRef.current = data.user.id;
      setAuthToken(data.token || null);
      setCurrentUser(data.user);
      if (data.theme) setTheme(data.theme);
      if (typeof data.chatBg === 'string') setChatBgState(data.chatBg);
      setWelcomeUser({
        name: data.user.name,
        username: data.user.username,
        avatarUrl: data.user.avatarUrl,
      });
      await fetchRecentRooms(data.token || null);
      notify({
        kind: 'success',
        title: `Karibu, ${data.user.name}`,
        body: 'Profile created and saved. You stay signed in automatically.',
        skipInbox: true,
      });
    } catch (err: any) {
      const msg = err?.message || 'Unable to create profile';
      setConnectionError(msg);
      notify({ kind: 'error', title: 'Registration failed', body: msg, skipInbox: true });
    } finally {
      setIsConnecting(false);
    }
  };

  const finalizeAuthenticatedSession = async (
    data: any,
    options?: { welcomeNew?: boolean; title?: string; body?: string }
  ) => {
    authTokenRef.current = data.token || null;
    currentUserRef.current = data.user;
    currentUserIdRef.current = data.user.id;
    setAuthToken(data.token || null);
    setCurrentUser(data.user);
    if (data.theme) setTheme(data.theme);
    if (typeof data.chatBg === 'string') setChatBgState(data.chatBg);
    if (options?.welcomeNew) {
      setWelcomeUser({
        name: data.user.name,
        username: data.user.username,
        avatarUrl: data.user.avatarUrl,
      });
    }
    await fetchRecentRooms(data.token || null);
    const userRole = data?.user?.role;
    if (
      typeof window !== 'undefined' &&
      userRole &&
      userRole !== 'user' &&
      !window.location.pathname.startsWith('/admin')
    ) {
      window.history.pushState({}, '', '/admin');
      window.dispatchEvent(new Event('cheza-navigate'));
    }
    notify({
      kind: 'success',
      title: options?.title || `Welcome back, ${data.user.name}`,
      body: options?.body || 'Your profile and active rooms have been restored.',
      skipInbox: true,
    });
  };

  const signIn = async (
    username: string,
    password: string,
    turnstileToken?: string
  ): Promise<SignInResult> => {
    setIsConnecting(true);
    setConnectionError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(null, true),
        body: JSON.stringify({
          identifier: username,
          username,
          password,
          ...(turnstileToken ? { turnstileToken } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Invalid username/email or password');
      }
      if (data.requiresAdminOnboarding && data.challengeToken) {
        return {
          requiresAdminOnboarding: true as const,
          step: data.step === 'SETUP_2FA' ? 'SETUP_2FA' : 'CHANGE_PASSWORD',
          challengeToken: String(data.challengeToken),
          role: typeof data.role === 'string' ? data.role : undefined,
          secret: typeof data.secret === 'string' ? data.secret : undefined,
          otpauthUri: typeof data.otpauthUri === 'string' ? data.otpauthUri : undefined,
          qrDataUrl: typeof data.qrDataUrl === 'string' ? data.qrDataUrl : undefined,
          userPreview: data.userPreview,
        };
      }
      if (data.requiresTwoFactor && data.challengeToken) {
        return {
          requiresTwoFactor: true as const,
          challengeToken: String(data.challengeToken),
          methods: data.methods
            ? { totp: Boolean(data.methods.totp), passkey: Boolean(data.methods.passkey) }
            : { totp: true, passkey: false },
          userPreview: data.userPreview,
        };
      }
      await finalizeAuthenticatedSession(data);
      return { requiresTwoFactor: false as const };
    } catch (err: any) {
      const msg = err?.message || 'Unable to sign in';
      setConnectionError(msg);
      notify({ kind: 'error', title: 'Sign-in failed', body: msg, skipInbox: true });
      return { requiresTwoFactor: false as const };
    } finally {
      setIsConnecting(false);
    }
  };

  const completeAdminPasswordChange = async (
    challengeToken: string,
    newPassword: string,
    confirmPassword: string
  ): Promise<AdminPasswordChangeResult> => {
    const res = await fetch('/api/auth/admin-onboarding/change-password', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(null, true),
      body: JSON.stringify({ challengeToken, newPassword, confirmPassword }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Could not update password.');
    }
    if (data.step === 'SETUP_2FA') {
      return {
        nextStep: 'SETUP_2FA',
        challengeToken: String(data.challengeToken),
        secret: String(data.secret || ''),
        otpauthUri: String(data.otpauthUri || ''),
        qrDataUrl: String(data.qrDataUrl || ''),
      };
    }
    if (data.step === 'VERIFY_2FA') {
      return {
        nextStep: 'VERIFY_2FA',
        challengeToken: String(data.challengeToken),
        methods: data.methods
          ? { totp: Boolean(data.methods.totp), passkey: Boolean(data.methods.passkey) }
          : { totp: true, passkey: false },
      };
    }
    await finalizeAuthenticatedSession(data, { body: 'Password updated. Welcome to ChezaDM Admin.' });
    return { nextStep: 'COMPLETE' };
  };

  const completeAdminTwoFactorSetup = async (challengeToken: string, code: string) => {
    const res = await fetch('/api/auth/admin-onboarding/verify-2fa', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(null, true),
      body: JSON.stringify({ challengeToken, code: code.trim() }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Invalid 6-digit code.');
    }
    return {
      backupCodes: Array.isArray(data.backupCodes) ? (data.backupCodes as string[]) : [],
      sessionPayload: data as Record<string, unknown>,
    };
  };

  const finalizePendingAdminSession = async (sessionPayload: Record<string, unknown>) => {
    await finalizeAuthenticatedSession(sessionPayload, {
      body: '2FA enabled. Redirecting to ChezaDM Admin.',
    });
  };

  const completeTwoFactorLogin = async (challengeToken: string, code: string) => {
    setIsConnecting(true);
    setConnectionError(null);
    try {
      const res = await fetch('/api/auth/2fa/verify-login', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(null, true),
        body: JSON.stringify({ challengeToken, code: code.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Invalid authenticator or backup code.');
      }
      await finalizeAuthenticatedSession(data, {
        body: data.usedBackupCode
          ? 'Signed in with a backup code. Remember to save a fresh set in Settings.'
          : 'Two-factor verification complete.',
      });
    } catch (err: any) {
      const msg = err?.message || 'Verification failed.';
      setConnectionError(msg);
      throw err;
    } finally {
      setIsConnecting(false);
    }
  };

  const completeStepUpPasskey = async (challengeToken: string) => {
    setIsConnecting(true);
    setConnectionError(null);
    try {
      const { startAuthentication } = await import('@simplewebauthn/browser');
      const optRes = await fetch('/api/auth/step-up/passkey/options', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(null, true),
        body: JSON.stringify({ challengeToken }),
      });
      const optData = await optRes.json().catch(() => ({}));
      if (!optRes.ok || !optData.options || !optData.challengeId) {
        throw new Error(optData.error || 'Passkey verification is unavailable.');
      }
      const assertion = await startAuthentication({ optionsJSON: optData.options });
      const verifyRes = await fetch('/api/auth/step-up/passkey/verify', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(null, true),
        body: JSON.stringify({
          challengeToken,
          challengeId: optData.challengeId,
          response: assertion,
        }),
      });
      const verifyData = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok) {
        throw new Error(verifyData.error || 'Passkey verification failed.');
      }
      await finalizeAuthenticatedSession(verifyData, {
        body: 'Identity verified with your passkey.',
      });
    } catch (err: any) {
      const msg = err?.message || 'Passkey verification failed.';
      setConnectionError(msg);
      throw err;
    } finally {
      setIsConnecting(false);
    }
  };

  const completeOAuthTicket = async (ticket: string) => {
    setIsConnecting(true);
    setConnectionError(null);
    try {
      const res = await fetch('/api/auth/oauth/exchange', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(null, true),
        body: JSON.stringify({ ticket }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not complete sign-in.');
      }
      const providerLabel = data.provider === 'github' ? 'GitHub' : 'Google';
      await finalizeAuthenticatedSession(data, {
        welcomeNew: Boolean(data.isNewUser),
        title: data.isNewUser ? `Karibu, ${data.user.name}` : `Welcome back, ${data.user.name}`,
        body: `Signed in with ${providerLabel}.`,
      });
    } catch (err: any) {
      const msg = err?.message || 'OAuth sign-in failed.';
      setConnectionError(msg);
      notify({ kind: 'error', title: 'Sign-in failed', body: msg, skipInbox: true });
      throw err;
    } finally {
      setIsConnecting(false);
    }
  };

  const signInWithPasskey = async () => {
    setIsConnecting(true);
    setConnectionError(null);
    try {
      const { startAuthentication } = await import('@simplewebauthn/browser');
      const optRes = await fetch('/api/auth/passkey/login/options', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(null, true),
      });
      const optData = await optRes.json().catch(() => ({}));
      if (!optRes.ok || !optData.options || !optData.challengeId) {
        throw new Error(optData.error || 'Passkey sign-in is unavailable right now.');
      }
      const assertion = await startAuthentication({ optionsJSON: optData.options });
      const verifyRes = await fetch('/api/auth/passkey/login/verify', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(null, true),
        body: JSON.stringify({
          challengeId: optData.challengeId,
          response: assertion,
        }),
      });
      const verifyData = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok) {
        throw new Error(verifyData.error || 'Passkey verification failed.');
      }
      await finalizeAuthenticatedSession(verifyData, {
        body: 'Signed in securely with your passkey.',
      });
    } catch (err: any) {
      if (err?.name === 'NotAllowedError') {
        const msg = 'Passkey prompt was cancelled.';
        setConnectionError(msg);
        throw new Error(msg);
      }
      const msg = err?.message || 'Passkey sign-in failed.';
      setConnectionError(msg);
      notify({ kind: 'error', title: 'Passkey sign-in failed', body: msg, skipInbox: true });
      throw err;
    } finally {
      setIsConnecting(false);
    }
  };

  const refreshCurrentUser = async () => {
    const res = await fetch('/api/auth/me', {
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current),
    });
    if (!res.ok) return;
    const data = await res.json().catch(() => null);
    if (data?.user) {
      currentUserRef.current = data.user;
      setCurrentUser(data.user);
    }
  };

  const requestPasswordResetOtp = async (email: string, turnstileToken?: string) => {
    const res = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(null, true),
      body: JSON.stringify({
        email: email.trim(),
        ...(turnstileToken ? { turnstileToken } : {}),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err: any = new Error(data.error || 'Could not send verification code.');
      if (typeof data.retryAfterSec === 'number') {
        err.retryAfterSec = data.retryAfterSec;
      }
      throw err;
    }
    return {
      cooldownSec: typeof data.cooldownSec === 'number' ? data.cooldownSec : 45,
      expiresInMinutes: typeof data.expiresInMinutes === 'number' ? data.expiresInMinutes : 10,
      message:
        data.message ||
        'If an account with that email exists, a 6-digit verification code has been sent.',
    };
  };

  const verifyPasswordResetOtpCode = async (email: string, otp: string) => {
    const res = await fetch('/api/auth/forgot-password/verify', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(null, true),
      body: JSON.stringify({ email: email.trim(), otp: otp.trim() }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err: any = new Error(data.error || 'Verification code could not be verified.');
      err.code = data.code;
      throw err;
    }
  };

  const resetPasswordWithOtp = async (email: string, otp: string, newPassword: string) => {
    const res = await fetch('/api/auth/reset-password', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(null, true),
      body: JSON.stringify({
        email: email.trim(),
        otp: otp.trim(),
        newPassword,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err: any = new Error(data.error || 'Could not reset password.');
      err.code = data.code;
      throw err;
    }
    authTokenRef.current = data.token || null;
    currentUserRef.current = data.user;
    currentUserIdRef.current = data.user.id;
    setAuthToken(data.token || null);
    setCurrentUser(data.user);
    if (data.theme) setTheme(data.theme);
    if (typeof data.chatBg === 'string') setChatBgState(data.chatBg);
    await fetchRecentRooms(data.token || null);
    notify({
      kind: 'success',
      title: 'Password updated',
      body: `Signed in as ${data.user.name}.`,
      skipInbox: true,
    });
  };

  const upgradeAccount = async (input: UpgradeAccountInput) => {
    if (!currentUser) return;
    const res = await fetch('/api/auth/upgrade', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authToken, true),
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) {
      const msg = data.error || 'Could not upgrade account';
      notify({ kind: 'error', title: 'Upgrade failed', body: msg, skipInbox: true });
      throw new Error(msg);
    }
    currentUserRef.current = data.user;
    currentUserIdRef.current = data.user.id;
    setCurrentUser(data.user);
    if (data.theme) setTheme(data.theme);
    if (typeof data.chatBg === 'string') setChatBgState(data.chatBg);
    notify({
      kind: 'success',
      title: 'Profile saved',
      body: `Account @${data.user.username} is now permanently saved.`,
      skipInbox: true,
    });
  };

  const login = async (name: string, avatarUrl?: string, turnstileToken?: string) => {
    setIsConnecting(true);
    setConnectionError(null);
    try {
      const res = await fetch('/api/auth/session', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(null, true),
        body: JSON.stringify({
          name,
          avatarUrl,
          ...(turnstileToken ? { turnstileToken } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to sign in');
      }
      authTokenRef.current = data.token || null;
      currentUserRef.current = data.user;
      currentUserIdRef.current = data.user.id;
      setAuthToken(data.token || null);
      setCurrentUser(data.user);
      if (data.theme) setTheme(data.theme);
      if (typeof data.chatBg === 'string') setChatBgState(data.chatBg);
      await fetchRecentRooms(data.token || null);
      notify({
        kind: 'success',
        title: `Welcome, ${data.user.name}`,
        body: 'Guest session ready. You can save your profile in Settings anytime.',
        skipInbox: true,
      });
    } catch (err: any) {
      const msg = err?.message || 'Unable to connect to server';
      setConnectionError(msg);
      notify({ kind: 'error', title: 'Sign-in failed', body: msg, skipInbox: true });
    } finally {
      setIsConnecting(false);
    }
  };

  const logout = async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(authToken),
      });
    } catch {
      // ignore network error on logout
    }
    roomCacheRef.current.clear();
    prefetchInFlightRef.current.clear();
    syncInFlightByRoomRef.current.clear();
    lastAutoSyncAtRef.current.clear();
    targetRoomIdRef.current = null;
    setLoadingRoomId(null);
    setJoiningRoomCode(null);
    authTokenRef.current = null;
    currentUserRef.current = null;
    currentUserIdRef.current = null;
    setAuthToken(null);
    setCurrentUser(null);
    setCurrentRoom(null);
    setRecentRooms([]);
    setFriends([]);
    setBlockedUserIds([]);
    setIncomingFriendRequests([]);
    setOutgoingFriendRequests([]);
    setCommunityUsers([]);
    setCommunityTotalCount(0);
    setCommunityHasMore(false);
    communityLoadedRef.current = false;
    lastCommunityQueryRef.current = '';
    setStarredMessages([]);
    setDraftsByRoom({});
    setWelcomeUser(null);
    setRequestedHomeTab(null);
    setBroadcastRooms([]);
    setJoinRequests([]);
    setPendingPermissionRoom(null);
    setUnreadByRoom({});
    setMessages([]);
    setReadReceipts([]);
    setRoomMembers([]);
    setResources([]);
    onlineUsersRef.current = [];
    setOnlineUsers([]);
    typingTimersRef.current.forEach((tid) => window.clearTimeout(tid));
    typingTimersRef.current.clear();
    setTypingByRoom({});
    setActiveCall(null);
    setActiveCallMinimized(false);
    setIncomingCall(null);
    setCallLogs([]);
    setUnseenMissedCalls(0);
    setConnectionError(null);
    setWallet(null);
    setWalletTransactions([]);
    setMonetization(null);
    resetChangelogSessionEvaluation();
  };

  const markChangelogSeenOnServer = useCallback((changelogId: string) => {
    const cleanId = String(changelogId || '').trim();
    if (!cleanId || !currentUserRef.current) return;
    if (currentUserRef.current.seenChangelogId === cleanId) return;
    currentUserRef.current = { ...currentUserRef.current, seenChangelogId: cleanId };
    setCurrentUser((prev) => (prev ? { ...prev, seenChangelogId: cleanId } : prev));
    fetch('/api/users/me', {
      method: 'PATCH',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify({ seenChangelogId: cleanId }),
    }).catch(() => {});
  }, []);

  const updateUser = async (updates: Partial<User>) => {
    if (!currentUser) return;
    const prevUser = currentUser;
    const optimistic = { ...currentUser, ...updates };
    setCurrentUser(optimistic);
    try {
      const res = await fetch('/api/users/me', {
        method: 'PATCH',
        credentials: 'include',
        headers: buildAuthHeaders(authToken, true),
        body: JSON.stringify(updates),
      });
      if (res.ok) {
        const data = await res.json();
        currentUserRef.current = data.user;
        setCurrentUser(data.user);
      } else {
        setCurrentUser(prevUser);
        const errData = await res.json().catch(() => ({}));
        const msg = errData.error || 'Could not save changes';
        notify({ kind: 'error', title: 'Profile update failed', body: msg });
        throw new Error(msg);
      }
    } catch (err: any) {
      setCurrentUser(prevUser);
      if (err?.message && err.message !== 'Failed to fetch') {
        throw err;
      }
      notify({ kind: 'error', title: 'Profile update failed', body: 'Network error saving changes' });
      throw new Error('Network error saving changes');
    }
  };

  const setAppTheme = (t: ThemeType) => {
    setTheme(t);
    if (currentUser) {
      fetch('/api/users/me', {
        method: 'PATCH',
        credentials: 'include',
        headers: buildAuthHeaders(authToken, true),
        body: JSON.stringify({ theme: t }),
      }).catch(() => {});
    }
  };

  const setAccentTheme = (nextAccent: string) => {
    setAccentColorState(nextAccent);
    try {
      localStorage.setItem('cheza_accent_theme', nextAccent);
    } catch {
      // ignore storage errors
    }
  };

  const setChatBg = async (url: string) => {
    const previousBg = chatBg;
    setChatBgState(url);
    setCurrentUser((prev) => (prev ? { ...prev, chatBg: url } : prev));
    if (!currentUser) return;

    const res = await fetch('/api/users/me', {
      method: 'PATCH',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify({ chatBg: url }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setChatBgState(previousBg);
      setCurrentUser((prev) => (prev ? { ...prev, chatBg: previousBg } : prev));
      throw new Error(data.error || 'Could not update chat theme');
    }
    const persistedBg = typeof data.chatBg === 'string' ? data.chatBg : url;
    setChatBgState(persistedBg);
    setCurrentUser((prev) => (prev ? { ...prev, chatBg: persistedBg } : prev));
    if (persistedBg.startsWith('video:')) {
      notify({
        kind: 'success',
        title: 'Video chat theme active',
        body: 'Applied across your chats unless a chat has its own wallpaper.',
        skipInbox: true,
      });
    } else if (persistedBg.startsWith('image:')) {
      notify({
        kind: 'success',
        title: 'Picture chat theme active',
        body: 'Applied across your chats unless a chat has its own wallpaper.',
        skipInbox: true,
      });
    }
  };

  const patchRoomPref = async (
    roomId: string,
    updates: {
      isPinned?: boolean;
      isMuted?: boolean;
      theme?: ThemeType | '';
      accentColor?: string;
      wallpaper?: string;
    }
  ) => {
    const cleanId = roomId.trim().toUpperCase();
    if (!currentUser || !cleanId) return;

    const applyUpdate = (r: Room): Room => ({
      ...r,
      isPinned: typeof updates.isPinned === 'boolean' ? updates.isPinned : r.isPinned,
      isMuted: typeof updates.isMuted === 'boolean' ? updates.isMuted : r.isMuted,
      theme:
        typeof updates.theme === 'string'
          ? updates.theme
            ? (updates.theme as ThemeType)
            : undefined
          : r.theme,
      accentColor:
        typeof updates.accentColor === 'string'
          ? updates.accentColor || undefined
          : r.accentColor,
      wallpaper:
        typeof updates.wallpaper === 'string' ? updates.wallpaper || undefined : r.wallpaper,
    });

    setRecentRooms((prev) => prev.map((r) => (r.id === cleanId ? applyUpdate(r) : r)));
    setCurrentRoom((prev) => (prev && prev.id === cleanId ? applyUpdate(prev) : prev));
    const cached = roomCacheRef.current.get(cleanId);
    if (cached) {
      roomCacheRef.current.set(cleanId, { ...cached, room: applyUpdate(cached.room) });
    }

    const res = await fetch(`/api/rooms/${encodeURIComponent(cleanId)}/prefs`, {
      method: 'PATCH',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify(updates),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Could not update chat preference');
    }
    if (data.prefs) {
      const syncServerPrefs = (r: Room): Room => ({
        ...r,
        isPinned: Boolean(data.prefs.isPinned),
        isMuted: Boolean(data.prefs.isMuted),
        theme: data.prefs.theme ? (data.prefs.theme as ThemeType) : undefined,
        accentColor: data.prefs.accentColor || undefined,
        wallpaper: data.prefs.wallpaper || undefined,
      });
      setRecentRooms((prev) => prev.map((r) => (r.id === cleanId ? syncServerPrefs(r) : r)));
      setCurrentRoom((prev) => (prev && prev.id === cleanId ? syncServerPrefs(prev) : prev));
      const nextCached = roomCacheRef.current.get(cleanId);
      if (nextCached) {
        roomCacheRef.current.set(cleanId, {
          ...nextCached,
          room: syncServerPrefs(nextCached.room),
        });
      }
    }
  };

  const togglePinRoom = async (roomId: string) => {
    const existing =
      recentRoomsRef.current.find((r) => r.id === roomId) ||
      (currentRoom?.id === roomId ? currentRoom : undefined);
    const nextPinned = !Boolean(existing?.isPinned);
    await patchRoomPref(roomId, { isPinned: nextPinned });
    notify({
      kind: 'success',
      title: nextPinned ? 'Chat pinned' : 'Chat unpinned',
      body: nextPinned ? 'Pinned to top strip for instant access.' : 'Removed from pinned strip.',
      skipInbox: true,
    });
  };

  const toggleMuteRoom = async (roomId: string) => {
    const existing =
      recentRoomsRef.current.find((r) => r.id === roomId) ||
      (currentRoom?.id === roomId ? currentRoom : undefined);
    const nextMuted = !Boolean(existing?.isMuted);
    await patchRoomPref(roomId, { isMuted: nextMuted });
    notify({
      kind: 'info',
      title: nextMuted ? 'Notifications muted' : 'Notifications restored',
      body: nextMuted ? 'New messages in this chat will stay silent.' : 'Alerts enabled for this chat.',
      skipInbox: true,
    });
  };

  const extendRoomExpiry = async (roomId: string) => {
    const cleanId = roomId.trim().toUpperCase();
    if (!currentUser || !cleanId) return;
    const res = await fetch(`/api/rooms/${encodeURIComponent(cleanId)}/extend`, {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Could not extend expiry');
    }
    const nextExpiresAt = data.room?.expiresAt || Date.now() + 48 * 60 * 60 * 1000;
    setRecentRooms((prev) =>
      prev.map((r) => (r.id === cleanId ? { ...r, expiresAt: nextExpiresAt } : r))
    );
    setCurrentRoom((prev) =>
      prev && prev.id === cleanId ? { ...prev, expiresAt: nextExpiresAt } : prev
    );
    const cached = roomCacheRef.current.get(cleanId);
    if (cached) {
      roomCacheRef.current.set(cleanId, {
        ...cached,
        room: { ...cached.room, expiresAt: nextExpiresAt },
      });
    }
    notify({
      kind: 'success',
      title: 'Timer reset to 48h',
      body: 'This conversation now stays active for another 48 hours.',
      skipInbox: true,
    });
  };

  const markRoomAsReadById = async (roomId: string) => {
    const cleanId = roomId.trim().toUpperCase();
    if (!currentUser || !cleanId) return;
    setUnreadByRoom((prev) => {
      if (!prev[cleanId]) return prev;
      const next = { ...prev };
      delete next[cleanId];
      return next;
    });
    setRecentRooms((prev) =>
      prev.map((r) => (r.id === cleanId ? { ...r, unreadCount: 0 } : r))
    );
    await fetch(`/api/rooms/${encodeURIComponent(cleanId)}/mark-read`, {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify({}),
    });
  };

  const markRoomAsUnreadById = async (roomId: string) => {
    const cleanId = roomId.trim().toUpperCase();
    if (!currentUser || !cleanId) return;
    const res = await fetch(`/api/rooms/${encodeURIComponent(cleanId)}/mark-unread`, {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      const nextCount = typeof data.unreadCount === 'number' && data.unreadCount > 0 ? data.unreadCount : 1;
      setUnreadByRoom((prev) => ({ ...prev, [cleanId]: nextCount }));
      setRecentRooms((prev) =>
        prev.map((r) => (r.id === cleanId ? { ...r, unreadCount: nextCount } : r))
      );
    }
  };

  const updateRoomAppearance = async (
    roomId: string,
    updates: { theme?: ThemeType | ''; accentColor?: string; wallpaper?: string }
  ) => {
    await patchRoomPref(roomId, updates);
    notify({
      kind: 'success',
      title: 'Chat theme updated',
      body: 'Applied custom look for this conversation.',
      skipInbox: true,
    });
  };

  const updateRoomSharedTheme = async (
    roomId: string,
    updates: {
      theme?: ThemeType | '';
      accentColor?: string;
      wallpaper?: string;
      preserveCallerPrefs?: boolean;
    }
  ) => {
    const cleanId = roomId.trim().toUpperCase();
    const res = await fetch(`/api/rooms/${encodeURIComponent(cleanId)}/shared-theme`, {
      method: 'PATCH',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify(updates),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.room) {
      throw new Error(data.error || 'Could not update shared chat theme');
    }
    const updatedRoom = reconcileRoomPresence(data.room as Room);
    const clearPersonal = Boolean(data.clearPersonalTheme);

    const mergeSharedRoom = (prev: Room): Room => ({
      ...prev,
      ...updatedRoom,
      isPinned: prev.isPinned,
      isMuted: prev.isMuted,
      theme: clearPersonal ? undefined : updatedRoom.theme ?? prev.theme,
      accentColor: clearPersonal ? undefined : updatedRoom.accentColor ?? prev.accentColor,
      wallpaper: clearPersonal ? undefined : updatedRoom.wallpaper ?? prev.wallpaper,
      lastMessage: updatedRoom.lastMessage ?? prev.lastMessage ?? null,
    });

    setCurrentRoom((prev) => (prev && prev.id === cleanId ? mergeSharedRoom(prev) : prev));
    setRecentRooms((prev) => prev.map((r) => (r.id === cleanId ? mergeSharedRoom(r) : r)));
    const cached = roomCacheRef.current.get(cleanId);
    if (cached) {
      roomCacheRef.current.set(cleanId, {
        ...cached,
        room: mergeSharedRoom(cached.room),
      });
    }

    const hasShared = Boolean(
      updatedRoom.sharedTheme || updatedRoom.sharedAccentColor || updatedRoom.sharedWallpaper
    );
    notify({
      kind: 'success',
      title: hasShared
        ? updatedRoom.isDirect
          ? 'Shared DM theme active'
          : 'Group theme updated'
        : 'Shared theme turned off',
      body: hasShared
        ? updatedRoom.isDirect
          ? 'Both of you now see this chat theme.'
          : 'Everyone in this group now sees this theme.'
        : 'Restored personal or default chat appearance.',
      skipInbox: true,
    });
  };

  const setRoomMemberAdmin = async (
    roomId: string,
    targetUserId: string,
    isAdmin: boolean
  ) => {
    const cleanId = roomId.trim().toUpperCase();
    const res = await fetch(
      `/api/rooms/${encodeURIComponent(cleanId)}/members/${encodeURIComponent(targetUserId)}/admin`,
      {
        method: 'PATCH',
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current, true),
        body: JSON.stringify({ isAdmin }),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.room) {
      throw new Error(data.error || 'Could not update admin role');
    }

    const updatedRoom = reconcileRoomPresence(data.room as Room);
    const nextMembers = Array.isArray(data.members)
      ? (data.members as RoomMemberSummary[])
      : undefined;

    setCurrentRoom((prev) =>
      prev && prev.id === cleanId
        ? {
            ...prev,
            adminIds: updatedRoom.adminIds,
            creatorName: updatedRoom.creatorName ?? prev.creatorName,
          }
        : prev
    );
    setRecentRooms((prev) =>
      prev.map((r) => (r.id === cleanId ? { ...r, adminIds: updatedRoom.adminIds } : r))
    );
    if (nextMembers && currentRoomIdRef.current === cleanId) {
      setRoomMembers(nextMembers);
    }
    const cached = roomCacheRef.current.get(cleanId);
    if (cached) {
      roomCacheRef.current.set(cleanId, {
        ...cached,
        room: { ...cached.room, adminIds: updatedRoom.adminIds },
        members: nextMembers ?? cached.members,
      });
    }

    notify({
      kind: 'success',
      title: isAdmin ? 'Member promoted to admin' : 'Admin role removed',
      body: isAdmin
        ? 'They can now manage group settings and set the group theme.'
        : 'Updated group member permissions.',
      skipInbox: true,
    });
  };

  const fetchPeekMessages = async (roomId: string): Promise<Message[]> => {
    const cleanId = roomId.trim().toUpperCase();
    if (!cleanId) return [];
    const cached = roomCacheRef.current.get(cleanId);
    if (cached && cached.messages.length > 0 && Date.now() - cached.cachedAt < 25_000) {
      const slice = cached.messages.filter((m) => !m.isDeleted).slice(-6);
      return decryptMessagesBatch(slice, cleanId, cached.room);
    }
    const res = await fetch(`/api/rooms/${encodeURIComponent(cleanId)}`, {
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(data.messages)) {
      return cached ? cached.messages.filter((m) => !m.isDeleted).slice(-6) : [];
    }
    const roomObj = data.room ? reconcileRoomPresence(data.room as Room) : cached?.room;
    const msgs = await decryptMessagesBatch(data.messages as Message[], cleanId, roomObj);
    if (roomObj) {
      roomCacheRef.current.set(cleanId, {
        room: await decryptRoomSummary(roomObj),
        messages: msgs,
        resources: Array.isArray(data.resources) ? data.resources : [],
        joinRequests: cached?.joinRequests || [],
        readReceipts: cached?.readReceipts || [],
        members: cached?.members || [],
        onlineUsers: cached?.onlineUsers || [],
        cachedAt: Date.now(),
      });
    }
    return msgs.filter((m) => !m.isDeleted).slice(-6);
  };

  const quickReplyToRoom = async (
    roomId: string,
    content: string,
    extraMeta?: MessageMeta | null
  ): Promise<Message> => {
    const cleanId = roomId.trim().toUpperCase();
    const plainText = content.trim();
    const targetRoom =
      recentRoomsRef.current.find((r) => r.id === cleanId) || roomCacheRef.current.get(cleanId)?.room;
    const peerKey = targetRoom?.isDirect ? targetRoom.directParticipant?.e2eePublicKey : undefined;
    const bundle = e2eeBundleRef.current;

    let wireContent = plainText;
    let wireMeta: MessageMeta | null = extraMeta ? { ...extraMeta } : null;
    let encryptedLocally = false;
    if (targetRoom?.isDirect && peerKey && bundle && isE2eeSupported()) {
      wireContent = await encryptTextForDirectRoom({
        plaintext: plainText,
        roomId: cleanId,
        senderBundle: bundle,
        peerPublicKey: peerKey,
        peerFingerprint: targetRoom.directParticipant?.e2eeKeyFingerprint,
      });
      if (extraMeta?.momentReply) {
        const e2eeEnvelope = await buildEncryptedMomentReplyEnvelope({
          momentReply: extraMeta.momentReply,
          roomId: cleanId,
          senderBundle: bundle,
          peerPublicKey: peerKey,
          peerFingerprint: targetRoom.directParticipant?.e2eeKeyFingerprint,
        });
        wireMeta = { e2ee: e2eeEnvelope };
      }
      encryptedLocally = true;
    }

    const res = await fetch(`/api/rooms/${encodeURIComponent(cleanId)}/messages`, {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify({
        content: wireContent,
        messageType: 'TEXT',
        ...(wireMeta ? { meta: wireMeta } : {}),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.message) {
      throw new Error(data.error || 'Could not send quick reply');
    }
    const rawSaved = data.message as Message;
    const saved: Message = encryptedLocally
      ? {
          ...rawSaved,
          content: plainText,
          meta: extraMeta?.momentReply
            ? { ...(rawSaved.meta || {}), momentReply: extraMeta.momentReply }
            : rawSaved.meta,
          e2eeEncrypted: true,
        }
      : await decryptMessageItem(rawSaved, cleanId, peerKey);
    const summary = toRoomLastMessage(saved);
    setRecentRooms((prev) =>
      sortRoomsByActivity(
        prev.map((r) => (r.id === cleanId ? { ...r, lastMessage: summary, unreadCount: 0 } : r))
      )
    );
    const cached = roomCacheRef.current.get(cleanId);
    if (cached) {
      roomCacheRef.current.set(cleanId, {
        ...cached,
        messages: cached.messages.some((m) => m.id === saved.id)
          ? cached.messages
          : [...cached.messages, saved],
        room: { ...cached.room, lastMessage: summary, unreadCount: 0 },
        cachedAt: Date.now(),
      });
    }
    if (currentRoomIdRef.current === cleanId) {
      setMessages((prev) => (prev.some((m) => m.id === saved.id) ? prev : [...prev, saved]));
    }
    return saved;
  };

  const refreshWallet = useCallback(async (): Promise<WalletSummary | null> => {
    if (!currentUserIdRef.current || currentUserRef.current?.isAnonymous) {
      setWallet(null);
      setWalletTransactions([]);
      return null;
    }
    setWalletLoading(true);
    try {
      const res = await fetch('/api/wallet', {
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current, false),
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not load wallet.');
      }
      const nextWallet = (data.wallet || null) as WalletSummary | null;
      const nextTxs = Array.isArray(data.transactions)
        ? (data.transactions as WalletTransactionItem[])
        : [];
      setWallet(nextWallet);
      setWalletTransactions(nextTxs);
      return nextWallet;
    } finally {
      setWalletLoading(false);
    }
  }, []);

  const initializeTip = async (
    recipientId: string,
    amountKes: number,
    note?: string,
    roomId?: string,
    options?: { phone?: string; method?: 'STK_PUSH' | 'CHECKOUT' }
  ) => {
    const res = await fetch('/api/tips/initialize', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify({
        recipientId,
        amountKes,
        note,
        roomId,
        phone: options?.phone,
        method: options?.method,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Could not start tip');
    }
    if (data.status === 'SUCCESS' && data.wallet) {
      setWallet(data.wallet as WalletSummary);
      refreshWallet().catch(() => {});
    }
    return data as {
      configured: boolean;
      mode?: 'STK_PUSH' | 'CHECKOUT';
      status?: 'SUCCESS' | 'PENDING';
      authorizationUrl?: string;
      accessCode?: string;
      reference?: string;
      amountKes: number;
      recipientName: string;
      roomId?: string;
      phone?: string;
      chargeStatus?: string;
      displayText?: string;
      message?: string;
      wallet?: WalletSummary;
    };
  };

  const sendTipFromWallet = async (
    recipientId: string,
    amountKes: number,
    note?: string,
    roomId?: string
  ) => {
    const res = await fetch('/api/tips/send-from-wallet', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify({ recipientId, amountKes, note, roomId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Could not send wallet tip');
    }
    if (data.wallet) {
      setWallet(data.wallet as WalletSummary);
    }
    refreshWallet().catch(() => {});
    return data as {
      reference: string;
      amountKes: number;
      recipientName: string;
      wallet: WalletSummary;
    };
  };

  const applyPurchaseRoomUpdate = useCallback((updatedRoom?: Room | null) => {
    if (!updatedRoom?.id) return;
    const cleanId = updatedRoom.id;
    const enriched = reconcileRoomPresence(updatedRoom);
    setRecentRooms((prev) =>
      prev.map((r) => (r.id === cleanId ? { ...r, ...enriched, expiresAt: enriched.expiresAt } : r))
    );
    setCurrentRoom((prev) =>
      prev && prev.id === cleanId ? { ...prev, ...enriched, expiresAt: enriched.expiresAt } : prev
    );
    const cached = roomCacheRef.current.get(cleanId);
    if (cached) {
      roomCacheRef.current.set(cleanId, {
        ...cached,
        room: { ...cached.room, ...enriched, expiresAt: enriched.expiresAt },
      });
    }
  }, [reconcileRoomPresence]);

  const refreshMonetization = useCallback(async (): Promise<MonetizationStatus | null> => {
    if (!currentUserIdRef.current) {
      setMonetization(null);
      return null;
    }
    try {
      const res = await fetch('/api/monetization/status', {
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current, false),
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return null;
      const status = data as MonetizationStatus;
      setMonetization(status);
      return status;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    refreshMonetizationRef.current = refreshMonetization;
  }, [refreshMonetization]);

  const purchaseMonetizationItem = useCallback(
    async (input: {
      itemType: MonetizationItemType;
      itemId: string;
      paymentMethod?: MonetizationPaymentMethod;
      phone?: string;
      roomId?: string;
    }): Promise<MonetizationPurchaseResponse> => {
      const res = await fetch('/api/monetization/purchase', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current, true),
        body: JSON.stringify(input),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not complete purchase');
      }
      if (data.wallet) {
        setWallet(data.wallet as WalletSummary);
      }
      if (data.user && data.user.id === currentUserIdRef.current) {
        const merged = { ...(currentUserRef.current || {}), ...data.user } as User;
        currentUserRef.current = merged;
        setCurrentUser(merged);
      }
      if (data.monetization) {
        setMonetization(data.monetization as MonetizationStatus);
      } else if (data.status === 'COMPLETED') {
        refreshMonetization().catch(() => {});
      }
      if (data.room) {
        applyPurchaseRoomUpdate(data.room as Room);
      }
      if (data.status === 'COMPLETED') {
        refreshWallet().catch(() => {});
      }
      return data as MonetizationPurchaseResponse;
    },
    [applyPurchaseRoomUpdate, refreshMonetization, refreshWallet]
  );

  const verifyPaystackPayment = useCallback(
    async (reference: string) => {
      const res = await fetch('/api/payments/paystack/verify', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current, true),
        body: JSON.stringify({ reference }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not verify Paystack payment');
      }
      if (data.wallet) {
        setWallet(data.wallet as WalletSummary);
      }
      if (data.user && data.user.id === currentUserIdRef.current) {
        const merged = { ...(currentUserRef.current || {}), ...data.user } as User;
        currentUserRef.current = merged;
        setCurrentUser(merged);
      }
      if (data.monetization) {
        setMonetization(data.monetization as MonetizationStatus);
      }
      if (data.room) {
        applyPurchaseRoomUpdate(data.room as Room);
      }
      if (data.status === 'SUCCESS') {
        refreshWallet().catch(() => {});
        if (data.kind === 'PURCHASE' && !data.monetization) {
          refreshMonetization().catch(() => {});
        }
      }
      return data as {
        status: 'SUCCESS' | 'PENDING' | 'FAILED';
        alreadyCredited?: boolean;
        kind?: 'TIP' | 'TOPUP' | 'PURCHASE';
        itemType?: MonetizationItemType;
        itemId?: string;
        reference?: string;
        amountKes?: number;
        recipientName?: string;
        message?: string;
        wallet?: WalletSummary;
        user?: User;
        monetization?: MonetizationStatus;
        room?: Room;
      };
    },
    [applyPurchaseRoomUpdate, refreshMonetization, refreshWallet]
  );

  const initializeWalletTopup = async (
    amountKes: number,
    options?: { phone?: string; method?: 'STK_PUSH' | 'CHECKOUT' }
  ) => {
    const res = await fetch('/api/wallet/topup/initialize', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify({
        amountKes,
        phone: options?.phone,
        method: options?.method,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Could not start wallet top-up');
    }
    if (data.status === 'SUCCESS' && data.wallet) {
      setWallet(data.wallet as WalletSummary);
      refreshWallet().catch(() => {});
    }
    return data as {
      configured: boolean;
      mode?: 'STK_PUSH' | 'CHECKOUT';
      status?: 'SUCCESS' | 'PENDING';
      authorizationUrl?: string;
      reference?: string;
      amountKes: number;
      phone?: string;
      chargeStatus?: string;
      displayText?: string;
      message?: string;
      wallet?: WalletSummary;
    };
  };

  const listPaystackBanks = async (): Promise<PaystackBankOption[]> => {
    const res = await fetch('/api/payments/paystack/banks', {
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, false),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Could not load Kenya banks');
    }
    return Array.isArray(data.banks) ? (data.banks as PaystackBankOption[]) : [];
  };

  const saveWalletPayoutSettings = async (input: {
    method: WalletPayoutMethod;
    accountName: string;
    accountNumber: string;
    bankCode: string;
  }): Promise<WalletSummary> => {
    const res = await fetch('/api/wallet/payout-settings', {
      method: 'PUT',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.wallet) {
      throw new Error(data.error || 'Could not save payout details');
    }
    setWallet(data.wallet as WalletSummary);
    return data.wallet as WalletSummary;
  };

  const withdrawWalletFunds = async (amountKes: number) => {
    const res = await fetch('/api/wallet/withdraw', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify({ amountKes }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Withdrawal could not be processed');
    }
    if (data.wallet) {
      setWallet(data.wallet as WalletSummary);
    }
    if (Array.isArray(data.transactions)) {
      setWalletTransactions(data.transactions as WalletTransactionItem[]);
    } else {
      refreshWallet().catch(() => {});
    }
    return data as {
      ok: boolean;
      reference: string;
      status: string;
      wallet: WalletSummary;
    };
  };

  // Auto-verify Paystack redirect callback (?paystack_ref=... or ?reference=...)
  useEffect(() => {
    if (!currentUser?.id || currentUser.isAnonymous || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('paystack_ref') || params.get('reference') || params.get('trxref');
    if (!ref || (!ref.startsWith('CHZ_') && !params.has('trxref'))) return;

    params.delete('paystack_ref');
    params.delete('reference');
    params.delete('trxref');
    const cleanSearch = params.toString();
    const nextUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', nextUrl);

    verifyPaystackPayment(ref)
      .then((res) => {
        if (res.status === 'SUCCESS') {
          notify({
            kind: 'success',
            title:
              res.kind === 'TOPUP'
                ? 'Wallet topped up!'
                : res.kind === 'PURCHASE'
                  ? res.itemType === 'VERIFIED_BADGE'
                    ? 'ChezaDM Verified active!'
                    : res.itemType === 'ROOM_BOOST'
                      ? '7-Day Chat Boost active!'
                      : res.itemType === 'BUBBLE_STYLE'
                        ? 'Animated bubble unlocked!'
                        : 'Video theme unlocked!'
                  : 'Tip confirmed!',
            body:
              res.kind === 'TOPUP'
                ? `KES ${(res.amountKes || 0).toLocaleString()} added to your wallet.`
                : res.kind === 'PURCHASE'
                  ? res.itemType === 'VERIFIED_BADGE'
                    ? 'Your Verified badge, animated bubbles, and curated video themes are active for 30 days.'
                    : res.itemType === 'ROOM_BOOST'
                      ? 'This chat has been boosted for 7 days.'
                      : res.itemType === 'BUBBLE_STYLE'
                        ? 'Your animated chat bubble style is unlocked permanently and equipped.'
                        : 'Your selected looping theme is unlocked permanently.'
                  : `KES ${(res.amountKes || 0).toLocaleString()} tip delivered to ${
                      res.recipientName || 'recipient'
                    }.`,
          });
        } else if (res.status === 'FAILED') {
          notify({
            kind: 'error',
            title: 'Payment not completed',
            body: res.message || 'Paystack checkout was cancelled or declined.',
          });
        }
      })
      .catch(() => {});
  }, [currentUser?.id, currentUser?.isAnonymous, verifyPaystackPayment, notify]);

  const applyLocalRoomClear = useCallback((cleanId: string) => {
    if (currentRoomIdRef.current === cleanId) {
      messagesRef.current = [];
      setMessages([]);
    }
    const cached = roomCacheRef.current.get(cleanId);
    if (cached) {
      roomCacheRef.current.set(cleanId, {
        ...cached,
        messages: [],
        room: { ...cached.room, lastMessage: null, unreadCount: 0 },
        cachedAt: Date.now(),
      });
    }
    setUnreadByRoom((prev) => {
      if (!prev[cleanId]) return prev;
      const next = { ...prev };
      delete next[cleanId];
      return next;
    });
    setCurrentRoom((prev) =>
      prev && prev.id === cleanId ? { ...prev, lastMessage: null, unreadCount: 0 } : prev
    );
    setRecentRooms((prev) =>
      prev.map((r) => (r.id === cleanId ? { ...r, lastMessage: null, unreadCount: 0 } : r))
    );
  }, []);

  const blockUser = useCallback(
    async (userId: string) => {
      const targetId = userId.trim();
      if (!targetId) return;
      const res = await fetch(`/api/users/${encodeURIComponent(targetId)}/block`, {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current, true),
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not block user');
      }
      if (Array.isArray(data.blockedUserIds)) {
        setBlockedUserIds(data.blockedUserIds);
      } else {
        setBlockedUserIds((prev) => (prev.includes(targetId) ? prev : [...prev, targetId]));
      }
      notify({
        kind: 'info',
        title: 'User blocked',
        body: 'They can no longer message, call, or send you requests.',
        skipInbox: true,
      });
    },
    [notify]
  );

  const unblockUser = useCallback(
    async (userId: string) => {
      const targetId = userId.trim();
      if (!targetId) return;
      const res = await fetch(`/api/users/${encodeURIComponent(targetId)}/block`, {
        method: 'DELETE',
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not unblock user');
      }
      if (Array.isArray(data.blockedUserIds)) {
        setBlockedUserIds(data.blockedUserIds);
      } else {
        setBlockedUserIds((prev) => prev.filter((id) => id !== targetId));
      }
      notify({
        kind: 'success',
        title: 'User unblocked',
        body: 'Messaging and calls are restored.',
        skipInbox: true,
      });
    },
    [notify]
  );

  const clearChatHistory = useCallback(
    async (roomId: string) => {
      const cleanId = roomId.trim().toUpperCase();
      if (!cleanId) return;
      const res = await fetch(`/api/rooms/${encodeURIComponent(cleanId)}/clear`, {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current, true),
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not clear chat history');
      }
      applyLocalRoomClear(cleanId);
      notify({
        kind: 'info',
        title: 'Chat cleared',
        body: 'Messages in this conversation were cleared for you.',
        skipInbox: true,
      });
    },
    [applyLocalRoomClear, notify]
  );

  const reportUser = useCallback(
    async (input: {
      userId: string;
      reason: string;
      details?: string;
      roomId?: string;
      alsoBlock?: boolean;
      alsoClearChat?: boolean;
    }) => {
      const targetId = input.userId.trim();
      if (!targetId) return;
      const res = await fetch(`/api/users/${encodeURIComponent(targetId)}/report`, {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current, true),
        body: JSON.stringify({
          reason: input.reason,
          details: input.details || '',
          roomId: input.roomId,
          alsoBlock: Boolean(input.alsoBlock),
          alsoClearChat: Boolean(input.alsoClearChat),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not submit report');
      }
      if (Array.isArray(data.blockedUserIds)) {
        setBlockedUserIds(data.blockedUserIds);
      }
      if (input.alsoClearChat && input.roomId && data.clearedAt) {
        applyLocalRoomClear(input.roomId.trim().toUpperCase());
      }
      notify({
        kind: 'success',
        title: 'Report submitted',
        body: input.alsoBlock ? 'Report saved and user blocked.' : 'Thank you. Your report has been recorded.',
        skipInbox: true,
      });
    },
    [applyLocalRoomClear, notify]
  );

  const createRoom = async (type: RoomType, options?: CreateRoomOptions): Promise<Room | undefined> => {
    if (!currentUser) return undefined;
    setIsConnecting(true);
    setConnectionError(null);
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(authToken, true),
        body: JSON.stringify({
          type,
          name: options?.name?.trim() || undefined,
          isBroadcast: Boolean(options?.isBroadcast),
          requiresApproval:
            typeof options?.requiresApproval === 'boolean'
              ? options.requiresApproval
              : Boolean(options?.isBroadcast),
          allowMemberApproval: Boolean(options?.allowMemberApproval),
          broadcastNote: options?.broadcastNote?.trim() || '',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not create room');
      }
      setCurrentRoom(data.room);
      setMessages(data.messages || []);
      setReadReceipts([]);
      setRoomMembers(Array.isArray(data.members) ? data.members : []);
      setResources([]);
      setJoinRequests([]);
      setPendingPermissionRoom(null);
      setRecentRooms((prev) => [data.room, ...prev.filter((r) => r.id !== data.room.id)]);
      if (data.room.isBroadcast) {
        fetchRecentRooms(authToken);
      }
      sendWs({ type: 'JOIN_ROOM', roomId: data.room.id });
      notify({
        kind: 'success',
        title: `${data.room.name} created`,
        body: data.room.isBroadcast
          ? `Live broadcast started · Code: ${data.room.id}`
          : `Invite code: ${data.room.id}`,
        roomId: data.room.id,
        skipInbox: true,
      });
      return data.room as Room;
    } catch (err: any) {
      const msg = err?.message || 'Could not create room';
      setConnectionError(msg);
      notify({ kind: 'error', title: 'Room error', body: msg });
      return undefined;
    } finally {
      setIsConnecting(false);
    }
  };

  const joinRoom = async (roomId: string) => {
    if (!currentUser) return;
    const cleanId = roomId.trim().toUpperCase();
    if (!cleanId) return;

    setConnectionError(null);
    targetRoomIdRef.current = cleanId;

    const cached = roomCacheRef.current.get(cleanId);
    const knownInRecent = recentRoomsRef.current.find((r) => r.id === cleanId);
    const knownInBroadcast = broadcastRoomsRef.current.find((r) => r.id === cleanId);
    const knownRoom = cached?.room || knownInRecent || knownInBroadcast;
    const canOptimisticEnter = Boolean(
      cached ||
        knownInRecent ||
        (knownInBroadcast &&
          (knownInBroadcast.isMember ||
            !knownInBroadcast.requiresApproval ||
            knownInBroadcast.requestStatus === 'APPROVED'))
    );

    if (canOptimisticEnter && knownRoom) {
      setPendingPermissionRoom(null);
      setUnreadByRoom((prev) => {
        if (!prev[cleanId]) return prev;
        const next = { ...prev };
        delete next[cleanId];
        return next;
      });
      setCurrentRoom(knownRoom);

      if (cached) {
        setMessages(cached.messages);
        setReadReceipts(cached.readReceipts);
        setRoomMembers(cached.members);
        setResources(cached.resources);
        setJoinRequests(cached.joinRequests);
        onlineUsersRef.current = cached.onlineUsers;
        setOnlineUsers(cached.onlineUsers);
        setLoadingRoomId(null);
        if (knownRoom.isDirect) {
          const hasSyncIssue =
            !knownRoom.directParticipant?.e2eePublicKey ||
            cached.messages.some((m) => Boolean(m.e2eeError));
          autoSyncDirectRoomRef.current?.(cleanId, hasSyncIssue);
        }
      } else {
        setMessages([]);
        setReadReceipts([]);
        setRoomMembers([]);
        setResources([]);
        setJoinRequests([]);
        onlineUsersRef.current = [];
        setOnlineUsers([]);
        setLoadingRoomId(cleanId);
      }
    } else {
      setJoiningRoomCode(cleanId);
    }

    const joinViaHttp = async () => {
      const requestStartedAt = Date.now();
      const res = await fetch(`/api/rooms/${encodeURIComponent(cleanId)}/join`, {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current),
      });
      const data = await res.json();
      if (res.status === 403 && data.requiresPermission && data.room) {
        roomCacheRef.current.delete(cleanId);
        if (targetRoomIdRef.current === cleanId) {
          targetRoomIdRef.current = null;
          setCurrentRoom((prev) => (prev?.id === cleanId ? null : prev));
          setLoadingRoomId(null);
        }
        setPendingPermissionRoom({
          room: data.room,
          requestStatus: data.requestStatus || 'NONE',
        });
        notify({
          kind: 'info',
          title: 'Creator permission required',
          body: `${data.room.name} requires approval before joining.`,
          skipInbox: true,
        });
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || 'Room not found');
      }

      const rawJoinedRoom = reconcileRoomPresence(data.room as Room, requestStartedAt);
      const rawJoinedMessages = Array.isArray(data.messages) ? (data.messages as Message[]) : [];
      const joinedMessages = await decryptMessagesBatch(rawJoinedMessages, rawJoinedRoom.id, rawJoinedRoom);
      const joinedReceipts = Array.isArray(data.readReceipts)
        ? (data.readReceipts as RoomReadReceipt[])
        : [];
      const joinedReceiptBounds = computePeerReceiptBounds(
        joinedReceipts,
        currentUserIdRef.current
      );
      const joinedRoom: Room = {
        ...rawJoinedRoom,
        lastMessage: getLatestActiveMessage(joinedMessages) ?? rawJoinedRoom.lastMessage ?? null,
        unreadCount: 0,
        peerLastDeliveredAt: Math.max(
          joinedReceiptBounds.peerLastDeliveredAt,
          rawJoinedRoom.peerLastDeliveredAt || 0
        ),
        peerLastReadAt: Math.max(
          joinedReceiptBounds.peerLastReadAt,
          rawJoinedRoom.peerLastReadAt || 0
        ),
      };
      const joinedMembers = reconcileMembersPresence(
        Array.isArray(data.members) ? (data.members as RoomMemberSummary[]) : [],
        requestStartedAt
      );
      const joinedResources = Array.isArray(data.resources)
        ? (data.resources as RoomResource[])
        : [];
      const joinedRequests = Array.isArray(data.joinRequests)
        ? (data.joinRequests as RoomJoinRequest[])
        : [];

      roomCacheRef.current.set(joinedRoom.id, {
        room: joinedRoom,
        messages: joinedMessages,
        resources: joinedResources,
        joinRequests: joinedRequests,
        readReceipts: joinedReceipts,
        members: joinedMembers,
        onlineUsers: [],
        cachedAt: Date.now(),
      });

      setRecentRooms((prev) =>
        sortRoomsByActivity([joinedRoom, ...prev.filter((r) => r.id !== joinedRoom.id)])
      );

      if (targetRoomIdRef.current === joinedRoom.id) {
        setPendingPermissionRoom(null);
        setCurrentRoom(joinedRoom);
        setMessages(joinedMessages);
        setReadReceipts(joinedReceipts);
        setRoomMembers(joinedMembers);
        setResources(joinedResources);
        setJoinRequests(joinedRequests);
        setLoadingRoomId(null);
        setUnreadByRoom((prev) => {
          if (!prev[joinedRoom.id]) return prev;
          const next = { ...prev };
          delete next[joinedRoom.id];
          return next;
        });
        sendWs({ type: 'JOIN_ROOM', roomId: joinedRoom.id });
        if (joinedRoom.isDirect) {
          const hasSyncIssue =
            !joinedRoom.directParticipant?.e2eePublicKey ||
            joinedMessages.some((m) => Boolean(m.e2eeError));
          autoSyncDirectRoomRef.current?.(joinedRoom.id, hasSyncIssue);
        }
      }
    };

    try {
      const wsReady = wsRef.current?.readyState === WebSocket.OPEN && wsConnected;
      if (wsReady) {
        await new Promise<void>((resolve, reject) => {
          const list = pendingWsJoinRef.current.get(cleanId) || [];
          const entry = { resolve, reject };
          list.push(entry);
          pendingWsJoinRef.current.set(cleanId, list);

          const timeoutId = window.setTimeout(() => {
            const currentWaiters = pendingWsJoinRef.current.get(cleanId);
            if (!currentWaiters) return;
            const remaining = currentWaiters.filter((w) => w !== entry);
            if (remaining.length > 0) pendingWsJoinRef.current.set(cleanId, remaining);
            else pendingWsJoinRef.current.delete(cleanId);
            joinViaHttp().then(resolve, reject);
          }, 3000);

          const origResolve = entry.resolve;
          const origReject = entry.reject;
          entry.resolve = () => {
            window.clearTimeout(timeoutId);
            origResolve();
          };
          entry.reject = (err: Error) => {
            window.clearTimeout(timeoutId);
            origReject(err);
          };

          sendWs({ type: 'JOIN_ROOM', roomId: cleanId });
        });
      } else {
        await joinViaHttp();
      }
    } catch (err: any) {
      const msg = err?.message || 'Could not find room. Check the code.';
      if (targetRoomIdRef.current === cleanId) {
        targetRoomIdRef.current = null;
        if (!cached) {
          setCurrentRoom((prev) => (prev?.id === cleanId ? null : prev));
        }
        setLoadingRoomId(null);
        setConnectionError(msg);
      }
      notify({ kind: 'error', title: 'Unable to join room', body: msg, skipInbox: true });
    } finally {
      setJoiningRoomCode((prev) => (prev === cleanId ? null : prev));
    }
  };

  const requestJoinRoom = async (roomId: string, message?: string) => {
    if (!currentUser) return;
    const cleanId = roomId.trim().toUpperCase();
    if (!cleanId) return;

    const res = await fetch(`/api/rooms/${encodeURIComponent(cleanId)}/request-join`, {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authToken, true),
      body: JSON.stringify({ message: message?.trim() || '' }),
    });
    const data = await res.json();
    if (!res.ok) {
      const msg = data.error || 'Could not send join request';
      notify({ kind: 'error', title: 'Request failed', body: msg, skipInbox: true });
      throw new Error(msg);
    }

    if (data.alreadyMember) {
      await joinRoom(cleanId);
      return;
    }

    setPendingPermissionRoom((prev) =>
      data.room
        ? { room: data.room, requestStatus: 'PENDING' }
        : prev && prev.room.id === cleanId
          ? { ...prev, requestStatus: 'PENDING' }
          : prev
    );
    setBroadcastRooms((prev) =>
      prev.map((r) => (r.id === cleanId ? { ...r, requestStatus: 'PENDING' } : r))
    );
    notify({
      kind: 'success',
      title: 'Permission requested',
      body: `Waiting for creator approval to join ${data.room?.name || cleanId}.`,
      skipInbox: true,
    });
  };

  const respondJoinRequest = async (
    roomId: string,
    requestId: string,
    action: 'approve' | 'reject'
  ) => {
    if (!currentUser) return;
    const res = await fetch(
      `/api/rooms/${encodeURIComponent(roomId)}/requests/${encodeURIComponent(requestId)}/respond`,
      {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(authToken, true),
        body: JSON.stringify({ action }),
      }
    );
    const data = await res.json();
    if (!res.ok) {
      notify({
        kind: 'error',
        title: 'Action failed',
        body: data.error || 'Could not update join request',
        skipInbox: true,
      });
      throw new Error(data.error || 'Could not update join request');
    }
    setJoinRequests((prev) => prev.filter((r) => r.id !== requestId));
    if (data.room) {
      if (data.room.id === currentRoomIdRef.current) {
        setCurrentRoom(data.room);
      }
      setRecentRooms((prev) => prev.map((r) => (r.id === data.room.id ? data.room : r)));
    }
    notify({
      kind: 'success',
      title: action === 'approve' ? 'Member approved' : 'Request declined',
      body:
        action === 'approve'
          ? `${data.request?.userName || 'Member'} can now enter the room.`
          : `${data.request?.userName || 'Request'} was declined.`,
      skipInbox: true,
    });
  };

  const updateBroadcastSettings = async (input: {
    isBroadcast?: boolean;
    requiresApproval?: boolean;
    allowMemberApproval?: boolean;
    broadcastNote?: string;
  }) => {
    if (!currentUser || !currentRoom) return;
    const res = await fetch(`/api/rooms/${encodeURIComponent(currentRoom.id)}/broadcast`, {
      method: 'PATCH',
      credentials: 'include',
      headers: buildAuthHeaders(authToken, true),
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Unable to update room permissions');
    }
    setCurrentRoom(data.room);
    setRecentRooms((prev) => prev.map((r) => (r.id === data.room.id ? data.room : r)));
    fetchRecentRooms(authToken);
    const entryRule = data.room.requiresApproval
      ? data.room.allowMemberApproval
        ? 'Members can approve requests'
        : 'Admin approval required'
      : 'Open entry (no approval required)';
    notify({
      kind: 'success',
      title: data.room.isBroadcast ? 'Room settings & broadcast updated' : 'Room permissions updated',
      body: data.room.isBroadcast ? `Visible in Live Rooms · ${entryRule}` : entryRule,
      skipInbox: true,
    });
  };

  const addMemberToRoom = async (
    roomId: string,
    target: { username?: string; userId?: string }
  ) => {
    if (!currentUser) return;
    const cleanId = roomId.trim().toUpperCase();
    const res = await fetch(`/api/rooms/${encodeURIComponent(cleanId)}/members`, {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authToken, true),
      body: JSON.stringify(target),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Could not add user to room');
    }
    if (data.room) {
      if (data.room.id === currentRoomIdRef.current) {
        setCurrentRoom(data.room);
      }
      setRecentRooms((prev) => prev.map((r) => (r.id === data.room.id ? data.room : r)));
    }
    if (Array.isArray(data.members) && cleanId === currentRoomIdRef.current) {
      setRoomMembers(data.members);
    }
    notify({
      kind: 'success',
      title: 'Member added',
      body: `${data.addedUser?.username ? `@${data.addedUser.username}` : data.addedUser?.name || 'User'} can now chat in this room.`,
      skipInbox: true,
    });
  };

  const createGroupWithUser = async (
    groupName: string,
    targetUserId: string
  ): Promise<Room | undefined> => {
    const cleanName = groupName.trim();
    if (!cleanName) throw new Error('Enter a group name.');
    const created = await createRoom(RoomType.GROUP, { name: cleanName });
    if (!created) {
      throw new Error('Could not create group');
    }
    await addMemberToRoom(created.id, { userId: targetUserId });
    return created;
  };

  const endRoomSession = async (roomId?: string) => {
    const targetId = (roomId || currentRoom?.id || '').trim().toUpperCase();
    if (!currentUser || !targetId) return;
    const res = await fetch(`/api/rooms/${encodeURIComponent(targetId)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: buildAuthHeaders(authToken),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data.error || 'Unable to end session';
      notify({ kind: 'error', title: 'End session failed', body: msg, skipInbox: true });
      throw new Error(msg);
    }
    if (currentRoomIdRef.current === targetId) {
      setCurrentRoom(null);
      setMessages([]);
      setReadReceipts([]);
      setRoomMembers([]);
      setResources([]);
      setJoinRequests([]);
      onlineUsersRef.current = [];
      setOnlineUsers([]);
    }
    setRecentRooms((prev) => prev.filter((r) => r.id !== targetId));
    setBroadcastRooms((prev) => prev.filter((r) => r.id !== targetId));
    notify({
      kind: 'info',
      title: 'Session ended',
      body: 'The room has been closed for all participants.',
      skipInbox: true,
    });
  };

  const dropOutRoom = async (roomId?: string) => {
    const targetId = (roomId || currentRoom?.id || '').trim().toUpperCase();
    if (!currentUser || !targetId) return;
    const res = await fetch(`/api/rooms/${encodeURIComponent(targetId)}/dropout`, {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authToken),
    });
    const data = await res.json();
    if (!res.ok) {
      const msg = data.error || 'Unable to drop out of room';
      notify({ kind: 'error', title: 'Drop out failed', body: msg, skipInbox: true });
      throw new Error(msg);
    }

    roomCacheRef.current.delete(targetId);
    if (currentRoomIdRef.current === targetId || targetRoomIdRef.current === targetId) {
      targetRoomIdRef.current = null;
      setLoadingRoomId(null);
      sendWs({ type: 'LEAVE_ROOM' });
      setCurrentRoom(null);
      setMessages([]);
      setReadReceipts([]);
      setRoomMembers([]);
      setResources([]);
      setJoinRequests([]);
      onlineUsersRef.current = [];
      setOnlineUsers([]);
    }

    setRecentRooms((prev) => prev.filter((r) => r.id !== targetId));
    await fetchRecentRooms(authToken);
    notify({
      kind: 'info',
      title: 'Dropped out of room',
      body: 'If the room is broadcasted, you can request permission to rejoin anytime.',
      skipInbox: true,
    });
  };

  const leaveRoom = () => {
    targetRoomIdRef.current = null;
    setLoadingRoomId(null);
    setJoiningRoomCode(null);
    sendWs({ type: 'LEAVE_ROOM' });
    setCurrentRoom(null);
    setMessages([]);
    setReadReceipts([]);
    setRoomMembers([]);
    setResources([]);
    setJoinRequests([]);
    onlineUsersRef.current = [];
    setOnlineUsers([]);
    setIsConnecting(false);
    if (currentUser) {
      fetchRecentRooms(authToken);
    }
  };

  const renameCurrentRoom = async (name: string) => {
    if (!currentUser || !currentRoom || !name.trim()) return;
    const res = await fetch(`/api/rooms/${encodeURIComponent(currentRoom.id)}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: buildAuthHeaders(authToken, true),
      body: JSON.stringify({ name: name.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Unable to rename room');
    }
    setCurrentRoom(data.room);
    setRecentRooms((prev) => prev.map((r) => (r.id === data.room.id ? data.room : r)));
    notify({ kind: 'success', title: 'Room renamed', body: `Updated to "${data.room.name}"`, skipInbox: true });
  };

  const sendMessage = (
    content: string,
    type: MessageType = MessageType.TEXT,
    replyTo?: string,
    expiresInSec?: number,
    isSpoiler?: boolean,
    meta?: MessageMeta | null,
    notificationMode?: 'SILENT' | 'URGENT'
  ) => {
    if (!currentUser || !currentRoom || (!content.trim() && !meta?.gif && !meta?.file)) return;
    const id = generateUUID();
    const now = Date.now();
    const requestedExpiresAt =
      typeof expiresInSec === 'number' && expiresInSec >= 10
        ? now + Math.round(expiresInSec) * 1000
        : undefined;
    const expiresAt = currentRoom.isDirect
      ? Math.min(requestedExpiresAt || now + 48 * 60 * 60 * 1000, now + 48 * 60 * 60 * 1000)
      : requestedExpiresAt;
    const safeSpoiler = Boolean(isSpoiler) && (type === MessageType.TEXT || type === MessageType.IMAGE);
    const resolvedContent = content.trim() ? content : meta?.gif?.url || meta?.file?.url || '';

    const targetRoomSnapshot = currentRoom;
    const peerPublicKey = targetRoomSnapshot.isDirect
      ? resolvePeerPublicKeyForRoom(targetRoomSnapshot.id, targetRoomSnapshot)
      : undefined;
    const peerFriend =
      targetRoomSnapshot.isDirect && targetRoomSnapshot.directParticipant?.id
        ? friendsRef.current.find((f) => f.id === targetRoomSnapshot.directParticipant?.id)
        : undefined;
    const peerFingerprint = targetRoomSnapshot.isDirect
      ? targetRoomSnapshot.directParticipant?.e2eeKeyFingerprint || peerFriend?.e2eeKeyFingerprint
      : undefined;
    const bundle = e2eeBundleRef.current;
    const shouldEncrypt = Boolean(
      targetRoomSnapshot.isDirect &&
        peerPublicKey &&
        bundle &&
        isE2eeSupported() &&
        (type === MessageType.TEXT ||
          ((type === MessageType.IMAGE ||
            type === MessageType.VIDEO ||
            type === MessageType.AUDIO ||
            type === MessageType.FILE) &&
            Boolean(meta?.file)))
    );

    const isOpen = wsRef.current?.readyState === WebSocket.OPEN;
    const optimisticMsg: Message = {
      id,
      roomId: targetRoomSnapshot.id,
      senderId: currentUser.id,
      senderName: currentUser.name,
      senderUsername: currentUser.username,
      content: resolvedContent,
      timestamp: now,
      expiresAt,
      type,
      status: isOpen ? MessageStatus.SENT : MessageStatus.PENDING,
      reactions: {},
      replyTo,
      isSpoiler: safeSpoiler,
      notificationMode,
      meta: meta || null,
      e2eeEncrypted: shouldEncrypt || undefined,
    };

    setMessages((prev) => (prev.some((m) => m.id === id) ? prev : [...prev, optimisticMsg]));
    setRecentRooms((prev) =>
      sortRoomsByActivity(
        prev.map((r) =>
          r.id === targetRoomSnapshot.id
            ? { ...r, lastMessage: toRoomLastMessage(optimisticMsg), unreadCount: 0 }
            : r
        )
      )
    );
    if (!shouldEncrypt || !peerPublicKey || !bundle) {
      sendWs({
        type: 'CHAT_MESSAGE',
        id,
        content: resolvedContent,
        messageType: type,
        replyTo,
        expiresInSec,
        isSpoiler: safeSpoiler,
        meta: meta || undefined,
        notificationMode,
      });
      return;
    }

    (async () => {
      try {
        let wireContent = resolvedContent;
        let wireMeta: MessageMeta | undefined = meta ? { ...meta } : undefined;

        if (type === MessageType.TEXT) {
          wireContent = await encryptTextForDirectRoom({
            plaintext: resolvedContent,
            roomId: targetRoomSnapshot.id,
            senderBundle: bundle,
            peerPublicKey,
            peerFingerprint,
          });
        } else if (meta?.file) {
          const e2eeMeta = await buildEncryptedMediaEnvelope({
            mediaPayload: {
              v: 1,
              k: meta.file.e2eeKey || '',
              iv: meta.file.e2eeIv || '',
              mimeType: meta.file.mimeType,
              name: meta.file.name,
              size: meta.file.size,
              caption: meta.caption,
              durationSec: meta.file.durationSec,
              waveform: meta.file.waveform,
            },
            roomId: targetRoomSnapshot.id,
            senderBundle: bundle,
            peerPublicKey,
            peerFingerprint,
          });
          // Leave only opaque URL on wire meta.file; sensitive name, MIME, caption, key & IV live inside encrypted encMeta
          wireContent = meta.file.url;
          wireMeta = {
            file: {
              name: 'Encrypted attachment',
              size: meta.file.size,
              mimeType: 'application/octet-stream',
              url: meta.file.url,
              publicId: meta.file.publicId,
              resourceType: meta.file.resourceType,
              viewOnceId: meta.file.viewOnceId,
            },
            e2ee: e2eeMeta,
          };
        }

        sendWs({
          type: 'CHAT_MESSAGE',
          id,
          content: wireContent,
          messageType: type,
          replyTo,
          expiresInSec,
          isSpoiler: safeSpoiler,
          meta: wireMeta,
          notificationMode,
        });
      } catch {
        notify({
          kind: 'error',
          title: 'Encryption failed',
          body: 'Could not encrypt message for private delivery.',
          skipInbox: true,
        });
      }
    })();
  };

  const scheduleMessage = async (input: {
    content: string;
    mode: 'SCHEDULED' | 'WHEN_ONLINE';
    sendAt?: number;
    sendWhenOnlineUserId?: string;
    replyTo?: string;
    expiresInSec?: number;
    isSpoiler?: boolean;
  }): Promise<ScheduledMessage> => {
    if (!currentRoom) throw new Error('Open a chat before scheduling a message.');
    const res = await fetch(
      `/api/rooms/${encodeURIComponent(currentRoom.id)}/scheduled-messages`,
      {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current, true),
        body: JSON.stringify(input),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.item) {
      throw new Error(data.error || 'Unable to schedule this message.');
    }
    return data.item as ScheduledMessage;
  };

  const listScheduledMessages = async (roomId: string): Promise<ScheduledMessage[]> => {
    const res = await fetch(
      `/api/rooms/${encodeURIComponent(roomId)}/scheduled-messages`,
      {
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(data.items)) {
      throw new Error(data.error || 'Unable to load scheduled messages.');
    }
    return data.items as ScheduledMessage[];
  };

  const cancelScheduledMessage = async (roomId: string, scheduledId: string): Promise<void> => {
    const res = await fetch(
      `/api/rooms/${encodeURIComponent(roomId)}/scheduled-messages/${encodeURIComponent(scheduledId)}`,
      {
        method: 'DELETE',
        credentials: 'include',
        headers: buildAuthHeaders(authTokenRef.current),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Unable to cancel this scheduled message.');
    }
  };

  const forwardMessage = async (messageId: string, targetRoomId: string) => {
    if (!currentUser || !currentRoom) return;
    const cleanTargetId = targetRoomId.trim().toUpperCase();
    const origMsg = messagesRef.current.find((m) => m.id === messageId);
    const targetRoom =
      recentRoomsRef.current.find((r) => r.id === cleanTargetId) ||
      roomCacheRef.current.get(cleanTargetId)?.room;

    if (origMsg?.e2eeError) {
      throw new Error('Unlock or restore your encryption key before forwarding this message.');
    }

    const usesClientForward = Boolean(
      origMsg &&
        (origMsg.e2eeEncrypted || currentRoom.isDirect || (targetRoom?.isDirect && targetRoom.directParticipant?.e2eePublicKey))
    );

    if (usesClientForward && origMsg) {
      const peerKey = targetRoom?.isDirect ? targetRoom.directParticipant?.e2eePublicKey : undefined;
      const peerFp = targetRoom?.isDirect ? targetRoom.directParticipant?.e2eeKeyFingerprint : undefined;
      const bundle = e2eeBundleRef.current;

      const cleanOrigMeta = (() => {
        if (!origMsg.meta) return undefined;
        const { e2ee: _dropE2ee, ...rest } = origMsg.meta;
        return Object.keys(rest).length > 0 ? rest : undefined;
      })();

      let wireContent = origMsg.content;
      let wireMeta: MessageMeta | undefined = cleanOrigMeta;

      if (targetRoom?.isDirect && peerKey && bundle && isE2eeSupported()) {
        if (origMsg.type === MessageType.TEXT) {
          wireContent = await encryptTextForDirectRoom({
            plaintext: origMsg.content,
            roomId: cleanTargetId,
            senderBundle: bundle,
            peerPublicKey: peerKey,
            peerFingerprint: peerFp,
          });
        } else if (origMsg.meta?.file) {
          const e2eeMeta = await buildEncryptedMediaEnvelope({
            mediaPayload: {
              v: 1,
              k: origMsg.meta.file.e2eeKey || '',
              iv: origMsg.meta.file.e2eeIv || '',
              mimeType: origMsg.meta.file.mimeType,
              name: origMsg.meta.file.name,
              size: origMsg.meta.file.size,
              caption: origMsg.meta.caption,
              durationSec: origMsg.meta.file.durationSec,
              waveform: origMsg.meta.file.waveform,
            },
            roomId: cleanTargetId,
            senderBundle: bundle,
            peerPublicKey: peerKey,
            peerFingerprint: peerFp,
          });
          wireContent = origMsg.meta.file.url;
          wireMeta = {
            file: {
              name: 'Encrypted attachment',
              size: origMsg.meta.file.size,
              mimeType: 'application/octet-stream',
              url: origMsg.meta.file.url,
              publicId: origMsg.meta.file.publicId,
              resourceType: origMsg.meta.file.resourceType,
            },
            e2ee: e2eeMeta,
          };
        }
      }

      const postRes = await fetch(`/api/rooms/${encodeURIComponent(cleanTargetId)}/messages`, {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(authToken, true),
        body: JSON.stringify({
          content: wireContent,
          messageType: origMsg.type,
          meta: wireMeta,
        }),
      });
      const postData = await postRes.json().catch(() => ({}));
      if (!postRes.ok) {
        throw new Error(postData.error || 'Could not forward message');
      }
      notify({
        kind: 'success',
        title: 'Message forwarded',
        body: 'Shared to the selected conversation.',
        skipInbox: true,
      });
      return;
    }

    const res = await fetch(
      `/api/rooms/${encodeURIComponent(currentRoom.id)}/messages/${encodeURIComponent(messageId)}/forward`,
      {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(authToken, true),
        body: JSON.stringify({ targetRoomId: cleanTargetId }),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Could not forward message');
    }
    notify({
      kind: 'success',
      title: 'Message forwarded',
      body: 'Shared to the selected conversation.',
      skipInbox: true,
    });
  };

  const editMessage = (id: string, content: string) => {
    if (!content.trim()) return;
    const targetRoom = currentRoomRef.current;
    const orig = messagesRef.current.find((m) => m.id === id);
    const peerKey = targetRoom?.isDirect ? targetRoom.directParticipant?.e2eePublicKey : undefined;
    const peerFp = targetRoom?.isDirect ? targetRoom.directParticipant?.e2eeKeyFingerprint : undefined;
    const bundle = e2eeBundleRef.current;
    const shouldEncrypt = Boolean(
      targetRoom?.isDirect &&
        peerKey &&
        bundle &&
        isE2eeSupported() &&
        (!orig || orig.type === MessageType.TEXT)
    );

    const nextMsgs = messagesRef.current.map((m) =>
      m.id === id
        ? { ...m, content, isEdited: true, e2eeEncrypted: shouldEncrypt || m.e2eeEncrypted }
        : m
    );
    messagesRef.current = nextMsgs;
    setMessages(nextMsgs);
    if (currentRoomIdRef.current) {
      const targetId = currentRoomIdRef.current;
      const nextSummary = getLatestActiveMessage(nextMsgs);
      setRecentRooms((prev) =>
        sortRoomsByActivity(
          prev.map((r) => (r.id === targetId ? { ...r, lastMessage: nextSummary } : r))
        )
      );
    }

    if (!shouldEncrypt || !targetRoom || !peerKey || !bundle) {
      sendWs({ type: 'MESSAGE_EDIT', messageId: id, content });
      return;
    }

    encryptTextForDirectRoom({
      plaintext: content,
      roomId: targetRoom.id,
      senderBundle: bundle,
      peerPublicKey: peerKey,
      peerFingerprint: peerFp,
    })
      .then((encryptedContent) => {
        sendWs({ type: 'MESSAGE_EDIT', messageId: id, content: encryptedContent });
      })
      .catch(() => {});
  };

  const deleteMessage = (delId: string) => {
    const nextMsgs = messagesRef.current.map((m) =>
      m.id === delId ? { ...m, content: 'This message was deleted', isDeleted: true, isPinned: false } : m
    );
    messagesRef.current = nextMsgs;
    setMessages(nextMsgs);
    if (currentRoomIdRef.current) {
      const targetId = currentRoomIdRef.current;
      const nextSummary = getLatestActiveMessage(nextMsgs);
      setRecentRooms((prev) =>
        sortRoomsByActivity(
          prev.map((r) => (r.id === targetId ? { ...r, lastMessage: nextSummary } : r))
        )
      );
    }
    sendWs({ type: 'MESSAGE_DELETE', messageId: delId });
  };

  const togglePin = (messageId: string) => {
    sendWs({ type: 'MESSAGE_PIN', messageId });
  };

  const createPoll = (question: string, options: string[]) => {
    const cleanQuestion = question.trim();
    const cleanOptions = options.map((o) => o.trim()).filter(Boolean);
    if (!cleanQuestion || cleanOptions.length < 2) return;
    const payload: PollData = {
      question: cleanQuestion,
      options: cleanOptions.map((text, idx) => ({
        id: `opt-${idx}-${Date.now()}`,
        text,
        votes: [],
      })),
    };
    sendMessage(JSON.stringify(payload), MessageType.POLL);
  };

  const voteOnPoll = (messageId: string, optionId: string) => {
    sendWs({ type: 'POLL_VOTE', messageId, optionId });
  };

  const launchTrivia = (input: {
    category: string;
    question: string;
    options: string[];
    correctIndex: number;
    points?: number;
  }) => {
    const cleanQ = input.question.trim();
    const cleanOpts = input.options.map((o) => o.trim()).filter(Boolean);
    if (!cleanQ || cleanOpts.length < 2) return;
    const payload: TriviaData = {
      category: input.category.trim() || 'General',
      question: cleanQ,
      options: cleanOpts,
      correctIndex: Math.max(0, Math.min(input.correctIndex, cleanOpts.length - 1)),
      points: input.points || 100,
      answers: {},
    };
    sendMessage(JSON.stringify(payload), MessageType.TRIVIA);
  };

  const submitTriviaAnswer = (messageId: string, optionIndex: number) => {
    sendWs({ type: 'TRIVIA_ANSWER', messageId, optionIndex });
  };

  const createSplitBill = (
    title: string,
    totalAmount: number,
    currency: string,
    targetPeople: number
  ) => {
    const cleanTitle = title.trim();
    if (!cleanTitle || !Number.isFinite(totalAmount) || totalAmount <= 0) return;
    const payload: SplitData = {
      title: cleanTitle,
      totalAmount: Math.round(totalAmount * 100) / 100,
      currency: currency.trim() || 'KES',
      targetPeople: Math.max(2, Math.min(50, Math.round(targetPeople) || 2)),
      participants: currentUser
        ? [
            {
              userId: currentUser.id,
              userName: currentUser.name,
              paid: true,
              updatedAt: Date.now(),
            },
          ]
        : [],
    };
    sendMessage(JSON.stringify(payload), MessageType.SPLIT);
  };

  const toggleSplitPaid = (messageId: string) => {
    sendWs({ type: 'SPLIT_TOGGLE', messageId });
  };

  const launchIcebreaker = (input: { prompt: string; optionA: string; optionB: string }) => {
    const prompt = input.prompt.trim();
    const optionA = input.optionA.trim();
    const optionB = input.optionB.trim();
    if (!prompt || !optionA || !optionB) return;
    const payload: IcebreakerData = {
      prompt,
      optionA,
      optionB,
      votesA: [],
      votesB: [],
    };
    sendMessage(JSON.stringify(payload), MessageType.ICEBREAKER);
  };

  const voteOnIcebreaker = (messageId: string, side: 'A' | 'B') => {
    sendWs({ type: 'ICEBREAKER_VOTE', messageId, side });
  };

  const sendSoundEffect = (effectId: string, label: string) => {
    const payload: SoundboardData = { effectId, label };
    sendMessage(JSON.stringify(payload), MessageType.SOUNDBOARD);
  };

  const launchDuel = () => {
    if (!currentUser) return;
    const payload: DuelData = {
      challengerId: currentUser.id,
      challengerName: currentUser.username ? `@${currentUser.username}` : currentUser.name,
      board: Array(9).fill(null),
      turn: 'X',
      winner: null,
    };
    sendMessage(JSON.stringify(payload), MessageType.DUEL);
  };

  const makeDuelMove = (messageId: string, cellIndex: number) => {
    sendWs({ type: 'DUEL_MOVE', messageId, cellIndex });
  };

  const launchTimer = (label: string, durationSec: number) => {
    if (!currentUser) return;
    const cleanLabel = label.trim().slice(0, 60) || 'Focus Timer';
    const clampedSec = Math.max(10, Math.min(7200, Math.round(durationSec) || 60));
    const now = Date.now();
    const payload: TimerData = {
      label: cleanLabel,
      durationSec: clampedSec,
      startedAt: now,
      endAt: now + clampedSec * 1000,
      pausedRemainingSec: null,
      createdBy: currentUser.id,
      createdByName: currentUser.username ? `@${currentUser.username}` : currentUser.name,
    };
    sendMessage(JSON.stringify(payload), MessageType.TIMER);
  };

  const controlTimer = (messageId: string, action: 'pause' | 'resume' | 'reset') => {
    sendWs({ type: 'TIMER_ACTION', messageId, action });
  };

  const addResource = async (input: {
    title: string;
    url: string;
    note?: string;
    announce?: boolean;
    category?: 'link' | 'file' | 'media';
  }) => {
    if (!currentUser || !currentRoom) return;
    const res = await fetch(`/api/rooms/${encodeURIComponent(currentRoom.id)}/resources`, {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authToken, true),
      body: JSON.stringify({
        title: input.title,
        url: input.url,
        note: input.note,
        category: input.category,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to share resource');
    }
    setResources((prev) =>
      prev.some((r) => r.id === data.resource.id) ? prev : [data.resource, ...prev]
    );
    if (input.announce) {
      sendMessage(
        `Shared resource: ${data.resource.title}\n${data.resource.url}${
          data.resource.note ? `\n${data.resource.note}` : ''
        }`,
        MessageType.TEXT
      );
    }
    notify({
      kind: 'success',
      title: 'Resource saved',
      body: `${data.resource.title} added to room vault.`,
      skipInbox: true,
    });
  };

  const removeResource = async (resourceId: string) => {
    if (!currentUser || !currentRoom) return;
    const res = await fetch(
      `/api/rooms/${encodeURIComponent(currentRoom.id)}/resources/${encodeURIComponent(resourceId)}`,
      {
        method: 'DELETE',
        credentials: 'include',
        headers: buildAuthHeaders(authToken),
      }
    );
    if (res.ok) {
      setResources((prev) => prev.filter((r) => r.id !== resourceId));
    }
  };

  const addReaction = (messageId: string, emoji: string) => {
    if (!currentUser) return;
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId) return msg;
        const reactions = { ...(msg.reactions || {}) };
        const currentUsers = reactions[emoji] || [];
        reactions[emoji] = currentUsers.includes(currentUser.id)
          ? currentUsers.filter((id) => id !== currentUser.id)
          : [...currentUsers, currentUser.id];
        if (reactions[emoji].length === 0) delete reactions[emoji];
        return { ...msg, reactions };
      })
    );
    sendWs({ type: 'REACTION', messageId, emoji });
  };

  const updateRoomBotsOnServer = async (nextBots: BotType[]) => {
    if (!currentUser || !currentRoom) return;
    setCurrentRoom({ ...currentRoom, activeBots: nextBots });
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(currentRoom.id)}/bots`, {
        method: 'PUT',
        credentials: 'include',
        headers: buildAuthHeaders(authToken, true),
        body: JSON.stringify({ activeBots: nextBots }),
      });
      if (res.ok) {
        const data = await res.json();
        setCurrentRoom(data.room);
      }
    } catch {
      notify({ kind: 'error', title: 'Bot update failed', body: 'Could not update assistants.' });
    }
  };

  const addBotToRoom = async (botType: BotType) => {
    if (!currentRoom) return;
    if (currentRoom.activeBots.includes(botType)) return;
    await updateRoomBotsOnServer([...currentRoom.activeBots, botType]);
  };

  const removeBotFromRoom = async (botType: BotType) => {
    if (!currentRoom) return;
    await updateRoomBotsOnServer(currentRoom.activeBots.filter((b) => b !== botType));
  };

  const triggerBot = async (botType: BotType, prompt: string) => {
    if (!currentUser || !currentRoom) return;
    const msg = await generateBotResponse(authToken, currentRoom.id, botType, prompt);
    if (msg) {
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    }
  };

  const polishMessage = async (text: string): Promise<string> => {
    if (!currentUser) return text;
    return polishDraft(authToken, text);
  };

  const editImageWithAI = async (image: string, prompt: string) => {
    if (!currentUser || !currentRoom) return;
    const edited = await editChatImage(authToken, currentRoom.id, image, prompt);
    if (edited) {
      sendMessage(edited, MessageType.IMAGE);
      notify({
        kind: 'bot',
        title: 'Image updated',
        body: 'Edited image shared to the room.',
        roomId: currentRoom.id,
        skipInbox: true,
      });
    }
  };

  const sendTypingSignal = (isTyping: boolean) => {
    if (!currentUser || !currentRoom) return;
    sendWs({ type: 'TYPING_INDICATOR', isTyping });
  };

  const markRoomRead = useCallback(() => {
    if (!currentRoom?.id || !currentUser?.id) return;
    const targetId = currentRoom.id;
    setUnreadByRoom((prev) => {
      if (!prev[targetId]) return prev;
      const next = { ...prev };
      delete next[targetId];
      return next;
    });
    setRecentRooms((prev) =>
      prev.map((r) => (r.id === targetId && (r.unreadCount || 0) > 0 ? { ...r, unreadCount: 0 } : r))
    );
    sendWs({ type: 'MARK_ROOM_READ' });
  }, [currentRoom?.id, currentUser?.id, sendWs]);

  const startCall = (kind: 'audio' | 'video') => {
    if (!currentUser || !currentRoom) return;
    const callId = generateUUID();
    const peerName = currentRoom.isDirect
      ? currentRoom.directParticipant?.name || currentRoom.name
      : currentRoom.name;
    setActiveCallMinimized(false);
    setActiveCall({
      callId,
      roomId: currentRoom.id,
      roomName: currentRoom.name,
      kind,
      isInitiator: true,
      peerName,
      peerUsername: currentRoom.isDirect ? currentRoom.directParticipant?.username : undefined,
      peerAvatarUrl: currentRoom.isDirect ? currentRoom.directParticipant?.avatarUrl : undefined,
      isDirect: Boolean(currentRoom.isDirect),
      answeredByPeer: false,
    });
    sendWs({
      type: 'CALL_INVITE',
      callId,
      roomId: currentRoom.id,
      kind,
    });
  };

  const startDirectCall = async (friendId: string, kind: 'audio' | 'video') => {
    if (!currentUser) return;
    const res = await fetch(`/api/friends/${encodeURIComponent(friendId)}/chat`, {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authToken, true),
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.room) {
      throw new Error(data.error || 'Could not start call');
    }
    const rawRoom = data.room as Room;
    const rawMsgs = Array.isArray(data.messages) ? (data.messages as Message[]) : [];
    const decMsgs = await decryptMessagesBatch(rawMsgs, rawRoom.id, rawRoom);
    const room = await decryptRoomSummary({
      ...rawRoom,
      lastMessage: getLatestActiveMessage(decMsgs) ?? rawRoom.lastMessage ?? null,
    });
    setCurrentRoom(room);
    setMessages(decMsgs);
    setResources(Array.isArray(data.resources) ? data.resources : []);
    setReadReceipts(Array.isArray(data.readReceipts) ? data.readReceipts : []);
    setRoomMembers(Array.isArray(data.members) ? data.members : []);
    setRecentRooms((prev) => [room, ...prev.filter((r) => r.id !== room.id)]);
    sendWs({ type: 'JOIN_ROOM', roomId: room.id });
    if (room.isDirect) {
      const hasSyncIssue =
        !room.directParticipant?.e2eePublicKey || decMsgs.some((m) => Boolean(m.e2eeError));
      autoSyncDirectRoomRef.current?.(room.id, hasSyncIssue);
    }

    const callId = generateUUID();
    setActiveCallMinimized(false);
    setActiveCall({
      callId,
      roomId: room.id,
      roomName: room.name,
      kind,
      isInitiator: true,
      peerName: room.directParticipant?.name || room.name,
      peerUsername: room.directParticipant?.username,
      peerAvatarUrl: room.directParticipant?.avatarUrl,
      isDirect: true,
      answeredByPeer: false,
    });
    sendWs({
      type: 'CALL_INVITE',
      callId,
      roomId: room.id,
      kind,
    });
  };

  const acceptIncomingCall = async () => {
    if (!incomingCall) return;
    const target = incomingCall;
    setIncomingCall(null);
    if (!target.isThirdPartyInvite && currentRoomIdRef.current !== target.roomId) {
      await joinRoom(target.roomId).catch(() => {});
    }
    sendWs({
      type: 'CALL_RESPONSE',
      callId: target.callId,
      roomId: target.roomId,
      action: 'accept',
    });
    setActiveCallMinimized(false);
    setActiveCall({
      callId: target.callId,
      roomId: target.roomId,
      roomName: target.roomName,
      kind: target.kind,
      isInitiator: false,
      peerName: target.caller.name,
      peerUsername: target.caller.username,
      peerAvatarUrl: target.caller.avatarUrl,
      isDirect: Boolean(target.isDirect),
      isThirdPartyInvite: Boolean(target.isThirdPartyInvite),
      answeredByPeer: true,
    });
  };

  const declineIncomingCall = () => {
    if (!incomingCall) return;
    sendWs({
      type: 'CALL_RESPONSE',
      callId: incomingCall.callId,
      roomId: incomingCall.roomId,
      action: 'decline',
    });
    setIncomingCall(null);
  };

  const endActiveCall = () => {
    if (!activeCall) return;
    sendWs({
      type: 'CALL_END',
      callId: activeCall.callId,
      roomId: activeCall.roomId,
    });
    setActiveCall(null);
    setActiveCallMinimized(false);
  };

  const upgradeCallToVideo = () => {
    if (!activeCall || activeCall.kind === 'video') return;
    setActiveCall((prev) => (prev ? { ...prev, kind: 'video' } : prev));
    sendWs({
      type: 'CALL_UPGRADE_VIDEO',
      callId: activeCall.callId,
      roomId: activeCall.roomId,
    });
  };

  const inviteToActiveCall = (targetUserId: string) => {
    if (!activeCall || !targetUserId) return;
    sendWs({
      type: 'CALL_ADD_PARTICIPANT',
      callId: activeCall.callId,
      roomId: activeCall.roomId,
      targetUserId,
    });
  };

  const requestCallToken = async (roomId: string, callId?: string) => {
    const res = await fetch('/api/livekit/token', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authToken, true),
      body: JSON.stringify({ roomId, callId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Could not start call');
    }
    return data as { token: string; url: string; roomName: string };
  };

  useEffect(() => {
    if (!currentUser) return;
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam) {
      const cleanId = roomParam.trim().toUpperCase();
      params.delete('room');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
      if (cleanId && currentRoomIdRef.current !== cleanId) {
        joinRoom(cleanId).catch(() => {});
      }
    }
  }, [currentUser?.id]);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const handler = (event: MessageEvent) => {
      if (event.data?.type === 'OPEN_ROOM' && typeof event.data.roomId === 'string') {
        const cleanId = event.data.roomId.trim().toUpperCase();
        if (cleanId && currentUserIdRef.current && currentRoomIdRef.current !== cleanId) {
          joinRoom(cleanId).catch(() => {});
        }
      }
    };
    navigator.serviceWorker.addEventListener('message', handler);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handler);
    };
  }, []);

  const dismissWelcome = useCallback(() => {
    setWelcomeUser(null);
  }, []);

  const requestHomeTab = useCallback((tab: 'main' | 'friends' | null) => {
    setRequestedHomeTab(tab);
  }, []);

  const pushBundleSyncAndVaultIfEnabled = useCallback(
    async (bundle: StoredIdentityBundle, publishAsActive = false) => {
      if (e2eeSyncModeRef.current === 'all_devices') {
        try {
          const res = await fetch('/api/users/me/e2ee-synced-bundle', {
            method: 'PUT',
            credentials: 'include',
            headers: buildAuthHeaders(authTokenRef.current, true),
            body: JSON.stringify({
              bundle: { active: bundle.active, history: bundle.history },
              publishAsActive,
            }),
          });
          if (res.ok) {
            const data = await res.json().catch(() => ({}));
            if (data.user) {
              currentUserRef.current = data.user;
              setCurrentUser(data.user);
            }
            setE2eeHasSyncedKey(true);
          }
        } catch {
          // non-fatal background sync
        }
      }
      if (e2eeHasPasskeyVaultRef.current) {
        try {
          await fetch('/api/users/me/e2ee-passkey-vault', {
            method: 'PUT',
            credentials: 'include',
            headers: buildAuthHeaders(authTokenRef.current, true),
            body: JSON.stringify({
              bundle: { active: bundle.active, history: bundle.history },
            }),
          });
        } catch {
          // non-fatal background vault update
        }
      }
    },
    []
  );

  const setE2eeSyncMode = async (mode: E2eeSyncMode) => {
    if (!currentUser) throw new Error('Sign in required');
    let payload: Record<string, unknown> = { syncMode: mode };
    if (mode === 'all_devices') {
      const bundle = e2eeBundleRef.current || (await getOrCreateIdentityBundle(currentUser.id)).bundle;
      payload = {
        syncMode: mode,
        bundle: { active: bundle.active, history: bundle.history },
      };
    }
    const res = await fetch('/api/users/me/e2ee-sync-mode', {
      method: 'PUT',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Could not update encryption sync setting');
    }
    setE2eeSyncModeState(mode);
    e2eeSyncModeRef.current = mode;
    setE2eeHasSyncedKey(mode === 'all_devices');
    if (data.user) {
      currentUserRef.current = data.user;
      setCurrentUser(data.user);
    }
    notify({
      kind: 'success',
      title: mode === 'all_devices' ? 'Encrypted multi-device sync enabled' : 'Single-device lock enabled',
      body:
        mode === 'all_devices'
          ? 'Your encrypted chats now sync securely across all your signed-in devices.'
          : 'Only this device holds your key automatically. Other devices must unlock to read chats.',
      skipInbox: true,
    });
  };

  const saveE2eePasskeyVault = async () => {
    if (!currentUser) throw new Error('Sign in required');
    const bundle = e2eeBundleRef.current || (await getOrCreateIdentityBundle(currentUser.id)).bundle;
    const res = await fetch('/api/users/me/e2ee-passkey-vault', {
      method: 'PUT',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify({
        bundle: { active: bundle.active, history: bundle.history },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Could not enable passkey chat unlock.');
    }
    setE2eeHasPasskeyVault(true);
    e2eeHasPasskeyVaultRef.current = true;
    setE2eeHasPasskey(true);
    if (data.user) {
      currentUserRef.current = data.user;
      setCurrentUser(data.user);
    }
    notify({
      kind: 'success',
      title: 'Passkey chat unlock enabled',
      body: 'You can now unlock encrypted chats on any device with your passkey.',
      skipInbox: true,
    });
  };

  const removeE2eePasskeyVault = async () => {
    if (!currentUser) throw new Error('Sign in required');
    const res = await fetch('/api/users/me/e2ee-passkey-vault', {
      method: 'DELETE',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Could not remove passkey unlock key.');
    }
    setE2eeHasPasskeyVault(false);
    e2eeHasPasskeyVaultRef.current = false;
    if (data.user) {
      currentUserRef.current = data.user;
      setCurrentUser(data.user);
    }
  };

  const unlockE2eeWithPasskey = async () => {
    if (!currentUser) throw new Error('Sign in required');
    const optRes = await fetch('/api/users/me/e2ee-passkey/unlock/options', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify({}),
    });
    const optData = await optRes.json().catch(() => ({}));
    if (!optRes.ok || !optData.options || !optData.challengeId) {
      throw new Error(optData.error || 'Could not start passkey unlock.');
    }
    const { startAuthentication } = await import('@simplewebauthn/browser');
    const assertion = await startAuthentication({ optionsJSON: optData.options });

    const verifyRes = await fetch('/api/users/me/e2ee-passkey/unlock/verify', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify({
        challengeId: optData.challengeId,
        response: assertion,
      }),
    });
    const verifyData = await verifyRes.json().catch(() => ({}));
    if (!verifyRes.ok || !verifyData.bundle || !isValidIdentityBundlePayload(verifyData.bundle)) {
      throw new Error(verifyData.error || 'Could not unlock encrypted chats with your passkey.');
    }

    const merged = await mergeIdentityBundles(
      currentUser.id,
      e2eeBundleRef.current,
      verifyData.bundle
    );
    e2eeBundleRef.current = merged;
    setE2eeFingerprint(merged.active.fingerprint);
    setE2eePublicKey(serializePublicJwk(merged.active.publicKeyJwk));
    setE2eeHasBackupToRestore(false);
    setE2eeNeedsUnlock(false);
    setE2eeKeyMismatch(
      Boolean(currentUser.e2eeKeyFingerprint && merged.active.fingerprint !== currentUser.e2eeKeyFingerprint)
    );
    await reDecryptActiveState();
    await refreshStarredMessages();
    notify({
      kind: 'success',
      title: 'Encrypted chats unlocked',
      body: 'Your encryption key synced cleanly with your passkey.',
      skipInbox: true,
    });
  };

  const backupE2eeKey = async (passphrase: string) => {
    if (!currentUser) throw new Error('Sign in required');
    const bundle = e2eeBundleRef.current || (await getOrCreateIdentityBundle(currentUser.id)).bundle;
    const encryptedBackup = await encryptIdentityBackup(bundle, passphrase);
    const pubStr = serializePublicJwk(bundle.active.publicKeyJwk);
    const res = await fetch('/api/users/me/e2ee-key', {
      method: 'PUT',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify({
        publicKey: pubStr,
        fingerprint: bundle.active.fingerprint,
        keyBackup: encryptedBackup,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Could not save key backup');
    }
    if (data.user) setCurrentUser(data.user);
    setE2eeKeyMismatch(false);
    setE2eeHasBackupToRestore(false);
    setE2eeNeedsUnlock(false);
    await pushBundleSyncAndVaultIfEnabled(bundle);
    notify({
      kind: 'success',
      title: 'Encryption backup saved',
      body: 'Your private identity key is backed up with your recovery passphrase.',
      skipInbox: true,
    });
  };

  const restoreE2eeKey = async (passphrase: string) => {
    if (!currentUser) throw new Error('Sign in required');
    const res = await fetch('/api/users/me/e2ee-backup', {
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.e2eeKeyBackup) {
      throw new Error(data.error || 'No encrypted key backup found on server.');
    }
    const restored = await decryptAndRestoreIdentityBackup(
      currentUser.id,
      String(data.e2eeKeyBackup),
      passphrase
    );
    e2eeBundleRef.current = restored;
    setE2eeFingerprint(restored.active.fingerprint);
    setE2eePublicKey(serializePublicJwk(restored.active.publicKeyJwk));
    setE2eeHasBackupToRestore(false);
    setE2eeNeedsUnlock(false);
    setE2eeKeyMismatch(
      Boolean(currentUser.e2eeKeyFingerprint && restored.active.fingerprint !== currentUser.e2eeKeyFingerprint)
    );
    await reDecryptActiveState();
    await refreshStarredMessages();
    notify({
      kind: 'success',
      title: 'Encryption key restored',
      body: 'Your encrypted direct chats are now unlocked on this device.',
      skipInbox: true,
    });
  };

  const rotateE2eeKey = async () => {
    if (!currentUser || !isE2eeSupported()) throw new Error('Web Crypto API unavailable');
    const subtle = window.crypto.subtle;
    const keyPair = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
      'deriveBits',
    ]);
    const publicKeyJwk = normalizePublicJwk(await subtle.exportKey('jwk', keyPair.publicKey))!;
    const privateKeyJwk = await subtle.exportKey('jwk', keyPair.privateKey);
    const fingerprint = await computePublicJwkFingerprint(publicKeyJwk);
    const existing = e2eeBundleRef.current;
    const nextRecord = { fingerprint, publicKeyJwk, privateKeyJwk, createdAt: Date.now() };
    const nextBundle: StoredIdentityBundle = {
      userId: currentUser.id,
      active: nextRecord,
      history: { ...(existing?.history || {}), [fingerprint]: nextRecord },
    };
    await saveIdentityBundle(nextBundle);
    e2eeBundleRef.current = nextBundle;
    const pubStr = serializePublicJwk(publicKeyJwk);
    setE2eeFingerprint(fingerprint);
    setE2eePublicKey(pubStr);

    const res = await fetch('/api/users/me/e2ee-key', {
      method: 'PUT',
      credentials: 'include',
      headers: buildAuthHeaders(authTokenRef.current, true),
      body: JSON.stringify({ publicKey: pubStr, fingerprint }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Could not update key on server');
    }
    if (data.user) setCurrentUser(data.user);
    setE2eeKeyMismatch(false);
    setE2eeHasBackupToRestore(false);
    setE2eeNeedsUnlock(false);
    await pushBundleSyncAndVaultIfEnabled(nextBundle);
    await reDecryptActiveState();
    notify({
      kind: 'success',
      title: 'New encryption key active',
      body: 'Previous keys remain cached locally so older messages stay readable.',
      skipInbox: true,
    });
  };

  const getDirectRoomSafetyInfo = useCallback(
    async (roomId: string): Promise<DirectRoomSafetyInfo | null> => {
      const cleanId = roomId.trim().toUpperCase();
      const room =
        (currentRoomRef.current?.id === cleanId ? currentRoomRef.current : undefined) ||
        recentRoomsRef.current.find((r) => r.id === cleanId) ||
        roomCacheRef.current.get(cleanId)?.room;
      const peer = room?.directParticipant;
      const bundle = (await ensureE2eeBundle()) || e2eeBundleRef.current;
      const peerKey = peer?.e2eePublicKey || resolvePeerPublicKeyForRoom(cleanId, room);
      if (!room?.isDirect || !bundle) return null;

      const userSnap = currentUserRef.current;
      const serverMyFingerprint = userSnap?.e2eeKeyFingerprint || undefined;
      const localPublished = Boolean(userSnap?.e2eePublicKey && userSnap?.e2eeKeyFingerprint);
      const localMatchesServer = Boolean(
        localPublished && serverMyFingerprint === bundle.active.fingerprint
      );
      const peerHasKey = Boolean(peerKey);
      const safetyNumber = peerKey
        ? await computeSafetyNumber(bundle.active.publicKeyJwk, peerKey)
        : '';
      const peerFingerprint = peerKey
        ? peer?.e2eeKeyFingerprint || (await computePublicJwkFingerprint(peerKey))
        : '';

      return {
        myFingerprint: bundle.active.fingerprint,
        serverMyFingerprint,
        peerFingerprint,
        safetyNumber,
        peerName: peer?.name || room.name,
        peerUsername: peer?.username,
        localPublished,
        localMatchesServer,
        peerHasKey,
        needsBackupRestore: e2eeHasBackupToRestoreRef.current,
        autoEncryptReady: Boolean(peerHasKey && bundle),
      };
    },
    [ensureE2eeBundle, resolvePeerPublicKeyForRoom]
  );

  const syncDirectRoomKeys = useCallback(
    async (roomId: string): Promise<DirectRoomSafetyInfo | null> => {
      const userSnap = currentUserRef.current;
      if (!userSnap || !isE2eeSupported()) return null;
      const cleanId = roomId.trim().toUpperCase();
      if (!cleanId) return null;

      const inflight = syncInFlightByRoomRef.current.get(cleanId);
      if (inflight) return inflight;

      const task = (async (): Promise<DirectRoomSafetyInfo | null> => {
        let bundle = await ensureE2eeBundle();
        if (!bundle) {
          const initialized = await getOrCreateIdentityBundle(
            userSnap.id,
            userSnap.e2eeKeyFingerprint
          );
          bundle = initialized.bundle;
          e2eeBundleRef.current = bundle;
          setE2eeFingerprint(bundle.active.fingerprint);
          setE2eePublicKey(serializePublicJwk(bundle.active.publicKeyJwk));
        }

        const requestStartedAt = Date.now();
        const [meRes, roomRes] = await Promise.all([
          fetch('/api/auth/me', {
            credentials: 'include',
            headers: buildAuthHeaders(authTokenRef.current),
          }),
          fetch(`/api/rooms/${encodeURIComponent(cleanId)}`, {
            credentials: 'include',
            headers: buildAuthHeaders(authTokenRef.current),
          }),
        ]);

        let activeUser = currentUserRef.current || userSnap;
        if (meRes.ok) {
          const meData = await meRes.json().catch(() => ({}));
          if (meData.user) {
            activeUser = meData.user as User;
            currentUserRef.current = activeUser;
            setCurrentUser(activeUser);
          }
        }

        let needsBackupRestore = false;
        if (!activeUser.e2eePublicKey || !activeUser.e2eeKeyFingerprint) {
          const pubStr = serializePublicJwk(bundle.active.publicKeyJwk);
          const putRes = await fetch('/api/users/me/e2ee-key', {
            method: 'PUT',
            credentials: 'include',
            headers: buildAuthHeaders(authTokenRef.current, true),
            body: JSON.stringify({
              publicKey: pubStr,
              fingerprint: bundle.active.fingerprint,
            }),
          });
          if (putRes.ok) {
            const putData = await putRes.json().catch(() => ({}));
            if (putData.user) {
              activeUser = putData.user as User;
              currentUserRef.current = activeUser;
              setCurrentUser(activeUser);
            }
            setE2eeKeyMismatch(false);
            setE2eeHasBackupToRestore(false);
          }
        } else if (activeUser.e2eeKeyFingerprint !== bundle.active.fingerprint) {
          const syncRes = await fetch('/api/users/me/e2ee-sync', {
            credentials: 'include',
            headers: buildAuthHeaders(authTokenRef.current),
          });
          const syncData = syncRes.ok ? await syncRes.json().catch(() => ({})) : {};
          const mode: E2eeSyncMode =
            syncData.syncMode === 'current_device' ? 'current_device' : 'all_devices';
          setE2eeSyncModeState(mode);
          e2eeSyncModeRef.current = mode;
          setE2eeHasSyncedKey(Boolean(syncData.hasSyncedBundle));
          setE2eeHasPasskeyVault(Boolean(syncData.hasPasskeyVault));
          e2eeHasPasskeyVaultRef.current = Boolean(syncData.hasPasskeyVault);
          setE2eeHasPasskey(Boolean(syncData.hasPasskey));

          if (mode === 'all_devices' && syncData.bundle && isValidIdentityBundlePayload(syncData.bundle)) {
            const merged = await mergeIdentityBundles(activeUser.id, bundle, syncData.bundle);
            e2eeBundleRef.current = merged;
            setE2eeFingerprint(merged.active.fingerprint);
            setE2eePublicKey(serializePublicJwk(merged.active.publicKeyJwk));
            needsBackupRestore = false;
            setE2eeHasBackupToRestore(false);
            setE2eeKeyMismatch(false);
            setE2eeNeedsUnlock(false);
          } else {
            // Never silently overwrite the user's server key from a different device
            needsBackupRestore = true;
            setE2eeHasBackupToRestore(Boolean(syncData.hasBackup));
            setE2eeKeyMismatch(true);
            setE2eeNeedsUnlock(true);
          }
        } else {
          setE2eeKeyMismatch(false);
          setE2eeHasBackupToRestore(false);
          setE2eeNeedsUnlock(false);
        }

        let freshRoom: Room | undefined;
        if (roomRes.ok) {
          const roomData = await roomRes.json().catch(() => ({}));
          if (roomData.room) {
            freshRoom = reconcileRoomPresence(roomData.room as Room, requestStartedAt);
            const rawMsgs: Message[] = Array.isArray(roomData.messages) ? roomData.messages : [];
            const decMsgs = await decryptMessagesBatch(rawMsgs, cleanId, freshRoom);
            const latestSummary = getLatestActiveMessage(decMsgs) ?? freshRoom.lastMessage ?? null;
            const enrichedFreshRoom: Room = {
              ...freshRoom,
              lastMessage: latestSummary,
            };
            freshRoom = await decryptRoomSummary(enrichedFreshRoom);

            if (freshRoom.directParticipant?.e2eePublicKey) {
              const peerId = freshRoom.directParticipant.id;
              const peerPub = freshRoom.directParticipant.e2eePublicKey;
              const peerFp = freshRoom.directParticipant.e2eeKeyFingerprint;
              setFriends((prev) =>
                prev.map((f) =>
                  f.id === peerId
                    ? { ...f, e2eePublicKey: peerPub, e2eeKeyFingerprint: peerFp }
                    : f
                )
              );
            }

            const existingCache = roomCacheRef.current.get(cleanId);
            roomCacheRef.current.set(cleanId, {
              room: freshRoom,
              messages: decMsgs,
              members: Array.isArray(roomData.members)
                ? reconcileMembersPresence(roomData.members, requestStartedAt)
                : existingCache?.members || [],
              resources: Array.isArray(roomData.resources)
                ? roomData.resources
                : existingCache?.resources || [],
              readReceipts: Array.isArray(roomData.readReceipts)
                ? roomData.readReceipts
                : existingCache?.readReceipts || [],
              joinRequests: Array.isArray(roomData.joinRequests)
                ? roomData.joinRequests
                : existingCache?.joinRequests || [],
              onlineUsers: existingCache?.onlineUsers || onlineUsersRef.current || [],
              cachedAt: Date.now(),
            });

            setRecentRooms((prev) =>
              sortRoomsByActivity(prev.map((r) => (r.id === cleanId ? freshRoom! : r)))
            );

            if (currentRoomRef.current?.id === cleanId) {
              currentRoomRef.current = freshRoom;
              setCurrentRoom(freshRoom);
              messagesRef.current = decMsgs;
              setMessages(decMsgs);
            }
          }
        }

        await reDecryptActiveState();
        await refreshStarredMessages();

        const targetRoom =
          freshRoom ||
          (currentRoomRef.current?.id === cleanId ? currentRoomRef.current : undefined) ||
          recentRoomsRef.current.find((r) => r.id === cleanId) ||
          roomCacheRef.current.get(cleanId)?.room;

        const peer = targetRoom?.directParticipant;
        const peerKey = peer?.e2eePublicKey || resolvePeerPublicKeyForRoom(cleanId, targetRoom);
        if (!targetRoom?.isDirect) return null;

        const serverMyFingerprint = activeUser.e2eeKeyFingerprint || undefined;
        const localPublished = Boolean(activeUser.e2eePublicKey && activeUser.e2eeKeyFingerprint);
        const localMatchesServer = Boolean(
          localPublished && serverMyFingerprint === bundle.active.fingerprint
        );
        const peerHasKey = Boolean(peerKey);
        const safetyNumber = peerKey
          ? await computeSafetyNumber(bundle.active.publicKeyJwk, peerKey)
          : '';
        const peerFingerprint = peerKey
          ? peer?.e2eeKeyFingerprint || (await computePublicJwkFingerprint(peerKey))
          : '';

        lastAutoSyncAtRef.current.set(cleanId, Date.now());
        return {
          myFingerprint: bundle.active.fingerprint,
          serverMyFingerprint,
          peerFingerprint,
          safetyNumber,
          peerName: peer?.name || targetRoom.name,
          peerUsername: peer?.username,
          localPublished,
          localMatchesServer,
          peerHasKey,
          needsBackupRestore,
          autoEncryptReady: Boolean(peerHasKey && bundle),
          syncedAt: Date.now(),
        };
      })().finally(() => {
        syncInFlightByRoomRef.current.delete(cleanId);
      });

      syncInFlightByRoomRef.current.set(cleanId, task);
      return task;
    },
    [
      decryptMessagesBatch,
      decryptRoomSummary,
      ensureE2eeBundle,
      reDecryptActiveState,
      reconcileMembersPresence,
      reconcileRoomPresence,
      refreshStarredMessages,
      resolvePeerPublicKeyForRoom,
    ]
  );

  const triggerAutoSyncDirectRoom = useCallback(
    (roomId: string, force = false) => {
      const cleanId = roomId.trim().toUpperCase();
      if (!cleanId || !currentUserIdRef.current || !isE2eeSupported()) return;
      const lastAt = lastAutoSyncAtRef.current.get(cleanId) || 0;
      if (!force && Date.now() - lastAt < 15_000) return;
      lastAutoSyncAtRef.current.set(cleanId, Date.now());
      void syncDirectRoomKeys(cleanId).catch(() => {});
    },
    [syncDirectRoomKeys]
  );

  useEffect(() => {
    autoSyncDirectRoomRef.current = triggerAutoSyncDirectRoom;
  }, [triggerAutoSyncDirectRoom]);

  const starredMessageIds = useMemo(
    () => new Set(starredMessages.map((item) => item.messageId)),
    [starredMessages]
  );

  const isRoomAdmin = !!(
    currentUser &&
    currentRoom &&
    (currentRoom.createdBy === currentUser.id || currentRoom.adminIds.includes(currentUser.id))
  );
  const canApproveRequests = !!(
    currentUser &&
    currentRoom &&
    (isRoomAdmin || (currentRoom.allowMemberApproval && !currentRoom.isDirect))
  );
  const peers = onlineUsers.filter((u) => u.id !== currentUser?.id).map((u) => u.id);
  const typingUsers = (currentRoom ? typingByRoom[currentRoom.id] : undefined) || {};

  return (
    <AppContext.Provider
      value={{
        currentUser,
        isRestoringSession,
        currentRoom,
        recentRooms,
        friends,
        incomingFriendRequests,
        outgoingFriendRequests,
        communityUsers,
        communityTotalCount,
        communityHasMore,
        communityLoading,
        fetchCommunityUsers,
        broadcastRooms,
        joinRequests,
        pendingPermissionRoom,
        clearPendingPermission,
        clearConnectionError,
        refreshRooms,
        refreshFriends,
        prefetchRoom,
        isLoadingRoom: Boolean(loadingRoomId && loadingRoomId === currentRoom?.id),
        joiningRoomCode,
        sendFriendRequest,
        respondToFriendRequest,
        cancelFriendRequest,
        removeFriend,
        openFriendChat,
        ensureDirectRoomId,
        getChatProfile,
        getUserProfile,
        blockedUserIds,
        blockUser,
        unblockUser,
        clearChatHistory,
        reportUser,
        createGroupWithUser,
        unreadByRoom,
        starredMessages,
        starredMessageIds,
        refreshStarredMessages,
        toggleStarMessage,
        draftsByRoom,
        setRoomDraft,
        welcomeUser,
        dismissWelcome,
        requestedHomeTab,
        requestHomeTab,
        readReceipts,
        roomMembers,
        markRoomRead,
        messages,
        resources,
        registerAccount,
        signIn,
        completeTwoFactorLogin,
        completeAdminPasswordChange,
        completeAdminTwoFactorSetup,
        finalizePendingAdminSession,
        completeStepUpPasskey,
        completeOAuthTicket,
        signInWithPasskey,
        refreshCurrentUser,
        requestPasswordResetOtp,
        verifyPasswordResetOtpCode,
        resetPasswordWithOtp,
        upgradeAccount,
        login,
        logout,
        updateUser,
        createRoom,
        joinRoom,
        requestJoinRoom,
        respondJoinRequest,
        addMemberToRoom,
        endRoomSession,
        updateBroadcastSettings,
        dropOutRoom,
        leaveRoom,
        renameCurrentRoom,
        sendMessage,
        scheduleMessage,
        listScheduledMessages,
        cancelScheduledMessage,
        forwardMessage,
        editMessage,
        deleteMessage,
        togglePin,
        createPoll,
        voteOnPoll,
        launchTrivia,
        submitTriviaAnswer,
        createSplitBill,
        toggleSplitPaid,
        launchIcebreaker,
        voteOnIcebreaker,
        sendSoundEffect,
        launchDuel,
        makeDuelMove,
        launchTimer,
        controlTimer,
        addResource,
        removeResource,
        addBotToRoom,
        removeBotFromRoom,
        triggerBot,
        polishMessage,
        editImageWithAI,
        addReaction,
        isRoomAdmin,
        canApproveRequests,
        isOnline,
        wsConnected,
        onlineUsers,
        peers,
        sendTypingSignal,
        typingUsers,
        typingByRoom,
        isConnecting,
        connectionError,
        theme,
        setAppTheme,
        accentColor,
        setAccentTheme,
        chatBg,
        setChatBg,
        togglePinRoom,
        toggleMuteRoom,
        extendRoomExpiry,
        markRoomAsReadById,
        markRoomAsUnreadById,
        updateRoomAppearance,
        updateRoomSharedTheme,
        setRoomMemberAdmin,
        fetchPeekMessages,
        quickReplyToRoom,
        initializeTip,
        sendTipFromWallet,
        verifyPaystackPayment,
        wallet,
        walletTransactions,
        walletLoading,
        refreshWallet,
        monetization,
        refreshMonetization,
        purchaseMonetizationItem,
        applyPurchaseRoomUpdate,
        initializeWalletTopup,
        listPaystackBanks,
        saveWalletPayoutSettings,
        withdrawWalletFunds,
        authToken,
        push,
        activeCall,
        activeCallMinimized,
        setActiveCallMinimized,
        incomingCall,
        callLogs,
        unseenMissedCalls,
        refreshCalls,
        markCallsSeen,
        startCall,
        startDirectCall,
        acceptIncomingCall,
        declineIncomingCall,
        endActiveCall,
        upgradeCallToVideo,
        inviteToActiveCall,
        requestCallToken,
        e2eeSupported,
        e2eeFingerprint,
        e2eePublicKey,
        e2eeHasBackupToRestore,
        e2eeKeyMismatch,
        e2eeSyncMode,
        e2eeHasSyncedKey,
        e2eeHasPasskeyVault,
        e2eeHasPasskey,
        e2eeNeedsUnlock,
        setE2eeSyncMode,
        saveE2eePasskeyVault,
        removeE2eePasskeyVault,
        unlockE2eeWithPasskey,
        backupE2eeKey,
        restoreE2eeKey,
        rotateE2eeKey,
        getDirectRoomSafetyInfo,
        syncDirectRoomKeys,
        markChangelogSeenOnServer,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used within AppProvider');
  return context;
};
