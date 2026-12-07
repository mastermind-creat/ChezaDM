import React, { useEffect, useState } from 'react';
import { CalendarClock, Clock, Loader2, Trash2, X, Zap } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ScheduledMessage } from '../types';

interface ScheduledMessageModalProps {
  roomId: string;
  roomName: string;
  isDirect: boolean;
  recipient?: { id: string; name: string };
  content: string;
  replyTo?: string;
  expiresInSec?: number;
  isSpoiler?: boolean;
  onClose: () => void;
  onScheduled: () => void;
}

function toLocalDateTimeValue(timestamp: number): string {
  const date = new Date(timestamp - new Date(timestamp).getTimezoneOffset() * 60_000);
  return date.toISOString().slice(0, 16);
}

export const ScheduledMessageModal: React.FC<ScheduledMessageModalProps> = ({
  roomId,
  roomName,
  isDirect,
  recipient,
  content,
  replyTo,
  expiresInSec,
  isSpoiler,
  onClose,
  onScheduled,
}) => {
  const { scheduleMessage, listScheduledMessages, cancelScheduledMessage } = useApp();
  const [mode, setMode] = useState<'SCHEDULED' | 'WHEN_ONLINE'>('SCHEDULED');
  const [sendAt, setSendAt] = useState(() => toLocalDateTimeValue(Date.now() + 60 * 60 * 1000));
  const [items, setItems] = useState<ScheduledMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    listScheduledMessages(roomId)
      .then((scheduled) => {
        if (active) setItems(scheduled);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load scheduled messages.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [listScheduledMessages, roomId]);

  const handleSchedule = async () => {
    setError('');
    setSaving(true);
    try {
      await scheduleMessage({
        content,
        mode,
        sendAt: mode === 'SCHEDULED' ? new Date(sendAt).getTime() : undefined,
        sendWhenOnlineUserId: mode === 'WHEN_ONLINE' ? recipient?.id : undefined,
        replyTo,
        expiresInSec,
        isSpoiler,
      });
      onScheduled();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to schedule this message.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async (item: ScheduledMessage) => {
    setError('');
    setCancellingId(item.id);
    try {
      await cancelScheduledMessage(roomId, item.id);
      setItems((previous) => previous.filter((scheduled) => scheduled.id !== item.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel this message.');
    } finally {
      setCancellingId(null);
    }
  };

  const minDateTime = toLocalDateTimeValue(Date.now() + 60_000);

  return (
    <div
      className="fixed inset-0 z-[220] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="schedule-message-title"
        className="w-full sm:max-w-lg max-h-[90dvh] overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-start gap-3 p-5 border-b border-slate-200 dark:border-slate-800">
          <div className="w-10 h-10 rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <CalendarClock className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 id="schedule-message-title" className="text-base font-bold">Schedule message</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">To {roomName}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="p-5 overflow-y-auto space-y-4">
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">Message preview</p>
            <p className="text-sm whitespace-pre-wrap break-words line-clamp-5">{content}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode('SCHEDULED')}
              className={`min-h-[54px] rounded-2xl border px-3 flex items-center gap-2.5 text-left ${mode === 'SCHEDULED' ? 'border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300' : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900'}`}
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span>
                <span className="block text-xs font-bold">Choose a time</span>
                <span className="block text-[10px] opacity-70">Send automatically later</span>
              </span>
            </button>
            <button
              type="button"
              disabled={!isDirect || !recipient}
              onClick={() => setMode('WHEN_ONLINE')}
              className={`min-h-[54px] rounded-2xl border px-3 flex items-center gap-2.5 text-left disabled:opacity-40 disabled:cursor-not-allowed ${mode === 'WHEN_ONLINE' ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900'}`}
            >
              <Zap className="w-4 h-4 shrink-0" />
              <span>
                <span className="block text-xs font-bold">When online</span>
                <span className="block text-[10px] opacity-70">{recipient ? `Send when ${recipient.name} is online` : 'Direct chats only'}</span>
              </span>
            </button>
          </div>

          {mode === 'SCHEDULED' && (
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold">Send date and time</span>
              <input
                type="datetime-local"
                value={sendAt}
                min={minDateTime}
                max={toLocalDateTimeValue(Date.now() + 30 * 24 * 60 * 60 * 1000)}
                onChange={(event) => setSendAt(event.target.value)}
                className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm outline-none focus:border-blue-500"
              />
              <span className="block text-[10px] text-slate-500 dark:text-slate-400">Choose a time from 1 minute to 30 days from now. Uses your local time zone.</span>
            </label>
          )}

          {error && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

          <button
            type="button"
            disabled={saving || !content.trim() || (mode === 'WHEN_ONLINE' && (!isDirect || !recipient))}
            onClick={handleSchedule}
            className="w-full min-h-[46px] rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : mode === 'SCHEDULED' ? <CalendarClock className="w-4 h-4" /> : <Zap className="w-4 h-4" />}
            {saving ? 'Scheduling…' : mode === 'SCHEDULED' ? 'Schedule message' : 'Send when online'}
          </button>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
            <h3 className="text-xs font-bold mb-2">Pending in this chat</h3>
            {loading ? (
              <div className="py-4 flex justify-center"><Loader2 className="w-4 h-4 animate-spin text-slate-400" /></div>
            ) : items.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-2">No pending scheduled messages.</p>
            ) : (
              <div className="space-y-2 max-h-40 overflow-y-auto">
                {items.map((item) => (
                  <div key={item.id} className="flex items-start gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900">
                    <div className="flex-1 min-w-0">
                      <p className="text-xs line-clamp-2 break-words">{item.content}</p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                        {item.sendAt
                          ? new Date(item.sendAt).toLocaleString()
                          : `When ${recipient?.name || 'recipient'} is online`}
                        {item.status === 'SENDING' ? ' · Sending' : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={item.status !== 'PENDING' || cancellingId === item.id}
                      onClick={() => handleCancel(item)}
                      title="Cancel scheduled message"
                      aria-label="Cancel scheduled message"
                      className="w-8 h-8 shrink-0 rounded-lg flex items-center justify-center text-rose-500 hover:bg-rose-500/10 disabled:opacity-40"
                    >
                      {cancellingId === item.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
