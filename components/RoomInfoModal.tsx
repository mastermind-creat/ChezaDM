import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, LogOut, Pencil, Radio, ShieldCheck, Trophy, UserCheck, Users, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';
import { MessageType, TriviaData } from '../types';

interface RoomInfoModalProps {
  onClose: () => void;
}

export const RoomInfoModal: React.FC<RoomInfoModalProps> = ({ onClose }) => {
  const {
    currentUser,
    currentRoom,
    onlineUsers,
    messages,
    joinRequests,
    isRoomAdmin,
    renameCurrentRoom,
    updateBroadcastSettings,
    respondJoinRequest,
    dropOutRoom,
    theme,
  } = useApp();
  const [nameInput, setNameInput] = useState(currentRoom?.name || '');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Broadcast controls state
  const [isBroadcast, setIsBroadcast] = useState(Boolean(currentRoom?.isBroadcast));
  const [requiresApproval, setRequiresApproval] = useState(Boolean(currentRoom?.requiresApproval));
  const [broadcastNote, setBroadcastNote] = useState(currentRoom?.broadcastNote || '');
  const [savingBroadcast, setSavingBroadcast] = useState(false);
  const [handlingRequestId, setHandlingRequestId] = useState<string | null>(null);
  const [droppingOut, setDroppingOut] = useState(false);

  const t = THEMES[theme];

  useEffect(() => {
    if (!currentRoom) return;
    setNameInput(currentRoom.name);
    setIsBroadcast(Boolean(currentRoom.isBroadcast));
    setRequiresApproval(Boolean(currentRoom.requiresApproval));
    setBroadcastNote(currentRoom.broadcastNote || '');
  }, [currentRoom]);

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
    nextNote = broadcastNote
  ) => {
    setSavingBroadcast(true);
    setError(null);
    try {
      await updateBroadcastSettings({
        isBroadcast: nextBroadcast,
        requiresApproval: nextApproval,
        broadcastNote: nextNote,
      });
    } catch (err: any) {
      setError(err?.message || 'Unable to update broadcast settings');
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

  const handleCopy = () => {
    navigator.clipboard.writeText(currentRoom.id);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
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
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-[#007BFF]" />
            <h2 className={`text-lg font-bold ${t.text}`}>Room Details</h2>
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
                  copied ? 'bg-emerald-600 text-white' : 'bg-[#007BFF] text-white hover:bg-blue-600'
                }`}
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}

          {/* Pending Join Requests (Creator / Admin) */}
          {isRoomAdmin && joinRequests.length > 0 && (
            <div className={`p-4 rounded-2xl ${t.surface} border border-[#007BFF]/40 space-y-3`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-[#007BFF]" />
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
                          src={
                            reqItem.userAvatar ||
                            `https://api.dicebear.com/9.x/avataaars/svg?seed=${encodeURIComponent(reqItem.userName)}`
                          }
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

          {/* Broadcast & Entry Control (Admin) */}
          {isRoomAdmin && !currentRoom.isDirect && (
            <div className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-[#007BFF]" />
                <p className={`text-xs font-bold ${t.text}`}>Broadcast & entry control</p>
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
                    handleSaveBroadcast(checked, nextApproval, broadcastNote);
                  }}
                  className="mt-0.5 w-4 h-4 accent-[#007BFF] rounded"
                />
                <div className="min-w-0">
                  <span className={`text-xs font-semibold block ${t.text}`}>
                    Broadcast room live
                  </span>
                  <span className={`text-[11px] ${t.muted} block`}>
                    Show this active room in the Live directory for others to find
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={requiresApproval}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setRequiresApproval(checked);
                    handleSaveBroadcast(isBroadcast, checked, broadcastNote);
                  }}
                  className="mt-0.5 w-4 h-4 accent-[#007BFF] rounded"
                />
                <div className="min-w-0">
                  <span className={`text-xs font-semibold flex items-center gap-1.5 ${t.text}`}>
                    <ShieldCheck className="w-3.5 h-3.5 text-[#007BFF]" />
                    <span>Require creator permission to join</span>
                  </span>
                  <span className={`text-[11px] ${t.muted} block`}>
                    New members or dropped-out users must request approval first
                  </span>
                </div>
              </label>

              {isBroadcast && (
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    maxLength={120}
                    value={broadcastNote}
                    onChange={(e) => setBroadcastNote(e.target.value)}
                    placeholder="Broadcast topic or welcome note..."
                    className={`flex-1 px-3 py-2 rounded-xl ${t.input} border ${t.border} focus:border-[#007BFF] outline-none text-xs ${t.text}`}
                  />
                  <button
                    type="button"
                    disabled={savingBroadcast}
                    onClick={() => handleSaveBroadcast(isBroadcast, requiresApproval, broadcastNote)}
                    className="min-h-[38px] px-3.5 rounded-xl bg-[#007BFF] hover:bg-blue-600 text-white text-xs font-semibold disabled:opacity-50"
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
                    <span className="text-xs font-mono font-bold tabular-nums text-[#007BFF]">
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
                  className={`flex-1 px-3.5 py-2.5 rounded-xl ${t.input} border ${t.border} focus:border-[#007BFF] outline-none text-sm font-medium ${t.text}`}
                />
                <button
                  type="submit"
                  disabled={saving || !nameInput.trim() || nameInput.trim() === currentRoom.name}
                  className="min-h-[42px] px-4 rounded-xl bg-[#007BFF] text-white text-xs font-semibold disabled:opacity-40 flex items-center gap-1.5"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>{saving ? 'Saving' : 'Rename'}</span>
                </button>
              </div>
              {error && <p className="text-xs text-rose-500">{error}</p>}
            </form>
          )}

          {/* Active Members */}
          <div>
            <p className={`text-xs font-semibold mb-3 ${t.muted}`}>
              Active now · {onlineUsers.length}
            </p>
            <div className="space-y-2">
              {onlineUsers.map((user) => (
                <div
                  key={user.id}
                  className={`flex items-center justify-between p-3 rounded-xl ${t.surface} border ${t.border}`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={
                        user.avatarUrl ||
                        `https://api.dicebear.com/9.x/avataaars/svg?seed=${encodeURIComponent(user.name)}`
                      }
                      referrerPolicy="no-referrer"
                      alt={user.name}
                      className="w-9 h-9 rounded-xl object-cover bg-slate-200"
                    />
                    <div className="min-w-0">
                      <p className={`text-sm font-semibold truncate ${t.text}`}>{user.name}</p>
                      <p className={`text-[11px] truncate ${t.muted}`}>
                        {user.vibe ? user.vibe : user.id}
                      </p>
                    </div>
                  </div>
                  {currentRoom.adminIds.includes(user.id) && (
                    <span className="text-xs font-medium text-[#007BFF]">Admin</span>
                  )}
                </div>
              ))}
            </div>
          </div>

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
  );
};
