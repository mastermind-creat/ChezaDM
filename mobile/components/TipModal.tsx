import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { Coins, X } from 'lucide-react-native';
import { getApiBase } from '@shared/services/apiClient';
import { useTheme } from '../context/ThemeContext';

export interface TipTarget {
  id: string;
  name: string;
  username?: string;
  avatarUrl?: string;
}

interface TipModalProps {
  visible: boolean;
  target: TipTarget | null;
  token: string | null;
  onClose: () => void;
}

const PRESETS = [50, 100, 250, 500];

function getInitials(name: string): string {
  return name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();
}

export default function TipModal({ visible, target, token, onClose }: TipModalProps) {
  const [amount, setAmount] = useState('100');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { theme, accent } = useTheme();

  // Reset state when sheet opens
  React.useEffect(() => {
    if (visible) {
      setAmount('100');
      setNote('');
      setError('');
    }
  }, [visible]);

  if (!target) return null;

  const numericAmount = Math.round(Number(amount));
  const amountValid = Number.isFinite(numericAmount) && numericAmount >= 10;

  async function handleSend() {
    if (!target) return;
    if (!amountValid) {
      setError('Enter an amount of at least KES 10.');
      return;
    }
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${getApiBase()}/api/tips/initialize`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          recipientId: target.id,
          amountKes: numericAmount,
          note: note.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        configured?: boolean;
        authorizationUrl?: string;
        reference?: string;
        amountKes?: number;
        recipientName?: string;
        message?: string;
        error?: string;
      };

      if (!res.ok) {
        setError(data.error ?? 'Could not start tip.');
        return;
      }

      if (data.configured && data.authorizationUrl) {
        onClose();
        // Open Paystack checkout in browser
        await Linking.openURL(data.authorizationUrl);
      } else {
        // Paystack not configured on this server
        Alert.alert(
          'Paystack not configured',
          data.message ??
            'Add PAYSTACK_SECRET_KEY to your server environment to enable live KES checkout.',
          [{ text: 'OK', onPress: onClose }]
        );
      }
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      {/* Backdrop */}
      <TouchableOpacity
        style={styles.backdrop}
        activeOpacity={1}
        onPress={onClose}
      />

      {/* Sheet */}
      <View style={[styles.sheet, { backgroundColor: theme.card, borderColor: theme.border }]}>
        {/* Drag handle */}
        <View style={[styles.handle, { backgroundColor: theme.border }]} />

        {/* Header row */}
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            {target.avatarUrl ? (
              <Image
                source={{ uri: target.avatarUrl }}
                style={styles.avatar}
                contentFit="cover"
              />
            ) : (
              <View style={[styles.avatar, styles.avatarFallback]}>
                <Text style={styles.avatarInitials}>{getInitials(target.name)}</Text>
              </View>
            )}
            <View>
              <Text style={[styles.headerTitle, { color: theme.text }]}>Tip {target.name}</Text>
              <Text style={[styles.headerSub, { color: theme.muted }]}>
                {target.username ? `@${target.username} · ` : ''}Powered by Paystack (KES)
              </Text>
            </View>
          </View>
          <TouchableOpacity onPress={onClose} hitSlop={8} style={styles.closeBtn}>
            <X size={18} color={theme.muted} />
          </TouchableOpacity>
        </View>

        {/* Preset amount pills */}
        <View style={styles.presets}>
          {PRESETS.map((p) => {
            const selected = numericAmount === p;
            return (
              <TouchableOpacity
                key={p}
                style={[
                  styles.presetBtn,
                  selected
                    ? { backgroundColor: accent.hex, borderColor: accent.hex }
                    : { backgroundColor: theme.card, borderColor: theme.border },
                ]}
                onPress={() => setAmount(String(p))}
                activeOpacity={0.75}
              >
                <Text style={[styles.presetText, { color: selected ? '#ffffff' : theme.muted }]}>
                  KES {p}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Custom amount input */}
        <Text style={[styles.label, { color: theme.muted }]}>Amount (KES)</Text>
        <TextInput
          style={[
            styles.amountInput,
            { backgroundColor: theme.card, borderColor: theme.border, color: theme.text },
          ]}
          value={amount}
          onChangeText={(v) => setAmount(v.replace(/[^0-9]/g, ''))}
          keyboardType="number-pad"
          placeholder="100"
          placeholderTextColor={theme.muted}
          maxLength={7}
        />

        {/* Note input */}
        <Text style={[styles.label, { color: theme.muted }]}>Note (optional)</Text>
        <TextInput
          style={[
            styles.noteInput,
            { backgroundColor: theme.card, borderColor: theme.border, color: theme.text },
          ]}
          value={note}
          onChangeText={setNote}
          placeholder="Coffee, data bundles, or appreciation…"
          placeholderTextColor={theme.muted}
          maxLength={120}
        />

        {/* Error */}
        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        {/* Send button */}
        <TouchableOpacity
          style={[styles.sendBtn, { backgroundColor: accent.hex }, (!amountValid || loading) && styles.sendBtnDisabled]}
          onPress={handleSend}
          disabled={!amountValid || loading}
          activeOpacity={0.85}
        >
          {loading ? (
            <ActivityIndicator color="#ffffff" size="small" />
          ) : (
            <>
              <Coins size={16} color="#ffffff" />
              <Text style={styles.sendBtnText}>
                Send KES {amountValid ? numericAmount.toLocaleString() : '—'} Tip
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingBottom: 36,
    borderTopWidth: 1,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    marginRight: 12,
  },
  avatarFallback: {
    backgroundColor: '#007BFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  headerSub: {
    fontSize: 12,
    marginTop: 1,
  },
  closeBtn: {
    padding: 6,
  },
  presets: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 20,
  },
  presetBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  presetText: {
    fontSize: 13,
    fontWeight: '700',
  },
  label: {
    fontSize: 12,
    fontWeight: '500',
    marginBottom: 6,
  },
  amountInput: {
    borderWidth: 1,
    borderRadius: 12,
    fontSize: 20,
    fontWeight: '700',
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 16,
  },
  noteInput: {
    borderWidth: 1,
    borderRadius: 12,
    fontSize: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 20,
  },
  errorText: {
    color: '#E11D48',
    fontSize: 13,
    marginBottom: 12,
  },
  sendBtn: {
    borderRadius: 14,
    paddingVertical: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  sendBtnDisabled: {
    opacity: 0.5,
  },
  sendBtnText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
});
