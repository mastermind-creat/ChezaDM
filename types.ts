export type UserRole = 'user' | 'super_admin' | 'admin' | 'moderator' | 'support' | 'finance';
export type UserStatus = 'active' | 'suspended' | 'banned';

export interface User {
  id: string;
  name: string;
  username?: string;
  email?: string;
  phone?: string;
  location?: string;
  bio?: string;
  isAnonymous: boolean;
  avatarUrl?: string;
  vibe?: string;
  role?: UserRole;
  status?: UserStatus;
  mustChangePassword?: boolean;
  lastAuthAt?: number;
  whatsappBot?: {
    apiKey: string;
    hasApiKey?: boolean;
    webhookUrl: string;
    enabled: boolean;
  };
  e2eePublicKey?: string;
  e2eeKeyFingerprint?: string;
  e2eeKeyUpdatedAt?: number;
  e2eeSyncMode?: E2eeSyncMode;
  hasE2eeSyncedKey?: boolean;
  hasE2eePasskeyVault?: boolean;
  hasE2eeBackup?: boolean;
  seenChangelogId?: string;
  isVerified?: boolean;
  premiumExpiresAt?: number;
  bubbleStyle?: string;
  selectedThemeId?: string;
  totpEnabled?: boolean;
  hasPassword?: boolean;
  linkedProviders?: ('google' | 'github')[];
}

export type E2eeSyncMode = 'all_devices' | 'current_device';

export interface FriendSummary {
  id: string;
  name: string;
  username: string;
  avatarUrl?: string;
  vibe?: string;
  isOnline?: boolean;
  lastSeen?: number;
  e2eePublicKey?: string;
  e2eeKeyFingerprint?: string;
  isVerified?: boolean;
  premiumExpiresAt?: number;
}

export type MomentAudience = 'FRIENDS' | 'CLOSE_FRIENDS';

export interface MomentViewer {
  userId: string;
  userName: string;
  username?: string;
  avatarUrl?: string;
  viewedAt: number;
  reaction?: string;
}

export interface Moment {
  id: string;
  userId: string;
  userName: string;
  username?: string;
  avatarUrl?: string;
  text: string;
  bgColor?: string;
  mediaUrl?: string;
  mediaType?: string;
  mediaName?: string;
  durationSec?: number;
  audience: MomentAudience;
  createdAt: number;
  expiresAt: number;
  reactions: Record<string, number>;
  myReaction?: string;
  viewedByMe?: boolean;
  viewCount?: number;
  repostedFromUserId?: string;
  repostedFromName?: string;
  repostedFromUsername?: string;
}

export interface FriendRequestSummary extends FriendSummary {
  createdAt: number;
}

export type FriendRelationshipStatus =
  | 'NONE'
  | 'FRIEND'
  | 'INCOMING_REQUEST'
  | 'OUTGOING_REQUEST';

export interface CommunityUser {
  id: string;
  name: string;
  username: string;
  avatarUrl?: string;
  vibe?: string;
  bio?: string;
  location?: string;
  createdAt: number;
  isOnline?: boolean;
  lastSeen?: number;
  isVerified?: boolean;
  relationship: FriendRelationshipStatus;
}

export interface StarredMessageItem {
  messageId: string;
  roomId: string;
  roomName: string;
  isDirect?: boolean;
  senderId: string;
  senderName: string;
  senderUsername?: string;
  content: string;
  type: MessageType;
  timestamp: number;
  starredAt: number;
  meta?: MessageMeta | null;
  e2eeError?: boolean;
}

export interface MutualGroupSummary {
  id: string;
  name: string;
  memberCount: number;
  isBroadcast?: boolean;
  expiresAt?: number;
}

export interface EligibleAddGroupSummary {
  id: string;
  name: string;
  memberCount: number;
  alreadyMember: boolean;
}

export interface ChatUserProfile {
  id: string;
  name: string;
  username?: string;
  avatarUrl?: string;
  bio?: string;
  location?: string;
  vibe?: string;
  isAnonymous: boolean;
  isOwnProfile?: boolean;
  isOnline?: boolean;
  lastSeen?: number;
  createdAt?: number;
  isVerified?: boolean;
  premiumExpiresAt?: number;
  email?: string;
  phone?: string;
  e2eePublicKey?: string;
  e2eeKeyFingerprint?: string;
  e2eeKeyUpdatedAt?: number;
  hasE2eeBackup?: boolean;
  isBlockedByMe?: boolean;
  hasBlockedMe?: boolean;
  isCloseFriend?: boolean;
  directRoomId?: string;
  directRoomMuted?: boolean;
  directRoomPinned?: boolean;
  directRoomTheme?: ThemeType;
  directRoomAccentColor?: string;
  directRoomWallpaper?: string;
  directRoomSharedTheme?: ThemeType;
  directRoomSharedAccentColor?: string;
  directRoomSharedWallpaper?: string;
  directRoomSharedBy?: string;
  mutualGroups?: MutualGroupSummary[];
  eligibleAddGroups?: EligibleAddGroupSummary[];
}

export interface RoomReadReceipt {
  userId: string;
  userName?: string;
  userUsername?: string;
  lastDeliveredAt: number;
  lastReadAt: number;
}

export interface RoomMemberSummary {
  id: string;
  name: string;
  username?: string;
  avatarUrl?: string;
  vibe?: string;
  isCreator: boolean;
  isAdmin: boolean;
  isOnline?: boolean;
  lastSeen?: number;
  e2eePublicKey?: string;
  e2eeKeyFingerprint?: string;
  isVerified?: boolean;
  premiumExpiresAt?: number;
  bubbleStyle?: string;
  selectedThemeId?: string;
}

export enum MessageType {
  TEXT = 'TEXT',
  IMAGE = 'IMAGE',
  VIDEO = 'VIDEO',
  AUDIO = 'AUDIO',
  FILE = 'FILE',
  GIF = 'GIF',
  POLL = 'POLL',
  TRIVIA = 'TRIVIA',
  SPLIT = 'SPLIT',
  ICEBREAKER = 'ICEBREAKER',
  SOUNDBOARD = 'SOUNDBOARD',
  DUEL = 'DUEL',
  TIMER = 'TIMER',
  SYSTEM = 'SYSTEM',
  STICKER = 'STICKER',
  CALL = 'CALL',
}

export interface CallData {
  callId: string;
  kind: 'audio' | 'video';
  outcome: 'missed' | 'declined' | 'ended' | 'busy';
  callerId: string;
  callerName: string;
  durationSec?: number;
}

export type CallDirection = 'incoming' | 'outgoing' | 'missed' | 'declined';

export interface CallLogEntry {
  id: string;
  roomId: string;
  roomName: string;
  isDirect: boolean;
  kind: 'audio' | 'video';
  direction: CallDirection;
  status: 'RINGING' | 'ANSWERED' | 'MISSED' | 'DECLINED' | 'ENDED';
  durationSec: number;
  startedAt: number;
  answeredAt?: number;
  endedAt?: number;
  seen: boolean;
  peer: {
    id: string;
    name: string;
    username?: string;
    avatarUrl?: string;
  };
}

export enum MessageStatus {
  SENT = 'SENT',
  PENDING = 'PENDING',
  ERROR = 'ERROR',
}

export interface PollOption {
  id: string;
  text: string;
  votes: string[];
}

export interface PollData {
  question: string;
  options: PollOption[];
}

export interface TriviaData {
  category: string;
  question: string;
  options: string[];
  correctIndex: number;
  points: number;
  answers: Record<string, { optionIndex: number; userName: string; isCorrect: boolean }>;
}

export interface SplitParticipant {
  userId: string;
  userName: string;
  paid: boolean;
  updatedAt: number;
}

export interface SplitData {
  title: string;
  totalAmount: number;
  currency: string;
  targetPeople: number;
  participants: SplitParticipant[];
}

export interface IcebreakerData {
  prompt: string;
  optionA: string;
  optionB: string;
  votesA: string[];
  votesB: string[];
}

export interface SoundboardData {
  effectId: string;
  label: string;
}

export interface DuelData {
  challengerId: string;
  challengerName: string;
  opponentId?: string;
  opponentName?: string;
  board: Array<'X' | 'O' | null>;
  turn: 'X' | 'O';
  winner: 'X' | 'O' | 'DRAW' | null;
  winLine?: number[];
}

export interface TimerData {
  label: string;
  durationSec: number;
  startedAt: number;
  endAt: number;
  pausedRemainingSec?: number | null;
  createdBy: string;
  createdByName: string;
}

export interface LinkPreviewData {
  url: string;
  domain: string;
  title?: string;
  description?: string;
  image?: string;
}

export interface GifData {
  id?: string;
  url: string;
  previewUrl?: string;
  width?: number;
  height?: number;
  title?: string;
}

export interface MediaFileData {
  name: string;
  size: number;
  mimeType: string;
  url: string;
  publicId?: string;
  resourceType?: string;
  durationSec?: number;
  waveform?: number[];
  e2eeKey?: string;
  e2eeIv?: string;
  viewOnceId?: string;
}

export interface E2eeMeta {
  v: 1;
  sk: string;
  rp?: string;
  pk?: string;
  encMeta?: string;
}

export interface MomentReplyMeta {
  momentId: string;
  authorId: string;
  authorName: string;
  authorUsername?: string;
  text?: string;
  bgColor?: string;
  mediaKind?: 'image' | 'video' | 'text';
  mediaUrl?: string;
}

export interface MessageMeta {
  gif?: GifData;
  linkPreview?: LinkPreviewData;
  file?: MediaFileData;
  caption?: string;
  e2ee?: E2eeMeta;
  momentReply?: MomentReplyMeta;
}

export interface Message {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderUsername?: string;
  senderBubbleStyle?: string;
  content: string;
  timestamp: number;
  expiresAt?: number;
  type: MessageType;
  status?: MessageStatus;
  isBot?: boolean;
  botType?: BotType;
  reactions?: Record<string, string[]>;
  replyTo?: string;
  isEdited?: boolean;
  isDeleted?: boolean;
  isPinned?: boolean;
  isSpoiler?: boolean;
  notificationMode?: 'SILENT' | 'URGENT';
  meta?: MessageMeta | null;
  e2eeEncrypted?: boolean;
  e2eeError?: boolean;
  e2eeRawContent?: string;
  e2eeRawMeta?: MessageMeta | null;
}

export interface ScheduledMessage {
  id: string;
  roomId: string;
  messageId: string;
  content: string;
  createdAt: number;
  sendAt?: number;
  sendWhenOnlineUserId?: string;
  status: 'PENDING' | 'SENDING';
}

export interface RoomResource {
  id: string;
  roomId: string;
  title: string;
  url: string;
  note?: string;
  category: 'link' | 'file' | 'media';
  addedBy: string;
  addedByName: string;
  createdAt: number;
}

export enum RoomType {
  PRIVATE = 'PRIVATE',
  GROUP = 'GROUP',
  CHAMA = 'CHAMA',
}

export type ChamaRole = 'chair' | 'secretary' | 'treasurer' | 'member';

export type ThemeType = 'light' | 'dark' | 'amoled' | 'kenya' | 'midnight' | 'sunset' | 'matrix';

export type AccentColorId = 'blue' | 'emerald' | 'orange' | 'rose';

export interface RoomUserPrefs {
  roomId: string;
  isPinned: boolean;
  isMuted: boolean;
  theme?: ThemeType | '';
  accentColor?: string;
  wallpaper?: string;
}

export interface RoomLastMessageSummary {
  id: string;
  senderId: string;
  senderName: string;
  senderUsername?: string;
  content: string;
  type: MessageType;
  status?: MessageStatus;
  timestamp: number;
  isSpoiler?: boolean;
  isBot?: boolean;
  meta?: MessageMeta | null;
  e2eeEncrypted?: boolean;
  e2eeError?: boolean;
  e2eeRawContent?: string;
  e2eeRawMeta?: MessageMeta | null;
}

export interface Room {
  id: string;
  name: string;
  type: RoomType;
  createdBy: string;
  createdAt: number;
  expiresAt?: number;
  activeBots: BotType[];
  adminIds: string[];
  theme?: ThemeType;
  isBroadcast?: boolean;
  requiresApproval?: boolean;
  allowMemberApproval?: boolean;
  broadcastNote?: string;
  onlineCount?: number;
  memberCount?: number;
  creatorName?: string;
  isMember?: boolean;
  requestStatus?: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
  isDirect?: boolean;
  directParticipant?: FriendSummary;
  lastMessage?: RoomLastMessageSummary | null;
  unreadCount?: number;
  peerLastDeliveredAt?: number;
  peerLastReadAt?: number;
  isPinned?: boolean;
  isMuted?: boolean;
  accentColor?: string;
  wallpaper?: string;
  sharedTheme?: ThemeType;
  sharedAccentColor?: string;
  sharedWallpaper?: string;
  sharedThemeBy?: string;
}

export interface RoomJoinRequest {
  id: string;
  roomId: string;
  userId: string;
  userName: string;
  userAvatar: string;
  message?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: number;
  updatedAt: number;
}

export enum BotType {
  MODERATOR = 'MODERATOR',
  MEME = 'MEME',
  TRANSLATOR = 'TRANSLATOR',
  SUMMARY = 'SUMMARY',
  HELPER = 'HELPER',
}

export interface BotConfig {
  type: BotType;
  name: string;
  description: string;
  icon: string;
  systemInstruction: string;
  triggers?: string[];
}

export type SignalType =
  | 'CHAT_MESSAGE'
  | 'TYPING_INDICATOR'
  | 'REACTION'
  | 'PEER_JOIN'
  | 'PEER_LEAVE'
  | 'JOIN_REQUEST'
  | 'JOIN_ACCEPTED'
  | 'MESSAGE_EDIT'
  | 'MESSAGE_DELETE';

export interface P2PSignal {
  type: SignalType;
  payload: any;
  senderId: string;
  senderName: string;
}

export interface DirectRoomSafetyInfo {
  myFingerprint: string;
  serverMyFingerprint?: string;
  peerFingerprint: string;
  safetyNumber: string;
  peerName: string;
  peerUsername?: string;
  localPublished: boolean;
  localMatchesServer: boolean;
  peerHasKey: boolean;
  needsBackupRestore: boolean;
  autoEncryptReady: boolean;
  syncedAt?: number;
}

export type WalletPayoutMethod = 'MPESA' | 'BANK';

export interface WalletPayoutSettings {
  method: WalletPayoutMethod | '';
  accountName: string;
  accountNumber: string;
  bankCode: string;
}

export interface WalletSummary {
  userId: string;
  currency: string;
  balanceKobo: number;
  balanceKes: number;
  pendingKobo: number;
  pendingKes: number;
  totalReceivedKobo: number;
  totalReceivedKes: number;
  totalSentKobo: number;
  totalSentKes: number;
  totalWithdrawnKobo: number;
  totalWithdrawnKes: number;
  payoutSettings: WalletPayoutSettings;
  paystackConfigured: boolean;
  updatedAt: number;
}

export type WalletLedgerType =
  | 'TIP_RECEIVED'
  | 'TIP_SENT'
  | 'TOPUP'
  | 'PURCHASE'
  | 'WITHDRAWAL'
  | 'WITHDRAWAL_REFUND';

export interface WalletTransactionItem {
  id: string;
  txType: WalletLedgerType;
  direction: 'CREDIT' | 'DEBIT';
  source?: 'PAYSTACK' | 'WALLET';
  amountKobo: number;
  amountKes: number;
  balanceAfterKobo: number;
  balanceAfterKes: number;
  currency: string;
  counterpartyId?: string;
  counterpartyName?: string;
  counterpartyUsername?: string;
  reference: string;
  description: string;
  status: 'COMPLETED' | 'PENDING' | 'FAILED';
  createdAt: number;
}

export interface PaystackBankOption {
  name: string;
  code: string;
  type: 'MPESA' | 'BANK';
}

export type MonetizationItemType = 'VERIFIED_BADGE' | 'VIDEO_THEME' | 'BUBBLE_STYLE' | 'ROOM_BOOST';
export type MonetizationPaymentMethod = 'WALLET' | 'STK_PUSH' | 'CHECKOUT';

export interface PlatformRevenueEntry {
  id: string;
  reference: string;
  itemType: MonetizationItemType;
  itemId: string;
  amountKes: number;
  source: 'PAYSTACK' | 'WALLET';
  channel?: string;
  description: string;
  createdAt: number;
}

export interface PlatformRevenueSummary {
  totalKes: number;
  totalCount: number;
  verifiedKes: number;
  themesKes: number;
  bubblesKes: number;
  boostsKes: number;
  recentEntries: PlatformRevenueEntry[];
}

export interface MonetizationStatus {
  isVerified: boolean;
  premiumExpiresAt: number;
  unlockedThemeIds: string[];
  unlockedBubbleIds: string[];
  verifiedPriceKes: number;
  verifiedDurationDays: number;
  videoThemePriceKes: number;
  roomBoostPriceKes: number;
  roomBoostDurationDays: number;
  platformRevenue?: PlatformRevenueSummary;
}

export interface MonetizationPurchaseResponse {
  status: 'COMPLETED' | 'STK_SENT' | 'PENDING_CHECKOUT';
  paymentMethod: MonetizationPaymentMethod | 'FREE';
  reference: string;
  authorizationUrl?: string;
  displayText?: string;
  amountKes: number;
  itemType: MonetizationItemType;
  itemId: string;
  user?: User;
  wallet?: WalletSummary;
  monetization?: MonetizationStatus;
  room?: Room;
}
