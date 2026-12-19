import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  ImageSourcePropType,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { Lock, MessageSquare, Sparkles, PhoneCall, Users } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';

export interface AuthSlideSpec {
  id: string;
  source: ImageSourcePropType;
  followUp: string;
  bubble: string;
  icon: 'lock' | 'sparkles' | 'users' | 'call';
}

export const MOBILE_AUTH_SLIDES: AuthSlideSpec[] = [
  {
    id: 'midnight',
    source: require('../assets/auth/scene_midnight.jpg'),
    followUp: 'Instant whispers, even after midnight.',
    bubble: 'Still up? Drop the track link',
    icon: 'lock',
  },
  {
    id: 'morning',
    source: require('../assets/auth/scene_morning.jpg'),
    followUp: 'Fast, warm, built for real talk.',
    bubble: 'Coffee at 9 near Westlands?',
    icon: 'sparkles',
  },
  {
    id: 'friends',
    source: require('../assets/auth/scene_friends.jpg'),
    followUp: 'Moments shared closer with friends.',
    bubble: 'Just sent the weekend photos!',
    icon: 'users',
  },
  {
    id: 'calls',
    source: require('../assets/auth/scene_calls.jpg'),
    followUp: 'Crystal voice & video calls anywhere.',
    bubble: 'Incoming HD video call…',
    icon: 'call',
  },
];

const SLIDE_INTERVAL_MS = 5800;

interface AuthShowcaseProps {
  compact?: boolean;
}

export default function AuthShowcase({ compact = false }: AuthShowcaseProps) {
  const { theme, accent } = useTheme();
  const [index, setIndex] = useState(0);
  const fade = useRef(new Animated.Value(1)).current;
  const zoom = useRef(new Animated.Value(1.06)).current;
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    fade.setValue(0.35);
    zoom.setValue(1.08);
    progress.setValue(0);

    const animIn = Animated.parallel([
      Animated.timing(fade, {
        toValue: 1,
        duration: 420,
        useNativeDriver: true,
      }),
      Animated.timing(zoom, {
        toValue: 1.0,
        duration: SLIDE_INTERVAL_MS,
        useNativeDriver: true,
      }),
      Animated.timing(progress, {
        toValue: 1,
        duration: SLIDE_INTERVAL_MS,
        useNativeDriver: false,
      }),
    ]);
    animIn.start();

    const timer = setTimeout(() => {
      setIndex((prev) => (prev + 1) % MOBILE_AUTH_SLIDES.length);
    }, SLIDE_INTERVAL_MS);

    return () => {
      clearTimeout(timer);
      animIn.stop();
    };
  }, [index, fade, zoom, progress]);

  const slide = MOBILE_AUTH_SLIDES[index];
  const isLight = theme.bg.toLowerCase().startsWith('#f') || theme.bg.toLowerCase().startsWith('#e');

  const SlideIcon =
    slide.icon === 'sparkles'
      ? Sparkles
      : slide.icon === 'users'
        ? Users
        : slide.icon === 'call'
          ? PhoneCall
          : Lock;

  return (
    <View style={[styles.wrap, compact && styles.wrapCompact]}>
      {/* Story progress rail */}
      <View style={styles.rail}>
        {MOBILE_AUTH_SLIDES.map((s, i) => {
          const isActive = i === index;
          const isDone = i < index;
          return (
            <TouchableOpacity
              key={s.id}
              activeOpacity={0.8}
              onPress={() => setIndex(i)}
              style={[
                styles.railTrack,
                { backgroundColor: isLight ? 'rgba(15,23,42,0.14)' : 'rgba(255,255,255,0.2)' },
              ]}
            >
              {isDone ? (
                <View style={[styles.railFill, { backgroundColor: accent.hex, width: '100%' }]} />
              ) : isActive ? (
                <Animated.View
                  style={[
                    styles.railFill,
                    {
                      backgroundColor: accent.hex,
                      width: progress.interpolate({
                        inputRange: [0, 1],
                        outputRange: ['0%', '100%'],
                      }),
                    },
                  ]}
                />
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Portrait card */}
      <View
        style={[
          styles.heroCard,
          compact && styles.heroCardCompact,
          { borderColor: isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.12)' },
        ]}
      >
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              opacity: fade,
              transform: [{ scale: zoom }],
            },
          ]}
        >
          <Image
            source={slide.source}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            contentPosition="top"
            transition={250}
          />
        </Animated.View>

        {/* Bottom darkening scrim */}
        <View style={styles.scrim} />

        {/* Brand mark */}
        <View style={styles.brandRow}>
          <View style={[styles.brandBadge, { backgroundColor: accent.hex }]}>
            <MessageSquare size={15} color="#fff" />
          </View>
          <Text style={styles.brandText}>ChezaDM</Text>
        </View>

        {/* Floating chat preview chip */}
        <Animated.View style={[styles.previewChip, { opacity: fade }]}>
          <View style={[styles.previewIconWrap, { backgroundColor: accent.hex }]}>
            <SlideIcon size={12} color="#fff" />
          </View>
          <Text style={styles.previewText} numberOfLines={1}>
            {slide.bubble}
          </Text>
        </Animated.View>
      </View>

      {/* Styled headline lockup + changing per-scene follow-up text */}
      <View style={styles.headlineWrap}>
        <Text style={[styles.headline, { color: theme.text }]}>
          Private chat.{' '}
          <Text style={[styles.headlineAccent, { color: accent.hex }]}>Your Circle.</Text>
        </Text>
        <Animated.Text
          style={[styles.followUp, { color: theme.muted, opacity: fade }]}
          numberOfLines={1}
        >
          {slide.followUp}
        </Animated.Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginBottom: 18,
  },
  wrapCompact: {
    marginBottom: 14,
  },
  rail: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 10,
  },
  railTrack: {
    flex: 1,
    height: 3,
    borderRadius: 99,
    overflow: 'hidden',
  },
  railFill: {
    height: '100%',
    borderRadius: 99,
  },
  heroCard: {
    height: 210,
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1,
    backgroundColor: '#0B111E',
    justifyContent: 'space-between',
    padding: 14,
  },
  heroCardCompact: {
    height: 150,
    borderRadius: 20,
    padding: 12,
  },
  scrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(6, 10, 22, 0.32)',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandBadge: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.3,
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  previewChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 14,
    backgroundColor: 'rgba(10, 15, 30, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    maxWidth: '92%',
  },
  previewIconWrap: {
    width: 22,
    height: 22,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewText: {
    color: '#F8FAFC',
    fontSize: 12.5,
    fontWeight: '600',
  },
  headlineWrap: {
    alignItems: 'center',
    marginTop: 14,
    gap: 3,
  },
  headline: {
    fontSize: 23,
    fontWeight: '800',
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  headlineAccent: {
    fontWeight: '800',
  },
  followUp: {
    fontSize: 13,
    fontWeight: '500',
    textAlign: 'center',
  },
});
