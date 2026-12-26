import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  Check,
  Clock,
  Copy,
  Film,
  Globe,
  Landmark,
  Lock,
  LogOut,
  Palette,
  Pencil,
  Pin,
  PinOff,
  Radio,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  ACCENT_THEMES,
  CHAT_BGS,
  DEFAULT_BUBBLE_STYLE_ID,
  THEMES,
  extractChatBgMedia,
  findBubbleStyleById,
  resolveAccentHex,
  withAlpha,
} from '../constants';
import { MONETIZATION_PRICING } from '../shared';
import { getDefaultAvatarUrl } from '../utils/avatar';
import { formatLastSeen } from '../utils/presence';
import { triggerHaptic } from '../utils/haptics';
import { MessageType, RoomType, ThemeType, TriviaData } from '../types';
import { VideoThemePickerModal } from './VideoThemePickerModal';
import { BubbleStyleModal } from './BubbleStyleModal';
import { VerifiedBadge } from './VerifiedBadge';
import { ChamaWorkspacePanel } from './ChamaWorkspacePanel';

interface RoomInfoModalProps {
  onClose: () => void;
}

export const RoomInfoModal: React.FC<RoomInfoModalProps> = ({ onClose }) => {
  const {
    currentUser,
    authToken,
    currentRoom,
    onlineUsers,
    roomMembers,
    friends,
    messages,
    joinRequests,
    isRoomAdmin,
    canApproveRequests,
    renameCurrentRoom,
    updateBroadcastSettings,
    respondJoinRequest,
    addMemberToRoom,
    endRoomSession,
    dropOutRoom,
    togglePinRoom,
    toggleMuteRoom,
    extendRoomExpiry,
    updateRoomAppearance,
    updateRoomSharedTheme,
    setRoomMemberAdmin,
    setChatBg,
    chatBg,
    theme,
    wallet,
    monetization,
    purchaseMonetizationItem,
    verifyPaystackPayment,
    applyPurchaseRoomUpdate,
  } = useApp();
  const [nameInput, setNameInput] = useState(currentRoom?.name || '');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Add member state
  const [addUsername, setAddUsername] = useState('');
  const [addingMember, setAddingMember] = useState(false);
  const [addingFriendId, setAddingFriendId] = useState<string | null>(null);
  const [memberActionMsg, setMemberActionMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // End session confirmation state
  const [confirmEndSession, setConfirmEndSession] = useState(false);
  const [endingSession, setEndingSession] = useState(false);

  // Broadcast & Group permissions state
  const [isBroadcast, setIsBroadcast] = useState(Boolean(currentRoom?.isBroadcast));
  const [requiresApproval, setRequiresApproval] = useState(Boolean(currentRoom?.requiresApproval));
  const [allowMemberApproval, setAllowMemberApproval] = useState(
    Boolean(currentRoom?.allowMemberApproval)
  );
  const [broadcastNote, setBroadcastNote] = useState(currentRoom?.broadcastNote || '');
  const [savingBroadcast, setSavingBroadcast] = useState(false);
  const [handlingRequestId, setHandlingRequestId] = useState<string | null>(null);
  const [droppingOut, setDroppingOut] = useState(false);
  const [showVideoThemeModal, setShowVideoThemeModal] = useState(false);
  const [showBubbleModal, setShowBubbleModal] = useState(false);
  const [togglingAdminId, setTogglingAdminId] = useState<string | null>(null);
  const [adminActionError, setAdminActionError] = useState<string | null>(null);

  // 7-day Room Boost state
  const [boostPanelOpen, setBoostPanelOpen] = useState(false);
  const [boostPhone, setBoostPhone] = useState(currentUser?.phone || '');
  const [boostBusy, setBoostBusy] = useState(false);
  const [boostPendingRef, setBoostPendingRef] = useState<string | null>(null);
  const [boostFeedback, setBoostFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // In-group Chama state (record-keeping only, Path A)
  const [chamaStatus, setChamaStatus] = useState<any>(null);
  const [showChamaActivate, setShowChamaActivate] = useState(false);
  const [showChamaModal, setShowChamaModal] = useState(false);
  const [chamaActivating, setChamaActivating] = useState(false);
  const [chamaMsg, setChamaMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [chamaForm, setChamaForm] = useState({
    mode: 'rotation' as 'rotation' | 'pool' | 'goal',
    contributionKes: 1000,
    frequency: 'monthly',
    graceDays: 3,
    fineKes: 100,
    treasurerId: '',
    secretaryId: '',
  });

  const hasSharedRoomTheme = Boolean(
    currentRoom?.sharedTheme || currentRoom?.sharedAccentColor || currentRoom?.sharedWallpaper
  );
  const hasPersonalRoomTheme = Boolean(
    currentRoom?.theme || currentRoom?.accentColor || currentRoom?.wallpaper
  );
  const [themeAudience, setThemeAudience] = useState<'me' | 'shared'>(() => {
    if (!currentRoom) return 'me';
    if (currentRoom.isDirect) return hasSharedRoomTheme ? 'shared' : 'me';
    if (isRoomAdmin) return hasPersonalRoomTheme && !hasSharedRoomTheme ? 'me' : 'shared';
    return 'me';
  });
  const canEditSharedTheme = Boolean(currentRoom?.isDirect || isRoomAdmin);
  const effectiveThemeAudience: 'me' | 'shared' = canEditSharedTheme ? themeAudience : 'me';

  const displayedTheme =
    effectiveThemeAudience === 'shared'
      ? currentRoom?.sharedTheme || ''
      : currentRoom?.theme || '';
  const displayedAccent =
    effectiveThemeAudience === 'shared'
      ? currentRoom?.sharedAccentColor || ''
      : currentRoom?.accentColor || '';
  const displayedWallpaper =
    effectiveThemeAudience === 'shared'
      ? currentRoom?.sharedWallpaper || ''
      : currentRoom?.wallpaper || '';

  const t = THEMES[theme];
  const activeRoomMedia =
    extractChatBgMedia(displayedWallpaper) ||
    (effectiveThemeAudience === 'me' && !displayedWallpaper
      ? extractChatBgMedia(currentRoom?.sharedWallpaper || chatBg)
      : null);
  const ownRoomMedia = extractChatBgMedia(displayedWallpaper);

  useEffect(() => {
    if (!currentRoom) return;
    setNameInput(currentRoom.name);
    setIsBroadcast(Boolean(currentRoom.isBroadcast));
    setRequiresApproval(Boolean(currentRoom.requiresApproval));
    setAllowMemberApproval(Boolean(currentRoom.allowMemberApproval));
    setBroadcastNote(currentRoom.broadcastNote || '');
    setConfirmEndSession(false);
    setMemberActionMsg(null);
    setAdminActionError(null);
    setChamaMsg(null);
    setShowChamaActivate(false);
  }, [currentRoom]);

  useEffect(() => {
    if (!currentRoom || currentRoom.isDirect) {
      setChamaStatus(null);
      return;
    }
    let cancelled = false;
    fetch(`/api/chamas/room/${encodeURIComponent(currentRoom.id)}/status`, {
      credentials: 'include',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled) setChamaStatus(d);
      })
      .catch(() => {
        if (!cancelled) setChamaStatus(null);
      });
    return () => {
      cancelled = true;
    };
  }, [currentRoom?.id, currentRoom?.isDirect]);

  useEffect(() => {
    if (!currentRoom) return;
    if (currentRoom.isDirect) {
      setThemeAudience(hasSharedRoomTheme ? 'shared' : 'me');
    } else if (isRoomAdmin) {
      setThemeAudience(hasPersonalRoomTheme && !hasSharedRoomTheme ? 'me' : 'shared');
    } else {
      setThemeAudience('me');
    }
  }, [currentRoom?.id, isRoomAdmin, hasSharedRoomTheme, hasPersonalRoomTheme]);

  const stats = useMemo(() => {
    const scoreMap = new Map<string, { userId: string; userName: string; points: number; correct: number }>();
    let totalPolls = 0;
    let totalTrivia = 0;
    let totalSplits = 0;
    let activeMsgs = 0;

    for (const m of messages) {
      if (m.isDeleted) continue;
      activeMsgs++;
      if (m.type === MessageType.POLL) totalPolls++;
      if (m.type === MessageType.SPLIT) totalSplits++;
      if (m.type === MessageType.TRIVIA) {
        totalTrivia++;
        try {
          const trivia = JSON.parse(m.content) as TriviaData;
          const pts = Number(trivia.points) || 100;
          if (trivia.answers && typeof trivia.answers === 'object') {
            for (const [uid, ans] of Object.entries(trivia.answers)) {
              if (!ans?.isCorrect) continue;
              const prev = scoreMap.get(uid) || {
                userId: uid,
                userName: ans.userName || 'Player',
                points: 0,
                correct: 0,
              };
              prev.points += pts;
              prev.correct += 1;
              if (ans.userName) prev.userName = ans.userName;
              scoreMap.set(uid, prev);
            }
          }
        } catch {
          // ignore malformed trivia payload
        }
      }
    }

    const leaderboard = Array.from(scoreMap.values())
      .sort((a, b) => b.points - a.points || b.correct - a.correct)
      .slice(0, 6);

    return { leaderboard, activeMsgs, totalPolls, totalTrivia, totalSplits };
  }, [messages]);

  if (!currentRoom) return null;

  const isCreator = currentUser?.id === currentRoom.createdBy;

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameInput.trim() || nameInput.trim() === currentRoom.name) return;
    setSaving(true);
    setError(null);
    try {
      await renameCurrentRoom(nameInput);
    } catch (err: any) {
      setError(err?.message || 'Unable to rename room');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBroadcast = async (
    nextBroadcast = isBroadcast,
    nextApproval = requiresApproval,
    nextNote = broadcastNote,
    nextMemberApproval = allowMemberApproval
  ) => {
    setSavingBroadcast(true);
    setError(null);
    try {
      await updateBroadcastSettings({
        isBroadcast: nextBroadcast,
        requiresApproval: nextApproval,
        allowMemberApproval: nextMemberApproval,
        broadcastNote: nextNote,
      });
    } catch (err: any) {
      setError(err?.message || 'Unable to update room permissions');
    } finally {
      setSavingBroadcast(false);
    }
  };

  const handleRespond = async (requestId: string, action: 'approve' | 'reject') => {
    setHandlingRequestId(requestId);
    try {
      await respondJoinRequest(currentRoom.id, requestId, action);
    } catch {
      // toast handles errors
    } finally {
      setHandlingRequestId(null);
    }
  };

  const handleDropOut = async () => {
    setDroppingOut(true);
    try {
      await dropOutRoom(currentRoom.id);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Unable to drop out of room');
    } finally {
      setDroppingOut(false);
    }
  };

  const handleAddByUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = addUsername.trim();
    if (!clean || addingMember) return;
    setAddingMember(true);
    setMemberActionMsg(null);
    try {
      await addMemberToRoom(currentRoom.id, { username: clean });
      setAddUsername('');
      setMemberActionMsg({ type: 'ok', text: `Added ${clean.startsWith('@') ? clean : `@${clean}`} to room.` });
    } catch (err: any) {
      setMemberActionMsg({ type: 'err', text: err?.message || 'Unable to add user' });
    } finally {
      setAddingMember(false);
    }
  };

  const handleAddFriend = async (friendId: string, label: string) => {
    if (addingFriendId) return;
    setAddingFriendId(friendId);
    setMemberActionMsg(null);
    try {
      await addMemberToRoom(currentRoom.id, { userId: friendId });
      setMemberActionMsg({ type: 'ok', text: `Added ${label} to room.` });
    } catch (err: any) {
      setMemberActionMsg({ type: 'err', text: err?.message || 'Unable to add friend' });
    } finally {
      setAddingFriendId(null);
    }
  };

  const handleEndSession = async () => {
    setEndingSession(true);
    setError(null);
    try {
      await endRoomSession(currentRoom.id);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Unable to end session');
    } finally {
      setEndingSession(false);
    }
  };

  const applyThemeUpdate = (updates: {
    theme?: ThemeType | '';
    accentColor?: string;
    wallpaper?: string;
  }) => {
    if (effectiveThemeAudience === 'shared') {
      void updateRoomSharedTheme(currentRoom.id, updates);
    } else {
      void updateRoomAppearance(currentRoom.id, updates);
    }
  };

  const handleSwitchThemeAudience = async (next: 'me' | 'shared') => {
    if (next === effectiveThemeAudience || !canEditSharedTheme) return;
    triggerHaptic('selection');
    if (next === 'shared') {
      if (!hasSharedRoomTheme && hasPersonalRoomTheme) {
        await updateRoomSharedTheme(currentRoom.id, {
          theme: currentRoom.theme || '',
          accentColor: currentRoom.accentColor || '',
          wallpaper: currentRoom.wallpaper || '',
        });
      }
      setThemeAudience('shared');
      return;
    }
    if (currentRoom.isDirect && hasSharedRoomTheme) {
      await updateRoomSharedTheme(currentRoom.id, {
        theme: '',
        accentColor: '',
        wallpaper: '',
        preserveCallerPrefs: true,
      });
    }
    setThemeAudience('me');
  };

  const handleToggleAdmin = async (memberId: string, makeAdmin: boolean) => {
    if (togglingAdminId) return;
    setTogglingAdminId(memberId);
    setAdminActionError(null);
    try {
      await setRoomMemberAdmin(currentRoom.id, memberId, makeAdmin);
    } catch (err: any) {
      setAdminActionError(err?.message || 'Unable to update admin role');
    } finally {
      setTogglingAdminId(null);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(currentRoom.id);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const onlineIdSet = new Set(onlineUsers.map((u) => u.id));
  const displayMembers =
    roomMembers.length > 0
      ? roomMembers
      : onlineUsers.map((u) => ({
          id: u.id,
          name: u.name,
          username: u.username,
          avatarUrl: u.avatarUrl,
          vibe: u.vibe,
          isCreator: currentRoom.createdBy === u.id,
          isAdmin: currentRoom.adminIds.includes(u.id),
          isOnline: true,
        }));
  const memberIdSet = new Set(displayMembers.map((m) => m.id));
  const invitableFriends = friends.filter((f) => !memberIdSet.has(f.id));

  return (
    <>
      <div
        className="fixed inset-0 z-[210] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
        onClick={onClose}
      >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-md ${t.card} rounded-t-3xl sm:rounded-3xl p-6 border ${t.border} shadow-2xl animate-slide-up max-h-[85vh] overflow-y-auto`}
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-4" />

        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <Users className="w-5 h-5 text-[var(--cheza-accent,#007BFF)] shrink-0" />
            <h2 className={`text-lg font-bold truncate ${t.text}`}>Room Details</h2>
            {currentRoom.isBroadcast && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-500 shrink-0">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full bg-rose-500 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
                </span>
                <span>Live</span>
              </span>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Close room details"
            className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 ${t.text}`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-6">
          {currentRoom.isDirect ? (
            <div className={`p-4 rounded-2xl ${t.surface} border ${t.border}`}>
              <p className={`text-sm font-semibold ${t.text}`}>Private friend chat</p>
              <p className={`text-xs mt-1 ${t.muted}`}>Each message automatically expires 48 hours after it is sent.</p>
            </div>
          ) : (
            <div className={`p-4 rounded-2xl ${t.surface} border ${t.border} flex items-center justify-between`}>
              <div>
                <p className={`text-xs ${t.muted}`}>Invite code</p>
                <p className={`font-mono text-xl font-bold tracking-widest ${t.text}`}>{currentRoom.id}</p>
              </div>
              <button
                onClick={handleCopy}
                className={`min-h-[40px] px-3.5 rounded-xl font-semibold text-xs flex items-center gap-1.5 ${
                  copied ? 'bg-emerald-600 text-white' : 'text-white hover:opacity-90'
                }`}
                style={!copied ? { backgroundColor: 'var(--cheza-accent, #007BFF)' } : undefined}
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}

          {/* Quick Chat Actions (Pin, Mute, +48h) */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                togglePinRoom(currentRoom.id);
              }}
              className={`min-h-[44px] px-3 rounded-2xl border ${t.border} ${
                currentRoom.isPinned ? 'bg-amber-500/12 text-amber-500 border-amber-500/30' : `${t.surface} ${t.text}`
              } text-xs font-semibold flex items-center justify-center gap-1.5`}
            >
              {currentRoom.isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
              <span>{currentRoom.isPinned ? 'Pinned' : 'Pin'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                toggleMuteRoom(currentRoom.id);
              }}
              className={`min-h-[44px] px-3 rounded-2xl border ${t.border} ${
                currentRoom.isMuted ? 'bg-slate-500/15 text-slate-400' : `${t.surface} ${t.text}`
              } text-xs font-semibold flex items-center justify-center gap-1.5`}
            >
              {currentRoom.isMuted ? <BellOff className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
              <span>{currentRoom.isMuted ? 'Muted' : 'Mute'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('success');
                extendRoomExpiry(currentRoom.id);
              }}
              className={`min-h-[44px] px-3 rounded-2xl border ${t.border} ${t.surface} text-emerald-500 text-xs font-semibold flex items-center justify-center gap-1.5`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>+48h</span>
            </button>
          </div>

          {/* 7-Day Room Expiry Boost (Free for Verified, or KES 15) */}
          {!currentRoom.isDirect && (
            <div className={`p-3.5 rounded-2xl ${t.surface} border ${t.border} space-y-2.5`}>
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                    <Zap className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className={`text-xs font-bold truncate ${t.text}`}>
                      Boost Room +{MONETIZATION_PRICING.ROOM_BOOST_DAYS} Days
                    </p>
                    <p className={`text-[11px] truncate ${t.muted}`}>
                      {monetization?.isVerified || currentUser?.isVerified
                        ? 'Included free with your Verified pass'
                        : `Keep this room alive a full week · KES ${MONETIZATION_PRICING.ROOM_BOOST_KES}`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={boostBusy}
                  onClick={async () => {
                    triggerHaptic('light');
                    setBoostFeedback(null);
                    if (monetization?.isVerified || currentUser?.isVerified) {
                      setBoostBusy(true);
                      try {
                        const res = await purchaseMonetizationItem({
                          itemType: 'ROOM_BOOST',
                          itemId: currentRoom.id,
                          roomId: currentRoom.id,
                          paymentMethod: 'WALLET',
                        });
                        if (res.room) applyPurchaseRoomUpdate(res.room);
                        triggerHaptic('success');
                        setBoostFeedback({
                          kind: 'ok',
                          text: 'Room expiry extended by 7 days!',
                        });
                      } catch (err: any) {
                        setBoostFeedback({ kind: 'err', text: err?.message || 'Boost failed.' });
                      } finally {
                        setBoostBusy(false);
                      }
                    } else {
                      setBoostPanelOpen((prev) => !prev);
                    }
                  }}
                  className="min-h-[38px] px-3 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold shrink-0 disabled:opacity-50"
                >
                  {boostBusy
                    ? 'Boosting...'
                    : monetization?.isVerified || currentUser?.isVerified
                      ? 'Boost Free'
                      : `KES ${MONETIZATION_PRICING.ROOM_BOOST_KES}`}
                </button>
              </div>

              {boostPanelOpen && !(monetization?.isVerified || currentUser?.isVerified) && !currentUser?.isAnonymous && (
                <div className={`pt-2.5 border-t ${t.border} space-y-2`}>
                  <div className="flex gap-2">
                    <input
                      type="tel"
                      value={boostPhone}
                      onChange={(e) => setBoostPhone(e.target.value)}
                      placeholder="M-Pesa number (07...)"
                      className={`flex-1 min-w-0 min-h-[40px] px-3 rounded-xl border text-xs outline-none ${t.card} ${t.border} ${t.text}`}
                    />
                    <button
                      type="button"
                      disabled={boostBusy}
                      onClick={async () => {
                        if (!boostPhone.trim()) {
                          setBoostFeedback({ kind: 'err', text: 'Enter M-Pesa number.' });
                          return;
                        }
                        setBoostBusy(true);
                        setBoostFeedback(null);
                        try {
                          const res = await purchaseMonetizationItem({
                            itemType: 'ROOM_BOOST',
                            itemId: currentRoom.id,
                            roomId: currentRoom.id,
                            paymentMethod: 'STK_PUSH',
                            phone: boostPhone.trim(),
                          });
                          if (res.status === 'COMPLETED') {
                            if (res.room) applyPurchaseRoomUpdate(res.room);
                            setBoostFeedback({ kind: 'ok', text: 'Room boosted +7 days!' });
                            setBoostPanelOpen(false);
                          } else if (res.reference) {
                            setBoostPendingRef(res.reference);
                            setBoostFeedback({
                              kind: 'ok',
                              text: 'STK Push sent! Approve on your phone, then tap Verify.',
                            });
                          }
                        } catch (err: any) {
                          setBoostFeedback({ kind: 'err', text: err?.message || 'STK Push failed.' });
                        } finally {
                          setBoostBusy(false);
                        }
                      }}
                      className="min-h-[40px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-semibold shrink-0 disabled:opacity-50"
                    >
                      M-Pesa
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    {(wallet?.balanceKes ?? 0) >= MONETIZATION_PRICING.ROOM_BOOST_KES && (
                      <button
                        type="button"
                        disabled={boostBusy}
                        onClick={async () => {
                          setBoostBusy(true);
                          setBoostFeedback(null);
                          try {
                            const res = await purchaseMonetizationItem({
                              itemType: 'ROOM_BOOST',
                              itemId: currentRoom.id,
                              roomId: currentRoom.id,
                              paymentMethod: 'WALLET',
                            });
                            if (res.room) applyPurchaseRoomUpdate(res.room);
                            setBoostFeedback({ kind: 'ok', text: 'Room boosted +7 days!' });
                            setBoostPanelOpen(false);
                          } catch (err: any) {
                            setBoostFeedback({ kind: 'err', text: err?.message || 'Wallet boost failed.' });
                          } finally {
                            setBoostBusy(false);
                          }
                        }}
                        className={`flex-1 min-h-[38px] px-3 rounded-xl border ${t.border} ${t.card} text-xs font-semibold`}
                      >
                        Use Wallet (KES {wallet?.balanceKes ?? 0})
                      </button>
                    )}
                    {boostPendingRef && (
                      <button
                        type="button"
                        disabled={boostBusy}
                        onClick={async () => {
                          setBoostBusy(true);
                          try {
                            const v = await verifyPaystackPayment(boostPendingRef);
                            if (v.status === 'SUCCESS') {
                              setBoostPendingRef(null);
                              setBoostPanelOpen(false);
                              setBoostFeedback({ kind: 'ok', text: 'Boost confirmed (+7 days)!' });
                            } else {
                              setBoostFeedback({ kind: 'err', text: v.message || 'Still awaiting payment.' });
                            }
                          } catch (err: any) {
                            setBoostFeedback({ kind: 'err', text: err?.message || 'Verification failed.' });
                          } finally {
                            setBoostBusy(false);
                          }
                        }}
                        className="min-h-[38px] px-3 rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white text-xs font-semibold"
                      >
                        Verify M-Pesa
                      </button>
                    )}
                  </div>
                </div>
              )}

              {boostFeedback && (
                <p
                  className={`text-[11px] font-medium ${
                    boostFeedback.kind === 'ok' ? 'text-emerald-500' : 'text-rose-500'
                  }`}
                >
                  {boostFeedback.text}
                </p>
              )}
            </div>
          )}

          {/* Per-Chat / Shared Accent & Wallpaper */}
          <div className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3.5`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Palette className="w-4 h-4" style={{ color: 'var(--cheza-accent, #007BFF)' }} />
                <p className={`text-xs font-bold ${t.text}`}>
                  {currentRoom.isDirect ? "This chat's look" : 'Group & chat look'}
                </p>
              </div>
              {(displayedTheme || displayedAccent || displayedWallpaper) && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    applyThemeUpdate({
                      theme: '',
                      accentColor: '',
                      wallpaper: '',
                    });
                  }}
                  className={`text-[11px] font-semibold ${t.muted} hover:underline`}
                >
                  {effectiveThemeAudience === 'shared' ? 'Clear shared' : 'Reset to default'}
                </button>
              )}
            </div>

            {canEditSharedTheme ? (
              <div className={`grid grid-cols-2 gap-1.5 p-1 rounded-xl ${t.card} border ${t.border}`}>
                <button
                  type="button"
                  onClick={() => void handleSwitchThemeAudience('me')}
                  className={`min-h-[36px] px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    effectiveThemeAudience === 'me'
                      ? 'bg-[var(--cheza-accent,#007BFF)] text-white shadow-sm'
                      : `${t.muted}`
                  }`}
                >
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>Only for me</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSwitchThemeAudience('shared')}
                  className={`min-h-[36px] px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    effectiveThemeAudience === 'shared'
                      ? 'bg-[var(--cheza-accent,#007BFF)] text-white shadow-sm'
                      : `${t.muted}`
                  }`}
                >
                  {currentRoom.isDirect ? (
                    <Globe className="w-3 h-3 shrink-0" />
                  ) : (
                    <Users className="w-3 h-3 shrink-0" />
                  )}
                  <span>{currentRoom.isDirect ? 'Both of us' : 'Everyone in group'}</span>
                </button>
              </div>
            ) : (
              <p className={`text-[11px] ${t.muted}`}>
                {hasSharedRoomTheme
                  ? 'Group admin set a theme for everyone. Changes below apply only to you.'
                  : 'Only group admins can change the shared group theme. Changes below apply only to you.'}
              </p>
            )}

            <div>
              <p className={`text-[11px] font-medium mb-2 ${t.muted}`}>Chat color theme</p>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    applyThemeUpdate({ theme: '' });
                  }}
                  className={`min-h-[34px] px-2.5 rounded-xl text-[11px] font-semibold border ${
                    !displayedTheme ? `${t.card} ${t.text}` : `${t.border} ${t.muted}`
                  }`}
                  style={
                    !displayedTheme
                      ? { borderColor: 'var(--cheza-accent, #007BFF)' }
                      : undefined
                  }
                >
                  Default
                </button>
                {(Object.keys(THEMES) as ThemeType[]).map((mode) => {
                  const selected = displayedTheme === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        applyThemeUpdate({ theme: mode });
                      }}
                      className={`min-h-[34px] px-2.5 rounded-xl text-[11px] font-semibold border ${
                        mode === 'amoled' ? 'uppercase' : 'capitalize'
                      } ${selected ? `${t.card} ${t.text}` : `${t.border} ${t.muted}`}`}
                      style={
                        selected ? { borderColor: 'var(--cheza-accent, #007BFF)' } : undefined
                      }
                    >
                      {mode === 'amoled' ? 'AMOLED' : mode}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className={`text-[11px] font-medium mb-2 ${t.muted}`}>Bubble &amp; highlight accent</p>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    applyThemeUpdate({ accentColor: '' });
                  }}
                  className={`h-8 px-2.5 rounded-xl text-[11px] font-semibold border ${
                    !displayedAccent ? `${t.card} ${t.text}` : `${t.border} ${t.muted}`
                  }`}
                  style={
                    !displayedAccent
                      ? { borderColor: 'var(--cheza-accent, #007BFF)' }
                      : undefined
                  }
                >
                  Default
                </button>
                {ACCENT_THEMES.map((acc) => {
                  const selected = displayedAccent === acc.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        applyThemeUpdate({ accentColor: acc.id });
                      }}
                      aria-label={`Set ${acc.label} accent for this chat`}
                      className={`w-8 h-8 rounded-full flex items-center justify-center border-2 transition-transform active:scale-95 ${
                        selected ? 'scale-105 border-white shadow' : 'border-transparent opacity-85 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: acc.hex }}
                    >
                      {selected && <Check className="w-3.5 h-3.5 text-white" />}
                    </button>
                  );
                })}
                <label
                  title="Pick any custom bubble color"
                  className={`w-8 h-8 rounded-full border-2 flex items-center justify-center cursor-pointer overflow-hidden transition-transform active:scale-95 ${
                    displayedAccent.startsWith('#')
                      ? 'scale-105 border-white shadow'
                      : `${t.border}`
                  }`}
                  style={{
                    background:
                      displayedAccent.startsWith('#')
                        ? displayedAccent
                        : 'conic-gradient(#ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6, #ef4444)',
                  }}
                >
                  <input
                    type="color"
                    aria-label="Custom accent color"
                    value={
                      displayedAccent.startsWith('#')
                        ? displayedAccent
                        : resolveAccentHex(displayedAccent, displayedTheme || theme)
                    }
                    onChange={(e) => {
                      applyThemeUpdate({ accentColor: e.target.value });
                    }}
                    className="sr-only"
                  />
                  {displayedAccent.startsWith('#') && (
                    <Check className="w-3.5 h-3.5 text-white drop-shadow" />
                  )}
                </label>
              </div>
            </div>

            <div>
              <p className={`text-[11px] font-medium mb-2 ${t.muted}`}>Chat wallpaper</p>
              <div className="grid grid-cols-6 gap-1.5">
                {CHAT_BGS.map((bg) => {
                  const roomVal = bg.url || 'none';
                  const selected = displayedWallpaper === roomVal;
                  return (
                    <button
                      key={bg.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        applyThemeUpdate({ wallpaper: roomVal });
                      }}
                      title={bg.label}
                      className={`h-10 rounded-xl border-2 relative overflow-hidden transition-all ${
                        selected ? '' : `${t.border} opacity-80 hover:opacity-100`
                      }`}
                      style={{
                        background: bg.previewStyle,
                        borderColor: selected ? 'var(--cheza-accent, #007BFF)' : undefined,
                      }}
                    >
                      <span className="sr-only">{bg.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className={`mt-2.5 p-2.5 rounded-xl border ${t.border} ${t.card} flex items-center justify-between gap-2.5 flex-wrap`}>
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {activeRoomMedia ? (
                    <div className="w-12 h-9 rounded-lg overflow-hidden bg-black shrink-0 border border-white/10">
                      {activeRoomMedia.kind === 'video' ? (
                        <video
                          key={activeRoomMedia.url}
                          src={activeRoomMedia.url}
                          autoPlay
                          loop
                          muted
                          playsInline
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <img
                          key={activeRoomMedia.url}
                          src={activeRoomMedia.url}
                          alt="Chat backdrop"
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                  ) : (
                    <div
                      className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                    >
                      <Film className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className={`text-[11px] font-bold truncate ${t.text}`}>
                      {ownRoomMedia?.kind === 'video'
                        ? effectiveThemeAudience === 'shared'
                          ? 'Shared video wallpaper'
                          : 'Video wallpaper active'
                        : ownRoomMedia?.kind === 'image'
                          ? effectiveThemeAudience === 'shared'
                            ? 'Shared photo wallpaper'
                            : 'Photo wallpaper active'
                          : activeRoomMedia
                            ? 'Inherited media wallpaper'
                            : 'Photo or Video theme'}
                    </p>
                    <p className={`text-[10px] truncate ${t.muted}`}>
                      {ownRoomMedia
                        ? effectiveThemeAudience === 'shared'
                          ? currentRoom.isDirect
                            ? 'Seen by both of you'
                            : 'Seen by everyone in group'
                          : 'Custom backdrop for this chat'
                        : 'Set a picture or looping clip'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setShowVideoThemeModal(true);
                    }}
                    className="min-h-[36px] px-3 rounded-lg text-[11px] font-semibold text-white flex items-center gap-1"
                    style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                  >
                    <Film className="w-3 h-3" />
                    <span>{ownRoomMedia ? 'Change' : 'Video Themes'}</span>
                  </button>
                  {ownRoomMedia && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        applyThemeUpdate({ wallpaper: '' });
                      }}
                      className={`min-h-[36px] px-2.5 rounded-lg border ${t.border} ${t.surface} text-rose-500 text-[11px] font-semibold`}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className={`mt-2.5 p-2.5 rounded-xl border ${t.border} ${t.card} flex items-center justify-between gap-2.5`}>
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-10 h-10 rounded-lg flex items-center justify-center text-white shrink-0 border"
                    style={{
                      background: (() => {
                        const activeB = findBubbleStyleById(
                          currentUser?.bubbleStyle || DEFAULT_BUBBLE_STYLE_ID
                        );
                        return activeB && activeB.animationKind !== 'glass'
                          ? `linear-gradient(135deg, ${activeB.bgRgba}, ${activeB.secondaryBgRgba})`
                          : withAlpha(
                              resolveAccentHex(
                                displayedAccent || currentRoom.sharedAccentColor,
                                displayedTheme || currentRoom.sharedTheme || theme
                              ),
                              0.78
                            );
                      })(),
                      borderColor: 'rgba(255,255,255,0.2)',
                    }}
                  >
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className={`text-xs font-bold truncate ${t.text}`}>
                      {findBubbleStyleById(currentUser?.bubbleStyle || DEFAULT_BUBBLE_STYLE_ID)?.title ||
                        'Animated Bubbles'}
                    </p>
                    <p className={`text-[10px] truncate ${t.muted}`}>
                      Illustrated frames, glass &amp; animated effects
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setShowBubbleModal(true);
                  }}
                  className="min-h-[36px] px-3 rounded-lg text-[11px] font-semibold text-white flex items-center gap-1 shrink-0"
                  style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Bubbles</span>
                </button>
              </div>
            </div>
          </div>

          {/* Pending Join Requests (Admins or approved group members) */}
          {canApproveRequests && joinRequests.length > 0 && (
            <div className={`p-4 rounded-2xl ${t.surface} border border-[var(--cheza-accent-line)] space-y-3`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />
                  <p className={`text-xs font-bold ${t.text}`}>
                    Join requests · <span className="font-mono tabular-nums">{joinRequests.length}</span>
                  </p>
                </div>
              </div>
              <div className="space-y-2.5">
                {joinRequests.map((reqItem) => {
                  const busy = handlingRequestId === reqItem.id;
                  return (
                    <div
                      key={reqItem.id}
                      className={`p-3 rounded-xl ${t.card} border ${t.border} space-y-2.5`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={reqItem.userAvatar || getDefaultAvatarUrl(reqItem.userName)}
                          width={36}
                          height={36}
                          referrerPolicy="no-referrer"
                          alt={reqItem.userName}
                          className="w-9 h-9 rounded-xl object-cover bg-slate-200 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className={`text-sm font-semibold truncate ${t.text}`}>{reqItem.userName}</p>
                          {reqItem.message ? (
                            <p className={`text-xs ${t.muted} line-clamp-2`}>{reqItem.message}</p>
                          ) : (
                            <p className={`text-[11px] ${t.muted}`}>Asking permission to join</p>
                          )}
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRespond(reqItem.id, 'approve')}
                          className="flex-1 min-h-[40px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRespond(reqItem.id, 'reject')}
                          className={`flex-1 min-h-[40px] px-3 rounded-xl ${t.surface} border ${t.border} text-rose-500 text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-80 disabled:opacity-50`}
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Decline</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Chama Record-Keeping (in-group activation — Path A) */}
          {!currentRoom.isDirect && chamaStatus && (
            <div className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Landmark className="w-4 h-4 text-emerald-400" />
                  <p className={`text-xs font-bold ${t.text}`}>Chama Record-Keeping</p>
                </div>
                {chamaStatus.activated && (
                  <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                    {chamaStatus.chama?.planTier === 'plus' ? 'Chama Plus' : 'Free Plan'}
                  </span>
                )}
              </div>

              {chamaMsg && (
                <p className={`text-[11px] rounded-lg px-2.5 py-1.5 ${chamaMsg.kind === 'ok' ? 'bg-emerald-500/15 text-emerald-200' : 'bg-rose-500/15 text-rose-200'}`}>
                  {chamaMsg.text}
                </p>
              )}

              {chamaStatus.activated ? (
                <div className="space-y-2.5 text-xs">
                  <p className={`${t.muted}`}>
                    Active ({chamaStatus.chama?.mode} • {chamaStatus.chama?.frequency}) — members keep funds in the group&apos;s own bank or M-PESA Chama Account.
                  </p>
                  {chamaStatus.needsPlusUpgrade && (
                    <p className="text-[11px] rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-200 px-2.5 py-1.5">
                      This group has {chamaStatus.memberCount} members (free limit: {chamaStatus.freeMemberLimit}).{' '}
                      {chamaStatus.canPayPlus
                        ? 'Upgrade to Chama Plus inside the workspace (Wallet, M-Pesa, or Paystack).'
                        : 'A group admin or treasurer can upgrade to Chama Plus.'}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowChamaModal(true)}
                    className="w-full min-h-[40px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-2"
                  >
                    <Landmark className="w-3.5 h-3.5" />
                    Open Chama Workspace
                  </button>
                </div>
              ) : isRoomAdmin ? (
                <div className="space-y-2.5 text-xs">
                  <p className={`${t.muted}`}>
                    Turn this group into a Chama with an append-only ledger, member roles, votes, and monthly reconciliation. Funds stay outside ChezaDM.
                  </p>
                  {chamaStatus.memberCount > chamaStatus.freeMemberLimit && (
                    <p className="text-[11px] rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-200 px-2.5 py-1.5">
                      This group has {chamaStatus.memberCount} members (free limit: {chamaStatus.freeMemberLimit}). You can activate now and upgrade to Chama Plus (KES {chamaStatus.chamaPlusPriceKes}/mo) right after.
                    </p>
                  )}
                  {!showChamaActivate ? (
                    <button
                      type="button"
                      onClick={() => setShowChamaActivate(true)}
                      className="w-full min-h-[40px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
                    >
                      Activate Chama for This Group
                    </button>
                  ) : (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setChamaActivating(true);
                        setChamaMsg(null);
                        try {
                          const r = await fetch(
                            `/api/chamas/room/${encodeURIComponent(currentRoom.id)}/activate`,
                            {
                              method: 'POST',
                              credentials: 'include',
                              headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ChezaDM' },
                              body: JSON.stringify(chamaForm),
                            }
                          );
                          const d = await r.json();
                          if (!r.ok) throw new Error(d.error || 'Could not activate Chama');
                          setChamaStatus((prev: any) => ({
                            ...prev,
                            activated: true,
                            needsPlusUpgrade: d.needsPlusUpgrade,
                            chama: {
                              mode: chamaForm.mode,
                              planTier: 'free',
                              status: 'active',
                              contributionMinor: chamaForm.contributionKes * 100,
                              frequency: chamaForm.frequency,
                              isRegistered: false,
                            },
                          }));
                          setShowChamaActivate(false);
                          setChamaMsg({ kind: 'ok', text: 'Chama activated! Opening workspace…' });
                          setShowChamaModal(true);
                        } catch (err: any) {
                          setChamaMsg({ kind: 'err', text: err?.message || 'Activation failed.' });
                        } finally {
                          setChamaActivating(false);
                        }
                      }}
                      className="space-y-2 pt-1"
                    >
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={chamaForm.mode}
                          onChange={(e) => setChamaForm({ ...chamaForm, mode: e.target.value as any })}
                          className={`rounded-lg px-2.5 py-2 text-xs ${t.card} border ${t.border} ${t.text}`}
                        >
                          <option value="rotation">Merry-go-round</option>
                          <option value="pool">Savings pool</option>
                          <option value="goal">Goal / Welfare</option>
                        </select>
                        <select
                          value={chamaForm.frequency}
                          onChange={(e) => setChamaForm({ ...chamaForm, frequency: e.target.value })}
                          className={`rounded-lg px-2.5 py-2 text-xs ${t.card} border ${t.border} ${t.text}`}
                        >
                          <option value="weekly">Weekly</option>
                          <option value="biweekly">Biweekly</option>
                          <option value="monthly">Monthly</option>
                        </select>
                        <input
                          type="number"
                          min={1}
                          value={chamaForm.contributionKes}
                          onChange={(e) => setChamaForm({ ...chamaForm, contributionKes: Number(e.target.value) })}
                          placeholder="KES / cycle"
                          className={`rounded-lg px-2.5 py-2 text-xs ${t.card} border ${t.border} ${t.text}`}
                        />
                        <input
                          type="number"
                          min={0}
                          value={chamaForm.fineKes}
                          onChange={(e) => setChamaForm({ ...chamaForm, fineKes: Number(e.target.value) })}
                          placeholder="Late fine KES"
                          className={`rounded-lg px-2.5 py-2 text-xs ${t.card} border ${t.border} ${t.text}`}
                        />
                        <select
                          value={chamaForm.treasurerId}
                          onChange={(e) => setChamaForm({ ...chamaForm, treasurerId: e.target.value })}
                          className={`rounded-lg px-2.5 py-2 text-xs ${t.card} border ${t.border} ${t.text}`}
                        >
                          <option value="">Treasurer (elect later)</option>
                          {roomMembers
                            .filter((m) => m.id !== currentUser?.id)
                            .map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name || m.username}
                              </option>
                            ))}
                        </select>
                        <select
                          value={chamaForm.secretaryId}
                          onChange={(e) => setChamaForm({ ...chamaForm, secretaryId: e.target.value })}
                          className={`rounded-lg px-2.5 py-2 text-xs ${t.card} border ${t.border} ${t.text}`}
                        >
                          <option value="">Secretary (elect later)</option>
                          {roomMembers
                            .filter((m) => m.id !== currentUser?.id && m.id !== chamaForm.treasurerId)
                            .map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name || m.username}
                              </option>
                            ))}
                        </select>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={chamaActivating}
                          className="flex-1 min-h-[38px] rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold disabled:opacity-50"
                        >
                          {chamaActivating ? 'Activating…' : 'Confirm Activation'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowChamaActivate(false)}
                          className={`px-3 rounded-xl border ${t.border} text-xs ${t.muted}`}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              ) : (
                <p className={`text-[11px] ${t.muted}`}>
                  Group admins can activate Chama record-keeping for this group.
                </p>
              )}
            </div>
          )}

          {/* Broadcast & Group Entry Permissions (Admin) */}
          {isRoomAdmin && !currentRoom.isDirect && (
            <div className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3.5`}>
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />
                <p className={`text-xs font-bold ${t.text}`}>
                  {currentRoom.type === RoomType.GROUP
                    ? 'Group permissions & live broadcast'
                    : 'Broadcast & entry control'}
                </p>
              </div>

              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isBroadcast}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIsBroadcast(checked);
                    const nextApproval = checked ? requiresApproval || true : requiresApproval;
                    if (checked && !requiresApproval) setRequiresApproval(true);
                    handleSaveBroadcast(checked, nextApproval, broadcastNote, allowMemberApproval);
                  }}
                  className="mt-0.5 w-4 h-4 accent-[var(--cheza-accent,#007BFF)] rounded"
                />
                <div className="min-w-0">
                  <span className={`text-xs font-semibold block ${t.text}`}>
                    Broadcast room live
                  </span>
                  <span className={`text-[11px] ${t.muted} block`}>
                    Show in Live directory (auto-drops after 10 min with 0 active users while keeping the room)
                  </span>
                </div>
              </label>

              <div className={`pt-2.5 border-t ${t.border} space-y-2`}>
                <p className={`text-[11px] font-semibold flex items-center gap-1.5 ${t.text}`}>
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--cheza-accent,#007BFF)]" />
                  <span>Who can join this {currentRoom.type === RoomType.GROUP ? 'group' : 'room'}</span>
                </p>

                <div className={`grid grid-cols-2 gap-1.5 p-1 rounded-xl ${t.card} border ${t.border}`}>
                  <button
                    type="button"
                    disabled={savingBroadcast}
                    onClick={() => {
                      triggerHaptic('selection');
                      setRequiresApproval(false);
                      setAllowMemberApproval(false);
                      handleSaveBroadcast(isBroadcast, false, broadcastNote, false);
                    }}
                    className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors ${
                      !requiresApproval
                        ? 'text-white shadow-sm'
                        : `${t.muted} hover:opacity-85`
                    }`}
                    style={!requiresApproval ? { backgroundColor: 'var(--cheza-accent, #007BFF)' } : undefined}
                  >
                    Join without approval
                  </button>
                  <button
                    type="button"
                    disabled={savingBroadcast}
                    onClick={() => {
                      triggerHaptic('selection');
                      setRequiresApproval(true);
                      handleSaveBroadcast(isBroadcast, true, broadcastNote, allowMemberApproval);
                    }}
                    className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors ${
                      requiresApproval
                        ? 'text-white shadow-sm'
                        : `${t.muted} hover:opacity-85`
                    }`}
                    style={requiresApproval ? { backgroundColor: 'var(--cheza-accent, #007BFF)' } : undefined}
                  >
                    Require approval
                  </button>
                </div>

                {requiresApproval && currentRoom.type === RoomType.GROUP && (
                  <label className="flex items-start gap-3 cursor-pointer select-none pt-1">
                    <input
                      type="checkbox"
                      checked={allowMemberApproval}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setAllowMemberApproval(checked);
                        handleSaveBroadcast(isBroadcast, requiresApproval, broadcastNote, checked);
                      }}
                      className="mt-0.5 w-4 h-4 accent-[var(--cheza-accent,#007BFF)] rounded"
                    />
                    <div className="min-w-0">
                      <span className={`text-xs font-semibold block ${t.text}`}>
                        Allow group members to approve others
                      </span>
                      <span className={`text-[11px] ${t.muted} block`}>
                        {allowMemberApproval
                          ? 'Any current group member can approve or decline join requests'
                          : 'Only group admins can approve or decline join requests'}
                      </span>
                    </div>
                  </label>
                )}
              </div>

              {isBroadcast && (
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    maxLength={120}
                    value={broadcastNote}
                    onChange={(e) => setBroadcastNote(e.target.value)}
                    placeholder="Broadcast topic or welcome note..."
                    className={`flex-1 px-3 py-2 rounded-xl ${t.input} border ${t.border} focus:border-[var(--cheza-accent,#007BFF)] outline-none text-xs ${t.text}`}
                  />
                  <button
                    type="button"
                    disabled={savingBroadcast}
                    onClick={() =>
                      handleSaveBroadcast(isBroadcast, requiresApproval, broadcastNote, allowMemberApproval)
                    }
                    className="min-h-[38px] px-3.5 rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {savingBroadcast ? 'Saving' : 'Save'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Room Activity Summary */}
          <div className={`px-4 py-3 rounded-2xl ${t.surface} border ${t.border} flex items-center justify-between text-xs`}>
            <span className={`font-medium ${t.muted}`}>Activity</span>
            <span className={`font-mono tabular-nums font-semibold ${t.text}`}>
              {stats.activeMsgs} msgs · {stats.totalTrivia} trivia · {stats.totalPolls} polls · {stats.totalSplits} splits
            </span>
          </div>

          {/* Trivia Scoreboard */}
          {stats.leaderboard.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Trophy className="w-4 h-4 text-amber-500" />
                <p className={`text-xs font-semibold ${t.muted}`}>Trivia scoreboard</p>
              </div>
              <div className="space-y-2">
                {stats.leaderboard.map((entry, idx) => (
                  <div
                    key={entry.userId}
                    className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl ${t.surface} border ${t.border}`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`text-xs font-mono font-bold tabular-nums w-5 ${idx === 0 ? 'text-amber-500' : t.muted}`}>
                        #{idx + 1}
                      </span>
                      <span className={`text-sm font-semibold truncate ${t.text}`}>
                        {entry.userName}
                      </span>
                    </div>
                    <span className="text-xs font-mono font-bold tabular-nums text-[var(--cheza-accent,#007BFF)]">
                      {entry.points} pts · {entry.correct} right
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Admin Rename */}
          {isRoomAdmin && (
            <form onSubmit={handleRename} className="space-y-2">
              <label className={`block text-xs font-medium ${t.muted}`}>Room name</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className={`flex-1 px-3.5 py-2.5 rounded-xl ${t.input} border ${t.border} focus:border-[var(--cheza-accent,#007BFF)] outline-none text-sm font-medium ${t.text}`}
                />
                <button
                  type="submit"
                  disabled={saving || !nameInput.trim() || nameInput.trim() === currentRoom.name}
                  className="min-h-[42px] px-4 rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white text-xs font-semibold disabled:opacity-40 flex items-center gap-1.5"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>{saving ? 'Saving' : 'Rename'}</span>
                </button>
              </div>
              {error && <p className="text-xs text-rose-500">{error}</p>}
            </form>
          )}

          {/* Add People to Room (Creator only, non-direct) */}
          {isCreator && !currentRoom.isDirect && (
            <div className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />
                <p className={`text-xs font-bold ${t.text}`}>Add people to this room</p>
              </div>
              <form onSubmit={handleAddByUsername} className="flex gap-2">
                <input
                  type="text"
                  maxLength={30}
                  value={addUsername}
                  onChange={(e) => setAddUsername(e.target.value)}
                  placeholder="Enter @username"
                  aria-label="Username to add to room"
                  className={`flex-1 min-w-0 px-3.5 py-2.5 rounded-xl ${t.input} border ${t.border} focus:border-[var(--cheza-accent,#007BFF)] outline-none text-xs font-medium ${t.text}`}
                />
                <button
                  type="submit"
                  disabled={addingMember || !addUsername.trim()}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{addingMember ? 'Adding' : 'Add'}</span>
                </button>
              </form>

              {invitableFriends.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <p className={`text-[11px] font-medium ${t.muted}`}>Quick add from friends</p>
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {invitableFriends.map((friend) => (
                      <div
                        key={friend.id}
                        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl ${t.card} border ${t.border}`}
                      >
                        <div className="min-w-0">
                          <p className={`text-xs font-semibold truncate ${t.text}`}>{friend.name}</p>
                          <p className={`text-[11px] truncate ${t.muted}`}>@{friend.username}</p>
                        </div>
                        <button
                          type="button"
                          disabled={addingFriendId === friend.id}
                          onClick={() => handleAddFriend(friend.id, `@${friend.username}`)}
                          className="min-h-[34px] px-3 rounded-lg bg-[var(--cheza-accent-soft)] hover:bg-[var(--cheza-accent-line)] text-[var(--cheza-accent,#007BFF)] text-xs font-semibold shrink-0 disabled:opacity-50"
                        >
                          {addingFriendId === friend.id ? 'Adding...' : 'Add'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {memberActionMsg && (
                <p
                  className={`text-xs font-medium ${
                    memberActionMsg.type === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                  }`}
                >
                  {memberActionMsg.text}
                </p>
              )}
            </div>
          )}

          {/* Room Members */}
          <div>
            <p className={`text-xs font-semibold mb-3 ${t.muted}`}>
              {currentRoom.isDirect
                ? `Members · ${displayMembers.length}`
                : `Members · ${displayMembers.length} (${onlineUsers.length} online)`}
            </p>
            <div className="space-y-2">
              {displayMembers.map((member) => {
                const isOnline = Boolean(member.isOnline || onlineIdSet.has(member.id));
                const statusLabel = isOnline ? 'Online' : formatLastSeen(member.lastSeen);
                return (
                  <div
                    key={member.id}
                    className={`flex items-center justify-between p-3 rounded-xl ${t.surface} border ${t.border}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative shrink-0">
                        <img
                          src={
                            member.avatarUrl ||
                            getDefaultAvatarUrl(member.username || member.id || member.name)
                          }
                          width={36}
                          height={36}
                          referrerPolicy="no-referrer"
                          alt={member.name}
                          className="w-9 h-9 rounded-xl object-cover bg-slate-200"
                        />
                        {isOnline && (
                          <span
                            title="Online"
                            className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 border-2 ${
                              theme === 'amoled'
                                ? 'border-black'
                                : t.isDark
                                  ? 'border-slate-900'
                                  : 'border-white'
                            }`}
                          />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1 min-w-0">
                          <p className={`text-sm font-semibold truncate ${t.text}`}>{member.name}</p>
                          {member.isVerified && <VerifiedBadge size="xs" />}
                        </div>
                        <p className={`text-[11px] truncate ${t.muted} flex items-center gap-1.5 tabular-nums`}>
                          <span className={isOnline ? 'text-emerald-500 font-medium' : undefined}>
                            {statusLabel}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">
                            {member.username ? `@${member.username}` : member.id}
                            {member.vibe ? ` · ${member.vibe}` : ''}
                          </span>
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {member.isCreator ? (
                        <span className="text-xs font-semibold text-[var(--cheza-accent,#007BFF)]">
                          Creator
                        </span>
                      ) : member.isAdmin ? (
                        <>
                          <span className="text-xs font-medium text-[var(--cheza-accent,#007BFF)]">
                            Admin
                          </span>
                          {isRoomAdmin && !currentRoom.isDirect && member.id !== currentUser?.id && (
                            <button
                              type="button"
                              disabled={togglingAdminId === member.id}
                              onClick={() => void handleToggleAdmin(member.id, false)}
                              className={`min-h-[34px] px-2.5 rounded-lg border ${t.border} ${t.card} text-rose-500 hover:bg-rose-500/10 text-[11px] font-semibold disabled:opacity-50`}
                            >
                              {togglingAdminId === member.id ? 'Saving...' : 'Remove'}
                            </button>
                          )}
                        </>
                      ) : isRoomAdmin && !currentRoom.isDirect && member.id !== currentUser?.id ? (
                        <button
                          type="button"
                          disabled={togglingAdminId === member.id}
                          onClick={() => void handleToggleAdmin(member.id, true)}
                          className="min-h-[34px] px-2.5 rounded-lg bg-[var(--cheza-accent-soft)] hover:bg-[var(--cheza-accent-line)] text-[var(--cheza-accent,#007BFF)] text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{togglingAdminId === member.id ? 'Saving...' : 'Make admin'}</span>
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
            {adminActionError && (
              <p role="alert" className="mt-2 text-xs text-rose-500 font-medium">
                {adminActionError}
              </p>
            )}
          </div>

          {/* End Session (Creator only, non-direct) */}
          {isCreator && !currentRoom.isDirect && (
            <div className={`pt-4 border-t ${t.border} space-y-2.5`}>
              {!confirmEndSession ? (
                <button
                  type="button"
                  onClick={() => setConfirmEndSession(true)}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/15 text-rose-500 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>End Session for Everyone</span>
                </button>
              ) : (
                <div className={`p-3.5 rounded-2xl border border-rose-500/40 bg-rose-500/5 space-y-2.5`}>
                  <p className={`text-xs font-semibold ${t.text}`}>
                    End "{currentRoom.name}" permanently?
                  </p>
                  <p className={`text-[11px] ${t.muted}`}>
                    This closes the room for all members and clears its conversation history.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={endingSession}
                      onClick={() => setConfirmEndSession(false)}
                      className={`flex-1 min-h-[40px] px-3 rounded-xl ${t.surface} border ${t.border} ${t.text} text-xs font-semibold`}
                    >
                      Keep Room
                    </button>
                    <button
                      type="button"
                      disabled={endingSession}
                      onClick={handleEndSession}
                      className="flex-1 min-h-[40px] px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{endingSession ? 'Ending...' : 'Confirm End'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Drop Out of Room (Non-creators) */}
          {!isCreator && (
            <div className={`pt-4 border-t ${t.border}`}>
              <button
                type="button"
                disabled={droppingOut}
                onClick={handleDropOut}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/15 text-rose-500 text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <LogOut className="w-4 h-4" />
                <span>{droppingOut ? 'Dropping out...' : 'Drop Out of Room'}</span>
              </button>
              <p className={`text-[11px] ${t.muted} text-center mt-1.5`}>
                Removes you from this room. If it is broadcasted, you can request permission to rejoin later.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>

      <VideoThemePickerModal
        isOpen={showVideoThemeModal}
        onClose={() => setShowVideoThemeModal(false)}
        onSelect={async (themeValue, scope) => {
          if (effectiveThemeAudience === 'shared') {
            await updateRoomSharedTheme(currentRoom.id, { wallpaper: themeValue });
          } else if (scope === 'all') {
            await setChatBg(themeValue);
            if (currentRoom.wallpaper) {
              await updateRoomAppearance(currentRoom.id, { wallpaper: '' });
            }
          } else {
            await updateRoomAppearance(currentRoom.id, { wallpaper: themeValue });
          }
        }}
        authToken={authToken}
        theme={displayedTheme || currentRoom.sharedTheme || theme}
        accentHex={
          displayedAccent || currentRoom.sharedAccentColor
            ? resolveAccentHex(
                displayedAccent || currentRoom.sharedAccentColor,
                displayedTheme || currentRoom.sharedTheme || theme
              )
            : undefined
        }
        title={
          effectiveThemeAudience === 'shared'
            ? currentRoom.isDirect
              ? `Shared theme with ${currentRoom.name}`
              : 'Group Photo or Video Theme'
            : 'Chat Photo or Video Theme'
        }
        allowScopeChoice={effectiveThemeAudience === 'me'}
        defaultScope="chat"
        scopeChatLabel={currentRoom.isDirect ? currentRoom.name : 'This chat'}
        activeWallpaper={displayedWallpaper || currentRoom.sharedWallpaper || chatBg}
      />

      <BubbleStyleModal
        isOpen={showBubbleModal}
        onClose={() => setShowBubbleModal(false)}
        accentHex={resolveAccentHex(
          displayedAccent || currentRoom.sharedAccentColor,
          displayedTheme || currentRoom.sharedTheme || theme
        )}
      />

      {showChamaModal && chamaStatus && (
        <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-4xl max-h-[90vh] overflow-hidden rounded-2xl border border-slate-700/80 bg-[#0B1220] text-slate-100 flex flex-col">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Landmark className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold">{currentRoom.name} — Chama Workspace</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowChamaModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              <ChamaWorkspacePanel
                chamaPlusPriceKes={chamaStatus.chamaPlusPriceKes}
                freeMemberLimit={chamaStatus.freeMemberLimit}
                initialRoomId={currentRoom.id}
                hideDirectory
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
};
