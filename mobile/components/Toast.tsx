import React from 'react';
import {
  Animated,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { AlertCircle, CheckCircle2, Info, MessageSquare, X } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { useToastInternal, type ToastItem } from '../context/ToastContext';

function ToastIcon({ kind }: { kind: ToastItem['kind'] }) {
  const size = 24;
  switch (kind) {
    case 'message':
      return <MessageSquare size={size} color="#007BFF" />;
    case 'success':
      return <CheckCircle2 size={size} color="#10B981" />;
    case 'error':
      return <AlertCircle size={size} color="#E11D48" />;
    case 'info':
    default:
      return <Info size={size} color="#64748B" />;
  }
}

export default function ToastContainer() {
  const { theme, accent } = useTheme();
  const { toasts, dismissToast } = useToastInternal();
  const router = useRouter();

  if (toasts.length === 0) return null;

  return (
    <View style={styles.container} pointerEvents="box-none">
      {toasts.map((item) => (
        <Animated.View
          key={item.id}
          style={[
            styles.card,
            {
              backgroundColor: theme.card,
              borderColor: theme.border,
              transform: [
                {
                  translateY: item.anim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-80, 0],
                  }),
                },
              ],
              opacity: item.anim,
            },
          ]}
        >
          <TouchableOpacity
            style={styles.cardInner}
            activeOpacity={0.85}
            onPress={() => {
              if (item.roomId) {
                dismissToast(item.id);
                router.push(`/(room)/${item.roomId}` as never);
              } else {
                dismissToast(item.id);
              }
            }}
          >
            {/* Icon */}
            <View style={styles.iconWrap}>
              <ToastIcon kind={item.kind} />
            </View>

            {/* Content */}
            <View style={styles.content}>
              <Text style={[styles.title, { color: theme.text }]}>{item.title}</Text>
              {!!item.body && (
                <Text style={[styles.body, { color: theme.muted }]} numberOfLines={1}>
                  {item.body}
                </Text>
              )}
              {!!item.roomId && (
                <TouchableOpacity
                  onPress={() => {
                    dismissToast(item.id);
                    router.push(`/(room)/${item.roomId}` as never);
                  }}
                  hitSlop={4}
                >
                  <Text style={[styles.openLink, { color: accent.hex }]}>Open</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Dismiss */}
            <TouchableOpacity
              onPress={() => dismissToast(item.id)}
              hitSlop={8}
              style={styles.dismissBtn}
            >
              <X size={18} color={theme.muted} />
            </TouchableOpacity>
          </TouchableOpacity>
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 60,
    left: 16,
    right: 16,
    zIndex: 1000,
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    marginBottom: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 6,
  },
  cardInner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    gap: 10,
  },
  iconWrap: {
    flexShrink: 0,
  },
  content: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
  },
  body: {
    fontSize: 13,
  },
  openLink: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  dismissBtn: {
    flexShrink: 0,
  },
});
