import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { ResizeMode, Video } from 'expo-av';
import * as FileSystem from 'expo-file-system';
import { Eye, X } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { getApiBase } from '@shared/services/apiClient';
import VoiceNoteBubble from './VoiceNoteBubble';

export interface ViewOnceMediaBubbleProps {
  mediaId: string;
  name: string;
  mediaType: 'image' | 'video' | 'audio';
  authToken: string | null;
  isMe: boolean;
  durationSec?: number;
  waveform?: number[];
}

export default function ViewOnceMediaBubble({
  mediaId,
  name,
  mediaType,
  authToken,
  isMe,
  durationSec,
  waveform,
}: ViewOnceMediaBubbleProps) {
  const { theme, accent } = useTheme();
  const [localUri, setLocalUri] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const [error, setError] = useState('');
  const localUriRef = useRef('');

  const cleanup = useCallback(async () => {
    const uri = localUriRef.current;
    if (uri) {
      localUriRef.current = '';
      setLocalUri('');
      try {
        await FileSystem.deleteAsync(uri, { idempotent: true });
      } catch {
        // ignore cleanup failures
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      if (localUriRef.current) {
        FileSystem.deleteAsync(localUriRef.current, { idempotent: true }).catch(() => {});
      }
    };
  }, []);

  const openMedia = useCallback(async () => {
    if (isLoading || hasOpened || localUri) return;
    setIsLoading(true);
    setError('');
    try {
      const ext =
        mediaType === 'video' ? 'mp4' : mediaType === 'audio' ? 'm4a' : 'jpg';
      const target = `${FileSystem.cacheDirectory ?? ''}viewonce_${mediaId}.${ext}`;
      const result = await FileSystem.downloadAsync(
        `${getApiBase()}/api/view-once-media/${encodeURIComponent(mediaId)}`,
        target,
        {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
        }
      );
      if (result.status === 404 || result.status === 410) {
        setHasOpened(true);
        setError('This view-once media has already been opened or is no longer available.');
        return;
      }
      if (result.status < 200 || result.status >= 300) {
        throw new Error('Could not open this media. Please try again.');
      }
      localUriRef.current = result.uri;
      setLocalUri(result.uri);
      setHasOpened(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open this media.');
    } finally {
      setIsLoading(false);
    }
  }, [authToken, hasOpened, isLoading, localUri, mediaId, mediaType]);

  const closeMedia = useCallback(() => {
    cleanup().catch(() => {});
    setError('This view-once media has already been opened.');
  }, [cleanup]);

  if (isMe) {
    return (
      <View style={styles.senderRow}>
        <Eye color={theme.muted} size={16} />
        <Text style={[styles.senderText, { color: theme.muted }]}>
          You sent a view-once {mediaType === 'audio' ? 'voice note' : mediaType}
        </Text>
      </View>
    );
  }

  if (!localUri) {
    return (
      <View style={[styles.closedBox, { borderColor: theme.border, backgroundColor: theme.bg }]}>
        <TouchableOpacity
          style={styles.closedBtn}
          onPress={openMedia}
          disabled={isLoading || hasOpened}
          activeOpacity={0.8}
        >
          <View style={[styles.eyeCircle, { backgroundColor: accent.hex }]}>
            {isLoading ? (
              <ActivityIndicator color="#ffffff" size="small" />
            ) : (
              <Eye color="#ffffff" size={18} />
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.closedTitle, { color: theme.text }]}>
              {hasOpened ? 'Already opened' : 'Open view-once media'}
            </Text>
            <Text style={[styles.closedSub, { color: theme.muted }]} numberOfLines={1}>
              {hasOpened ? error : name}
            </Text>
          </View>
        </TouchableOpacity>
        {error && !hasOpened ? (
          <Text style={styles.errorText}>{error}</Text>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.openBox}>
      <TouchableOpacity style={styles.closeBtn} onPress={closeMedia} hitSlop={8}>
        <X color="#ffffff" size={18} />
      </TouchableOpacity>
      {mediaType === 'image' ? (
        <Image
          source={{ uri: localUri }}
          style={styles.image}
          contentFit="contain"
          accessibilityLabel={name}
        />
      ) : mediaType === 'video' ? (
        <Video
          source={{ uri: localUri }}
          style={styles.image}
          shouldPlay
          useNativeControls
          resizeMode={ResizeMode.CONTAIN}
          onPlaybackStatusUpdate={(status) => {
            if (status.isLoaded && status.didJustFinish) closeMedia();
          }}
        />
      ) : (
        <View style={styles.audioWrap}>
          <VoiceNoteBubble
            src={localUri}
            durationSec={durationSec}
            waveform={waveform}
            isMe={false}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  senderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 180,
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  senderText: {
    fontSize: 12,
  },
  closedBox: {
    minWidth: 220,
    maxWidth: 300,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  closedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
  },
  eyeCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  closedTitle: {
    fontSize: 13,
    fontWeight: '600',
  },
  closedSub: {
    fontSize: 11,
    marginTop: 1,
  },
  errorText: {
    marginTop: 8,
    fontSize: 11,
    color: '#F43F5E',
  },
  openBox: {
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#000000',
    maxWidth: 340,
  },
  closeBtn: {
    position: 'absolute',
    top: 8,
    right: 8,
    zIndex: 10,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(0,0,0,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    width: 300,
    height: 300,
  },
  audioWrap: {
    padding: 12,
  },
});
