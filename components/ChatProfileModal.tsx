import React, { useEffect, useState } from 'react';
import { Check, Loader2, MapPin, UserPlus, UserRound, UserRoundCheck, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { ChatUserProfile } from '../types';
import { THEMES } from '../constants';

interface ChatProfileModalProps {
  roomId: string;
  userId: string;
  onClose: () => void;
}

export const ChatProfileModal: React.FC<ChatProfileModalProps> = ({ roomId, userId, onClose }) => {
  const {
    currentUser,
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
  const isFriend = friends.some((friend) => friend.id === profile?.id);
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
              {profile.avatarUrl ? (
                <img
                  src={profile.avatarUrl}
                  alt=""
                  className="w-20 h-20 rounded-full object-cover mx-auto border-4 border-white/70 dark:border-slate-800 shadow-md"
                />
              ) : (
                <div className={`w-20 h-20 rounded-full mx-auto flex items-center justify-center ${t.surface} ${t.muted}`}>
                  <UserRound className="w-9 h-9" />
                </div>
              )}
              <p className={`mt-4 text-lg font-bold ${t.text}`}>{profile.name}</p>
              {profile.username && (
                <p className="text-sm font-semibold text-[#007BFF]">@{profile.username}</p>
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
                      className="w-full min-h-[46px] rounded-xl bg-[#007BFF] hover:bg-blue-600 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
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
              {loading && <Loader2 className="w-4 h-4 mx-auto mt-4 animate-spin text-[#007BFF]" />}
            </>
          ) : (
            <p className="py-6 text-sm text-rose-500">{error || 'Profile unavailable'}</p>
          )}
        </div>
      </section>
    </div>
  );
};
