import React, { useState } from 'react';
import { Check, Copy, Pencil, Users, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';

interface RoomInfoModalProps {
  onClose: () => void;
}

export const RoomInfoModal: React.FC<RoomInfoModalProps> = ({ onClose }) => {
  const { currentRoom, onlineUsers, isRoomAdmin, renameCurrentRoom, theme } = useApp();
  const [nameInput, setNameInput] = useState(currentRoom?.name || '');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = THEMES[theme];

  if (!currentRoom) return null;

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
          {/* Invite Code */}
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
                      <p className={`text-[11px] font-mono ${t.muted}`}>{user.id}</p>
                    </div>
                  </div>
                  {currentRoom.adminIds.includes(user.id) && (
                    <span className="text-xs font-medium text-[#007BFF]">Admin</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
