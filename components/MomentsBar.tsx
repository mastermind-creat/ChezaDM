import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, ImagePlus, Loader2, LockKeyhole, Plus, Send, Trash2, Users, X } from 'lucide-react';
import { FriendSummary, Moment, MomentAudience } from '../types';
import { THEMES } from '../constants';
import { getDefaultAvatarUrl } from '../utils/avatar';
import { compressImageFile, formatFileSize, MAX_MEDIA_UPLOAD_BYTES, normalizeMediaMime } from '../utils/mediaUpload';
import { useApp } from '../context/AppContext';
import { useNotifications } from '../context/NotificationContext';

const MOMENT_REACTIONS = ['❤️', '😂', '😮', '🙌', '🔥'];

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Could not read the selected photo.'));
    reader.readAsDataURL(file);
  });
}

export const MomentsBar: React.FC = () => {
  const {
    currentUser,
    authToken,
    friends,
    recentRooms,
    theme,
    quickReplyToRoom,
    refreshRooms,
  } = useApp();
  const { notify } = useNotifications();
  const t = THEMES[theme];
  const [moments, setMoments] = useState<Moment[]>([]);
  const [momentsOwnerId, setMomentsOwnerId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [showComposer, setShowComposer] = useState(false);
  const [showCloseFriends, setShowCloseFriends] = useState(false);
  const [closeFriendIds, setCloseFriendIds] = useState<string[]>([]);
  const [draftText, setDraftText] = useState('');
  const [draftAudience, setDraftAudience] = useState<MomentAudience>('FRIENDS');
  const [draftPhoto, setDraftPhoto] = useState<File | null>(null);
  const [draftPhotoData, setDraftPhotoData] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSavingCloseFriends, setIsSavingCloseFriends] = useState(false);
  const [activeUserId, setActiveUserId] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [viewerMediaUrl, setViewerMediaUrl] = useState('');
  const [isLoadingViewerMedia, setIsLoadingViewerMedia] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [isSendingReply, setIsSendingReply] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeAccountIdRef = useRef<string | null>(currentUser?.id || null);

  const headers = useCallback(
    (json = false) => {
      const next: Record<string, string> = { 'X-Requested-With': 'ChezaDM' };
      if (json) next['Content-Type'] = 'application/json';
      if (authToken) next.Authorization = `Bearer ${authToken}`;
      return next;
    },
    [authToken]
  );

  useEffect(() => {
    const accountId = currentUser?.id || null;
    activeAccountIdRef.current = accountId;
    setMomentsOwnerId(accountId);
    setMoments([]);
    setCloseFriendIds([]);
    setShowComposer(false);
    setShowCloseFriends(false);
    setActiveUserId(null);
    setReplyText('');
  }, [currentUser?.id]);

  const refreshMoments = useCallback(async () => {
    if (!currentUser || currentUser.isAnonymous) {
      setMoments([]);
      setMomentsOwnerId(null);
      setIsLoading(false);
      return;
    }
    const requestedAccountId = currentUser.id;
    setIsLoading(true);
    try {
      const response = await fetch('/api/moments', {
        credentials: 'include',
        headers: headers(),
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not load Moments.');
      if (activeAccountIdRef.current !== requestedAccountId) return;
      setMoments(Array.isArray(data.moments) ? data.moments : []);
      setMomentsOwnerId(requestedAccountId);
    } finally {
      setIsLoading(false);
    }
  }, [currentUser?.id, currentUser?.isAnonymous, headers]);

  const loadCloseFriends = useCallback(async () => {
    const requestedAccountId = currentUser?.id;
    const response = await fetch('/api/close-friends', {
      credentials: 'include',
      headers: headers(),
      cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Could not load Close Friends.');
    if (activeAccountIdRef.current !== requestedAccountId) return;
    setCloseFriendIds(Array.isArray(data.friendIds) ? data.friendIds : []);
  }, [currentUser?.id, headers]);

  useEffect(() => {
    if (!currentUser || currentUser.isAnonymous) return;
    let active = true;
    const refresh = () => refreshMoments().catch((error) => {
      if (active) {
        notify({
          kind: 'error',
          title: 'Could not refresh Moments',
          body: error instanceof Error ? error.message : 'Try again in a moment.',
          skipInbox: true,
        });
      }
    });
    refresh();
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    window.addEventListener('chezadm:moments-updated', refresh);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('chezadm:moments-updated', refresh);
    };
  }, [currentUser?.id, currentUser?.isAnonymous, notify, refreshMoments]);

  const visibleMoments = momentsOwnerId === currentUser?.id ? moments : [];
  const momentGroups = useMemo(() => {
    const groups = new Map<string, Moment[]>();
    for (const moment of visibleMoments) {
      const list = groups.get(moment.userId) || [];
      list.push(moment);
      groups.set(moment.userId, list);
    }
    for (const group of groups.values()) group.sort((a, b) => a.createdAt - b.createdAt);
    return groups;
  }, [visibleMoments]);

  const activeMoments = activeUserId ? momentGroups.get(activeUserId) || [] : [];
  const activeMoment = activeMoments[activeIndex];
  const activeIsMine = activeMoment?.userId === currentUser?.id;

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setViewerMediaUrl('');
    if (!activeMoment?.mediaUrl) {
      setIsLoadingViewerMedia(false);
      return;
    }

    setIsLoadingViewerMedia(true);
    const fetchMedia = async () => {
      try {
        const response = await fetch(activeMoment.mediaUrl!, {
          credentials: 'include',
          headers: headers(),
          cache: 'no-store',
        });
        if (!response.ok) throw new Error('This Moment photo is no longer available.');
        objectUrl = URL.createObjectURL(await response.blob());
        if (active) setViewerMediaUrl(objectUrl);
      } catch (error) {
        if (active) {
          notify({
            kind: 'error',
            title: 'Could not open Moment photo',
            body: error instanceof Error ? error.message : 'Try again later.',
            skipInbox: true,
          });
        }
      } finally {
        if (active) setIsLoadingViewerMedia(false);
      }
    };
    fetchMedia();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [activeMoment?.id, activeMoment?.mediaUrl, headers, notify]);

  useEffect(() => {
    if (!activeMoment) return;
    const timer = window.setTimeout(
      () => {
        setMoments((prev) => prev.filter((moment) => moment.id !== activeMoment.id));
        setActiveUserId(null);
      },
      Math.max(0, activeMoment.expiresAt - Date.now())
    );
    return () => window.clearTimeout(timer);
  }, [activeMoment?.id, activeMoment?.expiresAt]);

  const resetComposer = () => {
    setDraftText('');
    setDraftPhoto(null);
    setDraftPhotoData('');
    setDraftAudience('FRIENDS');
    setShowComposer(false);
  };

  const handlePhotoSelect = async (file?: File) => {
    if (!file) return;
    const mime = normalizeMediaMime(file.type);
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mime)) {
      notify({ kind: 'error', title: 'Unsupported photo', body: 'Choose a JPEG, PNG, WebP, or GIF image.', skipInbox: true });
      return;
    }
    try {
      const compressed = await compressImageFile(file);
      if (compressed.size > MAX_MEDIA_UPLOAD_BYTES) {
        throw new Error('Moment photos must be 10 MB or smaller.');
      }
      setDraftPhoto(compressed);
      setDraftPhotoData(await readAsDataUrl(compressed));
    } catch (error) {
      notify({
        kind: 'error',
        title: 'Could not add photo',
        body: error instanceof Error ? error.message : 'Choose another photo.',
        skipInbox: true,
      });
    }
  };

  const publishMoment = async () => {
    if (isSubmitting || (!draftText.trim() && !draftPhotoData)) return;
    const requestedAccountId = currentUser?.id;
    setIsSubmitting(true);
    try {
      const response = await fetch('/api/moments', {
        method: 'POST',
        credentials: 'include',
        headers: headers(true),
        body: JSON.stringify({
          text: draftText.trim(),
          audience: draftAudience,
          mediaDataUrl: draftPhotoData || undefined,
          mediaName: draftPhoto?.name,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not publish Moment.');
      if (activeAccountIdRef.current !== requestedAccountId) return;
      setMoments((prev) => [data.moment as Moment, ...prev]);
      resetComposer();
      notify({ kind: 'success', title: 'Moment shared', body: 'It will disappear after 24 hours.', skipInbox: true });
    } catch (error) {
      notify({
        kind: 'error',
        title: 'Could not share Moment',
        body: error instanceof Error ? error.message : 'Try again.',
        skipInbox: true,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const saveCloseFriends = async () => {
    const requestedAccountId = currentUser?.id;
    setIsSavingCloseFriends(true);
    try {
      const response = await fetch('/api/close-friends', {
        method: 'PUT',
        credentials: 'include',
        headers: headers(true),
        body: JSON.stringify({ friendIds: closeFriendIds }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not save Close Friends.');
      if (activeAccountIdRef.current !== requestedAccountId) return;
      setCloseFriendIds(Array.isArray(data.friendIds) ? data.friendIds : []);
      setShowCloseFriends(false);
      notify({ kind: 'success', title: 'Close Friends updated', body: 'Your private audience is ready.', skipInbox: true });
    } catch (error) {
      notify({
        kind: 'error',
        title: 'Could not update Close Friends',
        body: error instanceof Error ? error.message : 'Try again.',
        skipInbox: true,
      });
    } finally {
      setIsSavingCloseFriends(false);
    }
  };

  const reactToMoment = async (moment: Moment, emoji: string) => {
    try {
      const response = await fetch(`/api/moments/${encodeURIComponent(moment.id)}/reactions`, {
        method: 'POST',
        credentials: 'include',
        headers: headers(true),
        body: JSON.stringify({ emoji }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not react to Moment.');
      await refreshMoments();
    } catch (error) {
      notify({
        kind: 'error',
        title: 'Could not react',
        body: error instanceof Error ? error.message : 'Try again.',
        skipInbox: true,
      });
    }
  };

  const deleteActiveMoment = async () => {
    if (!activeMoment || !activeIsMine) return;
    const requestedAccountId = currentUser?.id;
    try {
      const response = await fetch(`/api/moments/${encodeURIComponent(activeMoment.id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: headers(),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not delete Moment.');
      if (activeAccountIdRef.current !== requestedAccountId) return;
      setMoments((prev) => prev.filter((moment) => moment.id !== activeMoment.id));
      const remaining = activeMoments.filter((moment) => moment.id !== activeMoment.id);
      if (remaining.length === 0) setActiveUserId(null);
      else setActiveIndex(Math.min(activeIndex, remaining.length - 1));
      notify({ kind: 'success', title: 'Moment deleted', body: 'It is no longer visible to friends.', skipInbox: true });
    } catch (error) {
      notify({
        kind: 'error',
        title: 'Could not delete Moment',
        body: error instanceof Error ? error.message : 'Try again.',
        skipInbox: true,
      });
    }
  };

  const replyToMoment = async () => {
    if (!activeMoment || activeIsMine || !replyText.trim() || isSendingReply) return;
    setIsSendingReply(true);
    try {
      let roomId = recentRooms.find(
        (room) => room.isDirect && room.directParticipant?.id === activeMoment.userId
      )?.id;
      if (!roomId) {
        const response = await fetch(`/api/friends/${encodeURIComponent(activeMoment.userId)}/chat`, {
          method: 'POST',
          credentials: 'include',
          headers: headers(true),
          body: JSON.stringify({}),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.room?.id) {
          throw new Error(data.error || 'Could not open a direct chat.');
        }
        roomId = data.room.id;
      }
      await quickReplyToRoom(roomId, `Reply to your Moment: ${replyText.trim()}`);
      await refreshRooms();
      setReplyText('');
      notify({ kind: 'success', title: 'Reply sent', body: `Sent privately to ${activeMoment.userName}.`, skipInbox: true });
    } catch (error) {
      notify({
        kind: 'error',
        title: 'Could not send reply',
        body: error instanceof Error ? error.message : 'Try again.',
        skipInbox: true,
      });
    } finally {
      setIsSendingReply(false);
    }
  };

  const openMomentGroup = (userId: string) => {
    setActiveUserId(userId);
    setActiveIndex(0);
    setReplyText('');
  };

  const activeGroup = momentGroups.get(activeUserId || '') || [];
  const ownMomentCount = momentGroups.get(currentUser?.id || '')?.length || 0;
  const isRegistered = Boolean(currentUser && !currentUser.isAnonymous);

  if (!isRegistered) return null;

  return (
    <>
      <section className={`border-b ${t.border} py-3`} aria-label="24-hour Moments">
        <div className="px-4 mb-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className={`text-[11px] font-bold uppercase tracking-wider ${t.muted}`}>Moments · 24h</h2>
            <p className={`text-[10px] ${t.muted}`}>Share a quick photo or thought with friends.</p>
          </div>
          <button
            type="button"
            onClick={() => {
              loadCloseFriends().catch((error) => {
                notify({
                  kind: 'error',
                  title: 'Could not load Close Friends',
                  body: error instanceof Error ? error.message : 'Try again.',
                  skipInbox: true,
                });
              });
              setShowCloseFriends(true);
            }}
            className={`min-h-[36px] px-2.5 rounded-lg ${t.surface} border ${t.border} ${t.text} text-[10px] font-semibold flex items-center gap-1.5`}
          >
            <LockKeyhole className="w-3.5 h-3.5" />
            Close Friends
          </button>
        </div>

        <div className="px-4 flex items-start gap-3.5 overflow-x-auto no-scrollbar">
          <div className="relative w-[66px] shrink-0 flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={() => ownMomentCount ? openMomentGroup(currentUser.id) : setShowComposer(true)}
              aria-label={ownMomentCount ? 'View your Moments' : 'Add your first Moment'}
              className="w-full flex flex-col items-center gap-1 active:scale-95 transition-transform"
            >
              <span className={`relative w-[56px] h-[56px] rounded-full p-0.5 ${
                ownMomentCount
                  ? 'bg-gradient-to-tr from-amber-400 via-rose-500 to-violet-600'
                  : 'border-2 border-dashed border-[var(--cheza-accent,#007BFF)]'
              }`}>
              <img
                src={currentUser?.avatarUrl || getDefaultAvatarUrl(currentUser?.username || currentUser?.id || '')}
                alt=""
                className="w-full h-full rounded-full object-cover"
              />
                {!ownMomentCount && (
                  <span className="absolute -right-0.5 -bottom-0.5 w-6 h-6 rounded-full bg-[var(--cheza-accent,#007BFF)] border-2 border-white dark:border-slate-900 text-white flex items-center justify-center">
                    <Plus className="w-3.5 h-3.5" />
                  </span>
                )}
              </span>
              <span className={`text-[10px] font-semibold truncate w-full text-center ${t.text}`}>
                {ownMomentCount ? 'Your Moment' : 'Add Moment'}
              </span>
            </button>
            {ownMomentCount > 0 && (
              <button
                type="button"
                onClick={() => setShowComposer(true)}
                aria-label="Add another Moment"
                className="absolute top-[30px] right-0 w-6 h-6 rounded-full bg-[var(--cheza-accent,#007BFF)] border-2 border-white dark:border-slate-900 text-white flex items-center justify-center"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {Array.from(momentGroups.entries())
            .filter(([userId]) => userId !== currentUser?.id)
            .map(([userId, group]) => {
              const moment = group[group.length - 1];
              return (
                <button
                  key={userId}
                  type="button"
                  onClick={() => openMomentGroup(userId)}
                  aria-label={`View ${moment.userName}'s Moment`}
                  className="w-[66px] shrink-0 flex flex-col items-center gap-1 active:scale-95 transition-transform"
                >
                  <span className="w-[56px] h-[56px] rounded-full p-[2px] bg-gradient-to-tr from-amber-400 via-rose-500 to-violet-600">
                    <span className={`block w-full h-full rounded-full p-[2px] ${t.card}`}>
                      <img
                        src={moment.avatarUrl || getDefaultAvatarUrl(moment.username || moment.userId)}
                        alt=""
                        className="w-full h-full rounded-full object-cover"
                      />
                    </span>
                  </span>
                  <span className={`text-[10px] font-semibold truncate w-full text-center ${t.text}`}>
                    {moment.userName}
                  </span>
                </button>
              );
            })}
          {isLoading && <Loader2 className={`w-5 h-5 mt-4 animate-spin ${t.muted}`} />}
        </div>
        {moments.length === 0 && !isLoading && (
          <p className={`px-4 pt-2 text-[10px] ${t.muted}`}>No friends’ Moments yet. Share one to get started.</p>
        )}
      </section>

      {showComposer && (
        <div className="fixed inset-0 z-[260] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4" onClick={resetComposer}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Create a Moment"
            onClick={(event) => event.stopPropagation()}
            className={`w-full sm:max-w-md ${t.card} rounded-t-3xl sm:rounded-3xl border ${t.border} p-4 space-y-3 shadow-2xl`}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className={`text-sm font-bold ${t.text}`}>Create a Moment</h3>
                <p className={`text-[11px] ${t.muted}`}>It expires automatically after 24 hours.</p>
              </div>
              <button type="button" onClick={resetComposer} aria-label="Close" className={`w-9 h-9 rounded-xl flex items-center justify-center ${t.muted}`}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              value={draftText}
              onChange={(event) => setDraftText(event.target.value.slice(0, 500))}
              maxLength={500}
              rows={4}
              placeholder="What’s happening?"
              className={`w-full resize-none rounded-2xl px-3.5 py-3 ${t.input} border ${t.border} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)] text-sm`}
            />
            <div className={`flex justify-between text-[10px] ${t.muted}`}>
              <span>{draftText.length}/500</span>
              {draftPhoto && <span>{formatFileSize(draftPhoto.size)}</span>}
            </div>
            {draftPhotoData && (
              <div className="relative max-h-56 rounded-2xl overflow-hidden bg-black">
                <img src={draftPhotoData} alt="Moment preview" className="w-full max-h-56 object-contain" />
                <button
                  type="button"
                  onClick={() => {
                    setDraftPhoto(null);
                    setDraftPhotoData('');
                  }}
                  aria-label="Remove photo"
                  className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/70 text-white flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              onChange={(event) => {
                void handlePhotoSelect(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`min-h-[42px] px-3 rounded-xl ${t.surface} border ${t.border} ${t.text} text-xs font-semibold flex items-center gap-2`}
              >
                <ImagePlus className="w-4 h-4" />
                {draftPhoto ? 'Change photo' : 'Add photo'}
              </button>
              <select
                value={draftAudience}
                onChange={(event) => setDraftAudience(event.target.value as MomentAudience)}
                className={`min-h-[42px] flex-1 min-w-0 px-2 rounded-xl ${t.input} border ${t.border} ${t.text} text-xs`}
                aria-label="Moment audience"
              >
                <option value="FRIENDS">All friends</option>
                <option value="CLOSE_FRIENDS">Close Friends only</option>
              </select>
            </div>
            {draftAudience === 'CLOSE_FRIENDS' && (
              <p className={`text-[10px] ${t.muted}`}>
                Shared only with {closeFriendIds.length} selected Close Friend{closeFriendIds.length === 1 ? '' : 's'}.
                {!closeFriendIds.length && ' Add friends using the Close Friends button first.'}
              </p>
            )}
            <button
              type="button"
              onClick={publishMoment}
              disabled={isSubmitting || (!draftText.trim() && !draftPhotoData) || (draftAudience === 'CLOSE_FRIENDS' && !closeFriendIds.length)}
              className="w-full min-h-[44px] rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Share Moment
            </button>
          </div>
        </div>
      )}

      {showCloseFriends && (
        <div className="fixed inset-0 z-[270] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4" onClick={() => setShowCloseFriends(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Manage Close Friends"
            onClick={(event) => event.stopPropagation()}
            className={`w-full sm:max-w-md ${t.card} rounded-t-3xl sm:rounded-3xl border ${t.border} p-4 space-y-3 shadow-2xl max-h-[85dvh] flex flex-col`}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className={`text-sm font-bold ${t.text}`}>Close Friends</h3>
                <p className={`text-[11px] ${t.muted}`}>Only this list can see Close Friends Moments.</p>
              </div>
              <button type="button" onClick={() => setShowCloseFriends(false)} aria-label="Close" className={`w-9 h-9 rounded-xl flex items-center justify-center ${t.muted}`}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-200/60 dark:divide-slate-700/60">
              {friends.length === 0 ? (
                <p className={`py-5 text-xs text-center ${t.muted}`}>Add friends before making a Close Friends list.</p>
              ) : (
                friends.map((friend: FriendSummary) => {
                  const selected = closeFriendIds.includes(friend.id);
                  return (
                    <label key={friend.id} className="min-h-[56px] flex items-center gap-3 cursor-pointer">
                      <img
                        src={friend.avatarUrl || getDefaultAvatarUrl(friend.username || friend.id)}
                        alt=""
                        className="w-9 h-9 rounded-full object-cover"
                      />
                      <span className={`flex-1 min-w-0 text-xs font-semibold truncate ${t.text}`}>{friend.name}</span>
                      <input
                        type="checkbox"
                        checked={selected}
                        disabled={!selected && closeFriendIds.length >= 100}
                        onChange={() =>
                          setCloseFriendIds((prev) =>
                            selected ? prev.filter((id) => id !== friend.id) : [...prev, friend.id]
                          )
                        }
                        className="w-4 h-4 accent-[var(--cheza-accent,#007BFF)]"
                      />
                    </label>
                  );
                })
              )}
            </div>
            <button
              type="button"
              disabled={isSavingCloseFriends}
              onClick={saveCloseFriends}
              className="w-full min-h-[44px] rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSavingCloseFriends ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />}
              Save Close Friends
            </button>
          </div>
        </div>
      )}

      {activeMoment && (
        <div className="fixed inset-0 z-[280] bg-black text-white flex items-center justify-center" role="dialog" aria-modal="true" aria-label={`${activeMoment.userName}'s Moment`}>
          <div className="absolute inset-0 bg-gradient-to-b from-slate-950/90 via-transparent to-slate-950/95" />
          <div className="absolute inset-x-0 top-0 z-10 p-3 sm:p-5">
            <div className="flex gap-1 mb-3">
              {activeGroup.map((moment, index) => (
                <span key={moment.id} className="h-1 rounded-full bg-white/25 flex-1 overflow-hidden">
                  <span className={`block h-full rounded-full ${index <= activeIndex ? 'bg-white' : ''}`} />
                </span>
              ))}
            </div>
            <div className="flex items-center gap-2.5">
              <img
                src={activeMoment.avatarUrl || getDefaultAvatarUrl(activeMoment.username || activeMoment.userId)}
                alt=""
                className="w-9 h-9 rounded-full object-cover"
              />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold truncate">{activeMoment.userName}</p>
                <p className="text-[10px] text-white/70">{new Date(activeMoment.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
              </div>
              {activeIsMine && (
                <button type="button" onClick={deleteActiveMoment} aria-label="Delete Moment" className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center">
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button type="button" onClick={() => setActiveUserId(null)} aria-label="Close Moment" className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="relative z-[1] w-full max-w-xl h-full max-h-[82dvh] flex items-center justify-center px-4">
            {isLoadingViewerMedia ? (
              <Loader2 className="w-8 h-8 animate-spin" />
            ) : viewerMediaUrl ? (
              <img src={viewerMediaUrl} alt="Moment photo" className="max-w-full max-h-full object-contain rounded-xl" />
            ) : (
              <div className="w-full min-h-[45dvh] rounded-3xl bg-gradient-to-br from-indigo-600 via-fuchsia-600 to-rose-500 flex items-center justify-center p-8">
                <p className="text-center text-2xl sm:text-3xl font-semibold leading-relaxed break-words">{activeMoment.text}</p>
              </div>
            )}
            {viewerMediaUrl && activeMoment.text && (
              <p className="absolute bottom-5 left-8 right-8 text-center text-lg font-semibold drop-shadow-lg">{activeMoment.text}</p>
            )}
            <button
              type="button"
              onClick={() => setActiveIndex((index) => Math.max(0, index - 1))}
              disabled={activeIndex === 0}
              aria-label="Previous Moment"
              className="absolute left-1 top-1/2 -translate-y-1/2 w-10 h-16 text-2xl text-white disabled:opacity-20"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={() => {
                if (activeIndex + 1 < activeGroup.length) setActiveIndex((index) => index + 1);
                else setActiveUserId(null);
              }}
              aria-label="Next Moment"
              className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-16 text-2xl text-white"
            >
              ›
            </button>
          </div>

          <div className="absolute inset-x-0 bottom-0 z-10 p-3 sm:p-5 space-y-3 bg-gradient-to-t from-black/95 to-transparent">
            {!activeIsMine && (
              <div className="flex items-center justify-center gap-2">
                {MOMENT_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => reactToMoment(activeMoment, emoji)}
                    aria-label={`React ${emoji}${activeMoment.myReaction === emoji ? ' (selected)' : ''}`}
                    className={`min-w-[42px] min-h-[42px] rounded-full flex items-center justify-center text-lg ${
                      activeMoment.myReaction === emoji ? 'bg-white/25 ring-2 ring-white' : 'bg-white/10'
                    }`}
                  >
                    {emoji}
                    {(activeMoment.reactions[emoji] || 0) > 0 && (
                      <span className="ml-0.5 text-[9px]">{activeMoment.reactions[emoji]}</span>
                    )}
                  </button>
                ))}
              </div>
            )}
            {!activeIsMine && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void replyToMoment();
                }}
                className="flex items-center gap-2"
              >
                <input
                  value={replyText}
                  onChange={(event) => setReplyText(event.target.value)}
                  maxLength={500}
                  placeholder="Reply privately..."
                  aria-label="Reply privately to Moment"
                  className="flex-1 min-w-0 h-11 px-4 rounded-full bg-white/10 border border-white/30 text-sm text-white placeholder:text-white/60 outline-none focus:border-white"
                />
                <button
                  type="submit"
                  disabled={!replyText.trim() || isSendingReply}
                  aria-label="Send private reply"
                  className="w-11 h-11 rounded-full bg-[var(--cheza-accent,#007BFF)] text-white flex items-center justify-center disabled:opacity-50"
                >
                  {isSendingReply ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                </button>
              </form>
            )}
            <p className="text-center text-[10px] text-white/70 flex items-center justify-center gap-1">
              {activeMoment.audience === 'CLOSE_FRIENDS' ? <LockKeyhole className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              {activeMoment.audience === 'CLOSE_FRIENDS' ? 'Close Friends' : 'Friends'}
              <span>·</span>
              {Math.max(0, Math.ceil((activeMoment.expiresAt - Date.now()) / 3_600_000))}h left
            </p>
          </div>
        </div>
      )}
    </>
  );
};
