/**
 * ResourceVaultModal — shared files, media, and links in a room.
 */
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useCallback, useEffect, useState } from 'react';
import { Image } from 'expo-image';
import {
  FileText,
  FolderOpen,
  Link2,
  Plus,
  Trash2,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RoomResource } from '@shared/types';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { getApiBase } from '@shared/services/apiClient';
import { send } from '../services/wsClient';
import ImageLightbox from './ImageLightbox';

export interface ResourceVaultModalProps {
  visible: boolean;
  roomId: string;
  onClose: () => void;
}

type FilterTab = 'all' | 'media' | 'files' | 'links';

interface ResourceItem {
  id: string;
  kind: 'image' | 'video' | 'file' | 'link';
  url: string;
  title: string;
  subtitle: string;
  senderName: string;
  timestamp: number;
  addedBy: string;
}

function resolveUrl(url: string): string {
  if (!url) return url;
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith('/')) return `${getApiBase()}${url}`;
  return url;
}

function inferKind(resource: RoomResource): ResourceItem['kind'] {
  if (resource.category === 'link') return 'link';
  const url = (resource.url || '').toLowerCase();
  if (/\.(mp4|webm|mov|m4v)(\?|#|$)/.test(url)) return 'video';
  if (resource.category === 'media') return 'image';
  return 'file';
}

function toResourceItem(resource: RoomResource): ResourceItem {
  let domain = '';
  try {
    domain = new URL(resolveUrl(resource.url)).hostname;
  } catch {
    domain = '';
  }
  return {
    id: resource.id,
    kind: inferKind(resource),
    url: resolveUrl(resource.url),
    title: resource.title || resource.url,
    subtitle: resource.note || domain || resource.url,
    senderName: resource.addedByName,
    timestamp: resource.createdAt,
    addedBy: resource.addedBy,
  };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const TABS: { key: FilterTab; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'media', label: 'Media' },
  { key: 'files', label: 'Files' },
  { key: 'links', label: 'Links' },
];

export default function ResourceVaultModal({
  visible,
  roomId,
  onClose,
}: ResourceVaultModalProps) {
  const insets = useSafeAreaInsets();
  const { theme, accent } = useTheme();
  const { token } = useAuth();

  const [resources, setResources] = useState<ResourceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<FilterTab>('all');
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newNote, setNewNote] = useState('');
  const [announce, setAnnounce] = useState(true);
  const [saving, setSaving] = useState(false);
  const { user } = useAuth();

  // Reset the viewer when the sheet closes.
  useEffect(() => {
    if (!visible) setLightboxIndex(null);
  }, [visible]);

  const baseUrl = getApiBase();

  const loadResources = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch(`${baseUrl}/api/rooms/${roomId}/resources`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`${res.status}`);
      const data = (await res.json()) as { resources?: RoomResource[] } | RoomResource[];
      const list = Array.isArray(data) ? data : data.resources ?? [];
      setResources(list.map(toResourceItem));
    } catch {
      setResources([]);
    } finally {
      setLoading(false);
    }
  }, [roomId, token, baseUrl]);

  useEffect(() => {
    if (!visible) return;
    setShowAddForm(false);
    loadResources();
  }, [visible, loadResources]);

  const handleAddLink = useCallback(async () => {
    const title = newTitle.trim();
    const url = newUrl.trim();
    if (!title || !url || !token || saving) return;
    setSaving(true);
    try {
      const res = await fetch(`${baseUrl}/api/rooms/${roomId}/resources`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title, url, note: newNote.trim(), category: 'link' }),
      });
      const data = (await res.json().catch(() => ({}))) as { resource?: RoomResource; error?: string };
      if (!res.ok || !data.resource) throw new Error(data.error ?? 'Could not add link');
      setResources((prev) => [toResourceItem(data.resource as RoomResource), ...prev]);
      if (announce) {
        send({
          type: 'CHAT_MESSAGE',
          messageType: 'TEXT',
          content: `${title} — ${url}${newNote.trim() ? ` (${newNote.trim()})` : ''}`,
          id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
        });
      }
      setNewTitle('');
      setNewUrl('');
      setNewNote('');
      setShowAddForm(false);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not add link');
    } finally {
      setSaving(false);
    }
  }, [newTitle, newUrl, newNote, token, saving, baseUrl, roomId, announce]);

  const handleDelete = useCallback(
    (item: ResourceItem) => {
      if (!token) return;
      Alert.alert('Remove resource', `Remove "${item.title}" from the vault?`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await fetch(`${baseUrl}/api/rooms/${roomId}/resources/${item.id}`, {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${token}` },
              });
              if (!res.ok) throw new Error('Could not remove resource');
              setResources((prev) => prev.filter((r) => r.id !== item.id));
            } catch {
              Alert.alert('Error', 'Could not remove resource');
            }
          },
        },
      ]);
    },
    [token, baseUrl, roomId]
  );

  const filtered = resources.filter((r) => {
    if (tab === 'all') return true;
    if (tab === 'media') return r.kind === 'image' || r.kind === 'video';
    if (tab === 'files') return r.kind === 'file';
    if (tab === 'links') return r.kind === 'link';
    return true;
  });

  const handleOpenLink = useCallback(async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Error', 'Could not open link');
    }
  }, []);

  function renderItem({ item }: { item: ResourceItem }) {
    if (item.kind === 'image' || item.kind === 'video') {
      return (
        <TouchableOpacity
          style={[styles.mediaThumbnailWrapper]}
          onPress={() => {
            const idx = mediaItems.findIndex((m) => m.id === item.id);
            setLightboxIndex(idx >= 0 ? idx : 0);
          }}
          activeOpacity={0.8}
        >
          <Image
            source={{ uri: item.url }}
            style={styles.mediaThumbnail}
            contentFit="cover"
          />
        </TouchableOpacity>
      );
    }

    if (item.kind === 'file') {
      return (
        <TouchableOpacity
          style={[
            styles.fileRow,
            { backgroundColor: theme.bg, borderColor: theme.border },
          ]}
          onPress={() => handleOpenLink(item.url)}
          activeOpacity={0.8}
        >
          <View style={[styles.fileIconWrap, { backgroundColor: accent.hex + '22' }]}>
            <FileText color={accent.hex} size={22} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.fileTitle, { color: theme.text }]} numberOfLines={1}>
              {item.title}
            </Text>
            <Text style={[styles.fileSub, { color: theme.muted }]} numberOfLines={1}>
              {item.subtitle} · {item.senderName}
            </Text>
          </View>
          {item.addedBy === user?.id && (
            <TouchableOpacity
              style={styles.deleteBtn}
              onPress={() => handleDelete(item)}
              hitSlop={8}
            >
              <Trash2 color="#EF4444" size={18} />
            </TouchableOpacity>
          )}
        </TouchableOpacity>
      );
    }

    // link
    return (
      <TouchableOpacity
        style={[
          styles.fileRow,
          { backgroundColor: theme.bg, borderColor: theme.border },
        ]}
        onPress={() => handleOpenLink(item.url)}
        activeOpacity={0.8}
      >
        <View style={[styles.fileIconWrap, { backgroundColor: accent.hex + '22' }]}>
          <Link2 color={accent.hex} size={22} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.fileTitle, { color: theme.text }]} numberOfLines={1}>
            {item.title || item.url}
          </Text>
          <Text style={[styles.fileSub, { color: theme.muted }]} numberOfLines={1}>
            {item.subtitle || item.url} · {item.senderName}
          </Text>
        </View>
        {item.addedBy === user?.id && (
          <TouchableOpacity
            style={styles.deleteBtn}
            onPress={() => handleDelete(item)}
            hitSlop={8}
          >
            <Trash2 color="#EF4444" size={18} />
          </TouchableOpacity>
        )}
      </TouchableOpacity>
    );
  }

  const isMediaTab = tab === 'media' || (tab === 'all' && filtered.some((r) => r.kind === 'image' || r.kind === 'video'));
  const mediaItems = filtered.filter((r) => r.kind === 'image' || r.kind === 'video');
  const listItems = tab === 'media'
    ? []
    : filtered.filter((r) => r.kind !== 'image' && r.kind !== 'video');

  return (
    <>
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <TouchableOpacity
        style={styles.backdrop}
        activeOpacity={1}
        onPress={onClose}
      />
      <View
        style={[
          styles.sheet,
          {
            paddingBottom: insets.bottom + 16,
            backgroundColor: theme.card,
          },
        ]}
      >
        {/* Handle */}
        <View style={[styles.handle, { backgroundColor: theme.border }]} />

        {/* Header */}
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <FolderOpen color={accent.hex} size={20} />
          <Text style={[styles.headerTitle, { color: theme.text }]}>Shared Files</Text>
          <TouchableOpacity
            onPress={() => setShowAddForm((v) => !v)}
            hitSlop={8}
            style={[styles.addBtn, { backgroundColor: accent.hex }]}
          >
            <Plus color="#ffffff" size={18} />
          </TouchableOpacity>
          <TouchableOpacity onPress={onClose} hitSlop={8} style={{ marginLeft: 8 }}>
            <X color={theme.muted} size={20} />
          </TouchableOpacity>
        </View>

        {showAddForm && (
          <View style={[styles.addForm, { borderBottomColor: theme.border, backgroundColor: theme.bg }]}>
            <TextInput
              style={[styles.addInput, { color: theme.text, borderColor: theme.border, backgroundColor: theme.card }]}
              placeholder="Link title"
              placeholderTextColor={theme.muted}
              value={newTitle}
              onChangeText={setNewTitle}
            />
            <TextInput
              style={[styles.addInput, { color: theme.text, borderColor: theme.border, backgroundColor: theme.card }]}
              placeholder="https://…"
              placeholderTextColor={theme.muted}
              value={newUrl}
              onChangeText={setNewUrl}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TextInput
              style={[styles.addInput, { color: theme.text, borderColor: theme.border, backgroundColor: theme.card }]}
              placeholder="Note (optional)"
              placeholderTextColor={theme.muted}
              value={newNote}
              onChangeText={setNewNote}
            />
            <View style={styles.announceRow}>
              <Text style={[styles.announceLabel, { color: theme.text }]}>Also post to chat feed</Text>
              <Switch
                value={announce}
                onValueChange={setAnnounce}
                trackColor={{ false: theme.border, true: accent.hex }}
                thumbColor="#ffffff"
              />
            </View>
            <TouchableOpacity
              style={[styles.saveBtn, { backgroundColor: accent.hex, opacity: saving || !newTitle.trim() || !newUrl.trim() ? 0.5 : 1 }]}
              onPress={handleAddLink}
              disabled={saving || !newTitle.trim() || !newUrl.trim()}
              activeOpacity={0.8}
            >
              {saving ? (
                <ActivityIndicator color="#ffffff" size="small" />
              ) : (
                <Text style={styles.saveBtnText}>Add link</Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        {/* Filter tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsRow}
        >
          {TABS.map((t) => (
            <TouchableOpacity
              key={t.key}
              style={[
                styles.tabPill,
                {
                  backgroundColor: tab === t.key ? accent.hex : theme.bg,
                  borderColor: tab === t.key ? accent.hex : theme.border,
                },
              ]}
              onPress={() => setTab(t.key)}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.tabPillText,
                  { color: tab === t.key ? '#ffffff' : theme.muted },
                ]}
              >
                {t.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {loading ? (
          <ActivityIndicator color={accent.hex} style={{ marginTop: 32 }} />
        ) : filtered.length === 0 ? (
          <View style={styles.emptyState}>
            <FolderOpen color={theme.muted} size={36} />
            <Text style={[styles.emptyText, { color: theme.muted }]}>
              No {tab === 'all' ? 'shared items' : tab} yet
            </Text>
          </View>
        ) : (
          <FlatList
            data={filtered}
            keyExtractor={(item) => item.id}
            numColumns={tab === 'media' ? 3 : 1}
            key={tab === 'media' ? 'grid' : 'list'}
            contentContainerStyle={styles.listContent}
            renderItem={renderItem}
            showsVerticalScrollIndicator={false}
          />
        )}
      </View>
    </Modal>

    <ImageLightbox
      visible={lightboxIndex !== null}
      src={mediaItems[lightboxIndex ?? 0]?.url ?? ''}
      items={mediaItems.map((m) => ({
        src: m.url,
        kind: m.kind === 'video' ? 'video' : 'image',
        caption: m.title,
        senderName: m.senderName,
        timestamp: m.timestamp,
      }))}
      initialIndex={lightboxIndex ?? 0}
      onClose={() => setLightboxIndex(null)}
    />
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '85%',
  },
  handle: {
    width: 40,
    height: 5,
    borderRadius: 3,
    alignSelf: 'center',
    marginVertical: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  tabsRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
  },
  tabPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    marginRight: 6,
  },
  tabPillText: {
    fontSize: 13,
    fontWeight: '600',
  },
  listContent: {
    paddingHorizontal: 12,
    paddingBottom: 16,
  },
  mediaThumbnailWrapper: {
    flex: 1,
    aspectRatio: 1,
    margin: 2,
    borderRadius: 8,
    overflow: 'hidden',
  },
  mediaThumbnail: {
    width: '100%',
    height: '100%',
  },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
  },
  fileIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileTitle: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 2,
  },
  fileSub: {
    fontSize: 12,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    gap: 10,
  },
  emptyText: {
    fontSize: 14,
  },
  addBtn: {
    marginLeft: 'auto',
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtn: {
    padding: 6,
    marginLeft: 8,
  },
  addForm: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 8,
  },
  addInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  announceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  announceLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  saveBtn: {
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
});
