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
import BubbleFrameDecoration from './BubbleFrameDecoration';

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
  const isIllustratedStyle = Boolean(activeStyle?.isIllustrated);
  const isAnimatedStyle = Boolean(
    activeStyle &&
      activeStyle.animationKind !== 'glass' &&
      activeStyle.animationKind !== 'illustrated'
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
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(glowAnim, {
          toValue: 0.28,
          duration: pulseDuration,
          easing: Easing.inOut(Easing.sin),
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

  if (isIllustratedStyle && activeStyle) {
    const r = activeStyle.borderRadiusPx ?? 16;
    return (
      <View
        style={[
          styles.illustratedBase,
          {
            backgroundColor: activeStyle.bgRgba,
            borderColor: activeStyle.borderRgba,
            borderWidth: activeStyle.borderWidth ?? 1.5,
            borderStyle: activeStyle.borderStyle ?? 'solid',
            borderRadius: r,
            shadowColor: '#000000',
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.08,
            shadowRadius: 4,
            elevation: 2,
          },
          style,
          {
            borderRadius: r,
            borderTopLeftRadius: r,
            borderTopRightRadius: r,
            borderBottomLeftRadius: r,
            borderBottomRightRadius: r,
            overflow: 'visible',
            paddingLeft: 13 + (activeStyle.padLeftPx ?? 0),
            paddingRight: 13 + (activeStyle.padRightPx ?? 0),
            paddingTop: 9 + (activeStyle.padTopPx ?? 0),
            paddingBottom: 9 + (activeStyle.padBottomPx ?? 0),
          },
        ]}
      >
        <BubbleFrameDecoration kind={activeStyle.decorationKind} />
        <View style={styles.contentWrap}>{children}</View>
      </View>
    );
  }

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
  illustratedBase: {
    position: 'relative',
    overflow: 'visible',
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
