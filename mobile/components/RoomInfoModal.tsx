/**
 * RoomInfoModal — bottom sheet with room details, members, and admin settings.
 */
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useCallback, useEffect, useState } from 'react';
import { Image } from 'expo-image';
import {
  Bell,
  BellOff,
  Check,
  Clock,
  Copy,
  Pin,
  PinOff,
  Trash2,
  UserMinus,
  Users,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Room, RoomMemberSummary } from '@shared/types';
import { RoomType } from '@shared/types';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';

export interface RoomInfoModalProps {
  visible: boolean;
  room: Room;
  members: RoomMemberSummary[];
  onClose: () => void;
  token: string | null;
}

const ACCENT_OPTIONS = [
  '#007BFF',
  '#10B981',
  '#F97316',
  '#E11D48',
];

const AVATAR_COLORS = [
  '#6366F1', '#8B5CF6', '#EC4899', '#F59E0B', '#10B981',
  '#3B82F6', '#EF4444', '#14B8A6', '#F97316', '#06B6D4',
];

function avatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .map((w) => w[0] ?? '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

interface JoinRequest {
  id: string;
  userId: string;
  userName: string;
  userAvatar?: string;
  message?: string;
}

export default function RoomInfoModal({
  visible,
  room,
  members,
  onClose,
  token,
}: RoomInfoModalProps) {
  const insets = useSafeAreaInsets();
  const { theme, accent } = useTheme();
  const { user } = useAuth();

  const [roomName, setRoomName] = useState(room.name);
  const [isMuted, setIsMuted] = useState(room.isMuted ?? false);
  const [isPinned, setIsPinned] = useState(room.isPinned ?? false);
  const [joinRequests, setJoinRequests] = useState<JoinRequest[]>([]);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [copied, setCopied] = useState(false);

  const isAdmin =
    room.adminIds?.includes(user?.id ?? '') || room.createdBy === user?.id;
  const isLive = room.isBroadcast ?? false;
  const typeBadge =
    room.type === RoomType.GROUP
      ? 'Group'
      : room.isDirect
      ? 'Private'
      : isLive
      ? 'Live'
      : 'Room';

  const baseUrl = process.env.EXPO_PUBLIC_API_URL ?? '';

  // Load join requests for admins.
  useEffect(() => {
    if (!visible || !isAdmin || !token) return;
    fetch(`${baseUrl}/api/rooms/${room.id}/join-requests`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((data: JoinRequest[]) => setJoinRequests(Array.isArray(data) ? data : []))
      .catch(() => setJoinRequests([]));
  }, [visible, isAdmin, token, room.id, baseUrl]);

  const handleCopyCode = useCallback(() => {
    // expo-clipboard not available; show alert with the code.
    Alert.alert('Room code', room.id, [{ text: 'OK' }]);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }, [room.id]);

  const handleRename = useCallback(async () => {
    if (!roomName.trim() || roomName.trim() === room.name) return;
    try {
      await fetch(`${baseUrl}/api/rooms/${room.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name: roomName.trim() }),
      });
    } catch {
      Alert.alert('Error', 'Could not rename room');
    }
  }, [roomName, room.name, room.id, token, baseUrl]);

  const handleExtend = useCallback(async () => {
    try {
      await fetch(`${baseUrl}/api/rooms/${room.id}/extend`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      Alert.alert('Extended', 'Room extended by 48 hours');
    } catch {
      Alert.alert('Error', 'Could not extend room');
    }
  }, [room.id, token, baseUrl]);

  const handleEndSession = useCallback(async () => {
    try {
      await fetch(`${baseUrl}/api/rooms/${room.id}/end`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      onClose();
    } catch {
      Alert.alert('Error', 'Could not end session');
    }
  }, [room.id, token, baseUrl, onClose]);

  const handleRemoveMember = useCallback(
    (memberId: string, memberName: string) => {
      Alert.alert('Remove member', `Remove ${memberName} from this room?`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              await fetch(`${baseUrl}/api/rooms/${room.id}/members/${memberId}`, {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${token}` },
              });
            } catch {
              Alert.alert('Error', 'Could not remove member');
            }
          },
        },
      ]);
    },
    [room.id, token, baseUrl],
  );

  const handleRespondRequest = useCallback(
    async (requestId: string, action: 'approve' | 'reject') => {
      try {
        await fetch(`${baseUrl}/api/rooms/${room.id}/join-requests/${requestId}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action }),
        });
        setJoinRequests((prev) => prev.filter((r) => r.id !== requestId));
      } catch {
        Alert.alert('Error', 'Could not handle request');
      }
    },
    [room.id, token, baseUrl],
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <TouchableOpacity
        style={styles.backdrop}
        activeOpacity={1}
        onPress={onClose}
      />
      <View
        style={[
          styles.sheet,
          {
            paddingBottom: insets.bottom + 16,
            backgroundColor: theme.card,
          },
        ]}
      >
        {/* Handle */}
        <View style={[styles.handle, { backgroundColor: theme.border }]} />

        {/* Header */}
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <Users color={accent.hex} size={20} />
          <Text style={[styles.headerTitle, { color: theme.text }]}>
            Room Details
          </Text>
          {isLive && (
            <View style={styles.liveChip}>
              <View style={styles.liveDot} />
              <Text style={styles.liveText}>Live</Text>
            </View>
          )}
          <TouchableOpacity onPress={onClose} hitSlop={8} style={{ marginLeft: 'auto' }}>
            <X color={theme.muted} size={20} />
          </TouchableOpacity>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          {/* ── Room identity ── */}
          {!room.isDirect && (
            <View style={[styles.section, { borderColor: theme.border, backgroundColor: theme.bg }]}>
              {isAdmin ? (
                <View style={styles.renameRow}>
                  <TextInput
                    style={[styles.renameInput, { color: theme.text, borderColor: theme.border, backgroundColor: theme.card }]}
                    value={roomName}
                    onChangeText={setRoomName}
                    onSubmitEditing={handleRename}
                    returnKeyType="done"
                    placeholder="Room name"
                    placeholderTextColor={theme.muted}
                  />
                </View>
              ) : (
                <Text style={[styles.roomNameText, { color: theme.text }]}>{room.name}</Text>
              )}

              <View style={styles.codeRow}>
                <View style={styles.codeBlock}>
                  <Text style={[styles.codeLabel, { color: theme.muted }]}>Invite code</Text>
                  <Text style={[styles.codeText, { color: theme.text }]}>{room.id}</Text>
                </View>
                <TouchableOpacity
                  style={[styles.copyBtn, { backgroundColor: copied ? '#10B981' : accent.hex }]}
                  onPress={handleCopyCode}
                  activeOpacity={0.8}
                >
                  {copied ? (
                    <Check color="#ffffff" size={14} />
                  ) : (
                    <Copy color="#ffffff" size={14} />
                  )}
                  <Text style={styles.copyBtnText}>{copied ? 'Copied' : 'Copy'}</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.badgeRow}>
                <View style={[styles.badge, { backgroundColor: accent.hex + '22', borderColor: accent.hex + '44' }]}>
                  <Text style={[styles.badgeText, { color: accent.hex }]}>{typeBadge}</Text>
                </View>
                {room.onlineCount !== undefined && (
                  <Text style={[styles.onlineCount, { color: theme.muted }]}>
                    {room.onlineCount} online
                  </Text>
                )}
              </View>
            </View>
          )}

          {/* ── Actions row ── */}
          <View style={styles.actionsRow}>
            <TouchableOpacity
              style={[
                styles.actionBtn,
                {
                  borderColor: isPinned ? '#F59E0B44' : theme.border,
                  backgroundColor: isPinned ? '#F59E0B11' : theme.bg,
                },
              ]}
              onPress={() => setIsPinned((v) => !v)}
              activeOpacity={0.8}
            >
              {isPinned ? (
                <PinOff color="#F59E0B" size={16} />
              ) : (
                <Pin color={theme.muted} size={16} />
              )}
              <Text style={[styles.actionBtnText, { color: isPinned ? '#F59E0B' : theme.text }]}>
                {isPinned ? 'Pinned' : 'Pin'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.actionBtn,
                {
                  borderColor: isMuted ? theme.border : theme.border,
                  backgroundColor: theme.bg,
                },
              ]}
              onPress={() => setIsMuted((v) => !v)}
              activeOpacity={0.8}
            >
              {isMuted ? (
                <BellOff color={theme.muted} size={16} />
              ) : (
                <Bell color={theme.muted} size={16} />
              )}
              <Text style={[styles.actionBtnText, { color: theme.text }]}>
                {isMuted ? 'Muted' : 'Mute'}
              </Text>
            </TouchableOpacity>

            {isAdmin && (
              <TouchableOpacity
                style={[styles.actionBtn, { borderColor: '#10B98144', backgroundColor: '#10B98111' }]}
                onPress={handleExtend}
                activeOpacity={0.8}
              >
                <Clock color="#10B981" size={16} />
                <Text style={[styles.actionBtnText, { color: '#10B981' }]}>+48h</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.actionBtn, { borderColor: '#EF444444', backgroundColor: '#EF444411' }]}
              onPress={() => {
                if (isAdmin) {
                  setConfirmEnd(true);
                } else {
                  Alert.alert('Leave room', 'Leave this room?', [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Leave', style: 'destructive', onPress: onClose },
                  ]);
                }
              }}
              activeOpacity={0.8}
            >
              <Trash2 color="#EF4444" size={16} />
              <Text style={[styles.actionBtnText, { color: '#EF4444' }]}>
                {isAdmin ? 'End' : 'Leave'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* ── Confirm end session ── */}
          {confirmEnd && (
            <View style={[styles.section, { borderColor: '#EF444444', backgroundColor: '#EF444411' }]}>
              <Text style={[styles.sectionTitle, { color: '#EF4444' }]}>
                End session for everyone?
              </Text>
              <View style={styles.confirmRow}>
                <TouchableOpacity
                  style={[styles.confirmCancelBtn, { borderColor: theme.border, backgroundColor: theme.card }]}
                  onPress={() => setConfirmEnd(false)}
                >
                  <Text style={[styles.confirmCancelText, { color: theme.text }]}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.confirmEndBtn}
                  onPress={handleEndSession}
                >
                  <Text style={styles.confirmEndText}>End Session</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* ── Members list ── */}
          <View style={[styles.sectionHeader]}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>
              Members · {members.length}
            </Text>
          </View>
          <FlatList
            data={members}
            keyExtractor={(m) => m.id}
            scrollEnabled={false}
            renderItem={({ item: m }) => (
              <View style={[styles.memberRow, { borderBottomColor: theme.border }]}>
                <View style={styles.memberAvatarWrap}>
                  {m.avatarUrl ? (
                    <Image
                      source={{ uri: m.avatarUrl }}
                      style={styles.memberAvatar}
                      contentFit="cover"
                    />
                  ) : (
                    <View
                      style={[
                        styles.memberAvatar,
                        { backgroundColor: avatarColor(m.name), alignItems: 'center', justifyContent: 'center' },
                      ]}
                    >
                      <Text style={styles.memberAvatarInitials}>
                        {getInitials(m.name)}
                      </Text>
                    </View>
                  )}
                  {m.isOnline && (
                    <View style={[styles.onlineDot, { borderColor: theme.card }]} />
                  )}
                </View>

                <View style={{ flex: 1 }}>
                  <Text style={[styles.memberName, { color: theme.text }]}>{m.name}</Text>
                  <Text style={[styles.memberUsername, { color: theme.muted }]}>
                    @{m.username ?? m.name}
                  </Text>
                </View>

                {m.isAdmin && (
                  <View style={[styles.roleBadge, { backgroundColor: accent.hex + '22', borderColor: accent.hex + '44' }]}>
                    <Text style={[styles.roleBadgeText, { color: accent.hex }]}>Admin</Text>
                  </View>
                )}

                {isAdmin && m.id !== user?.id && (
                  <TouchableOpacity
                    hitSlop={8}
                    onPress={() => handleRemoveMember(m.id, m.name)}
                  >
                    <UserMinus color="#EF4444" size={18} />
                  </TouchableOpacity>
                )}
              </View>
            )}
          />

          {/* ── Join requests ── */}
          {isAdmin && joinRequests.length > 0 && (
            <>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: theme.text }]}>
                  Join requests · {joinRequests.length}
                </Text>
              </View>
              {joinRequests.map((req) => (
                <View key={req.id} style={[styles.requestRow, { borderColor: theme.border, backgroundColor: theme.bg }]}>
                  <View style={[styles.reqAvatar, { backgroundColor: avatarColor(req.userName), alignItems: 'center', justifyContent: 'center' }]}>
                    <Text style={styles.memberAvatarInitials}>{getInitials(req.userName)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.memberName, { color: theme.text }]}>{req.userName}</Text>
                    {req.message ? (
                      <Text style={[styles.memberUsername, { color: theme.muted }]} numberOfLines={1}>
                        {req.message}
                      </Text>
                    ) : null}
                  </View>
                  <TouchableOpacity
                    style={[styles.reqBtn, { backgroundColor: '#10B981' }]}
                    onPress={() => handleRespondRequest(req.id, 'approve')}
                  >
                    <Text style={styles.reqBtnText}>Approve</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.reqBtn, { backgroundColor: '#EF4444', marginLeft: 6 }]}
                    onPress={() => handleRespondRequest(req.id, 'reject')}
                  >
                    <Text style={styles.reqBtnText}>Decline</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </>
          )}

          {/* ── Accent color picker (admin) ── */}
          {isAdmin && (
            <>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: theme.text }]}>Appearance</Text>
              </View>
              <View style={[styles.section, { borderColor: theme.border, backgroundColor: theme.bg }]}>
                <Text style={[styles.fieldLabel, { color: theme.muted }]}>Accent color</Text>
                <View style={styles.accentRow}>
                  {ACCENT_OPTIONS.map((hex) => (
                    <TouchableOpacity
                      key={hex}
                      style={[
                        styles.accentCircle,
                        { backgroundColor: hex },
                        accent.hex === hex && styles.accentCircleSelected,
                      ]}
                      onPress={() => {/* Per-room accent is applied via RoomInfoModal; global accent is in settings */}}
                      activeOpacity={0.8}
                    >
                      {accent.hex === hex && <Check color="#ffffff" size={14} />}
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '88%',
  },
  handle: {
    width: 40,
    height: 5,
    borderRadius: 3,
    alignSelf: 'center',
    marginVertical: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  liveChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EF444422',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#EF4444',
  },
  liveText: {
    color: '#EF4444',
    fontSize: 11,
    fontWeight: '700',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
  },
  section: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
  },
  sectionHeader: {
    marginBottom: 10,
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  renameRow: {
    marginBottom: 10,
  },
  renameInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
    fontWeight: '600',
  },
  roomNameText: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 10,
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  codeBlock: {
    flex: 1,
  },
  codeLabel: {
    fontSize: 11,
    marginBottom: 2,
  },
  codeText: {
    fontFamily: 'monospace',
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 2,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  copyBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
  },
  badge: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  onlineCount: {
    fontSize: 12,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
    flexWrap: 'wrap',
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  confirmRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  confirmCancelBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  confirmCancelText: {
    fontSize: 13,
    fontWeight: '600',
  },
  confirmEndBtn: {
    flex: 1,
    borderRadius: 12,
    backgroundColor: '#EF4444',
    paddingVertical: 10,
    alignItems: 'center',
  },
  confirmEndText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  memberAvatarWrap: {
    position: 'relative',
  },
  memberAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  memberAvatarInitials: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  onlineDot: {
    position: 'absolute',
    bottom: 1,
    right: 1,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#10B981',
    borderWidth: 2,
  },
  memberName: {
    fontSize: 14,
    fontWeight: '600',
  },
  memberUsername: {
    fontSize: 12,
    marginTop: 1,
  },
  roleBadge: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
    marginRight: 6,
  },
  roleBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  requestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
  },
  reqAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  reqBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  reqBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 10,
  },
  accentRow: {
    flexDirection: 'row',
    gap: 10,
  },
  accentCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accentCircleSelected: {
    borderWidth: 3,
    borderColor: '#ffffff',
  },
});
