import React, { useMemo, useState } from 'react';
import {
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Link2,
  Mic,
  Plus,
  Search,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { MessageType } from '../types';
import { THEMES } from '../constants';

interface ResourceVaultModalProps {
  onClose: () => void;
}

type FilterTab = 'all' | 'files' | 'media' | 'links';

interface UnifiedResourceItem {
  id: string;
  kind: 'link' | 'file' | 'image' | 'video' | 'audio';
  title: string;
  subtitle: string;
  url: string;
  fileName?: string;
  senderName: string;
  timestamp: number;
  canDelete?: boolean;
}

export const ResourceVaultModal: React.FC<ResourceVaultModalProps> = ({ onClose }) => {
  const {
    currentRoom,
    currentUser,
    isRoomAdmin,
    messages,
    resources,
    addResource,
    removeResource,
    theme,
  } = useApp();

  const [tab, setTab] = useState<FilterTab>('all');
  const [query, setQuery] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('');
  const [announce, setAnnounce] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const t = THEMES[theme];

  const allItems = useMemo<UnifiedResourceItem[]>(() => {
    const items: UnifiedResourceItem[] = [];

    for (const r of resources) {
      items.push({
        id: r.id,
        kind: 'link',
        title: r.title,
        subtitle: r.note || r.url,
        url: r.url,
        senderName: r.addedByName,
        timestamp: r.createdAt,
        canDelete: r.addedBy === currentUser?.id || isRoomAdmin,
      });
    }

    for (const m of messages) {
      if (m.isDeleted) continue;
      if (m.type === MessageType.FILE) {
        try {
          const parsed = JSON.parse(m.content);
          items.push({
            id: `msg-${m.id}`,
            kind: 'file',
            title: parsed.name || 'Attachment',
            subtitle: `${((parsed.size || 0) / 1024).toFixed(1)} KB`,
            url: parsed.data,
            fileName: parsed.name,
            senderName: m.senderName,
            timestamp: m.timestamp,
          });
        } catch {
          // skip malformed
        }
      } else if (m.type === MessageType.IMAGE) {
        items.push({
          id: `msg-${m.id}`,
          kind: 'image',
          title: `Photo from ${m.senderName}`,
          subtitle: 'Shared image',
          url: m.content,
          fileName: `chezadm-image-${m.timestamp}.png`,
          senderName: m.senderName,
          timestamp: m.timestamp,
        });
      } else if (m.type === MessageType.VIDEO) {
        items.push({
          id: `msg-${m.id}`,
          kind: 'video',
          title: `Video from ${m.senderName}`,
          subtitle: 'Shared video',
          url: m.content,
          fileName: `chezadm-video-${m.timestamp}.mp4`,
          senderName: m.senderName,
          timestamp: m.timestamp,
        });
      } else if (m.type === MessageType.AUDIO) {
        items.push({
          id: `msg-${m.id}`,
          kind: 'audio',
          title: `Voice note from ${m.senderName}`,
          subtitle: 'Audio clip',
          url: m.content,
          fileName: `chezadm-voice-${m.timestamp}.webm`,
          senderName: m.senderName,
          timestamp: m.timestamp,
        });
      }
    }

    return items.sort((a, b) => b.timestamp - a.timestamp);
  }, [resources, messages, currentUser?.id, isRoomAdmin]);

  const filteredItems = useMemo(() => {
    return allItems.filter((item) => {
      if (tab === 'files' && item.kind !== 'file') return false;
      if (tab === 'media' && item.kind !== 'image' && item.kind !== 'video' && item.kind !== 'audio')
        return false;
      if (tab === 'links' && item.kind !== 'link') return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        return (
          item.title.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q) ||
          item.senderName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allItems, tab, query]);

  const handleAddLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim() || !url.trim()) {
      setError('Enter both a title and a valid link URL.');
      return;
    }
    setSaving(true);
    try {
      await addResource({ title, url, note, announce });
      setTitle('');
      setUrl('');
      setNote('');
      setShowAddForm(false);
    } catch (err: any) {
      setError(err?.message || 'Could not save link.');
    } finally {
      setSaving(false);
    }
  };

  const renderKindIcon = (kind: UnifiedResourceItem['kind']) => {
    switch (kind) {
      case 'link':
        return <Link2 className="w-4 h-4 text-[#007BFF]" />;
      case 'file':
        return <FileText className="w-4 h-4 text-amber-500" />;
      case 'image':
        return <ImageIcon className="w-4 h-4 text-emerald-500" />;
      case 'video':
        return <Video className="w-4 h-4 text-indigo-500" />;
      case 'audio':
        return <Mic className="w-4 h-4 text-rose-500" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-[210] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-xl ${t.card} rounded-t-3xl sm:rounded-3xl border ${t.border} shadow-2xl flex flex-col max-h-[88vh] animate-slide-up`}
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-3" />

        <div className={`px-5 py-4 border-b ${t.border} flex items-center justify-between gap-3`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <FolderOpen className="w-5 h-5 text-[#007BFF] shrink-0" />
            <div className="min-w-0">
              <h2 className={`text-base font-bold truncate ${t.text}`}>Shared Resources</h2>
              <p className={`text-xs ${t.muted} truncate`}>
                {currentRoom?.name} · {allItems.length} items
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setShowAddForm(!showAddForm)}
              className="min-h-[40px] px-3 rounded-xl bg-[#007BFF] hover:bg-blue-600 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Share link</span>
            </button>
            <button
              onClick={onClose}
              aria-label="Close shared resources"
              className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 ${t.text}`}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {showAddForm && (
          <form onSubmit={handleAddLink} className={`p-4 border-b ${t.border} ${t.surface} space-y-3`}>
            <div className="grid sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                placeholder="Resource title (e.g. Project Brief)"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className={`px-3.5 py-2.5 rounded-xl text-xs font-medium ${t.card} border ${t.border} ${t.text} outline-none focus:border-[#007BFF]`}
              />
              <input
                type="url"
                placeholder="https://..."
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className={`px-3.5 py-2.5 rounded-xl text-xs font-medium ${t.card} border ${t.border} ${t.text} outline-none focus:border-[#007BFF]`}
              />
            </div>
            <input
              type="text"
              placeholder="Optional description or context"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-medium ${t.card} border ${t.border} ${t.text} outline-none focus:border-[#007BFF]`}
            />
            {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}
            <div className="flex items-center justify-between gap-3">
              <label className={`flex items-center gap-2 text-xs ${t.text} cursor-pointer`}>
                <input
                  type="checkbox"
                  checked={announce}
                  onChange={(e) => setAnnounce(e.target.checked)}
                  className="rounded border-slate-300 text-[#007BFF]"
                />
                <span>Also post to chat feed</span>
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold ${t.muted} hover:bg-black/5`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-[#007BFF] hover:bg-blue-600 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save link'}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Filter & Search Bar */}
        <div className={`px-5 py-3 border-b ${t.border} space-y-2.5`}>
          <div className={`grid grid-cols-4 gap-1 p-1 rounded-xl ${t.surface}`}>
            {(['all', 'files', 'media', 'links'] as FilterTab[]).map((key) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors ${
                  tab === key ? `${t.card} ${t.text} shadow-sm` : t.muted
                }`}
              >
                {key}
              </button>
            ))}
          </div>
          <div className={`flex items-center gap-2 px-3 py-2 rounded-xl ${t.input} border ${t.border}`}>
            <Search className={`w-4 h-4 ${t.muted}`} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter files, links, or senders..."
              className={`flex-1 bg-transparent text-xs font-medium outline-none ${t.text}`}
            />
          </div>
        </div>

        {/* Resource List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-200/60 dark:divide-slate-800/60">
          {filteredItems.length === 0 ? (
            <div className="py-14 px-6 text-center flex flex-col items-center">
              <div className={`w-12 h-12 rounded-2xl ${t.surface} flex items-center justify-center mb-3`}>
                <FolderOpen className={`w-5 h-5 ${t.muted}`} />
              </div>
              <p className={`text-sm font-semibold ${t.text}`}>No shared resources yet</p>
              <p className={`text-xs mt-1 max-w-xs ${t.muted}`}>
                Files, photos, videos, voice notes, and saved links from this room appear here.
              </p>
            </div>
          ) : (
            filteredItems.map((item) => (
              <div
                key={item.id}
                className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`w-10 h-10 rounded-xl ${t.surface} border ${t.border} flex items-center justify-center shrink-0`}>
                    {renderKindIcon(item.kind)}
                  </div>
                  <div className="min-w-0">
                    <p className={`text-sm font-semibold truncate ${t.text}`}>{item.title}</p>
                    <p className={`text-xs truncate ${t.muted}`}>
                      {item.subtitle} · {item.senderName}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {item.kind === 'link' ? (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open ${item.title}`}
                      className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 text-[#007BFF]`}
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  ) : (
                    <a
                      href={item.url}
                      download={item.fileName || 'resource'}
                      aria-label={`Download ${item.title}`}
                      className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 text-[#007BFF]`}
                    >
                      <Download className="w-4 h-4" />
                    </a>
                  )}

                  {item.canDelete && (
                    <button
                      onClick={() => removeResource(item.id)}
                      aria-label={`Remove ${item.title}`}
                      className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-rose-500/10 text-rose-500"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
