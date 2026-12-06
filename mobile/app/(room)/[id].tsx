import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronLeft, Send } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Message, Room } from '@shared/types';
import { generateShortID } from '@shared/utils/id';
import { useAuth } from '../../context/AuthContext';
import { useWS, useSendWS } from '../../hooks/useWS';
import { send } from '../../services/wsClient';

// ---------------------------------------------------------------------------
// WS payload shapes
// ---------------------------------------------------------------------------

interface RoomStatePayload {
  type: 'ROOM_STATE';
  room: Room;
  messages: Message[];
}

interface ChatMessagePayload {
  type: 'CHAT_MESSAGE';
  message: Message;
}

interface MessageEditPayload {
  type: 'MESSAGE_EDIT' | 'MESSAGE_DELETE' | 'MESSAGE_UPDATED';
  message: Message;
}

interface TypingPayload {
  type: 'TYPING_INDICATOR';
  userId: string;
  userName: string;
  isTyping: boolean;
}

interface RoomEndedPayload {
  type: 'ROOM_ENDED';
  roomId: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// ---------------------------------------------------------------------------
// Message bubble
// ---------------------------------------------------------------------------

interface BubbleProps {
  message: Message;
  isOwn: boolean;
  isDirect: boolean;
  replyMessage: Message | undefined;
  revealedSpoilers: Set<string>;
  onRevealSpoiler: (id: string) => void;
}

function MessageBubble({
  message,
  isOwn,
  isDirect,
  replyMessage,
  revealedSpoilers,
  onRevealSpoiler,
}: BubbleProps) {
  if (message.isDeleted) {
    return (
      <View style={[styles.bubbleRow, isOwn ? styles.ownRow : styles.otherRow]}>
        <View style={[styles.bubble, isOwn ? styles.ownBubble : styles.otherBubble]}>
          <Text style={styles.deletedText}>Message deleted</Text>
        </View>
      </View>
    );
  }

  const isSpoiler = message.isSpoiler && !revealedSpoilers.has(message.id);

  return (
    <View style={[styles.bubbleRow, isOwn ? styles.ownRow : styles.otherRow]}>
      <View style={styles.bubbleWrapper}>
        {/* Sender name for group rooms */}
        {!isDirect && !isOwn && (
          <Text style={styles.senderName}>{message.senderName}</Text>
        )}

        {/* Reply context */}
        {replyMessage && (
          <View style={[styles.replyBox, isOwn ? styles.ownReplyBox : styles.otherReplyBox]}>
            <Text style={styles.replyText} numberOfLines={1}>
              {replyMessage.senderName}: {replyMessage.content}
            </Text>
          </View>
        )}

        {/* Bubble */}
        <View style={[styles.bubble, isOwn ? styles.ownBubble : styles.otherBubble]}>
          {isSpoiler ? (
            <TouchableOpacity onPress={() => onRevealSpoiler(message.id)} activeOpacity={0.7}>
              <Text style={styles.spoilerHidden}>{message.content}</Text>
              <Text style={styles.spoilerLabel}>Tap to reveal</Text>
            </TouchableOpacity>
          ) : (
            <Text style={[styles.messageText, isOwn ? styles.ownText : styles.otherText]}>
              {message.content}
            </Text>
          )}
        </View>

        {/* Timestamp */}
        <Text style={[styles.msgTimestamp, isOwn ? styles.ownTimestamp : styles.otherTimestamp]}>
          {formatTime(message.timestamp)}
          {message.isEdited ? '  edited' : ''}
        </Text>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Main screen
// ---------------------------------------------------------------------------

export default function RoomScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const sendWS = useSendWS();

  const [room, setRoom] = useState<Room | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [typingLabel, setTypingLabel] = useState<string | null>(null);
  const [revealedSpoilers, setRevealedSpoilers] = useState<Set<string>>(new Set());

  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Join room on mount, leave on unmount
  useEffect(() => {
    send({ type: 'JOIN_ROOM', roomId: id });
    return () => {
      send({ type: 'LEAVE_ROOM' });
    };
  }, [id]);

  // ROOM_STATE — hydrate room + messages
  useWS<RoomStatePayload>('ROOM_STATE', useCallback((data) => {
    setRoom(data.room);
    const sorted = [...data.messages].sort((a, b) => a.timestamp - b.timestamp);
    setMessages(sorted);
  }, []));

  // CHAT_MESSAGE — append
  useWS<ChatMessagePayload>('CHAT_MESSAGE', useCallback((data) => {
    if (data.message.roomId !== id) return;
    setMessages((prev) => [...prev, data.message]);
  }, [id]));

  // MESSAGE_EDIT / MESSAGE_DELETE / MESSAGE_UPDATED — patch
  const patchMessage = useCallback((data: MessageEditPayload) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === data.message.id ? data.message : m))
    );
  }, []);
  useWS<MessageEditPayload>('MESSAGE_EDIT', patchMessage);
  useWS<MessageEditPayload>('MESSAGE_DELETE', patchMessage);
  useWS<MessageEditPayload>('MESSAGE_UPDATED', patchMessage);

  // TYPING_INDICATOR
  useWS<TypingPayload>('TYPING_INDICATOR', useCallback((data) => {
    if (data.isTyping) {
      setTypingLabel(`${data.userName} is typing…`);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => setTypingLabel(null), 3000);
    } else {
      setTypingLabel(null);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    }
  }, []));

  // ROOM_ENDED
  useWS<RoomEndedPayload>('ROOM_ENDED', useCallback((data) => {
    if (data.roomId !== id) return;
    Alert.alert('Room ended', 'This room has been ended.', [
      { text: 'OK', onPress: () => router.back() },
    ]);
  }, [id, router]));

  // Clean up typing timer
  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    };
  }, []);

  const handleSend = useCallback(() => {
    const content = inputText.trim();
    if (!content) return;
    sendWS({
      type: 'CHAT_MESSAGE',
      content,
      messageType: 'TEXT',
      id: generateShortID(),
    });
    setInputText('');
  }, [inputText, sendWS]);

  const handleRevealSpoiler = useCallback((msgId: string) => {
    setRevealedSpoilers((prev) => {
      const next = new Set(prev);
      next.add(msgId);
      return next;
    });
  }, []);

  // Build a lookup map for reply-to references
  const messageMap = useRef<Map<string, Message>>(new Map());
  useEffect(() => {
    messageMap.current = new Map(messages.map((m) => [m.id, m]));
  }, [messages]);

  const isDirect = room?.isDirect ?? false;

  const renderMessage = useCallback(
    ({ item }: { item: Message }) => {
      const isOwn = item.senderId === user?.id;
      const replyMessage = item.replyTo ? messageMap.current.get(item.replyTo) : undefined;
      return (
        <MessageBubble
          message={item}
          isOwn={isOwn}
          isDirect={isDirect}
          replyMessage={replyMessage}
          revealedSpoilers={revealedSpoilers}
          onRevealSpoiler={handleRevealSpoiler}
        />
      );
    },
    [user?.id, isDirect, revealedSpoilers, handleRevealSpoiler]
  );

  const memberInfo = room
    ? room.onlineCount != null
      ? `${room.onlineCount} online`
      : room.memberCount != null
      ? `${room.memberCount} members`
      : ''
    : '';

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { paddingBottom: insets.bottom }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={insets.top}
    >
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={8} style={styles.backBtn}>
          <ChevronLeft color="#ffffff" size={24} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerName} numberOfLines={1}>
            {room?.name ?? '…'}
          </Text>
        </View>
        <Text style={styles.memberInfo}>{memberInfo}</Text>
      </View>

      {/* Messages */}
      {room === null ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator color="#007BFF" size="large" />
        </View>
      ) : (
        <FlatList
          // inverted FlatList: pass messages in reverse order so newest is at bottom
          data={[...messages].reverse()}
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          inverted
          contentContainerStyle={styles.messageList}
        />
      )}

      {/* Typing indicator */}
      {typingLabel ? (
        <View style={styles.typingRow}>
          <Text style={styles.typingText}>{typingLabel}</Text>
        </View>
      ) : null}

      {/* Input bar */}
      <View style={styles.inputBar}>
        <TextInput
          style={styles.input}
          value={inputText}
          onChangeText={setInputText}
          placeholder="Message…"
          placeholderTextColor="#64748B"
          multiline
          numberOfLines={4}
          maxLength={2000}
          returnKeyType="default"
        />
        <TouchableOpacity
          onPress={handleSend}
          disabled={inputText.trim().length === 0}
          style={[styles.sendBtn, inputText.trim().length === 0 && styles.sendBtnDisabled]}
          activeOpacity={0.7}
        >
          <Send color={inputText.trim().length === 0 ? '#1B273E' : '#007BFF'} size={22} />
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#0a0f1e',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0B111E',
    borderBottomWidth: 1,
    borderBottomColor: '#1B273E',
    paddingHorizontal: 8,
    paddingBottom: 10,
  },
  backBtn: {
    padding: 6,
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
  },
  headerName: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  memberInfo: {
    color: '#64748B',
    fontSize: 12,
    minWidth: 70,
    textAlign: 'right',
    paddingRight: 8,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  messageList: {
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  bubbleRow: {
    marginVertical: 3,
  },
  ownRow: {
    alignItems: 'flex-end',
  },
  otherRow: {
    alignItems: 'flex-start',
  },
  bubbleWrapper: {
    maxWidth: '75%',
  },
  senderName: {
    color: '#64748B',
    fontSize: 11,
    marginBottom: 2,
    marginLeft: 4,
  },
  replyBox: {
    borderRadius: 6,
    padding: 6,
    marginBottom: 2,
    borderLeftWidth: 3,
  },
  ownReplyBox: {
    backgroundColor: '#1a3a6e',
    borderLeftColor: '#3b82f6',
  },
  otherReplyBox: {
    backgroundColor: '#1a2a3e',
    borderLeftColor: '#64748B',
  },
  replyText: {
    color: '#94a3b8',
    fontSize: 12,
  },
  bubble: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  ownBubble: {
    backgroundColor: '#007BFF',
    borderBottomRightRadius: 4,
  },
  otherBubble: {
    backgroundColor: '#131C2E',
    borderBottomLeftRadius: 4,
  },
  messageText: {
    fontSize: 14,
    lineHeight: 20,
  },
  ownText: {
    color: '#ffffff',
  },
  otherText: {
    color: '#e2e8f0',
  },
  deletedText: {
    color: '#64748B',
    fontSize: 13,
    fontStyle: 'italic',
  },
  spoilerHidden: {
    color: '#1a3a6e',
    fontSize: 14,
    opacity: 0.1,
  },
  spoilerLabel: {
    color: '#94a3b8',
    fontSize: 11,
    textAlign: 'center',
    marginTop: 2,
  },
  msgTimestamp: {
    color: '#64748B',
    fontSize: 10,
    marginTop: 2,
  },
  ownTimestamp: {
    textAlign: 'right',
  },
  otherTimestamp: {
    textAlign: 'left',
  },
  typingRow: {
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  typingText: {
    color: '#64748B',
    fontSize: 12,
    fontStyle: 'italic',
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: '#0B111E',
    borderTopWidth: 1,
    borderTopColor: '#1B273E',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  input: {
    flex: 1,
    color: '#ffffff',
    fontSize: 14,
    maxHeight: 100,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#131C2E',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#1B273E',
    marginRight: 8,
  },
  sendBtn: {
    padding: 8,
  },
  sendBtnDisabled: {
    opacity: 0.4,
  },
});
