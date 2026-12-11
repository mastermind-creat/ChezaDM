import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { Search, X as XIcon } from 'lucide-react-native';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';

interface GifItem {
  id: string;
  title: string;
  url: string;
  previewUrl: string;
  width: number;
  height: number;
}

export interface GifPickerProps {
  visible: boolean;
  onSelectGif: (gif: {
    url: string;
    previewUrl: string;
    title: string;
    width: number;
    height: number;
  }) => void;
  onClose: () => void;
}

export default function GifPicker({ visible, onSelectGif, onClose }: GifPickerProps) {
  const { token } = useAuth();
  const { theme, accent } = useTheme();

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [gifs, setGifs] = useState<GifItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unconfigured, setUnconfigured] = useState(false);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Debounce query
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query]);

  const fetchGifs = useCallback(
    async (q: string) => {
      setLoading(true);
      setError(null);
      setUnconfigured(false);
      try {
        const base = process.env.EXPO_PUBLIC_API_URL ?? '';
        const endpoint = q
          ? `${base}/api/giphy/search?q=${encodeURIComponent(q)}`
          : `${base}/api/giphy/trending`;
        const res = await fetch(endpoint, {
          headers: { Authorization: `Bearer ${token ?? ''}` },
        });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const data: any = await res.json().catch(() => ({}));
        if (res.status === 404 || (res.status === 503 && data?.unconfigured)) {
          setUnconfigured(true);
          setGifs([]);
          return;
        }
        if (!res.ok) {
          throw new Error((data?.error as string) || 'Could not load GIFs');
        }
        const items: GifItem[] = Array.isArray(data?.gifs) ? (data.gifs as GifItem[]) : [];
        setGifs(items);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Unable to load GIFs');
      } finally {
        setLoading(false);
      }
    },
    [token]
  );

  // Fetch on open or query change
  useEffect(() => {
    if (visible) {
      fetchGifs(debouncedQuery);
    }
  }, [visible, debouncedQuery, fetchGifs]);

  // Reset state when closed
  useEffect(() => {
    if (!visible) {
      setQuery('');
      setDebouncedQuery('');
      setGifs([]);
      setError(null);
      setUnconfigured(false);
    }
  }, [visible]);

  function renderContent() {
    if (loading) {
      return (
        <View style={styles.centeredState}>
          <ActivityIndicator color={accent.hex} size="large" />
        </View>
      );
    }
    if (unconfigured) {
      return (
        <View style={styles.centeredState}>
          <Text style={[styles.stateTitle, { color: theme.text }]}>
            GIF search not configured
          </Text>
          <Text style={[styles.stateSubtitle, { color: theme.muted }]}>
            Add GIPHY_API_KEY in the server environment to browse GIFs.
          </Text>
        </View>
      );
    }
    if (error) {
      return (
        <View style={styles.centeredState}>
          <Text style={[styles.stateTitle, { color: '#EF4444' }]}>{error}</Text>
          <TouchableOpacity
            style={[styles.retryBtn, { backgroundColor: accent.hex }]}
            onPress={() => fetchGifs(debouncedQuery)}
          >
            <Text style={styles.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      );
    }
    if (gifs.length === 0) {
      return (
        <View style={styles.centeredState}>
          <Text style={[styles.stateSubtitle, { color: theme.muted }]}>
            No GIFs found.
          </Text>
        </View>
      );
    }
    return (
      <FlatList
        data={gifs}
        numColumns={2}
        keyExtractor={(g) => g.id}
        contentContainerStyle={styles.gifGrid}
        renderItem={({ item: gif }) => (
          <TouchableOpacity
            style={[styles.gifItem, { borderColor: theme.border }]}
            onPress={() => {
              onSelectGif({
                url: gif.url,
                previewUrl: gif.previewUrl,
                title: gif.title,
                width: gif.width,
                height: gif.height,
              });
              onClose();
            }}
            activeOpacity={0.8}
          >
            <Image
              source={{ uri: gif.previewUrl || gif.url }}
              style={styles.gifImage}
              contentFit="cover"
            />
          </TouchableOpacity>
        )}
      />
    );
  }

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
        style={[styles.sheet, { backgroundColor: theme.card, borderTopColor: theme.border }]}
      >
        {/* Handle */}
        <View style={[styles.handle, { backgroundColor: theme.border }]} />

        {/* Search bar */}
        <View style={[styles.searchRow, { borderColor: theme.border, backgroundColor: theme.bg }]}>
          <Search color={theme.muted} size={16} style={styles.searchIcon} />
          <TextInput
            style={[styles.searchInput, { color: theme.text }]}
            value={query}
            onChangeText={setQuery}
            placeholder="Search Giphy GIFs…"
            placeholderTextColor={theme.muted}
            autoCorrect={false}
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')} hitSlop={8}>
              <XIcon color={theme.muted} size={16} />
            </TouchableOpacity>
          )}
        </View>

        {/* GIF grid */}
        <View style={styles.listArea}>
          {renderContent()}
        </View>

        {/* Powered-by footer */}
        <Text style={[styles.poweredBy, { color: theme.muted }]}>Powered by GIPHY</Text>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    maxHeight: '75%',
    paddingBottom: 16,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginVertical: 10,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 12,
    marginBottom: 10,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    height: 40,
  },
  searchIcon: {
    marginRight: 6,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 0,
  },
  listArea: {
    flex: 1,
  },
  gifGrid: {
    paddingHorizontal: 8,
    paddingBottom: 8,
  },
  gifItem: {
    flex: 1,
    margin: 4,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    aspectRatio: 4 / 3,
  },
  gifImage: {
    width: '100%',
    height: '100%',
  },
  centeredState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  stateTitle: {
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 6,
  },
  stateSubtitle: {
    fontSize: 12,
    textAlign: 'center',
  },
  retryBtn: {
    marginTop: 12,
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderRadius: 10,
  },
  retryBtnText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
  },
  poweredBy: {
    fontSize: 10,
    textAlign: 'center',
    marginTop: 6,
  },
});
