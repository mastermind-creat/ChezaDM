import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Image } from 'expo-image';
import { getApiBase } from '@shared/services/apiClient';

export interface AvatarWithRingsProps {
  name: string;
  avatarUrl?: string;
  size?: 'sm' | 'md' | 'lg';
  expiresAt?: number;
  isBroadcast?: boolean;
  isOnline?: boolean;
  isDirect?: boolean;
  isGroup?: boolean;
  style?: object;
}

const SIZE_MAP: Record<'sm' | 'md' | 'lg', number> = {
  sm: 36,
  md: 48,
  lg: 64,
};

const ACCENT_COLORS = ['#007BFF', '#10B981', '#F97316', '#E11D48', '#8B5CF6'] as const;

function getAvatarColor(name: string): string {
  return ACCENT_COLORS[(name.charCodeAt(0) || 0) % ACCENT_COLORS.length];
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();
}

const FORTY_EIGHT_H = 48 * 3600 * 1000;

type RingTone = 'blue' | 'amber' | 'red' | 'none';

function getExpiryRing(
  expiresAt?: number,
  isBroadcast?: boolean
): { tone: RingTone; fraction: number } {
  if (isBroadcast) {
    // Broadcast gets its own animated red ring, handled separately
    return { tone: 'red', fraction: 1 };
  }
  if (!expiresAt) return { tone: 'none', fraction: 1 };

  const remaining = expiresAt - Date.now();
  if (remaining <= 0) return { tone: 'red', fraction: 0 };
  if (remaining > FORTY_EIGHT_H) return { tone: 'none', fraction: 1 };

  const fraction = Math.min(1, remaining / FORTY_EIGHT_H);
  const hours = remaining / 3600000;

  if (hours <= 4) return { tone: 'red', fraction };
  if (hours <= 12) return { tone: 'amber', fraction };
  return { tone: 'blue', fraction };
}

const RING_COLORS: Record<Exclude<RingTone, 'none'>, string> = {
  blue: '#007BFF',
  amber: '#F59E0B',
  red: '#E11D48',
};

function resolveAvatarUri(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('file://') || trimmed.startsWith('data:')) {
    return trimmed;
  }
  if (trimmed.startsWith('/')) {
    const base = getApiBase();
    return base ? `${base}${trimmed}` : undefined;
  }
  return trimmed;
}

export default function AvatarWithRings({
  name,
  avatarUrl,
  size = 'md',
  expiresAt,
  isBroadcast,
  isOnline,
  style,
}: AvatarWithRingsProps) {
  const px = SIZE_MAP[size];
  const r = px / 2 - 3;
  const circumference = 2 * Math.PI * r;
  const { tone, fraction } = getExpiryRing(expiresAt, isBroadcast);
  const resolvedUrl = resolveAvatarUri(avatarUrl);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [resolvedUrl]);

  // Broadcast animated opacity
  const broadcastOpacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!isBroadcast) return;
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(broadcastOpacity, {
          toValue: 0.4,
          duration: 800,
          useNativeDriver: true,
        }),
        Animated.timing(broadcastOpacity, {
          toValue: 1,
          duration: 800,
          useNativeDriver: true,
        }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [isBroadcast, broadcastOpacity]);

  const initials = getInitials(name) || '?';
  const avatarBg = getAvatarColor(name);
  const onlineDotSize = 10;

  const strokeDashoffset = circumference * (1 - fraction);

  return (
    <View style={[{ width: px, height: px }, style]}>
      {/* Base initials layer (also serves as fallback while loading or on image error) */}
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: px / 2,
            backgroundColor: avatarBg,
            alignItems: 'center',
            justifyContent: 'center',
          },
        ]}
      >
        <Text
          style={{
            color: '#ffffff',
            fontSize: px * 0.33,
            fontWeight: '700',
          }}
        >
          {initials}
        </Text>
      </View>

      {/* Avatar image overlay */}
      {resolvedUrl && !imgError ? (
        <Image
          source={{ uri: resolvedUrl }}
          style={[
            StyleSheet.absoluteFill,
            { borderRadius: px / 2, width: px, height: px },
          ]}
          contentFit="cover"
          onError={() => setImgError(true)}
        />
      ) : null}

      {/* SVG ring overlay */}
      {tone !== 'none' && (
        isBroadcast ? (
          // Animated broadcast ring
          <Animated.View
            style={[StyleSheet.absoluteFill, { opacity: broadcastOpacity }]}
            pointerEvents="none"
          >
            <Svg width={px} height={px}>
              <Circle
                cx={px / 2}
                cy={px / 2}
                r={r}
                stroke={RING_COLORS.red}
                strokeWidth={3}
                fill="none"
                strokeDasharray={[circumference, circumference]}
                strokeDashoffset={0}
                strokeLinecap="round"
              />
            </Svg>
          </Animated.View>
        ) : (
          // Static expiry arc ring
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Svg width={px} height={px}>
              {/* Track */}
              <Circle
                cx={px / 2}
                cy={px / 2}
                r={r}
                stroke="rgba(0,0,0,0.12)"
                strokeWidth={3}
                fill="none"
              />
              {/* Arc */}
              <Circle
                cx={px / 2}
                cy={px / 2}
                r={r}
                stroke={RING_COLORS[tone]}
                strokeWidth={3}
                fill="none"
                strokeDasharray={[circumference, circumference]}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
                rotation={-90}
                origin={`${px / 2}, ${px / 2}`}
              />
            </Svg>
          </View>
        )
      )}

      {/* Online dot */}
      {isOnline && (
        <View
          style={{
            position: 'absolute',
            bottom: 0,
            right: 0,
            width: onlineDotSize,
            height: onlineDotSize,
            borderRadius: onlineDotSize / 2,
            backgroundColor: '#10B981',
            borderWidth: 2,
            borderColor: '#ffffff',
          }}
        />
      )}
    </View>
  );
}
