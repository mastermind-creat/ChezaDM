import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { WifiOff } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { useWS } from '../hooks/useWS';
import { isConnected } from '../services/wsClient';

export default function OfflineIndicator() {
  const { theme } = useTheme();
  const [online, setOnline] = useState(isConnected());
  const translateY = useRef(new Animated.Value(online ? -48 : 0)).current;
  const lastPongRef = useRef<number>(Date.now());

  // Track WebSocket events
  useWS('AUTH_OK', () => {
    lastPongRef.current = Date.now();
    setOnline(true);
  });
  useWS('AUTH_ERROR', () => setOnline(false));
  useWS('PONG', () => {
    lastPongRef.current = Date.now();
    setOnline(true);
  });

  // Interval to detect stale connection (no PONG for >32s)
  useEffect(() => {
    const interval = setInterval(() => {
      if (Date.now() - lastPongRef.current > 32000) {
        setOnline(false);
      }
    }, 35000);
    return () => clearInterval(interval);
  }, []);

  // Animate bar in/out
  useEffect(() => {
    Animated.spring(translateY, {
      toValue: online ? -48 : 0,
      useNativeDriver: true,
      bounciness: 0,
    }).start();
  }, [online, translateY]);

  if (online) return null;

  return (
    <Animated.View
      style={[styles.container, { transform: [{ translateY }] }]}
      // Suppress unused theme warning — theme is kept for potential future use
      // but only the fixed amber color is used per spec.
    >
      <View style={styles.bar}>
        <WifiOff size={16} color="#fff" />
        <Text style={styles.text}>No connection — reconnecting…</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 999,
  },
  bar: {
    backgroundColor: '#F59E0B',
    paddingVertical: 10,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  text: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 13,
  },
});
