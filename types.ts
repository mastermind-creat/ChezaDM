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
  whatsappBot?: {
    apiKey: string;
    webhookUrl: string;
    enabled: boolean;
  };
}

export interface FriendSummary {
  id: string;
  name: string;
  username: string;
  avatarUrl?: string;
  vibe?: string;
}

export interface FriendRequestSummary extends FriendSummary {
  createdAt: number;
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
}

export interface RoomReadReceipt {
  userId: string;
  lastReadAt: number;
}

export enum MessageType {
  TEXT = 'TEXT',
  IMAGE = 'IMAGE',
  VIDEO = 'VIDEO',
  AUDIO = 'AUDIO',
  FILE = 'FILE',
  POLL = 'POLL',
  TRIVIA = 'TRIVIA',
  SPLIT = 'SPLIT',
  ICEBREAKER = 'ICEBREAKER',
  SOUNDBOARD = 'SOUNDBOARD',
  SYSTEM = 'SYSTEM',
  STICKER = 'STICKER',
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

export interface Message {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderUsername?: string;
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
}

export type ThemeType = 'light' | 'dark' | 'kenya' | 'midnight' | 'sunset' | 'matrix';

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
  broadcastNote?: string;
  onlineCount?: number;
  memberCount?: number;
  creatorName?: string;
  isMember?: boolean;
  requestStatus?: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
  isDirect?: boolean;
  directParticipant?: FriendSummary;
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
