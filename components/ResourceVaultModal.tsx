import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Link2,
  Loader2,
  Lock,
  MessageSquare,
  Mic,
  Play,
  Plus,
  Search,
  Share2,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { MessageType } from '../types';
import { THEMES } from '../constants';
import { formatFileSize, normalizeMediaMime, uploadMediaFile } from '../utils/mediaUpload';
import { sanitizeExternalUrl } from '../utils/safeUrl';
import { downloadMaybeEncryptedFile, useDecryptedMediaUrl } from '../hooks/useDecryptedMediaUrl';
import type { LightboxMediaItem } from './ImageLightboxModal';

interface ResourceVaultModalProps {
  onClose: () => void;
  onOpenMedia?: (item: LightboxMediaItem) => void;
  onJumpToMessage?: (messageId: string) => void;
}

type FilterTab = 'all' | 'media' | 'files' | 'links';

interface UnifiedResourceItem {
  id: string;
  messageId?: string;
  kind: 'link' | 'file' | 'image' | 'video' | 'audio';
  title: string;
  subtitle: string;
  url: string;
  fileName?: string;
  caption?: string;
  senderName: string;
  timestamp: number;
  canDelete?: boolean;
  isPinnedVault?: boolean;
  e2eeKey?: string;
  e2eeIv?: string;
  mimeType?: string;
}

const VaultMediaThumb: React.FC<{
  item: UnifiedResourceItem;
  authToken?: string | null;
  className: string;
  asVideo?: boolean;
}> = ({ item, authToken, className, asVideo }) => {
  const { resolvedUrl } = useDecryptedMediaUrl({
    url: item.url,
    e2eeKey: item.e2eeKey,
    e2eeIv: item.e2eeIv,
    mimeType: item.mimeType,
    authToken,
  });

  if (!resolvedUrl) {
    return (
      <div className={`${className} flex items-center justify-center bg-black/25 text-white/70`}>
        <Lock className="w-4 h-4" />
      </div>
    );
  }
  if (asVideo) {
    return <video src={resolvedUrl} muted playsInline preload="metadata" className={className} />;
  }
  return (
    <img
      src={resolvedUrl}
      alt={item.title}
      referrerPolicy="no-referrer"
      loading="lazy"
      className={className}
    />
  );
};

function inferVaultKind(
  category: string,
  url: string,
  title: string
): 'link' | 'file' | 'image' | 'video' {
  const lower = `${url} ${title}`.toLowerCase();
  if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(lower) || lower.includes('/video/upload/')) return 'video';
  if (/\.(png|jpe?g|webp|gif|avif)(\?|$)/i.test(lower) || category === 'media') return 'image';
  if (category === 'file') return 'file';
  return 'link';
}

export const ResourceVaultModal: React.FC<ResourceVaultModalProps> = ({
  onClose,
  onOpenMedia,
  onJumpToMessage,
}) => {
  const {
    currentRoom,
    currentUser,
    isRoomAdmin,
    messages,
    resources,
    addResource,
    removeResource,
    sendMessage,
    authToken,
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
  const [uploadingFile, setUploadingFile] = useState<{ name: string; percent: number } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const t = THEMES[theme];

  const allItems = useMemo<UnifiedResourceItem[]>(() => {
    const items: UnifiedResourceItem[] = [];
    const seenUrls = new Set<string>();

    for (const r of resources) {
      const inferredKind = inferVaultKind(r.category, r.url, r.title);
      seenUrls.add(r.url);
      items.push({
        id: r.id,
        kind: inferredKind,
        title: r.title,
        subtitle: r.note || r.url,
        url: r.url,
        fileName: r.title,
        caption: r.note,
        senderName: r.addedByName,
        timestamp: r.createdAt,
        canDelete: r.addedBy === currentUser?.id || isRoomAdmin,
        isPinnedVault: true,
      });
    }

    for (const m of messages) {
      if (m.isDeleted || m.isSpoiler || m.e2eeError) continue;
      if (m.type === MessageType.FILE) {
        let parsed: any = null;
        try {
          parsed = JSON.parse(m.content);
        } catch {
          parsed = null;
        }
        const fileUrl = m.meta?.file?.url || parsed?.url || parsed?.data || '';
        const fileName = m.meta?.file?.name || parsed?.name || 'Attachment';
        const fileSize = Number(m.meta?.file?.size ?? parsed?.size) || 0;
        if (!fileUrl) continue;
        items.push({
          id: `msg-${m.id}`,
          messageId: m.id,
          kind: 'file',
          title: fileName,
          subtitle: m.meta?.caption
            ? `${formatFileSize(fileSize)} · ${m.meta.caption}`
            : formatFileSize(fileSize),
          url: fileUrl,
          fileName,
          caption: m.meta?.caption,
          senderName: m.senderUsername ? `@${m.senderUsername}` : m.senderName,
          timestamp: m.timestamp,
          e2eeKey: m.meta?.file?.e2eeKey,
          e2eeIv: m.meta?.file?.e2eeIv,
          mimeType: m.meta?.file?.mimeType,
        });
      } else if (m.type === MessageType.IMAGE || m.type === MessageType.GIF) {
        const mediaUrl =
          m.type === MessageType.GIF
            ? m.meta?.gif?.url || m.content
            : m.meta?.file?.url || m.content;
        if (!mediaUrl) continue;
        items.push({
          id: `msg-${m.id}`,
          messageId: m.id,
          kind: 'image',
          title:
            m.meta?.caption ||
            m.meta?.file?.name ||
            m.meta?.gif?.title ||
            `${m.type === MessageType.GIF ? 'GIF' : 'Photo'} from ${m.senderName}`,
          subtitle: m.type === MessageType.GIF ? 'Animated GIF' : 'Shared photo',
          url: mediaUrl,
          fileName: m.meta?.file?.name || `chezadm-photo-${m.timestamp}.png`,
          caption: m.meta?.caption,
          senderName: m.senderUsername ? `@${m.senderUsername}` : m.senderName,
          timestamp: m.timestamp,
          e2eeKey: m.meta?.file?.e2eeKey,
          e2eeIv: m.meta?.file?.e2eeIv,
          mimeType: m.meta?.file?.mimeType,
        });
      } else if (m.type === MessageType.VIDEO) {
        const videoUrl = m.meta?.file?.url || m.content;
        if (!videoUrl) continue;
        items.push({
          id: `msg-${m.id}`,
          messageId: m.id,
          kind: 'video',
          title: m.meta?.caption || m.meta?.file?.name || `Video from ${m.senderName}`,
          subtitle: m.meta?.file?.size
            ? `Video · ${formatFileSize(m.meta.file.size)}`
            : 'Shared video',
          url: videoUrl,
          fileName: m.meta?.file?.name || `chezadm-video-${m.timestamp}.mp4`,
          caption: m.meta?.caption,
          senderName: m.senderUsername ? `@${m.senderUsername}` : m.senderName,
          timestamp: m.timestamp,
          e2eeKey: m.meta?.file?.e2eeKey,
          e2eeIv: m.meta?.file?.e2eeIv,
          mimeType: m.meta?.file?.mimeType,
        });
      } else if (m.type === MessageType.AUDIO) {
        const audioUrl = m.meta?.file?.url || m.content;
        if (!audioUrl) continue;
        items.push({
          id: `msg-${m.id}`,
          messageId: m.id,
          kind: 'audio',
          title: `Voice note from ${m.senderName}`,
          subtitle: m.meta?.file?.durationSec
            ? `Audio clip · ${m.meta.file.durationSec}s`
            : 'Audio clip',
          url: audioUrl,
          fileName: `chezadm-voice-${m.timestamp}.webm`,
          senderName: m.senderUsername ? `@${m.senderUsername}` : m.senderName,
          timestamp: m.timestamp,
          e2eeKey: m.meta?.file?.e2eeKey,
          e2eeIv: m.meta?.file?.e2eeIv,
          mimeType: m.meta?.file?.mimeType,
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

  const visualMediaItems = useMemo(
    () => filteredItems.filter((i) => i.kind === 'image' || i.kind === 'video'),
    [filteredItems]
  );

  const handleAddLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim() || !url.trim()) {
      setError('Enter both a title and a valid link URL.');
      return;
    }
    setSaving(true);
    try {
      await addResource({ title, url, note, announce, category: 'link' });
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

  const handleDirectUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files: File[] = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;

    setError(null);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const mime = normalizeMediaMime(file.type || '');
        const kind: 'image' | 'video' | 'audio' | 'file' = mime.startsWith('image/')
          ? 'image'
          : mime.startsWith('video/')
            ? 'video'
            : mime.startsWith('audio/')
              ? 'audio'
              : 'file';

        setUploadingFile({ name: file.name, percent: 5 });
        const encryptForE2ee = Boolean(
          currentRoom?.isDirect && currentRoom.directParticipant?.e2eePublicKey
        );
        const uploaded = await uploadMediaFile({
          file,
          authToken,
          kind,
          encryptForE2ee,
          onProgress: (percent) => setUploadingFile({ name: file.name, percent }),
        });

        const msgType =
          kind === 'image'
            ? MessageType.IMAGE
            : kind === 'video'
              ? MessageType.VIDEO
              : kind === 'audio'
                ? MessageType.AUDIO
                : MessageType.FILE;

        if (!uploaded.e2eeKey) {
          await addResource({
            title: uploaded.name || file.name,
            url: uploaded.url,
            note: formatFileSize(uploaded.size),
            category: kind === 'image' || kind === 'video' ? 'media' : 'file',
            announce: false,
          });
        }

        sendMessage(
          msgType === MessageType.FILE
            ? JSON.stringify({
                name: uploaded.name,
                size: uploaded.size,
                mimeType: uploaded.mimeType,
                url: uploaded.url,
              })
            : uploaded.url,
          msgType,
          undefined,
          undefined,
          false,
          { file: uploaded }
        );
      }
    } catch (err: any) {
      setError(err?.message || 'Could not upload file.');
    } finally {
      setUploadingFile(null);
    }
  };

  const handleDownloadItem = async (item: UnifiedResourceItem) => {
    const fileName = item.fileName || item.title || 'chezadm-resource';
    await downloadMaybeEncryptedFile({
      url: item.url,
      fileName,
      e2eeKey: item.e2eeKey,
      e2eeIv: item.e2eeIv,
      mimeType: item.mimeType,
      authToken,
    });
  };

  const handleCopyOrShare = async (item: UnifiedResourceItem) => {
    if (item.e2eeKey) return;
    const raw = item.url.startsWith('/') ? `${window.location.origin}${item.url}` : item.url;
    const absUrl = sanitizeExternalUrl(raw);
    if (!absUrl) return;
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: item.title, url: absUrl });
        return;
      }
      await navigator.clipboard.writeText(absUrl);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1800);
    } catch {
      // cancelled
    }
  };

  const openVisualItem = (item: UnifiedResourceItem) => {
    if (!onOpenMedia || (item.kind !== 'image' && item.kind !== 'video')) return;
    onOpenMedia({
      id: item.id,
      messageId: item.messageId,
      src: item.url,
      alt: item.title,
      kind: item.kind,
      caption: item.caption,
      senderName: item.senderName,
      timestamp: item.timestamp,
      fileName: item.fileName,
      e2eeKey: item.e2eeKey,
      e2eeIv: item.e2eeIv,
      mimeType: item.mimeType,
    });
  };

  const renderKindIcon = (kind: UnifiedResourceItem['kind']) => {
    switch (kind) {
      case 'link':
        return <Link2 className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />;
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
      className="fixed inset-0 z-[210] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-2xl ${t.card} rounded-t-3xl sm:rounded-3xl border ${t.border} shadow-2xl flex flex-col max-h-[90dvh] animate-slide-up overflow-hidden`}
      >
        <div
          className={`sm:hidden w-10 h-1.5 ${
            t.isDark ? 'bg-slate-700' : 'bg-slate-300'
          } rounded-full mx-auto mt-3 shrink-0`}
        />

        <div className={`px-5 py-4 border-b ${t.border} flex items-center justify-between gap-2`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <FolderOpen className="w-5 h-5 text-[var(--cheza-accent,#007BFF)] shrink-0" />
            <div className="min-w-0">
              <h2 className={`text-base font-bold truncate ${t.text}`}>Shared Resources</h2>
              <p className={`text-xs ${t.muted} truncate`}>
                {currentRoom?.name} · {allItems.length} items
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={Boolean(uploadingFile)}
              onClick={() => fileInputRef.current?.click()}
              className={`min-h-[40px] px-3 rounded-xl border ${t.border} ${t.surface} hover:border-[var(--cheza-accent,#007BFF)] ${t.text} text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap`}
            >
              {uploadingFile ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--cheza-accent,#007BFF)]" />
              ) : (
                <Upload className="w-3.5 h-3.5 text-[var(--cheza-accent,#007BFF)]" />
              )}
              <span>{uploadingFile ? `${uploadingFile.percent}%` : 'Upload'}</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,video/*,.pdf,.txt,.csv,.json,.zip,.docx,.xlsx,.pptx"
              className="hidden"
              onChange={handleDirectUpload}
            />
            <button
              type="button"
              onClick={() => setShowAddForm(!showAddForm)}
              className="min-h-[40px] px-3 rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Add link</span>
              <span className="sm:hidden">Link</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close shared resources"
              className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 ${t.text}`}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {uploadingFile && (
          <div className={`px-5 py-2.5 border-b ${t.border} ${t.surface} flex items-center gap-3`}>
            <Loader2 className="w-4 h-4 animate-spin text-[var(--cheza-accent,#007BFF)] shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between text-xs mb-1">
                <span className={`font-semibold truncate ${t.text}`}>Uploading {uploadingFile.name}</span>
                <span className="font-mono tabular-nums text-[var(--cheza-accent,#007BFF)]">{uploadingFile.percent}%</span>
              </div>
              <div className={`h-1.5 rounded-full overflow-hidden ${t.isDark ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className="h-full bg-[var(--cheza-accent,#007BFF)] transition-all duration-150"
                  style={{ width: `${uploadingFile.percent}%` }}
                />
              </div>
            </div>
          </div>
        )}

        {error && !showAddForm && (
          <div className="px-5 py-2 bg-rose-500/10 text-rose-500 text-xs font-medium flex items-center justify-between">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="p-1">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {showAddForm && (
          <form onSubmit={handleAddLink} className={`p-4 border-b ${t.border} ${t.surface} space-y-3`}>
            <div className="grid sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                placeholder="Resource title (e.g. Project Brief)"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className={`px-3.5 py-2.5 rounded-xl text-xs font-medium ${t.card} border ${t.border} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)]`}
              />
              <input
                type="url"
                placeholder="https://..."
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className={`px-3.5 py-2.5 rounded-xl text-xs font-medium ${t.card} border ${t.border} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)]`}
              />
            </div>
            <input
              type="text"
              placeholder="Optional description or context"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-medium ${t.card} border ${t.border} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)]`}
            />
            {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}
            <div className="flex items-center justify-between gap-3">
              <label className={`flex items-center gap-2 text-xs ${t.text} cursor-pointer`}>
                <input
                  type="checkbox"
                  checked={announce}
                  onChange={(e) => setAnnounce(e.target.checked)}
                  className="rounded border-slate-300 text-[var(--cheza-accent,#007BFF)]"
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
                  className="px-4 py-2 rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-xs font-semibold disabled:opacity-50"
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
            {(['all', 'media', 'files', 'links'] as FilterTab[]).map((key) => (
              <button
                key={key}
                type="button"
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
              placeholder="Filter files, photos, videos, links..."
              className={`flex-1 bg-transparent text-xs font-medium outline-none ${t.text}`}
            />
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto">
          {filteredItems.length === 0 ? (
            <div className="py-14 px-6 text-center flex flex-col items-center">
              <div className={`w-12 h-12 rounded-2xl ${t.surface} flex items-center justify-center mb-3`}>
                <FolderOpen className={`w-5 h-5 ${t.muted}`} />
              </div>
              <p className={`text-sm font-semibold ${t.text}`}>No shared resources yet</p>
              <p className={`text-xs mt-1 max-w-xs ${t.muted}`}>
                Drag files into chat, paste screenshots, or upload directly here to share across the room.
              </p>
            </div>
          ) : tab === 'media' && visualMediaItems.length > 0 ? (
            <div className="p-4 space-y-4">
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                {visualMediaItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openVisualItem(item)}
                    className="relative aspect-square rounded-xl overflow-hidden bg-black group focus:outline-none focus:ring-2 focus:ring-[var(--cheza-accent,#007BFF)]"
                  >
                    {item.kind === 'video' ? (
                      <>
                        <VaultMediaThumb
                          item={item}
                          authToken={authToken}
                          asVideo
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute inset-0 bg-black/25 group-hover:bg-black/35 flex items-center justify-center transition-colors">
                          <span className="w-9 h-9 rounded-full bg-black/65 text-white flex items-center justify-center">
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          </span>
                        </span>
                      </>
                    ) : (
                      <VaultMediaThumb
                        item={item}
                        authToken={authToken}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    )}
                    <span className="absolute bottom-1 inset-x-1 px-1.5 py-0.5 rounded bg-black/55 text-[10px] text-white truncate text-left">
                      {item.senderName}
                    </span>
                  </button>
                ))}
              </div>
              {filteredItems.some((i) => i.kind === 'audio') && (
                <div className={`divide-y ${t.isDark ? 'divide-slate-800/60' : 'divide-slate-200/60'}`}>
                  {filteredItems
                    .filter((i) => i.kind === 'audio')
                    .map((item) => (
                      <div key={item.id} className="py-3 flex items-center justify-between gap-3">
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
                        <button
                          type="button"
                          onClick={() => handleDownloadItem(item)}
                          aria-label={`Download ${item.title}`}
                          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 text-[var(--cheza-accent,#007BFF)]"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </div>
          ) : (
            <div className={`divide-y ${t.isDark ? 'divide-slate-800/60' : 'divide-slate-200/60'}`}>
              {filteredItems.map((item) => {
                const isVisual = item.kind === 'image' || item.kind === 'video';
                const safeLinkHref = item.kind === 'link' ? sanitizeExternalUrl(item.url) : null;
                return (
                  <div
                    key={item.id}
                    className={`px-5 py-3 flex items-center justify-between gap-3 ${
                      t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
                    } transition-colors`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (isVisual) openVisualItem(item);
                        else if (item.kind === 'link' && safeLinkHref) {
                          const anchor = document.createElement('a');
                          anchor.href = safeLinkHref;
                          anchor.target = '_blank';
                          anchor.rel = 'noopener noreferrer';
                          anchor.click();
                        } else if (item.messageId && onJumpToMessage) {
                          onJumpToMessage(item.messageId);
                        }
                      }}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left"
                    >
                      {item.kind === 'image' ? (
                        <VaultMediaThumb
                          item={item}
                          authToken={authToken}
                          className="w-11 h-11 rounded-xl object-cover shrink-0 bg-black/20"
                        />
                      ) : item.kind === 'video' ? (
                        <div className="relative w-11 h-11 rounded-xl overflow-hidden bg-black shrink-0 flex items-center justify-center">
                          <VaultMediaThumb
                            item={item}
                            authToken={authToken}
                            asVideo
                            className="w-full h-full object-cover"
                          />
                          <Play className="w-4 h-4 text-white fill-current absolute" />
                        </div>
                      ) : (
                        <div className={`w-11 h-11 rounded-xl ${t.surface} border ${t.border} flex items-center justify-center shrink-0`}>
                          {renderKindIcon(item.kind)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className={`text-sm font-semibold truncate ${t.text}`}>{item.title}</p>
                        <p className={`text-xs truncate ${t.muted}`}>
                          {item.subtitle} · {item.senderName}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {item.messageId && onJumpToMessage && (
                        <button
                          type="button"
                          onClick={() => onJumpToMessage(item.messageId!)}
                          aria-label="Jump to message in chat"
                          title="Jump to message"
                          className={`min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl hover:bg-black/5 ${t.muted}`}
                        >
                          <MessageSquare className="w-4 h-4" />
                        </button>
                      )}
                      {!item.e2eeKey && (
                        <button
                          type="button"
                          onClick={() => handleCopyOrShare(item)}
                          aria-label={`Copy or share ${item.title}`}
                          title={copiedId === item.id ? 'Copied' : 'Share or copy link'}
                          className={`min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl hover:bg-black/5 ${t.muted}`}
                        >
                          {copiedId === item.id ? (
                            <Check className="w-4 h-4 text-emerald-500" />
                          ) : typeof navigator !== 'undefined' && typeof navigator.share === 'function' ? (
                            <Share2 className="w-4 h-4" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                      )}
                      {item.kind === 'link' ? (
                        safeLinkHref ? (
                          <a
                            href={safeLinkHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open ${item.title}`}
                            className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl hover:bg-black/5 text-[var(--cheza-accent,#007BFF)]"
                          >
                            <ExternalLink className="w-4 h-4" />
                          </a>
                        ) : null
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleDownloadItem(item)}
                          aria-label={`Download ${item.title}`}
                          className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl hover:bg-black/5 text-[var(--cheza-accent,#007BFF)]"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      )}

                      {item.canDelete && (
                        <button
                          type="button"
                          onClick={() => removeResource(item.id)}
                          aria-label={`Remove ${item.title}`}
                          className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl hover:bg-rose-500/10 text-rose-500"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
