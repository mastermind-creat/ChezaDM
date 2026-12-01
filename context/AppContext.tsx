import React, { createContext, useContext, useState, useEffect, ReactNode, useRef, useCallback } from 'react';
import {
  User,
  Room,
  RoomResource,
  Message,
  MessageType,
  RoomType,
  BotType,
  MessageStatus,
  ThemeType,
  PollData,
} from '../types';
import { generateUUID } from '../utils';
import { editChatImage, generateBotResponse, polishDraft } from '../services/geminiService';
import { useNotifications } from './NotificationContext';

export interface OnlineUser {
  id: string;
  name: string;
  avatarUrl: string;
}

interface AppContextType {
  currentUser: User | null;
  currentRoom: Room | null;
  recentRooms: Room[];
  unreadByRoom: Record<string, number>;
  messages: Message[];
  resources: RoomResource[];
  login: (name: string, avatarUrl?: string) => Promise<void>;
  logout: () => void;
  updateUser: (updates: Partial<User>) => Promise<void>;
  createRoom: (type: RoomType) => Promise<void>;
  joinRoom: (roomId: string) => Promise<void>;
  leaveRoom: () => void;
  renameCurrentRoom: (name: string) => Promise<void>;
  sendMessage: (content: string, type?: MessageType, replyTo?: string) => void;
  editMessage: (messageId: string, newContent: string) => void;
  deleteMessage: (messageId: string) => void;
  togglePin: (messageId: string) => void;
  createPoll: (question: string, options: string[]) => void;
  voteOnPoll: (messageId: string, optionId: string) => void;
  addResource: (input: { title: string; url: string; note?: string; announce?: boolean }) => Promise<void>;
  removeResource: (resourceId: string) => Promise<void>;
  addBotToRoom: (botType: BotType) => Promise<void>;
  removeBotFromRoom: (botType: BotType) => Promise<void>;
  triggerBot: (botType: BotType, prompt: string) => Promise<void>;
  polishMessage: (text: string) => Promise<string>;
  editImageWithAI: (image: string, prompt: string) => Promise<void>;
  addReaction: (messageId: string, emoji: string) => void;
  isRoomAdmin: boolean;
  isOnline: boolean;
  wsConnected: boolean;
  onlineUsers: OnlineUser[];
  peers: string[];
  sendTypingSignal: (isTyping: boolean) => void;
  typingUsers: Record<string, string>;
  isConnecting: boolean;
  connectionError: string | null;
  theme: ThemeType;
  setAppTheme: (t: ThemeType) => void;
  chatBg: string;
  setChatBg: (url: string) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider = ({ children }: { children: ReactNode }) => {
  const { notify } = useNotifications();
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [currentRoom, setCurrentRoom] = useState<Room | null>(null);
  const [recentRooms, setRecentRooms] = useState<Room[]>([]);
  const [unreadByRoom, setUnreadByRoom] = useState<Record<string, number>>({});
  const [messages, setMessages] = useState<Message[]>([]);
  const [resources, setResources] = useState<RoomResource[]>([]);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [wsConnected, setWsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeType>('light');
  const [chatBg, setChatBgState] = useState('');
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const currentRoomIdRef = useRef<string | null>(null);
  const currentUserIdRef = useRef<string | null>(null);
  const authTokenRef = useRef<string | null>(null);
  const onlineUsersRef = useRef<OnlineUser[]>([]);

  useEffect(() => {
    currentRoomIdRef.current = currentRoom?.id || null;
  }, [currentRoom?.id]);

  useEffect(() => {
    currentUserIdRef.current = currentUser?.id || null;
  }, [currentUser?.id]);

  useEffect(() => {
    authTokenRef.current = authToken;
  }, [authToken]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      notify({ kind: 'success', title: 'Back online', body: 'Network connection restored.', skipInbox: true });
    };
    const handleOffline = () => {
      setIsOnline(false);
      notify({ kind: 'error', title: 'Connection lost', body: 'You appear to be offline.', skipInbox: true });
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [notify]);

  const sendWs = useCallback((payload: unknown) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const connectWebSocket = useCallback(
    (token: string) => {
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'AUTH', token }));
      };

      ws.onmessage = (event) => {
        let data: any;
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }

        switch (data.type) {
          case 'AUTH_OK': {
            setWsConnected(true);
            if (currentRoomIdRef.current) {
              ws.send(JSON.stringify({ type: 'JOIN_ROOM', roomId: currentRoomIdRef.current }));
            }
            break;
          }
          case 'ROOM_STATE': {
            if (data.room) {
              setCurrentRoom(data.room);
              setUnreadByRoom((prev) => {
                if (!prev[data.room.id]) return prev;
                const next = { ...prev };
                delete next[data.room.id];
                return next;
              });
            }
            if (Array.isArray(data.messages)) setMessages(data.messages);
            if (Array.isArray(data.resources)) setResources(data.resources);
            if (Array.isArray(data.onlineUsers)) {
              onlineUsersRef.current = data.onlineUsers;
              setOnlineUsers(data.onlineUsers);
            }
            setIsConnecting(false);
            break;
          }
          case 'ROOM_UPDATED': {
            if (data.room && data.room.id === currentRoomIdRef.current) {
              setCurrentRoom(data.room);
            }
            if (data.room) {
              setRecentRooms((prev) => prev.map((r) => (r.id === data.room.id ? data.room : r)));
            }
            break;
          }
          case 'PRESENCE_UPDATE': {
            if (data.roomId === currentRoomIdRef.current && Array.isArray(data.onlineUsers)) {
              const prevIds = new Set(onlineUsersRef.current.map((u) => u.id));
              const nextUsers = data.onlineUsers as OnlineUser[];
              for (const user of nextUsers) {
                if (!prevIds.has(user.id) && user.id !== currentUserIdRef.current) {
                  notify({
                    kind: 'presence',
                    title: `${user.name} joined`,
                    body: `Active in room ${data.roomId}`,
                    roomId: data.roomId,
                    silent: true,
                  });
                }
              }
              onlineUsersRef.current = nextUsers;
              setOnlineUsers(nextUsers);
            }
            break;
          }
          case 'BOTS_UPDATED': {
            if (data.roomId === currentRoomIdRef.current && Array.isArray(data.activeBots)) {
              setCurrentRoom((prev) => (prev ? { ...prev, activeBots: data.activeBots } : prev));
            }
            break;
          }
          case 'CHAT_MESSAGE': {
            const msg = data.message as Message;
            if (!msg || msg.roomId !== currentRoomIdRef.current) return;
            setMessages((prev) => {
              const idx = prev.findIndex((m) => m.id === msg.id);
              if (idx !== -1) {
                const next = [...prev];
                next[idx] = msg;
                return next;
              }
              return [...prev, msg];
            });

            if (msg.senderId !== currentUserIdRef.current && document.hidden) {
              notify({
                kind: msg.isBot ? 'bot' : 'message',
                title: msg.senderName,
                body: msg.type === MessageType.TEXT ? msg.content : `Sent ${msg.type.toLowerCase()}`,
                roomId: msg.roomId,
              });
            }
            break;
          }
          case 'ROOM_NOTIFICATION': {
            const { roomId, roomName, message } = data;
            if (!roomId || !message) return;
            setUnreadByRoom((prev) => ({
              ...prev,
              [roomId]: (prev[roomId] || 0) + 1,
            }));
            const preview =
              message.type === MessageType.TEXT
                ? message.content
                : message.type === MessageType.POLL
                  ? 'Created a poll'
                  : `Shared ${String(message.type || 'media').toLowerCase()}`;
            notify({
              kind: message.isBot ? 'bot' : 'message',
              title: `${message.senderName} · ${roomName || roomId}`,
              body: preview,
              roomId,
            });
            break;
          }
          case 'MESSAGE_EDIT':
          case 'MESSAGE_DELETE':
          case 'MESSAGE_PIN':
          case 'POLL_VOTE': {
            const updated = data.message as Message;
            if (!updated || updated.roomId !== currentRoomIdRef.current) return;
            setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
            break;
          }
          case 'RESOURCE_ADDED': {
            if (data.roomId === currentRoomIdRef.current && data.resource) {
              setResources((prev) =>
                prev.some((r) => r.id === data.resource.id) ? prev : [data.resource, ...prev]
              );
            }
            break;
          }
          case 'RESOURCE_DELETED': {
            if (data.roomId === currentRoomIdRef.current && data.resourceId) {
              setResources((prev) => prev.filter((r) => r.id !== data.resourceId));
            }
            break;
          }
          case 'REACTION': {
            const { messageId, reactions } = data;
            setMessages((prev) =>
              prev.map((m) => (m.id === messageId ? { ...m, reactions: reactions || {} } : m))
            );
            break;
          }
          case 'TYPING_INDICATOR': {
            const { userId, userName, isTyping } = data;
            setTypingUsers((prev) => {
              const next = { ...prev };
              if (isTyping) next[userId] = userName;
              else delete next[userId];
              return next;
            });
            break;
          }
          case 'ERROR': {
            if (data.error) {
              setConnectionError(data.error);
              notify({ kind: 'error', title: 'Connection issue', body: data.error });
            }
            setIsConnecting(false);
            break;
          }
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (authTokenRef.current === token) {
          reconnectTimerRef.current = window.setTimeout(() => {
            if (authTokenRef.current === token) {
              connectWebSocket(token);
            }
          }, 2000);
        }
      };
    },
    [notify]
  );

  useEffect(() => {
    if (!authToken) {
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
      setWsConnected(false);
      return;
    }

    connectWebSocket(authToken);

    return () => {
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [authToken, connectWebSocket]);

  const fetchRecentRooms = useCallback(async (token: string) => {
    try {
      const res = await fetch('/api/rooms', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setRecentRooms(data.rooms || []);
      }
    } catch {
      // ignore transient errors
    }
  }, []);

  const login = async (name: string, avatarUrl?: string) => {
    setIsConnecting(true);
    setConnectionError(null);
    try {
      const res = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, avatarUrl }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to sign in');
      }
      setAuthToken(data.token);
      setCurrentUser(data.user);
      if (data.theme) setTheme(data.theme);
      if (typeof data.chatBg === 'string') setChatBgState(data.chatBg);
      await fetchRecentRooms(data.token);
      notify({
        kind: 'success',
        title: `Welcome, ${data.user.name}`,
        body: 'Session ready. Create or join a room to start chatting.',
        skipInbox: true,
      });
    } catch (err: any) {
      const msg = err?.message || 'Unable to connect to server';
      setConnectionError(msg);
      notify({ kind: 'error', title: 'Sign-in failed', body: msg, skipInbox: true });
    } finally {
      setIsConnecting(false);
    }
  };

  const logout = () => {
    setAuthToken(null);
    setCurrentUser(null);
    setCurrentRoom(null);
    setRecentRooms([]);
    setUnreadByRoom({});
    setMessages([]);
    setResources([]);
    onlineUsersRef.current = [];
    setOnlineUsers([]);
    setTypingUsers({});
    setConnectionError(null);
  };

  const updateUser = async (updates: Partial<User>) => {
    if (!authToken || !currentUser) return;
    const optimistic = { ...currentUser, ...updates };
    setCurrentUser(optimistic);
    try {
      const res = await fetch('/api/users/me', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(updates),
      });
      if (res.ok) {
        const data = await res.json();
        setCurrentUser(data.user);
      } else {
        const errData = await res.json().catch(() => ({}));
        notify({ kind: 'error', title: 'Profile update failed', body: errData.error || 'Could not save changes' });
      }
    } catch {
      notify({ kind: 'error', title: 'Profile update failed', body: 'Network error saving changes' });
    }
  };

  const setAppTheme = (t: ThemeType) => {
    setTheme(t);
    if (authToken) {
      fetch('/api/users/me', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ theme: t }),
      }).catch(() => {});
    }
  };

  const setChatBg = (url: string) => {
    setChatBgState(url);
    if (authToken) {
      fetch('/api/users/me', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ chatBg: url }),
      }).catch(() => {});
    }
  };

  const createRoom = async (type: RoomType) => {
    if (!authToken) return;
    setIsConnecting(true);
    setConnectionError(null);
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ type }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not create room');
      }
      setCurrentRoom(data.room);
      setMessages(data.messages || []);
      setResources([]);
      setRecentRooms((prev) => [data.room, ...prev.filter((r) => r.id !== data.room.id)]);
      sendWs({ type: 'JOIN_ROOM', roomId: data.room.id });
      notify({
        kind: 'success',
        title: `${data.room.name} created`,
        body: `Invite code: ${data.room.id}`,
        roomId: data.room.id,
        skipInbox: true,
      });
    } catch (err: any) {
      const msg = err?.message || 'Could not create room';
      setConnectionError(msg);
      notify({ kind: 'error', title: 'Room error', body: msg });
    } finally {
      setIsConnecting(false);
    }
  };

  const joinRoom = async (roomId: string) => {
    if (!authToken) return;
    const cleanId = roomId.trim().toUpperCase();
    if (!cleanId) return;

    setIsConnecting(true);
    setConnectionError(null);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(cleanId)}/join`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Room not found');
      }
      setCurrentRoom(data.room);
      setMessages(data.messages || []);
      setResources(data.resources || []);
      setUnreadByRoom((prev) => {
        if (!prev[data.room.id]) return prev;
        const next = { ...prev };
        delete next[data.room.id];
        return next;
      });
      setRecentRooms((prev) => [data.room, ...prev.filter((r) => r.id !== data.room.id)]);
      sendWs({ type: 'JOIN_ROOM', roomId: data.room.id });
    } catch (err: any) {
      const msg = err?.message || 'Could not find room. Check the code.';
      setConnectionError(msg);
      notify({ kind: 'error', title: 'Unable to join room', body: msg, skipInbox: true });
    } finally {
      setIsConnecting(false);
    }
  };

  const leaveRoom = () => {
    sendWs({ type: 'LEAVE_ROOM' });
    setCurrentRoom(null);
    setMessages([]);
    setResources([]);
    onlineUsersRef.current = [];
    setOnlineUsers([]);
    setTypingUsers({});
    setIsConnecting(false);
    if (authToken) {
      fetchRecentRooms(authToken);
    }
  };

  const renameCurrentRoom = async (name: string) => {
    if (!authToken || !currentRoom || !name.trim()) return;
    const res = await fetch(`/api/rooms/${encodeURIComponent(currentRoom.id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ name: name.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Unable to rename room');
    }
    setCurrentRoom(data.room);
    setRecentRooms((prev) => prev.map((r) => (r.id === data.room.id ? data.room : r)));
    notify({ kind: 'success', title: 'Room renamed', body: `Updated to "${data.room.name}"`, skipInbox: true });
  };

  const sendMessage = (content: string, type: MessageType = MessageType.TEXT, replyTo?: string) => {
    if (!currentUser || !currentRoom || !content.trim()) return;
    const id = generateUUID();
    const optimisticMsg: Message = {
      id,
      roomId: currentRoom.id,
      senderId: currentUser.id,
      senderName: currentUser.name,
      content,
      timestamp: Date.now(),
      type,
      status: MessageStatus.SENT,
      reactions: {},
      replyTo,
    };

    setMessages((prev) => (prev.some((m) => m.id === id) ? prev : [...prev, optimisticMsg]));
    sendWs({
      type: 'CHAT_MESSAGE',
      id,
      content,
      messageType: type,
      replyTo,
    });
  };

  const editMessage = (id: string, content: string) => {
    if (!content.trim()) return;
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, content, isEdited: true } : m)));
    sendWs({ type: 'MESSAGE_EDIT', messageId: id, content });
  };

  const deleteMessage = (delId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === delId ? { ...m, content: 'This message was deleted', isDeleted: true, isPinned: false } : m
      )
    );
    sendWs({ type: 'MESSAGE_DELETE', messageId: delId });
  };

  const togglePin = (messageId: string) => {
    sendWs({ type: 'MESSAGE_PIN', messageId });
  };

  const createPoll = (question: string, options: string[]) => {
    const cleanQuestion = question.trim();
    const cleanOptions = options.map((o) => o.trim()).filter(Boolean);
    if (!cleanQuestion || cleanOptions.length < 2) return;
    const payload: PollData = {
      question: cleanQuestion,
      options: cleanOptions.map((text, idx) => ({
        id: `opt-${idx}-${Date.now()}`,
        text,
        votes: [],
      })),
    };
    sendMessage(JSON.stringify(payload), MessageType.POLL);
  };

  const voteOnPoll = (messageId: string, optionId: string) => {
    sendWs({ type: 'POLL_VOTE', messageId, optionId });
  };

  const addResource = async (input: {
    title: string;
    url: string;
    note?: string;
    announce?: boolean;
  }) => {
    if (!authToken || !currentRoom) return;
    const res = await fetch(`/api/rooms/${encodeURIComponent(currentRoom.id)}/resources`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        title: input.title,
        url: input.url,
        note: input.note,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to share resource');
    }
    setResources((prev) =>
      prev.some((r) => r.id === data.resource.id) ? prev : [data.resource, ...prev]
    );
    if (input.announce) {
      sendMessage(
        `Shared resource: ${data.resource.title}\n${data.resource.url}${
          data.resource.note ? `\n${data.resource.note}` : ''
        }`,
        MessageType.TEXT
      );
    }
    notify({
      kind: 'success',
      title: 'Resource saved',
      body: `${data.resource.title} added to room vault.`,
      skipInbox: true,
    });
  };

  const removeResource = async (resourceId: string) => {
    if (!authToken || !currentRoom) return;
    const res = await fetch(
      `/api/rooms/${encodeURIComponent(currentRoom.id)}/resources/${encodeURIComponent(resourceId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      }
    );
    if (res.ok) {
      setResources((prev) => prev.filter((r) => r.id !== resourceId));
    }
  };

  const addReaction = (messageId: string, emoji: string) => {
    if (!currentUser) return;
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId) return msg;
        const reactions = { ...(msg.reactions || {}) };
        const currentUsers = reactions[emoji] || [];
        reactions[emoji] = currentUsers.includes(currentUser.id)
          ? currentUsers.filter((id) => id !== currentUser.id)
          : [...currentUsers, currentUser.id];
        if (reactions[emoji].length === 0) delete reactions[emoji];
        return { ...msg, reactions };
      })
    );
    sendWs({ type: 'REACTION', messageId, emoji });
  };

  const updateRoomBotsOnServer = async (nextBots: BotType[]) => {
    if (!authToken || !currentRoom) return;
    setCurrentRoom({ ...currentRoom, activeBots: nextBots });
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(currentRoom.id)}/bots`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ activeBots: nextBots }),
      });
      if (res.ok) {
        const data = await res.json();
        setCurrentRoom(data.room);
      }
    } catch {
      notify({ kind: 'error', title: 'Bot update failed', body: 'Could not update assistants.' });
    }
  };

  const addBotToRoom = async (botType: BotType) => {
    if (!currentRoom) return;
    if (currentRoom.activeBots.includes(botType)) return;
    await updateRoomBotsOnServer([...currentRoom.activeBots, botType]);
  };

  const removeBotFromRoom = async (botType: BotType) => {
    if (!currentRoom) return;
    await updateRoomBotsOnServer(currentRoom.activeBots.filter((b) => b !== botType));
  };

  const triggerBot = async (botType: BotType, prompt: string) => {
    if (!authToken || !currentRoom) return;
    const msg = await generateBotResponse(authToken, currentRoom.id, botType, prompt);
    if (msg) {
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    }
  };

  const polishMessage = async (text: string): Promise<string> => {
    if (!authToken) return text;
    return polishDraft(authToken, text);
  };

  const editImageWithAI = async (image: string, prompt: string) => {
    if (!authToken || !currentRoom) return;
    const edited = await editChatImage(authToken, currentRoom.id, image, prompt);
    if (edited) {
      sendMessage(edited, MessageType.IMAGE);
      notify({
        kind: 'bot',
        title: 'Image updated',
        body: 'Edited image shared to the room.',
        roomId: currentRoom.id,
        skipInbox: true,
      });
    }
  };

  const sendTypingSignal = (isTyping: boolean) => {
    if (!currentUser || !currentRoom) return;
    sendWs({ type: 'TYPING_INDICATOR', isTyping });
  };

  const isRoomAdmin = !!(currentUser && currentRoom && currentRoom.adminIds.includes(currentUser.id));
  const peers = onlineUsers.filter((u) => u.id !== currentUser?.id).map((u) => u.id);

  return (
    <AppContext.Provider
      value={{
        currentUser,
        currentRoom,
        recentRooms,
        unreadByRoom,
        messages,
        resources,
        login,
        logout,
        updateUser,
        createRoom,
        joinRoom,
        leaveRoom,
        renameCurrentRoom,
        sendMessage,
        editMessage,
        deleteMessage,
        togglePin,
        createPoll,
        voteOnPoll,
        addResource,
        removeResource,
        addBotToRoom,
        removeBotFromRoom,
        triggerBot,
        polishMessage,
        editImageWithAI,
        addReaction,
        isRoomAdmin,
        isOnline,
        wsConnected,
        onlineUsers,
        peers,
        sendTypingSignal,
        typingUsers,
        isConnecting,
        connectionError,
        theme,
        setAppTheme,
        chatBg,
        setChatBg,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used within AppProvider');
  return context;
};
