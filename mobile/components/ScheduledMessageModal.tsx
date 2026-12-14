import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { CalendarClock, Clock, Trash2, X, Zap } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ScheduledMessage } from '@shared/types';
import { useTheme } from '../context/ThemeContext';
import { getApiBase } from '@shared/services/apiClient';

export interface ScheduledMessageModalProps {
  visible: boolean;
  roomId: string;
  roomName: string;
  isDirect: boolean;
  recipient?: { id: string; name: string };
  /** Draft to schedule. Empty content = manage-only mode (list + cancel). */
  content: string;
  replyTo?: string;
  expiresInSec?: number;
  isSpoiler?: boolean;
  token: string | null;
  onClose: () => void;
  onScheduled: () => void;
}

type Mode = 'SCHEDULED' | 'WHEN_ONLINE';

function presetTimes(): Array<{ id: string; label: string; value: number }> {
  const now = Date.now();
  const tomorrow9 = new Date();
  tomorrow9.setDate(tomorrow9.getDate() + 1);
  tomorrow9.setHours(9, 0, 0, 0);
  const max = now + 30 * 24 * 60 * 60 * 1000;
  return [
    { id: '1h', label: 'In 1 hour', value: now + 60 * 60 * 1000 },
    { id: 'tomorrow', label: 'Tomorrow 9:00', value: Math.min(tomorrow9.getTime(), max) },
    { id: '3d', label: 'In 3 days', value: now + 3 * 24 * 60 * 60 * 1000 },
    { id: '7d', label: 'In 7 days', value: Math.min(now + 7 * 24 * 60 * 60 * 1000, max) },
  ].filter((p) => p.value >= now + 60_000);
}

export default function ScheduledMessageModal({
  visible,
  roomId,
  roomName,
  isDirect,
  recipient,
  content,
  replyTo,
  expiresInSec,
  isSpoiler,
  token,
  onClose,
  onScheduled,
}: ScheduledMessageModalProps) {
  const insets = useSafeAreaInsets();
  const { theme, accent } = useTheme();

  const [mode, setMode] = useState<Mode>('SCHEDULED');
  const [presets] = useState(presetTimes);
  const [selectedPreset, setSelectedPreset] = useState(presets[1]?.id ?? presets[0]?.id);
  const [customMinutes, setCustomMinutes] = useState('');
  const [items, setItems] = useState<ScheduledMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const baseUrl = getApiBase();
  const hasContent = content.trim().length > 0;

  const loadItems = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch(`${baseUrl}/api/rooms/${encodeURIComponent(roomId)}/scheduled-messages`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        items?: ScheduledMessage[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Unable to load scheduled messages.');
      setItems(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load scheduled messages.');
    } finally {
      setLoading(false);
    }
  }, [baseUrl, roomId, token]);

  useEffect(() => {
    if (visible) {
      setError('');
      setMode('SCHEDULED');
      loadItems();
    }
  }, [visible, loadItems]);

  const resolveSendAt = (): number | null => {
    const custom = Number(customMinutes);
    if (Number.isFinite(custom) && custom > 0) {
      return Date.now() + Math.round(custom * 60_000);
    }
    const preset = presets.find((p) => p.id === selectedPreset);
    return preset ? preset.value : null;
  };

  const handleSchedule = async () => {
    if (!token || saving) return;
    setError('');
    setSaving(true);
    try {
      const sendAt = mode === 'SCHEDULED' ? resolveSendAt() : undefined;
      if (mode === 'SCHEDULED' && (!sendAt || sendAt < Date.now() + 60_000)) {
        throw new Error('Choose a send time at least 1 minute from now.');
      }
      const res = await fetch(`${baseUrl}/api/rooms/${encodeURIComponent(roomId)}/scheduled-messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          content,
          mode,
          sendAt,
          sendWhenOnlineUserId: mode === 'WHEN_ONLINE' ? recipient?.id : undefined,
          replyTo,
          expiresInSec,
          isSpoiler,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Unable to schedule this message.');
      onScheduled();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to schedule this message.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async (item: ScheduledMessage) => {
    if (!token) return;
    setError('');
    setCancellingId(item.id);
    try {
      const res = await fetch(
        `${baseUrl}/api/rooms/${encodeURIComponent(roomId)}/scheduled-messages/${encodeURIComponent(item.id)}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Unable to cancel this message.');
      setItems((prev) => prev.filter((scheduled) => scheduled.id !== item.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel this message.');
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
      <View
        style={[
          styles.sheet,
          { paddingBottom: insets.bottom + 16, backgroundColor: theme.card },
        ]}
      >
        <View style={[styles.handle, { backgroundColor: theme.border }]} />
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <View style={[styles.headerIcon, { backgroundColor: accent.hex + '22' }]}>
            <CalendarClock color={accent.hex} size={20} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: theme.text }]}>
              {hasContent ? 'Schedule message' : 'Scheduled messages'}
            </Text>
            <Text style={[styles.subtitle, { color: theme.muted }]} numberOfLines={1}>
              To {roomName}
            </Text>
          </View>
          <TouchableOpacity onPress={onClose} hitSlop={8}>
            <X color={theme.muted} size={20} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          {hasContent ? (
            <>
              <View style={[styles.previewBox, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                <Text style={[styles.previewLabel, { color: theme.muted }]}>MESSAGE PREVIEW</Text>
                <Text style={[styles.previewText, { color: theme.text }]} numberOfLines={5}>
                  {content}
                </Text>
              </View>

              <View style={styles.modeRow}>
                <TouchableOpacity
                  style={[
                    styles.modeBtn,
                    {
                      borderColor: mode === 'SCHEDULED' ? accent.hex : theme.border,
                      backgroundColor: mode === 'SCHEDULED' ? accent.hex + '1A' : theme.bg,
                    },
                  ]}
                  onPress={() => setMode('SCHEDULED')}
                  activeOpacity={0.8}
                >
                  <Clock color={mode === 'SCHEDULED' ? accent.hex : theme.muted} size={18} />
                  <View>
                    <Text style={[styles.modeTitle, { color: theme.text }]}>Choose a time</Text>
                    <Text style={[styles.modeSub, { color: theme.muted }]}>
                      Send automatically later
                    </Text>
                  </View>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.modeBtn,
                    {
                      borderColor: mode === 'WHEN_ONLINE' ? '#10B981' : theme.border,
                      backgroundColor: mode === 'WHEN_ONLINE' ? '#10B9811A' : theme.bg,
                      opacity: isDirect && recipient ? 1 : 0.45,
                    },
                  ]}
                  disabled={!isDirect || !recipient}
                  onPress={() => setMode('WHEN_ONLINE')}
                  activeOpacity={0.8}
                >
                  <Zap color={mode === 'WHEN_ONLINE' ? '#10B981' : theme.muted} size={18} />
                  <View>
                    <Text style={[styles.modeTitle, { color: theme.text }]}>When online</Text>
                    <Text style={[styles.modeSub, { color: theme.muted }]}>
                      {recipient ? `Send when ${recipient.name} is online` : 'Direct chats only'}
                    </Text>
                  </View>
                </TouchableOpacity>
              </View>

              {mode === 'SCHEDULED' && (
                <View>
                  <Text style={[styles.fieldLabel, { color: theme.text }]}>Send time</Text>
                  <View style={styles.presetRow}>
                    {presets.map((preset) => {
                      const active = selectedPreset === preset.id && !customMinutes;
                      return (
                        <TouchableOpacity
                          key={preset.id}
                          style={[
                            styles.presetChip,
                            {
                              backgroundColor: active ? accent.hex : theme.bg,
                              borderColor: active ? accent.hex : theme.border,
                            },
                          ]}
                          onPress={() => {
                            setSelectedPreset(preset.id);
                            setCustomMinutes('');
                          }}
                          activeOpacity={0.8}
                        >
                          <Text style={[styles.presetText, { color: active ? '#ffffff' : theme.text }]}>
                            {preset.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <TextInput
                    style={[
                      styles.customInput,
                      { color: theme.text, backgroundColor: theme.bg, borderColor: theme.border },
                    ]}
                    placeholder="…or in minutes (e.g. 45)"
                    placeholderTextColor={theme.muted}
                    value={customMinutes}
                    onChangeText={(v) => setCustomMinutes(v.replace(/[^0-9.]/g, ''))}
                    keyboardType="decimal-pad"
                    returnKeyType="done"
                  />
                  <Text style={[styles.hint, { color: theme.muted }]}>
                    Choose a time from 1 minute to 30 days from now.
                  </Text>
                </View>
              )}

              {!!error && <Text style={styles.errorText}>{error}</Text>}

              <TouchableOpacity
                style={[
                  styles.scheduleBtn,
                  {
                    backgroundColor: mode === 'SCHEDULED' ? accent.hex : '#10B981',
                    opacity: saving ? 0.6 : 1,
                  },
                ]}
                onPress={handleSchedule}
                disabled={saving}
                activeOpacity={0.85}
              >
                {saving ? (
                  <ActivityIndicator color="#ffffff" size="small" />
                ) : mode === 'SCHEDULED' ? (
                  <CalendarClock color="#ffffff" size={17} />
                ) : (
                  <Zap color="#ffffff" size={17} />
                )}
                <Text style={styles.scheduleBtnText}>
                  {saving
                    ? 'Scheduling…'
                    : mode === 'SCHEDULED'
                      ? 'Schedule message'
                      : 'Send when online'}
                </Text>
              </TouchableOpacity>
            </>
          ) : null}

          <View style={[styles.pendingSection, { borderTopColor: theme.border }]}>
            <Text style={[styles.pendingTitle, { color: theme.text }]}>Pending in this chat</Text>
            {loading ? (
              <ActivityIndicator color={accent.hex} style={{ marginVertical: 16 }} />
            ) : items.length === 0 ? (
              <Text style={[styles.emptyText, { color: theme.muted }]}>
                No pending scheduled messages.
              </Text>
            ) : (
              items.map((item) => (
                <View
                  key={item.id}
                  style={[styles.pendingRow, { backgroundColor: theme.bg, borderColor: theme.border }]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.pendingContent, { color: theme.text }]} numberOfLines={2}>
                      {item.content}
                    </Text>
                    <Text style={[styles.pendingMeta, { color: theme.muted }]}>
                      {item.sendAt
                        ? new Date(item.sendAt).toLocaleString()
                        : `When ${recipient?.name || 'recipient'} is online`}
                      {item.status === 'SENDING' ? ' · Sending' : ''}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.cancelBtn}
                    disabled={item.status !== 'PENDING' || cancellingId === item.id}
                    onPress={() => handleCancel(item)}
                    hitSlop={6}
                  >
                    {cancellingId === item.id ? (
                      <ActivityIndicator color="#F43F5E" size="small" />
                    ) : (
                      <Trash2 color="#F43F5E" size={17} />
                    )}
                  </TouchableOpacity>
                </View>
              ))
            )}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '88%',
  },
  handle: {
    width: 40,
    height: 5,
    borderRadius: 3,
    alignSelf: 'center',
    marginTop: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  headerIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  body: {
    padding: 20,
    gap: 16,
  },
  previewBox: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
  },
  previewLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  previewText: {
    fontSize: 14,
    lineHeight: 19,
  },
  modeRow: {
    gap: 8,
  },
  modeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  modeTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  modeSub: {
    fontSize: 11,
    marginTop: 1,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 8,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  presetChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  presetText: {
    fontSize: 12,
    fontWeight: '600',
  },
  customInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
  },
  hint: {
    fontSize: 11,
    marginTop: 6,
  },
  errorText: {
    fontSize: 12,
    color: '#F43F5E',
  },
  scheduleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    paddingVertical: 13,
  },
  scheduleBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  pendingSection: {
    borderTopWidth: 1,
    paddingTop: 16,
    gap: 8,
  },
  pendingTitle: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 2,
  },
  emptyText: {
    fontSize: 13,
    paddingVertical: 4,
  },
  pendingRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  pendingContent: {
    fontSize: 13,
    lineHeight: 17,
  },
  pendingMeta: {
    fontSize: 11,
    marginTop: 4,
  },
  cancelBtn: {
    padding: 4,
  },
});
