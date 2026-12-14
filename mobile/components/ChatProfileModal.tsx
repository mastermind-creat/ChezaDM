/**
 * ChatProfileModal — user profile bottom sheet shown when tapping a sender avatar.
 */
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import {
  MapPin,
  MessageSquare,
  Shield,
  ShieldOff,
  Flag,
  Star,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ChatUserProfile } from '@shared/types';
import { formatLastSeen } from '@shared/utils/presence';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';

export interface ChatProfileModalProps {
  visible: boolean;
  roomId: string;
  userId: string;
  onClose: () => void;
}

type FriendStatus = 'none' | 'friends' | 'incoming' | 'outgoing';

const REPORT_REASONS = [
  'Spam',
  'Harassment or abuse',
  'Scam or fraud',
  'Impersonation',
  'Inappropriate content',
];

function formatFingerprintShort(fingerprint?: string): string {
  if (!fingerprint) return 'Not set';
  const clean = fingerprint.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (clean.length < 8) return fingerprint;
  return clean.match(/.{1,4}/g)?.slice(0, 4).join(' ') ?? fingerprint;
}

interface ProfileApiResponse extends ChatUserProfile {
  friendStatus?: FriendStatus;
  directRoomId?: string;
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .map((w) => w[0] ?? '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

const AVATAR_COLORS = [
  '#6366F1', '#8B5CF6', '#EC4899', '#F59E0B', '#10B981',
  '#3B82F6', '#EF4444', '#14B8A6', '#F97316', '#06B6D4',
];

function avatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export default function ChatProfileModal({
  visible,
  roomId,
  userId,
  onClose,
}: ChatProfileModalProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { theme, accent } = useTheme();
  const { token, user } = useAuth();

  const [profile, setProfile] = useState<ProfileApiResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [friendStatus, setFriendStatus] = useState<FriendStatus>('none');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [isCloseFriend, setIsCloseFriend] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);

  const baseUrl = process.env.EXPO_PUBLIC_API_URL ?? '';

  useEffect(() => {
    if (!visible || !userId || !token) return;
    setProfile(null);
    setError('');
    setLoading(true);
    setConfirmRemove(false);
    setShowReport(false);

    (async () => {
      try {
        const [profileRes, friendsRes] = await Promise.all([
          fetch(`${baseUrl}/api/rooms/${roomId}/members/${userId}/profile`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch(`${baseUrl}/api/friends`, {
            headers: { Authorization: `Bearer ${token}` },
          }).catch(() => null),
        ]);
        if (!profileRes.ok) throw new Error(`${profileRes.status}`);
        const raw = (await profileRes.json()) as
          | ProfileApiResponse
          | { profile: ProfileApiResponse };
        const data: ProfileApiResponse =
          'profile' in raw && raw.profile ? raw.profile : (raw as ProfileApiResponse);
        setProfile(data);
        setIsBlocked(Boolean(data.isBlockedByMe));
        setIsCloseFriend(Boolean(data.isCloseFriend));

        // Derive friend status from the friends lists (profile payload has no friendStatus).
        let status: FriendStatus = 'none';
        if (friendsRes?.ok) {
          const lists = (await friendsRes.json()) as {
            friends?: Array<{ id: string }>;
            incomingRequests?: Array<{ id: string }>;
            outgoingRequests?: Array<{ id: string }>;
          };
          if ((lists.friends ?? []).some((f) => f.id === data.id)) status = 'friends';
          else if ((lists.incomingRequests ?? []).some((f) => f.id === data.id)) status = 'incoming';
          else if ((lists.outgoingRequests ?? []).some((f) => f.id === data.id)) status = 'outgoing';
        }
        setFriendStatus(data.friendStatus ?? status);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Could not load profile');
      } finally {
        setLoading(false);
      }
    })();
  }, [visible, userId, roomId, token, baseUrl]);

  const handleSendRequest = useCallback(async () => {
    if (!profile || working) return;
    setWorking(true);
    try {
      const res = await fetch(`${baseUrl}/api/friends/requests`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ recipientId: profile.id }),
      });
      if (!res.ok && res.status !== 409) throw new Error('Request failed');
      setFriendStatus('outgoing');
    } catch {
      Alert.alert('Error', 'Could not send friend request');
    } finally {
      setWorking(false);
    }
  }, [profile, working, token, baseUrl]);

  const handleAcceptRequest = useCallback(async () => {
    if (!profile || working) return;
    setWorking(true);
    try {
      const res = await fetch(`${baseUrl}/api/friends/requests/${profile.id}/respond`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'accept' }),
      });
      if (!res.ok) throw new Error('Accept failed');
      setFriendStatus('friends');
    } catch {
      Alert.alert('Error', 'Could not accept request');
    } finally {
      setWorking(false);
    }
  }, [profile, working, token, baseUrl]);

  const handleDeclineRequest = useCallback(async () => {
    if (!profile || working) return;
    setWorking(true);
    try {
      const res = await fetch(`${baseUrl}/api/friends/requests/${profile.id}/respond`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'decline' }),
      });
      if (!res.ok) throw new Error('Decline failed');
      setFriendStatus('none');
    } catch {
      Alert.alert('Error', 'Could not decline request');
    } finally {
      setWorking(false);
    }
  }, [profile, working, token, baseUrl]);

  const handleCancelRequest = useCallback(async () => {
    if (!profile || working) return;
    setWorking(true);
    try {
      const res = await fetch(`${baseUrl}/api/friends/requests/${profile.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Cancel failed');
      setFriendStatus('none');
    } catch {
      Alert.alert('Error', 'Could not cancel request');
    } finally {
      setWorking(false);
    }
  }, [profile, working, token, baseUrl]);

  const handleRemoveFriend = useCallback(async () => {
    if (!profile || working) return;
    setWorking(true);
    try {
      const res = await fetch(`${baseUrl}/api/friends/${profile.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Remove failed');
      setFriendStatus('none');
      setIsCloseFriend(false);
      setConfirmRemove(false);
    } catch {
      Alert.alert('Error', 'Could not remove friend');
    } finally {
      setWorking(false);
    }
  }, [profile, working, token, baseUrl]);

  const handleToggleBlock = useCallback(async () => {
    if (!profile || working) return;
    const nextBlocked = !isBlocked;
    Alert.alert(
      nextBlocked ? 'Block user?' : 'Unblock user?',
      nextBlocked
        ? 'They can no longer message, call, or send you requests.'
        : 'Messaging and calls will be restored.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: nextBlocked ? 'Block' : 'Unblock',
          style: nextBlocked ? 'destructive' : 'default',
          onPress: async () => {
            setWorking(true);
            try {
              const res = await fetch(`${baseUrl}/api/users/${profile.id}/block`, {
                method: nextBlocked ? 'POST' : 'DELETE',
                headers: {
                  Authorization: `Bearer ${token}`,
                  'Content-Type': 'application/json',
                },
                body: nextBlocked ? JSON.stringify({}) : undefined,
              });
              if (!res.ok) throw new Error('Block failed');
              setIsBlocked(nextBlocked);
            } catch {
              Alert.alert('Error', nextBlocked ? 'Could not block user' : 'Could not unblock user');
            } finally {
              setWorking(false);
            }
          },
        },
      ],
    );
  }, [profile, working, isBlocked, token, baseUrl]);

  const handleToggleCloseFriend = useCallback(async () => {
    if (!profile || working) return;
    setWorking(true);
    try {
      const listRes = await fetch(`${baseUrl}/api/close-friends`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const listData = (await listRes.json().catch(() => ({}))) as {
        friendIds?: string[];
        error?: string;
      };
      if (!listRes.ok) throw new Error(listData.error || 'Could not load Close Friends');
      const current = listData.friendIds ?? [];
      const next = isCloseFriend
        ? current.filter((id) => id !== profile.id)
        : [...current, profile.id];
      const putRes = await fetch(`${baseUrl}/api/close-friends`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ friendIds: next }),
      });
      const putData = (await putRes.json().catch(() => ({}))) as { error?: string };
      if (!putRes.ok) throw new Error(putData.error || 'Could not update Close Friends');
      setIsCloseFriend((v) => !v);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not update Close Friends');
    } finally {
      setWorking(false);
    }
  }, [profile, working, isCloseFriend, token, baseUrl]);

  const handleSubmitReport = useCallback(async () => {
    if (!profile || working) return;
    setWorking(true);
    try {
      const res = await fetch(`${baseUrl}/api/users/${profile.id}/report`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          reason: reportReason,
          details: '',
          roomId,
          alsoBlock: false,
          alsoClearChat: false,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not submit report');
      setShowReport(false);
      Alert.alert('Report submitted', 'Thank you. Your report has been recorded.');
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not submit report');
    } finally {
      setWorking(false);
    }
  }, [profile, working, reportReason, roomId, token, baseUrl]);

  const isSelf = profile?.id === user?.id;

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

        {/* Close */}
        <View style={styles.closeBtnRow}>
          <TouchableOpacity onPress={onClose} hitSlop={8}>
            <X color={theme.muted} size={20} />
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={[styles.scrollContent, { paddingBottom: 24 }]}
          showsVerticalScrollIndicator={false}
        >
          {loading && !profile ? (
            <ActivityIndicator color={accent.hex} style={{ marginVertical: 32 }} />
          ) : error && !profile ? (
            <Text style={[styles.errorText, { color: '#EF4444' }]}>{error}</Text>
          ) : profile ? (
            <>
              {/* Avatar */}
              <View style={styles.avatarBlock}>
                {profile.avatarUrl ? (
                  <Image
                    source={{ uri: profile.avatarUrl }}
                    style={styles.avatar}
                    contentFit="cover"
                  />
                ) : (
                  <View
                    style={[
                      styles.avatar,
                      { backgroundColor: avatarColor(profile.name), alignItems: 'center', justifyContent: 'center' },
                    ]}
                  >
                    <Text style={styles.avatarInitials}>{getInitials(profile.name)}</Text>
                  </View>
                )}
                {!isSelf && (
                  <View
                    style={[
                      styles.onlineDot,
                      { backgroundColor: profile.isOnline ? '#10B981' : '#94A3B8', borderColor: theme.card },
                    ]}
                  />
                )}
              </View>

              <Text style={[styles.name, { color: theme.text }]}>{profile.name}</Text>
              {profile.username && (
                <Text style={[styles.username, { color: accent.hex }]}>@{profile.username}</Text>
              )}
              {!isSelf && (
                <Text style={[styles.lastSeen, { color: profile.isOnline ? '#10B981' : theme.muted }]}>
                  {profile.isOnline ? 'Online' : formatLastSeen(profile.lastSeen)}
                </Text>
              )}
              {profile.vibe && (
                <Text style={[styles.vibe, { color: theme.muted }]}>{profile.vibe}</Text>
              )}
              {profile.bio && (
                <Text style={[styles.bio, { color: theme.text }]}>{profile.bio}</Text>
              )}
              {profile.location && (
                <View style={styles.locationRow}>
                  <MapPin color={theme.muted} size={13} />
                  <Text style={[styles.locationText, { color: theme.muted }]}>{profile.location}</Text>
                </View>
              )}

              {/* Friend action buttons */}
              {!isSelf && (
                <View style={styles.actionsBlock}>
                  {friendStatus === 'friends' ? (
                    confirmRemove ? (
                      <View style={styles.confirmRow}>
                        <TouchableOpacity
                          style={[styles.confirmCancelBtn, { borderColor: theme.border, backgroundColor: theme.bg }]}
                          onPress={() => setConfirmRemove(false)}
                        >
                          <Text style={[styles.confirmCancelText, { color: theme.text }]}>Keep friend</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.confirmRemoveBtn}
                          onPress={handleRemoveFriend}
                          disabled={working}
                        >
                          <Text style={styles.confirmRemoveText}>
                            {working ? 'Removing…' : 'Remove'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <View style={styles.confirmRow}>
                        <View style={[styles.friendsChip, { borderColor: theme.border, backgroundColor: theme.bg }]}>
                          <UserCheck color="#10B981" size={16} />
                          <Text style={[styles.friendsChipText, { color: theme.text }]}>Friends</Text>
                        </View>
                        <TouchableOpacity
                          style={[styles.removeBtn, { borderColor: theme.border, backgroundColor: theme.bg }]}
                          onPress={() => setConfirmRemove(true)}
                        >
                          <UserMinus color="#EF4444" size={16} />
                        </TouchableOpacity>
                      </View>
                    )
                  ) : friendStatus === 'outgoing' ? (
                    <View style={styles.confirmRow}>
                      <View style={[styles.sentChip, { borderColor: theme.border, backgroundColor: theme.bg }]}>
                        <Text style={[styles.sentChipText, { color: theme.muted }]}>Request sent</Text>
                      </View>
                      <TouchableOpacity
                        style={[styles.cancelBtn, { borderColor: theme.border, backgroundColor: theme.bg }]}
                        onPress={handleCancelRequest}
                        disabled={working}
                      >
                        <Text style={[styles.cancelBtnText, { color: '#EF4444' }]}>
                          {working ? '…' : 'Cancel'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ) : friendStatus === 'incoming' ? (
                    <View style={styles.confirmRow}>
                      <TouchableOpacity
                        style={[styles.acceptBtn, { backgroundColor: '#10B981' }]}
                        onPress={handleAcceptRequest}
                        disabled={working}
                      >
                        <Text style={styles.acceptBtnText}>
                          {working ? '…' : 'Accept'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.declineBtn, { borderColor: theme.border, backgroundColor: theme.bg }]}
                        onPress={handleDeclineRequest}
                        disabled={working}
                      >
                        <Text style={[styles.declineBtnText, { color: '#EF4444' }]}>Decline</Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={[styles.addFriendBtn, { backgroundColor: accent.hex }]}
                      onPress={handleSendRequest}
                      disabled={working}
                      activeOpacity={0.8}
                    >
                      {working ? (
                        <ActivityIndicator color="#ffffff" size="small" />
                      ) : (
                        <UserPlus color="#ffffff" size={18} />
                      )}
                      <Text style={styles.addFriendText}>Add friend</Text>
                    </TouchableOpacity>
                  )}

                  {/* Send DM */}
                  {profile.directRoomId && (
                    <TouchableOpacity
                      style={[styles.dmBtn, { borderColor: theme.border, backgroundColor: theme.bg }]}
                      onPress={() => {
                        onClose();
                        router.push(`/(room)/${profile.directRoomId}`);
                      }}
                      activeOpacity={0.8}
                    >
                      <MessageSquare color={accent.hex} size={18} />
                      <Text style={[styles.dmBtnText, { color: theme.text }]}>Send message</Text>
                    </TouchableOpacity>
                  )}

                  {/* Close Friends (friends only) */}
                  {friendStatus === 'friends' && (
                    <TouchableOpacity
                      style={[styles.dmBtn, { borderColor: theme.border, backgroundColor: theme.bg }]}
                      onPress={handleToggleCloseFriend}
                      disabled={working}
                      activeOpacity={0.8}
                    >
                      <Star color={isCloseFriend ? '#F59E0B' : theme.muted} size={18} />
                      <Text style={[styles.dmBtnText, { color: theme.text }]}>
                        {isCloseFriend ? 'Close Friend — sees Close Friends Moments' : 'Add to Close Friends'}
                      </Text>
                    </TouchableOpacity>
                  )}

                  {/* Safety fingerprint */}
                  {profile.e2eeKeyFingerprint ? (
                    <View style={[styles.safetyBox, { borderColor: theme.border, backgroundColor: theme.bg }]}>
                      <Shield color={accent.hex} size={16} />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.safetyTitle, { color: theme.text }]}>Safety fingerprint</Text>
                        <Text style={[styles.safetyValue, { color: theme.muted }]}>
                          {formatFingerprintShort(profile.e2eeKeyFingerprint)}
                        </Text>
                      </View>
                    </View>
                  ) : null}

                  {/* Mutual groups */}
                  {profile.mutualGroups && profile.mutualGroups.length > 0 ? (
                    <View style={styles.mutualBlock}>
                      <Text style={[styles.mutualTitle, { color: theme.muted }]}>
                        {profile.mutualGroups.length} mutual group{profile.mutualGroups.length === 1 ? '' : 's'}
                      </Text>
                      {profile.mutualGroups.slice(0, 5).map((g) => (
                        <Text key={g.id} style={[styles.mutualItem, { color: theme.text }]} numberOfLines={1}>
                          {g.name} · {g.memberCount} members{g.isBroadcast ? ' · Live' : ''}
                        </Text>
                      ))}
                    </View>
                  ) : null}

                  {/* Block / Report */}
                  <View style={styles.safetyRow}>
                    <TouchableOpacity
                      style={[styles.safetyBtn, { borderColor: '#EF444444', backgroundColor: '#EF444411' }]}
                      onPress={handleToggleBlock}
                      disabled={working}
                      activeOpacity={0.8}
                    >
                      {isBlocked ? (
                        <ShieldOff color="#EF4444" size={16} />
                      ) : (
                        <Shield color="#EF4444" size={16} />
                      )}
                      <Text style={[styles.safetyBtnText, { color: '#EF4444' }]}>
                        {isBlocked ? 'Unblock' : 'Block'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.safetyBtn, { borderColor: theme.border, backgroundColor: theme.bg }]}
                      onPress={() => setShowReport((v) => !v)}
                      activeOpacity={0.8}
                    >
                      <Flag color={theme.muted} size={16} />
                      <Text style={[styles.safetyBtnText, { color: theme.text }]}>Report</Text>
                    </TouchableOpacity>
                  </View>

                  {showReport && (
                    <View style={[styles.reportBox, { borderColor: theme.border, backgroundColor: theme.bg }]}>
                      <Text style={[styles.reportTitle, { color: theme.text }]}>Why are you reporting this user?</Text>
                      {REPORT_REASONS.map((reason) => (
                        <TouchableOpacity
                          key={reason}
                          style={styles.reportOption}
                          onPress={() => setReportReason(reason)}
                          activeOpacity={0.7}
                        >
                          <View
                            style={[
                              styles.reportRadio,
                              {
                                borderColor: reportReason === reason ? accent.hex : theme.muted,
                                backgroundColor: reportReason === reason ? accent.hex : 'transparent',
                              },
                            ]}
                          />
                          <Text style={[styles.reportOptionText, { color: theme.text }]}>{reason}</Text>
                        </TouchableOpacity>
                      ))}
                      <TouchableOpacity
                        style={[styles.reportSubmitBtn, { backgroundColor: '#EF4444' }]}
                        onPress={handleSubmitReport}
                        disabled={working}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.reportSubmitText}>
                          {working ? 'Submitting…' : 'Submit report'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              )}
            </>
          ) : null}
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
    maxHeight: '80%',
  },
  handle: {
    width: 40,
    height: 5,
    borderRadius: 3,
    alignSelf: 'center',
    marginVertical: 10,
  },
  closeBtnRow: {
    alignItems: 'flex-end',
    paddingHorizontal: 16,
    marginBottom: 4,
  },
  scrollContent: {
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  errorText: {
    marginTop: 32,
    fontSize: 14,
  },
  avatarBlock: {
    position: 'relative',
    marginBottom: 12,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
  },
  avatarInitials: {
    color: '#ffffff',
    fontSize: 22,
    fontWeight: '700',
  },
  onlineDot: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
  },
  name: {
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 2,
  },
  username: {
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 4,
  },
  lastSeen: {
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 4,
  },
  vibe: {
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 6,
  },
  bio: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 8,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 16,
  },
  locationText: {
    fontSize: 12,
  },
  actionsBlock: {
    width: '100%',
    gap: 10,
    marginTop: 8,
  },
  confirmRow: {
    flexDirection: 'row',
    gap: 8,
  },
  friendsChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
  },
  friendsChipText: {
    fontSize: 14,
    fontWeight: '600',
  },
  removeBtn: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sentChip: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
  },
  sentChipText: {
    fontSize: 14,
    fontWeight: '500',
  },
  cancelBtn: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  acceptBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    paddingVertical: 12,
  },
  acceptBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  declineBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
  },
  declineBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  addFriendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
    paddingVertical: 14,
    width: '100%',
  },
  addFriendText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  dmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
    width: '100%',
  },
  dmBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  confirmCancelBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
  },
  confirmCancelText: {
    fontSize: 14,
    fontWeight: '600',
  },
  confirmRemoveBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: '#EF4444',
    paddingVertical: 12,
  },
  confirmRemoveText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  safetyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    width: '100%',
  },
  safetyTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  safetyValue: {
    fontSize: 12,
    fontFamily: 'monospace',
    marginTop: 2,
  },
  mutualBlock: {
    width: '100%',
    gap: 4,
  },
  mutualTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  mutualItem: {
    fontSize: 13,
  },
  safetyRow: {
    flexDirection: 'row',
    gap: 8,
    width: '100%',
  },
  safetyBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
  },
  safetyBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  reportBox: {
    width: '100%',
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  reportTitle: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 2,
  },
  reportOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
  },
  reportRadio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
  },
  reportOptionText: {
    fontSize: 14,
  },
  reportSubmitBtn: {
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 4,
  },
  reportSubmitText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
});
