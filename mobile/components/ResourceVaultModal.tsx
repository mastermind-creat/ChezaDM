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
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useCallback, useEffect, useState } from 'react';
import { Image } from 'expo-image';
import {
  FileText,
  FolderOpen,
  Link2,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';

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

  const baseUrl = process.env.EXPO_PUBLIC_API_URL ?? '';

  useEffect(() => {
    if (!visible || !token) return;
    setLoading(true);
    fetch(`${baseUrl}/api/rooms/${roomId}/resources`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json() as Promise<ResourceItem[]>;
      })
      .then((data) => setResources(Array.isArray(data) ? data : []))
      .catch(() => setResources([]))
      .finally(() => setLoading(false));
  }, [visible, roomId, token, baseUrl]);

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
          onPress={() =>
            Alert.alert(
              item.title || 'Media',
              'Full-screen viewer coming in Phase 4',
            )
          }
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
              {item.subtitle} · Open in browser
            </Text>
          </View>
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
            {item.subtitle || item.url}
          </Text>
        </View>
      </TouchableOpacity>
    );
  }

  const isMediaTab = tab === 'media' || (tab === 'all' && filtered.some((r) => r.kind === 'image' || r.kind === 'video'));
  const mediaItems = filtered.filter((r) => r.kind === 'image' || r.kind === 'video');
  const listItems = tab === 'media'
    ? []
    : filtered.filter((r) => r.kind !== 'image' && r.kind !== 'video');

  return (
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
          <TouchableOpacity onPress={onClose} hitSlop={8} style={{ marginLeft: 'auto' }}>
            <X color={theme.muted} size={20} />
          </TouchableOpacity>
        </View>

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
});
