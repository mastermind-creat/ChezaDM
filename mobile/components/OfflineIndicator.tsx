import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { RefreshCw, WifiOff } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  checkServerReachable,
  forceReconnect,
  getConnectionState,
  subscribeConnectionState,
  type WsConnectionState,
} from '../services/wsClient';

/**
 * Unobtrusive connectivity indicator.
 *
 * Never flashes during cold start or brief WebSocket handshakes. Only appears
 * when the connection stays down AND `/api/health` confirms the server is
 * genuinely unreachable (or multiple reconnect attempts fail).
 */
export default function OfflineIndicator() {
  const insets = useSafeAreaInsets();
  const [bannerMode, setBannerMode] = useState<'hidden' | 'reconnecting' | 'offline'>('hidden');
  const translateY = useRef(new Animated.Value(-80)).current;
  const checkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;

    const clearTimer = () => {
      if (checkTimerRef.current) {
        clearTimeout(checkTimerRef.current);
        checkTimerRef.current = null;
      }
    };

    const handleState = (state: WsConnectionState) => {
      clearTimer();

      if (state === 'connected' || state === 'idle') {
        setBannerMode('hidden');
        return;
      }

      // Grace period before ever showing anything — keeps startup & foreground resume seamless
      const graceMs = state === 'offline' ? 1200 : state === 'reconnecting' ? 4500 : 7500;
      checkTimerRef.current = setTimeout(async () => {
        if (!mountedRef.current) return;
        const latest = getConnectionState();
        if (latest === 'connected' || latest === 'idle') {
          setBannerMode('hidden');
          return;
        }
        const reachable = await checkServerReachable(3500);
        if (!mountedRef.current) return;
        const afterProbe = getConnectionState();
        if (afterProbe === 'connected' || afterProbe === 'idle') {
          setBannerMode('hidden');
          return;
        }
        if (reachable) {
          // Internet & server are healthy — silently retry WebSocket without alarming the user
          forceReconnect();
          setBannerMode('hidden');
        } else {
          setBannerMode('offline');
        }
      }, graceMs);
    };

    const unsubscribe = subscribeConnectionState(handleState);
    return () => {
      mountedRef.current = false;
      clearTimer();
      unsubscribe();
    };
  }, []);

  const visible = bannerMode !== 'hidden';

  useEffect(() => {
    Animated.spring(translateY, {
      toValue: visible ? 0 : -80,
      useNativeDriver: true,
      bounciness: 0,
      speed: 20,
    }).start();
  }, [visible, translateY]);

  if (!visible) return null;

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.container,
        { paddingTop: Math.max(insets.top + 6, 12), transform: [{ translateY }] },
      ]}
    >
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => forceReconnect()}
        style={styles.pill}
      >
        {bannerMode === 'offline' ? (
          <WifiOff size={13} color="#FEF3C7" />
        ) : (
          <RefreshCw size={13} color="#FEF3C7" />
        )}
        <Text style={styles.text}>
          {bannerMode === 'offline'
            ? 'Offline · Showing saved chats — tap to retry'
            : 'Updating connection…'}
        </Text>
      </TouchableOpacity>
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
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  pill: {
    backgroundColor: 'rgba(180, 83, 9, 0.94)',
    borderRadius: 999,
    paddingVertical: 7,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  text: {
    color: '#FFFBEB',
    fontWeight: '600',
    fontSize: 12,
  },
});
