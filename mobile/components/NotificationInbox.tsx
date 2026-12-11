import React from 'react';
import {
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Info,
  MessageSquare,
  Users,
  X,
} from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { useNotifications, type MobileNotification } from '../context/NotificationContext';

interface Props {
  visible: boolean;
  onClose: () => void;
}

function relativeTime(ts: number): string {
  const diff = Math.floor((Date.now() - ts) / 1000);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return 'Yesterday';
}

function KindIcon({ kind }: { kind: MobileNotification['kind'] }) {
  const size = 20;
  switch (kind) {
    case 'message':
      return <MessageSquare size={size} color="#007BFF" />;
    case 'presence':
      return <Users size={size} color="#10B981" />;
    case 'bot':
      return <Bot size={size} color="#8B5CF6" />;
    case 'success':
      return <CheckCircle2 size={size} color="#10B981" />;
    case 'error':
      return <AlertCircle size={size} color="#E11D48" />;
    case 'info':
    default:
      return <Info size={size} color="#64748B" />;
  }
}

export default function NotificationInbox({ visible, onClose }: Props) {
  const { theme, accent } = useTheme();
  const { notifications, markAllRead, markRead, clearAll, unreadCount } = useNotifications();
  const router = useRouter();

  function handleRowPress(item: MobileNotification) {
    markRead(item.id);
    if (item.roomId) {
      onClose();
      router.push(`/(room)/${item.roomId}` as never);
    }
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      {/* Backdrop tap area */}
      <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />

      {/* Sheet */}
      <View
        style={[
          styles.sheet,
          { backgroundColor: theme.card },
        ]}
      >
        {/* Handle bar */}
        <View style={[styles.handle, { backgroundColor: theme.border }]} />

        {/* Header */}
        <View style={styles.sheetHeader}>
          <View style={styles.titleRow}>
            <Text style={[styles.title, { color: theme.text }]}>Notifications</Text>
            {unreadCount > 0 && (
              <View style={[styles.unreadBadge, { backgroundColor: '#E11D48' }]}>
                <Text style={styles.unreadBadgeText}>
                  {unreadCount > 99 ? '99+' : unreadCount}
                </Text>
              </View>
            )}
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity onPress={markAllRead} hitSlop={8}>
              <Text style={{ color: accent.hex, fontSize: 13, fontWeight: '600' }}>
                Mark all read
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={clearAll} hitSlop={8}>
              <Text style={{ color: theme.muted, fontSize: 13 }}>Clear</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <X size={20} color={theme.muted} />
            </TouchableOpacity>
          </View>
        </View>

        {/* List */}
        <FlatList
          data={notifications}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.row}
              onPress={() => handleRowPress(item)}
              activeOpacity={0.75}
            >
              {/* Unread accent bar */}
              {!item.read && (
                <View style={[styles.unreadBar, { backgroundColor: accent.hex }]} />
              )}
              {/* Icon */}
              <View style={styles.iconWrap}>
                <KindIcon kind={item.kind} />
              </View>
              {/* Content */}
              <View style={styles.rowContent}>
                <Text style={[styles.rowTitle, { color: theme.text }]}>{item.title}</Text>
                <Text style={[styles.rowBody, { color: theme.muted }]} numberOfLines={2}>
                  {item.body}
                </Text>
                <Text style={[styles.rowTime, { color: theme.muted }]}>
                  {relativeTime(item.timestamp)}
                </Text>
              </View>
            </TouchableOpacity>
          )}
          ItemSeparatorComponent={() => (
            <View style={[styles.separator, { backgroundColor: theme.border }]} />
          )}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Info size={36} color={theme.muted} />
              <Text style={[styles.emptyText, { color: theme.muted }]}>No notifications yet</Text>
            </View>
          }
          contentContainerStyle={notifications.length === 0 ? styles.emptyContent : undefined}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
  },
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: '82%',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 4,
  },
  sheetHeader: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  unreadBadge: {
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
    minWidth: 20,
    alignItems: 'center',
  },
  unreadBadgeText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  unreadBar: {
    width: 3,
    borderRadius: 2,
    alignSelf: 'stretch',
    marginRight: 10,
  },
  iconWrap: {
    marginRight: 12,
  },
  rowContent: {
    flex: 1,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 2,
  },
  rowBody: {
    fontSize: 13,
    marginBottom: 2,
  },
  rowTime: {
    fontSize: 11,
  },
  separator: {
    height: 1,
    marginLeft: 60,
  },
  emptyContent: {
    flexGrow: 1,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 60,
    gap: 12,
  },
  emptyText: {
    fontSize: 15,
  },
});
