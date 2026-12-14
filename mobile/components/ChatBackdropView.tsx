import React, { useId } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Pattern, RadialGradient, Rect, Stop } from 'react-native-svg';
import type { BackdropOption } from '../context/ThemeContext';

interface Props {
  backdrop?: BackdropOption;
  /** Optional explicit two-color override (e.g. per-room wallpaper). */
  colors?: { c1: string; c2: string } | null;
  opacity?: number;
  style?: ViewStyle;
}

/**
 * Shared SVG backdrop renderer for both Settings previews and live chat rooms.
 * Supports smooth linear/radial gradients as well as crisp gridline and dotted patterns.
 */
export default function ChatBackdropView({ backdrop, colors, opacity = 1, style }: Props) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const c1 = colors?.c1 ?? backdrop?.color1 ?? '#E2E8F0';
  const c2 = colors?.c2 ?? backdrop?.color2 ?? c1;
  const pattern = colors ? undefined : backdrop?.pattern;
  const id = colors ? undefined : backdrop?.id;

  const gradId = `bg_grad_${uid}`;
  const patId = `bg_pat_${uid}`;
  const glowA = `bg_glowA_${uid}`;
  const glowB = `bg_glowB_${uid}`;

  return (
    <View style={[StyleSheet.absoluteFill, { opacity }, style]} pointerEvents="none">
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor={c1} stopOpacity={1} />
            <Stop offset="100%" stopColor={c2} stopOpacity={1} />
          </LinearGradient>

          {id === 'savanna' && (
            <>
              <RadialGradient id={glowA} cx="20%" cy="20%" r="55%">
                <Stop offset="0%" stopColor="#007BFF" stopOpacity={0.35} />
                <Stop offset="100%" stopColor="#007BFF" stopOpacity={0} />
              </RadialGradient>
              <RadialGradient id={glowB} cx="80%" cy="80%" r="55%">
                <Stop offset="0%" stopColor="#00E676" stopOpacity={0.28} />
                <Stop offset="100%" stopColor="#00E676" stopOpacity={0} />
              </RadialGradient>
            </>
          )}

          {pattern === 'grid' && (
            <Pattern id={patId} width="22" height="22" patternUnits="userSpaceOnUse">
              <Path d="M 22 0 L 0 0 0 22" fill="none" stroke="rgba(148,163,184,0.22)" strokeWidth="1" />
            </Pattern>
          )}

          {pattern === 'dots' && (
            <Pattern id={patId} width="14" height="14" patternUnits="userSpaceOnUse">
              <Circle cx="3" cy="3" r="1.25" fill="rgba(148,163,184,0.34)" />
            </Pattern>
          )}
        </Defs>

        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradId})`} />

        {id === 'savanna' && (
          <>
            <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${glowA})`} />
            <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${glowB})`} />
          </>
        )}

        {(pattern === 'grid' || pattern === 'dots') && (
          <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${patId})`} />
        )}
      </Svg>
    </View>
  );
}
