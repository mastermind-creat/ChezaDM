import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Bot,
  FileText,
  Globe,
  Shield,
  Smile,
  X as XIcon,
} from 'lucide-react-native';
import type { Room } from '@shared/types';
import { BotType } from '@shared/types';
import { getApiBase } from '@shared/services/apiClient';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export interface BotControlSheetProps {
  visible: boolean;
  room: Room;
  onClose: () => void;
  onBotsUpdated?: (activeBots: BotType[]) => void;
}

interface BotDef {
  type: BotType;
  name: string;
  description: string;
  color: string;
}

const BOT_DEFS: BotDef[] = [
  {
    type: BotType.MODERATOR,
    name: 'Linda (Mod)',
    description: 'Filters offensive content.',
    color: '#3B82F6',
  },
  {
    type: BotType.TRANSLATOR,
    name: 'Mtafsiri',
    description: 'Sheng & Swahili translator.',
    color: '#14B8A6',
  },
  {
    type: BotType.MEME,
    name: 'Cheka',
    description: 'Kenyan humor & banter.',
    color: '#F59E0B',
  },
  {
    type: BotType.SUMMARY,
    name: 'Recap',
    description: 'Summarizes recent chat.',
    color: '#8B5CF6',
  },
  {
    type: BotType.HELPER,
    name: 'Rafiki',
    description: 'Smart search assistant.',
    color: '#10B981',
  },
];

function BotIcon({ type, color, size }: { type: BotType; color: string; size: number }) {
  switch (type) {
    case BotType.MODERATOR:
      return <Shield color={color} size={size} />;
    case BotType.TRANSLATOR:
      return <Globe color={color} size={size} />;
    case BotType.MEME:
      return <Smile color={color} size={size} />;
    case BotType.SUMMARY:
      return <FileText color={color} size={size} />;
    case BotType.HELPER:
    default:
      return <Bot color={color} size={size} />;
  }
}

export default function BotControlSheet({
  visible,
  room,
  onClose,
  onBotsUpdated,
}: BotControlSheetProps) {
  const { token } = useAuth();
  const { theme, accent } = useTheme();

  // Track which bots are being toggled (loading state)
  const [pending, setPending] = useState<Set<BotType>>(new Set());

  const activeBots: BotType[] = room.activeBots ?? [];

  async function toggleBot(botType: BotType) {
    if (pending.has(botType)) return;
    setPending((prev) => new Set(prev).add(botType));

    const isActive = activeBots.includes(botType);
    const newBots = isActive
      ? activeBots.filter((b) => b !== botType)
      : [...activeBots, botType];

    try {
      const base = getApiBase() || process.env.EXPO_PUBLIC_API_URL || '';
      const res = await fetch(`${base}/api/rooms/${room.id}/bots`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ activeBots: newBots }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        Alert.alert('AI Assistants', data?.error || 'Could not update assistants.');
        return;
      }
      onBotsUpdated?.(data?.room?.activeBots ?? newBots);
    } catch {
      Alert.alert('AI Assistants', 'Network error updating assistants.');
    } finally {
      setPending((prev) => {
        const next = new Set(prev);
        next.delete(botType);
        return next;
      });
    }
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <TouchableOpacity
        style={styles.backdrop}
        activeOpacity={1}
        onPress={onClose}
      />
      <View
        style={[
          styles.sheet,
          { backgroundColor: theme.card, borderTopColor: theme.border },
        ]}
      >
        {/* Handle */}
        <View style={[styles.handle, { backgroundColor: theme.border }]} />

        {/* Header */}
        <View style={styles.headerRow}>
          <View style={styles.headerText}>
            <Text style={[styles.title, { color: theme.text }]}>AI Assistants</Text>
            <Text style={[styles.subtitle, { color: theme.muted }]}>
              Enable assistants for translation, moderation, summaries, or quick answers.
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.closeBtn, { backgroundColor: theme.border }]}
            onPress={onClose}
            hitSlop={8}
          >
            <XIcon color={theme.text} size={18} />
          </TouchableOpacity>
        </View>

        {/* Bot list */}
        <ScrollView
          style={styles.list}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        >
          {BOT_DEFS.map((bot) => {
            const isActive = activeBots.includes(bot.type);
            const isLoading = pending.has(bot.type);

            return (
              <View
                key={bot.type}
                style={[
                  styles.botRow,
                  { backgroundColor: theme.bg, borderColor: theme.border },
                ]}
              >
                {/* Icon circle */}
                <View
                  style={[
                    styles.iconCircle,
                    { backgroundColor: `${bot.color}1A` }, // 10% opacity background
                  ]}
                >
                  <BotIcon type={bot.type} color={bot.color} size={20} />
                </View>

                {/* Name + description */}
                <View style={styles.botInfo}>
                  <Text style={[styles.botName, { color: theme.text }]}>{bot.name}</Text>
                  <Text
                    style={[styles.botDesc, { color: theme.muted }]}
                    numberOfLines={1}
                  >
                    {bot.description}
                  </Text>
                </View>

                {/* Toggle button */}
                <TouchableOpacity
                  style={[
                    styles.toggleBtn,
                    isActive
                      ? { backgroundColor: 'rgba(239,68,68,0.12)', borderColor: 'rgba(239,68,68,0.3)', borderWidth: 1 }
                      : { backgroundColor: accent.hex },
                  ]}
                  onPress={() => toggleBot(bot.type)}
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <ActivityIndicator
                      size="small"
                      color={isActive ? '#EF4444' : '#fff'}
                    />
                  ) : (
                    <Text
                      style={[
                        styles.toggleBtnText,
                        { color: isActive ? '#EF4444' : '#fff' },
                      ]}
                    >
                      {isActive ? 'Remove' : 'Add'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    maxHeight: '80%',
    paddingBottom: 24,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginVertical: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingBottom: 16,
    gap: 12,
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 2,
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 16,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 16,
    gap: 8,
    paddingBottom: 8,
  },
  botRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  botInfo: {
    flex: 1,
    minWidth: 0,
  },
  botName: {
    fontSize: 14,
    fontWeight: '600',
  },
  botDesc: {
    fontSize: 12,
    marginTop: 1,
  },
  toggleBtn: {
    minWidth: 70,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  toggleBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
