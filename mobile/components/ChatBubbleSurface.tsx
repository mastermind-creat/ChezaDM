import React, { useEffect, useRef, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { findBubbleStyleById } from '@shared/constants/bubbleStyles';
import { hexToRgba, type ThemeOption } from '../context/ThemeContext';

interface ChatBubbleSurfaceProps {
  isOwn: boolean;
  bubbleStyleId?: string | null;
  accentHex: string;
  theme: ThemeOption;
  hasMediaBackdrop?: boolean;
  isDeleted?: boolean;
  isMediaOnly?: boolean;
  animate?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

export default function ChatBubbleSurface({
  isOwn,
  bubbleStyleId,
  accentHex,
  theme,
  hasMediaBackdrop = false,
  isDeleted = false,
  isMediaOnly = false,
  animate = true,
  style,
  children,
}: ChatBubbleSurfaceProps) {
  const activeStyle =
    !isDeleted && !isMediaOnly ? findBubbleStyleById(bubbleStyleId) : undefined;
  const isAnimatedStyle = Boolean(
    activeStyle && activeStyle.animationKind !== 'glass'
  );

  const sweepAnim = useRef(new Animated.Value(0)).current;
  const glowAnim = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    if (!isAnimatedStyle || !animate || !activeStyle) {
      sweepAnim.setValue(0);
      glowAnim.setValue(0.35);
      return;
    }

    const sweepDuration =
      activeStyle.animationKind === 'royal'
        ? 3000
        : activeStyle.animationKind === 'prism'
          ? 2700
          : 3400;

    const sweepLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(sweepAnim, {
          toValue: 1,
          duration: sweepDuration,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.delay(500),
        Animated.timing(sweepAnim, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ])
    );

    const pulseDuration =
      activeStyle.animationKind === 'pulse'
        ? 1450
        : activeStyle.animationKind === 'ember'
          ? 1850
          : 2200;

    const glowLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(glowAnim, {
          toValue: 0.9,
          duration: pulseDuration,
          easing: Easing.inOut(Easing.sine),
          useNativeDriver: true,
        }),
        Animated.timing(glowAnim, {
          toValue: 0.28,
          duration: pulseDuration,
          easing: Easing.inOut(Easing.sine),
          useNativeDriver: true,
        }),
      ])
    );

    sweepLoop.start();
    glowLoop.start();

    return () => {
      sweepLoop.stop();
      glowLoop.stop();
    };
  }, [isAnimatedStyle, animate, activeStyle, sweepAnim, glowAnim]);

  if (isAnimatedStyle && activeStyle) {
    const sheenTranslateX = sweepAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [-160, 290],
    });

    return (
      <View
        style={[
          styles.base,
          {
            backgroundColor: activeStyle.bgRgba,
            borderColor: activeStyle.borderRgba,
            shadowColor: activeStyle.glowHex,
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.24,
            shadowRadius: 8,
            elevation: 3,
          },
          style,
        ]}
      >
        {/* Secondary translucent gradient wash */}
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: activeStyle.secondaryBgRgba,
              opacity: 0.56,
            },
          ]}
        />

        {/* Subtle animated outer-rim glow */}
        {animate ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.glowRim,
              {
                borderColor: activeStyle.glowHex,
                opacity: glowAnim,
              },
            ]}
          />
        ) : null}

        {/* Diagonal sweeping sheen */}
        {animate ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.sheenBeam,
              {
                backgroundColor: activeStyle.shimmerHex,
                transform: [{ translateX: sheenTranslateX }, { rotate: '-20deg' }],
              },
            ]}
          />
        ) : null}

        <View style={styles.contentWrap}>{children}</View>
      </View>
    );
  }

  // Default translucent bubble surface so background video/photo/pattern peeks through
  const isKenya = theme.id === 'kenya';
  const isMatrix = theme.id === 'matrix';

  const bgColor = isOwn
    ? isKenya
      ? hexToRgba('#C8231D', hasMediaBackdrop ? 0.76 : 0.86)
      : isMatrix
        ? 'rgba(6, 78, 59, 0.72)'
        : hexToRgba(accentHex, hasMediaBackdrop ? 0.74 : 0.85)
    : isKenya
      ? hexToRgba('#0B6623', hasMediaBackdrop ? 0.74 : 0.84)
      : hexToRgba(theme.bubbleThem, hasMediaBackdrop ? 0.72 : 0.84);

  const borderColor = isOwn
    ? isMatrix
      ? 'rgba(16, 185, 129, 0.55)'
      : 'rgba(255, 255, 255, 0.18)'
    : isKenya
      ? 'rgba(255, 255, 255, 0.18)'
      : hexToRgba(theme.border, theme.isDark ? 0.72 : 0.85);

  return (
    <View
      style={[
        styles.base,
        {
          backgroundColor: bgColor,
          borderColor,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  glowRim: {
    ...StyleSheet.absoluteFillObject,
    borderWidth: 1.5,
    borderRadius: 15,
  },
  sheenBeam: {
    position: 'absolute',
    top: -30,
    bottom: -30,
    width: 56,
    opacity: 0.75,
  },
  contentWrap: {
    zIndex: 1,
  },
});
