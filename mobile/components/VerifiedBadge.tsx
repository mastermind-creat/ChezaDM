import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

interface VerifiedBadgeProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  style?: ViewStyle;
}

const SIZE_PX: Record<NonNullable<VerifiedBadgeProps['size']>, number> = {
  xs: 14,
  sm: 16,
  md: 18,
  lg: 22,
};

export default function VerifiedBadge({
  size = 'sm',
  showLabel = false,
  style,
}: VerifiedBadgeProps) {
  const px = SIZE_PX[size];

  return (
    <View
      style={[styles.wrap, style]}
      accessibilityLabel="ChezaDM Verified"
      accessibilityRole="image"
    >
      <Svg width={px} height={px} viewBox="0 0 24 24" fill="none">
        <Path
          d="M12 1.75l2.38 1.96 3.06-.35 1.15 2.86 2.86 1.15-.35 3.06L22.25 12l-1.96 2.38.35 3.06-2.86 1.15-1.15 2.86-3.06-.35L12 22.25l-2.38-1.96-3.06.35-1.15-2.86-2.86-1.15.35-3.06L1.75 12l1.96-2.38-.35-3.06 2.86-1.15 1.15-2.86 3.06.35L12 1.75z"
          fill="#0EA5E9"
        />
        <Path
          d="M8.6 12.3l2.25 2.25 4.8-4.9"
          stroke="#FFFFFF"
          strokeWidth={2.3}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
      {showLabel ? <Text style={styles.label}>Verified</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0EA5E9',
  },
});
