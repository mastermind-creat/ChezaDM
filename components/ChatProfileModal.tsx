import React, { useEffect, useState } from 'react';
import { Check, Loader2, MapPin, UserPlus, UserRoundCheck, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { ChatUserProfile } from '../types';
import { THEMES } from '../constants';
import { getDefaultAvatarUrl } from '../utils/avatar';
import { formatLastSeen } from '../utils/presence';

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
    theme,
  } = useApp();
  const [profile, setProfile] = useState<ChatUserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const t = THEMES[theme];

  useEffect(() => {
    let active = true;
    setProfile(null);
    setLoading(true);
    setError('');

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

    return () => {
      active = false;
    };
  }, [getChatProfile, roomId, userId]);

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

  const handleFriendAction = async () => {
    if (!profile) return;
    setWorking(true);
    setError('');
    try {
      if (hasIncomingRequest) {
        await respondToFriendRequest(profile.id, 'accept');
      } else if (canSendRequest && profile.username) {
        await sendFriendRequest(profile.username);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update friend request');
    } finally {
      setWorking(false);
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

              {!isSelf && (
                <div className="mt-6">
                  {isFriend ? (
                    <div className={`w-full min-h-[46px] rounded-xl border ${t.border} ${t.surface} ${t.text} font-semibold text-sm flex items-center justify-center gap-2`}>
                      <UserRoundCheck className="w-4 h-4 text-emerald-500" />
                      Friends
                    </div>
                  ) : hasOutgoingRequest ? (
                    <div className={`w-full min-h-[46px] rounded-xl border ${t.border} ${t.surface} ${t.muted} font-semibold text-sm flex items-center justify-center gap-2`}>
                      <Check className="w-4 h-4" />
                      Request sent
                    </div>
                  ) : canSendRequest || hasIncomingRequest ? (
                    <button
                      type="button"
                      onClick={handleFriendAction}
                      disabled={working}
                      className="w-full min-h-[46px] rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                    >
                      {working ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : hasIncomingRequest ? (
                        <UserRoundCheck className="w-4 h-4" />
                      ) : (
                        <UserPlus className="w-4 h-4" />
                      )}
                      {hasIncomingRequest ? 'Accept friend request' : 'Add friend'}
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
