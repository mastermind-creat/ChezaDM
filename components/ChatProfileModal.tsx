import React, { useEffect, useState } from 'react';
import { Check, Loader2, Lock, MapPin, RefreshCw, ShieldCheck, UserPlus, UserRoundCheck, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { ChatUserProfile, DirectRoomSafetyInfo } from '../types';
import { THEMES } from '../constants';
import { getDefaultAvatarUrl } from '../utils/avatar';
import { formatLastSeen } from '../utils/presence';
import { formatFingerprintShort } from '../utils/e2ee';

interface ChatProfileModalProps {
  roomId: string;
  userId: string;
  onClose: () => void;
}

export const ChatProfileModal: React.FC<ChatProfileModalProps> = ({ roomId, userId, onClose }) => {
  const {
    currentUser,
    currentRoom,
    roomMembers,
    getChatProfile,
    friends,
    incomingFriendRequests,
    outgoingFriendRequests,
    sendFriendRequest,
    respondToFriendRequest,
    cancelFriendRequest,
    removeFriend,
    e2eeSupported,
    getDirectRoomSafetyInfo,
    syncDirectRoomKeys,
    theme,
  } = useApp();
  const [profile, setProfile] = useState<ChatUserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [error, setError] = useState('');
  const [safetyInfo, setSafetyInfo] = useState<DirectRoomSafetyInfo | null>(null);
  const [syncingKeys, setSyncingKeys] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{ tone: 'success' | 'warning' | 'info'; text: string } | null>(null);
  const t = THEMES[theme];

  useEffect(() => {
    let active = true;
    setProfile(null);
    setLoading(true);
    setError('');
    setConfirmRemove(false);
    setSafetyInfo(null);
    setSyncNotice(null);

    getChatProfile(roomId, userId)
      .then((loadedProfile) => {
        if (active) setProfile(loadedProfile);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : 'Could not load this profile');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    if (e2eeSupported && currentRoom?.id === roomId && currentRoom.isDirect && currentRoom.directParticipant?.id === userId) {
      getDirectRoomSafetyInfo(roomId)
        .then((info) => {
          if (active) setSafetyInfo(info);
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [getChatProfile, getDirectRoomSafetyInfo, e2eeSupported, currentRoom?.id, currentRoom?.isDirect, currentRoom?.directParticipant?.id, roomId, userId]);

  const isSelf = profile?.id === currentUser?.id;
  const matchedFriend = friends.find((friend) => friend.id === (profile?.id || userId));
  const matchedMember = roomMembers.find((member) => member.id === (profile?.id || userId));
  const matchedDirect =
    currentRoom?.id === roomId &&
    currentRoom.isDirect &&
    currentRoom.directParticipant?.id === (profile?.id || userId)
      ? currentRoom.directParticipant
      : undefined;
  const liveIsOnline =
    matchedDirect?.isOnline ?? matchedMember?.isOnline ?? matchedFriend?.isOnline ?? profile?.isOnline ?? false;
  const liveLastSeen = liveIsOnline
    ? undefined
    : (matchedDirect?.lastSeen ?? matchedMember?.lastSeen ?? matchedFriend?.lastSeen ?? profile?.lastSeen);
  const isFriend = Boolean(matchedFriend);
  const hasIncomingRequest = incomingFriendRequests.some((request) => request.id === profile?.id);
  const hasOutgoingRequest = outgoingFriendRequests.some((request) => request.id === profile?.id);
  const canSendRequest = Boolean(currentUser && !currentUser.isAnonymous && profile?.username);

  const handleSendRequest = async () => {
    if (!profile?.username || !canSendRequest) return;
    setWorking(true);
    setError('');
    try {
      await sendFriendRequest(profile.username);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send friend request');
    } finally {
      setWorking(false);
    }
  };

  const handleRespond = async (action: 'accept' | 'decline') => {
    if (!profile) return;
    setWorking(true);
    setError('');
    try {
      await respondToFriendRequest(profile.id, action);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update friend request');
    } finally {
      setWorking(false);
    }
  };

  const handleCancelOutgoing = async () => {
    if (!profile) return;
    setWorking(true);
    setError('');
    try {
      await cancelFriendRequest(profile.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not cancel request');
    } finally {
      setWorking(false);
    }
  };

  const handleRemoveFriend = async () => {
    if (!profile) return;
    setWorking(true);
    setError('');
    try {
      await removeFriend(profile.id);
      setConfirmRemove(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove friend');
    } finally {
      setWorking(false);
    }
  };

  const handleSyncKeys = async () => {
    setSyncingKeys(true);
    setSyncNotice(null);
    try {
      const synced = await syncDirectRoomKeys(roomId);
      setSafetyInfo(synced);
      if (!synced) {
        setSyncNotice({
          tone: 'info',
          text: 'Could not verify encryption status right now.',
        });
      } else if (synced.needsBackupRestore) {
        setSyncNotice({
          tone: 'warning',
          text: 'Device key differs from your cloud backup. Restore backup in Settings to unlock older chats.',
        });
      } else if (synced.autoEncryptReady && synced.localMatchesServer) {
        setSyncNotice({
          tone: 'success',
          text: 'Keys synced & matched. Messages auto-encrypt automatically.',
        });
      } else {
        setSyncNotice({
          tone: 'info',
          text: `Your key is synced. Waiting for ${profile?.name || 'your friend'} to publish a key.`,
        });
      }
    } catch (err) {
      setSyncNotice({
        tone: 'warning',
        text: err instanceof Error ? err.message : 'Could not sync encryption keys',
      });
    } finally {
      setSyncingKeys(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[230] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Chat participant profile"
        onClick={(event) => event.stopPropagation()}
        className={`w-full sm:max-w-sm ${t.card} rounded-t-3xl sm:rounded-3xl border ${t.border} shadow-2xl overflow-hidden animate-slide-up`}
      >
        <div className={`flex justify-end px-3 pt-3 ${t.surface}`}>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile"
            className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center ${t.muted} hover:bg-black/5`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 pb-6 text-center">
          {loading && !profile ? (
            <div className="py-6 flex justify-center">
              <Loader2 className={`w-6 h-6 animate-spin ${t.muted}`} />
            </div>
          ) : error && !profile ? (
            <p className="py-6 text-sm text-rose-500">{error}</p>
          ) : profile ? (
            <>
              <div className="relative inline-block mx-auto">
                <img
                  src={
                    profile.avatarUrl ||
                    getDefaultAvatarUrl(profile.username || profile.id || profile.name || 'guest')
                  }
                  width={80}
                  height={80}
                  alt={profile.name}
                  className="w-20 h-20 rounded-full object-cover border-4 border-white/70 dark:border-slate-800 shadow-md bg-slate-200"
                />
                {!isSelf && (
                  <span
                    title={liveIsOnline ? 'Online' : formatLastSeen(liveLastSeen)}
                    className={`absolute bottom-1 right-1 w-4 h-4 rounded-full ring-2 ${
                      t.isDark ? 'ring-[#0F172A]' : 'ring-white'
                    } ${liveIsOnline ? 'bg-emerald-500' : 'bg-slate-400'}`}
                  />
                )}
              </div>
              <p className={`mt-4 text-lg font-bold ${t.text}`}>{profile.name}</p>
              {profile.username && (
                <p className="text-sm font-semibold text-[var(--cheza-accent,#007BFF)]">@{profile.username}</p>
              )}
              {!isSelf && (
                <p className={`mt-1 text-xs tabular-nums ${liveIsOnline ? 'text-emerald-500 font-medium' : t.muted}`}>
                  {liveIsOnline ? 'Online' : formatLastSeen(liveLastSeen)}
                </p>
              )}
              {profile.vibe && <p className={`mt-2 text-sm ${t.muted}`}>{profile.vibe}</p>}
              {profile.bio && <p className={`mt-4 text-sm leading-relaxed ${t.text}`}>{profile.bio}</p>}
              {profile.location && (
                <p className={`mt-3 inline-flex items-center gap-1.5 text-xs ${t.muted}`}>
                  <MapPin className="w-3.5 h-3.5" />
                  {profile.location}
                </p>
              )}

              {!isSelf &&
                e2eeSupported &&
                ((currentRoom?.id === roomId &&
                  currentRoom.isDirect &&
                  currentRoom.directParticipant?.id === profile.id) ||
                  Boolean(safetyInfo?.safetyNumber)) && (
                  <div className={`mt-5 p-3.5 rounded-2xl border ${t.border} ${t.surface} text-left space-y-2.5`}>
                    <div className="flex items-center justify-between gap-2">
                      <div
                        className={`flex items-center gap-2 text-xs font-bold ${
                          safetyInfo?.autoEncryptReady ? 'text-emerald-500' : t.text
                        }`}
                      >
                        {safetyInfo?.autoEncryptReady ? (
                          <ShieldCheck className="w-4 h-4 shrink-0" />
                        ) : (
                          <Lock className={`w-4 h-4 shrink-0 ${t.muted}`} />
                        )}
                        <span>End-to-End Encrypted DM</span>
                      </div>
                      <button
                        type="button"
                        onClick={handleSyncKeys}
                        disabled={syncingKeys}
                        aria-label="Sync and compare security keys"
                        className={`min-h-[32px] px-2.5 rounded-lg border ${t.border} ${t.card} ${t.text} hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-60 text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0`}
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${syncingKeys ? 'animate-spin' : ''}`} />
                        <span>{syncingKeys ? 'Syncing...' : 'Sync'}</span>
                      </button>
                    </div>

                    {safetyInfo?.safetyNumber ? (
                      <>
                        <p className={`text-[11px] leading-relaxed ${t.muted}`}>
                          Compare this safety number with {profile.name} to verify your keys match.
                        </p>
                        <div className={`p-2.5 rounded-xl border ${t.border} ${t.card} font-mono text-[11px] leading-relaxed tracking-wider text-center ${t.text}`}>
                          {safetyInfo.safetyNumber}
                        </div>
                        <div className="space-y-1 text-[10px] font-mono">
                          {safetyInfo.myFingerprint && (
                            <p className={`${t.muted} flex items-center justify-between gap-2`}>
                              <span>Your key</span>
                              <span className={t.text}>{formatFingerprintShort(safetyInfo.myFingerprint)}</span>
                            </p>
                          )}
                          {safetyInfo.peerFingerprint && (
                            <p className={`${t.muted} flex items-center justify-between gap-2`}>
                              <span>Peer key</span>
                              <span className={t.text}>{formatFingerprintShort(safetyInfo.peerFingerprint)}</span>
                            </p>
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        <p className={`text-[11px] leading-relaxed ${t.muted}`}>
                          End-to-end encryption activates automatically once both devices publish and sync an identity key.
                        </p>
                        {safetyInfo?.myFingerprint && (
                          <p className={`text-[10px] font-mono ${t.muted} flex items-center justify-between gap-2`}>
                            <span>Your key</span>
                            <span className={t.text}>{formatFingerprintShort(safetyInfo.myFingerprint)}</span>
                          </p>
                        )}
                      </>
                    )}

                    {syncNotice ? (
                      <div
                        className={`flex items-center gap-1.5 text-[11px] font-medium pt-0.5 ${
                          syncNotice.tone === 'success'
                            ? 'text-emerald-500'
                            : syncNotice.tone === 'warning'
                              ? 'text-amber-500'
                              : t.muted
                        }`}
                      >
                        {syncNotice.tone === 'success' && <Check className="w-3.5 h-3.5 shrink-0" />}
                        <span>{syncNotice.text}</span>
                      </div>
                    ) : safetyInfo?.autoEncryptReady ? (
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-500 pt-0.5">
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span>Auto-encryption active for this chat</span>
                      </div>
                    ) : null}
                  </div>
                )}

              {!isSelf && (
                <div className="mt-6 space-y-2.5">
                  {isFriend ? (
                    confirmRemove ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={working}
                          onClick={() => setConfirmRemove(false)}
                          className={`flex-1 min-h-[44px] rounded-xl border ${t.border} ${t.surface} ${t.text} font-semibold text-xs whitespace-nowrap`}
                        >
                          Keep friend
                        </button>
                        <button
                          type="button"
                          disabled={working}
                          onClick={handleRemoveFriend}
                          className="flex-1 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
                        >
                          {working && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Remove friend</span>
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <div className={`flex-1 min-h-[44px] rounded-xl border ${t.border} ${t.surface} ${t.text} font-semibold text-sm flex items-center justify-center gap-2`}>
                          <UserRoundCheck className="w-4 h-4 text-emerald-500" />
                          <span>Friends</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setConfirmRemove(true)}
                          className={`min-h-[44px] px-3.5 rounded-xl border ${t.border} ${t.surface} text-rose-500 hover:bg-rose-500/10 font-semibold text-xs whitespace-nowrap transition-colors`}
                        >
                          Remove
                        </button>
                      </div>
                    )
                  ) : hasOutgoingRequest ? (
                    <div className="flex items-center gap-2">
                      <div className={`flex-1 min-h-[44px] rounded-xl border ${t.border} ${t.surface} ${t.muted} font-semibold text-sm flex items-center justify-center`}>
                        <span>Request sent</span>
                      </div>
                      <button
                        type="button"
                        disabled={working}
                        onClick={handleCancelOutgoing}
                        className={`min-h-[44px] px-3.5 rounded-xl border ${t.border} ${t.surface} text-rose-500 hover:bg-rose-500/10 font-semibold text-xs whitespace-nowrap transition-colors disabled:opacity-60`}
                      >
                        {working ? 'Cancelling...' : 'Cancel'}
                      </button>
                    </div>
                  ) : hasIncomingRequest ? (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={working}
                        onClick={() => handleRespond('accept')}
                        className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center transition-colors whitespace-nowrap"
                      >
                        {working ? 'Saving...' : 'Accept'}
                      </button>
                      <button
                        type="button"
                        disabled={working}
                        onClick={() => handleRespond('decline')}
                        className={`min-h-[44px] rounded-xl border ${t.border} ${t.surface} text-rose-500 hover:bg-rose-500/10 disabled:opacity-60 font-semibold text-sm flex items-center justify-center transition-colors whitespace-nowrap`}
                      >
                        Reject
                      </button>
                    </div>
                  ) : canSendRequest ? (
                    <button
                      type="button"
                      onClick={handleSendRequest}
                      disabled={working}
                      className="w-full min-h-[46px] rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                    >
                      {working ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <UserPlus className="w-4 h-4" />
                      )}
                      <span>Add friend</span>
                    </button>
                  ) : null}
                  {!isFriend &&
                    !hasIncomingRequest &&
                    !hasOutgoingRequest &&
                    !canSendRequest && (
                      <p className={`mt-3 text-xs ${t.muted}`}>
                        Friend requests require a registered account and username.
                      </p>
                    )}
                </div>
              )}
              {error && <p role="alert" className="mt-3 text-xs text-rose-500">{error}</p>}
              {loading && <Loader2 className="w-4 h-4 mx-auto mt-4 animate-spin text-[var(--cheza-accent,#007BFF)]" />}
            </>
          ) : (
            <p className="py-6 text-sm text-rose-500">{error || 'Profile unavailable'}</p>
          )}
        </div>
      </section>
    </div>
  );
};
