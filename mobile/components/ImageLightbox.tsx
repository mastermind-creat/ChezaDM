import React, { useCallback, useEffect, useState } from 'react';
import {
  Modal,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Dimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { ResizeMode, Video } from 'expo-av';
import {
  ChevronLeft,
  ChevronRight,
  Share2,
  X as XIcon,
} from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';

export interface ImageLightboxProps {
  visible: boolean;
  src: string;
  alt?: string;
  kind?: 'image' | 'gif' | 'video';
  caption?: string;
  senderName?: string;
  timestamp?: number;
  items?: Array<{
    src: string;
    kind: 'image' | 'gif' | 'video';
    caption?: string;
    senderName?: string;
    timestamp?: number;
  }>;
  initialIndex?: number;
  onClose: () => void;
}

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function ImageLightbox({
  visible,
  src,
  alt,
  kind = 'image',
  caption,
  senderName,
  timestamp,
  items,
  initialIndex = 0,
  onClose,
}: ImageLightboxProps) {
  // Build gallery: if items array provided use it, else single item
  const gallery = (items && items.length > 0)
    ? items
    : [{ src, kind, caption, senderName, timestamp }];

  const [index, setIndex] = useState(() =>
    Math.max(0, Math.min(initialIndex, gallery.length - 1))
  );

  useEffect(() => {
    if (visible) {
      setIndex(Math.max(0, Math.min(initialIndex, gallery.length - 1)));
    }
  }, [visible, initialIndex, gallery.length]);

  const active = gallery[index] ?? gallery[0];

  const goPrev = useCallback(() => {
    setIndex((i) => (i - 1 + gallery.length) % gallery.length);
  }, [gallery.length]);

  const goNext = useCallback(() => {
    setIndex((i) => (i + 1) % gallery.length);
  }, [gallery.length]);

  const handleShare = useCallback(async () => {
    if (!active?.src) return;
    try {
      await Share.share({ url: active.src, message: active.caption ?? active.src });
    } catch {
      // user dismissed
    }
  }, [active]);

  if (!active) return null;

  const isVideo = active.kind === 'video';

  return (
    <Modal
      visible={visible}
      transparent={false}
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={styles.container}>
        {/* Top bar */}
        <View style={styles.topBar}>
          <TouchableOpacity style={styles.iconBtn} onPress={onClose} hitSlop={8}>
            <XIcon color="#fff" size={22} />
          </TouchableOpacity>

          <View style={styles.topCenter}>
            {active.senderName ? (
              <Text style={styles.senderName} numberOfLines={1}>
                {active.senderName}
              </Text>
            ) : null}
            {active.timestamp ? (
              <Text style={styles.timestampText}>{formatTime(active.timestamp)}</Text>
            ) : null}
            {gallery.length > 1 && (
              <Text style={styles.countText}>
                {index + 1} / {gallery.length}
              </Text>
            )}
          </View>

          <TouchableOpacity style={styles.iconBtn} onPress={handleShare} hitSlop={8}>
            <Share2 color="#fff" size={20} />
          </TouchableOpacity>
        </View>

        {/* Media */}
        <View style={styles.mediaArea}>
          {isVideo ? (
            <Video
              source={{ uri: active.src }}
              style={styles.image}
              useNativeControls
              resizeMode={ResizeMode.CONTAIN}
              shouldPlay
            />
          ) : (
            <Image
              source={{ uri: active.src }}
              style={styles.image}
              contentFit="contain"
              accessibilityLabel={alt ?? active.senderName ?? 'Image'}
            />
          )}
        </View>

        {/* Navigation arrows */}
        {gallery.length > 1 && (
          <>
            <TouchableOpacity style={[styles.navBtn, styles.navLeft]} onPress={goPrev}>
              <ChevronLeft color="#fff" size={28} />
            </TouchableOpacity>
            <TouchableOpacity style={[styles.navBtn, styles.navRight]} onPress={goNext}>
              <ChevronRight color="#fff" size={28} />
            </TouchableOpacity>
          </>
        )}

        {/* Caption */}
        {active.caption ? (
          <View style={styles.captionBar}>
            <Text style={styles.captionText}>{active.caption}</Text>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 48,
    paddingHorizontal: 12,
    paddingBottom: 16,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topCenter: {
    flex: 1,
    alignItems: 'center',
    marginHorizontal: 8,
  },
  senderName: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  timestampText: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 11,
    marginTop: 1,
  },
  countText: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  mediaArea: {
    width: SCREEN_W,
    height: SCREEN_H,
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    width: SCREEN_W,
    height: SCREEN_H,
  },
  videoPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
  },
  videoNote: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 13,
    textAlign: 'center',
  },
  navBtn: {
    position: 'absolute',
    top: '50%',
    marginTop: -26,
    zIndex: 20,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navLeft: {
    left: 8,
  },
  navRight: {
    right: 8,
  },
  captionBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    paddingHorizontal: 20,
    paddingVertical: 16,
    paddingBottom: 32,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  captionText: {
    color: '#fff',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
});
