import React, { useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { ExternalLink, Globe } from 'lucide-react-native';
import type { LinkPreviewData } from '@shared/types';
import { useTheme } from '../context/ThemeContext';

export interface LinkPreviewCardProps {
  preview: LinkPreviewData;
  isMe: boolean;
}

function safeHttpUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

export default function LinkPreviewCard({ preview, isMe }: LinkPreviewCardProps) {
  const { theme } = useTheme();
  const [imgFailed, setImgFailed] = useState(false);
  const href = safeHttpUrl(preview.url);
  const image = safeHttpUrl(preview.image);

  if (!href) return null;

  const fg = isMe ? '#ffffff' : theme.text;
  const sub = isMe ? 'rgba(255,255,255,0.75)' : theme.muted;

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={() => {
        Linking.openURL(href).catch(() => {});
      }}
      style={[
        styles.card,
        {
          backgroundColor: isMe ? 'rgba(0,0,0,0.15)' : theme.bg,
          borderColor: isMe ? 'rgba(255,255,255,0.2)' : theme.border,
        },
      ]}
    >
      {image && !imgFailed ? (
        <Image
          source={{ uri: image }}
          style={styles.image}
          contentFit="cover"
          transition={150}
          onError={() => setImgFailed(true)}
        />
      ) : null}
      <View style={styles.body}>
        <View style={styles.domainRow}>
          <Globe color={sub} size={11} />
          <Text style={[styles.domain, { color: sub }]} numberOfLines={1}>
            {preview.domain}
          </Text>
          <ExternalLink color={sub} size={11} style={{ marginLeft: 'auto' }} />
        </View>
        {preview.title ? (
          <Text style={[styles.title, { color: fg }]} numberOfLines={2}>
            {preview.title}
          </Text>
        ) : null}
        {preview.description ? (
          <Text style={[styles.description, { color: sub }]} numberOfLines={2}>
            {preview.description}
          </Text>
        ) : null}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 8,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    minWidth: 200,
    maxWidth: 300,
  },
  image: {
    width: '100%',
    height: 120,
  },
  body: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 4,
  },
  domainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  domain: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    flexShrink: 1,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 17,
  },
  description: {
    fontSize: 12,
    lineHeight: 16,
  },
});
