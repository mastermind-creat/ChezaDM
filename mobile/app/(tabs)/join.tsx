import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { generateShortID } from '@shared/utils/id';
import { getApiBase } from '@shared/services/apiClient';
import { RoomType } from '@shared/types';
import { useAuth } from '../../context/AuthContext';

export default function JoinScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { token } = useAuth();

  // Join section
  const [joinCode, setJoinCode] = useState('');
  const [joinLoading, setJoinLoading] = useState(false);

  // Create section
  const [roomName, setRoomName] = useState('');
  const [roomType, setRoomType] = useState<RoomType.PRIVATE | RoomType.GROUP>(RoomType.PRIVATE);
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);

  async function handleJoin() {
    const code = joinCode.trim();
    if (!code) return;
    if (!token) return;
    setJoinLoading(true);
    try {
      const res = await fetch(`${getApiBase()}/api/rooms/${code}/join`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });
      const data = (await res.json()) as {
        id?: string;
        requiresPermission?: boolean;
        error?: string;
      };
      if (res.ok) {
        if (data.requiresPermission) {
          Alert.alert('Request Sent', 'Approval required — your request has been sent.');
        } else if (data.id) {
          router.push(`/(room)/${data.id}` as never);
        }
      } else if (res.status === 404) {
        Alert.alert('Not Found', 'Room not found. Check the code and try again.');
      } else {
        Alert.alert('Error', data.error ?? 'Could not join room.');
      }
    } catch {
      Alert.alert('Error', 'Could not join room. Please try again.');
    } finally {
      setJoinLoading(false);
    }
  }

  async function handleCreate() {
    const name = roomName.trim();
    if (!name) {
      Alert.alert('Error', 'Please enter a room name.');
      return;
    }
    if (!token) return;
    setCreateLoading(true);
    try {
      const res = await fetch(`${getApiBase()}/api/rooms`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id: generateShortID(),
          name,
          type: roomType,
          requiresApproval,
        }),
      });
      const data = (await res.json()) as { id?: string; error?: string };
      if (res.ok && data.id) {
        router.push(`/(room)/${data.id}` as never);
      } else {
        Alert.alert('Error', data.error ?? 'Could not create room.');
      }
    } catch {
      Alert.alert('Error', 'Could not create room. Please try again.');
    } finally {
      setCreateLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 32 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Section 1 — Join by code */}
        <Text style={styles.sectionTitle}>Join a room</Text>
        <TextInput
          style={styles.codeInput}
          value={joinCode}
          onChangeText={(t) => setJoinCode(t.toUpperCase())}
          autoCapitalize="characters"
          maxLength={6}
          placeholder="ABCDEF"
          placeholderTextColor="#1B273E"
          keyboardType="default"
        />
        <TouchableOpacity
          style={[styles.primaryBtn, joinLoading && styles.primaryBtnDisabled]}
          onPress={handleJoin}
          disabled={joinLoading}
          activeOpacity={0.85}
        >
          {joinLoading ? (
            <ActivityIndicator color="#ffffff" size="small" />
          ) : (
            <Text style={styles.primaryBtnText}>Join</Text>
          )}
        </TouchableOpacity>

        {/* Divider */}
        <View style={styles.divider} />

        {/* Section 2 — Create a room */}
        <Text style={styles.sectionTitle}>Create a room</Text>
        <TextInput
          style={styles.textInput}
          value={roomName}
          onChangeText={setRoomName}
          placeholder="Room name…"
          placeholderTextColor="#64748B"
        />

        {/* Type toggle */}
        <View style={styles.typeToggleRow}>
          <TouchableOpacity
            style={[
              styles.typeBtn,
              roomType === RoomType.PRIVATE && styles.typeBtnActive,
            ]}
            onPress={() => setRoomType(RoomType.PRIVATE)}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.typeBtnText,
                roomType === RoomType.PRIVATE && styles.typeBtnTextActive,
              ]}
            >
              Private
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.typeBtn,
              roomType === RoomType.GROUP && styles.typeBtnActive,
            ]}
            onPress={() => setRoomType(RoomType.GROUP)}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.typeBtnText,
                roomType === RoomType.GROUP && styles.typeBtnTextActive,
              ]}
            >
              Group
            </Text>
          </TouchableOpacity>
        </View>

        {/* Requires approval toggle */}
        <View style={styles.approvalRow}>
          <Text style={styles.approvalLabel}>Requires approval</Text>
          <Switch
            value={requiresApproval}
            onValueChange={setRequiresApproval}
            trackColor={{ false: '#1B273E', true: '#007BFF' }}
            thumbColor="#ffffff"
          />
        </View>

        <TouchableOpacity
          style={[styles.primaryBtn, createLoading && styles.primaryBtnDisabled]}
          onPress={handleCreate}
          disabled={createLoading}
          activeOpacity={0.85}
        >
          {createLoading ? (
            <ActivityIndicator color="#ffffff" size="small" />
          ) : (
            <Text style={styles.primaryBtnText}>Create</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0a0f1e',
  },
  content: {
    paddingHorizontal: 20,
  },
  sectionTitle: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 16,
  },
  codeInput: {
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontSize: 32,
    textAlign: 'center',
    letterSpacing: 8,
    color: '#ffffff',
    backgroundColor: '#131C2E',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#1B273E',
    marginBottom: 16,
  },
  textInput: {
    color: '#ffffff',
    backgroundColor: '#131C2E',
    borderRadius: 12,
    padding: 14,
    fontSize: 15,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#1B273E',
  },
  primaryBtn: {
    backgroundColor: '#007BFF',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryBtnDisabled: {
    opacity: 0.6,
  },
  primaryBtnText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  divider: {
    height: 1,
    backgroundColor: '#1B273E',
    marginVertical: 24,
  },
  typeToggleRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 14,
  },
  typeBtn: {
    flex: 1,
    backgroundColor: '#131C2E',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#1B273E',
  },
  typeBtnActive: {
    backgroundColor: '#007BFF',
    borderColor: '#007BFF',
  },
  typeBtnText: {
    color: '#64748B',
    fontSize: 14,
    fontWeight: '600',
  },
  typeBtnTextActive: {
    color: '#ffffff',
  },
  approvalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
    paddingHorizontal: 4,
  },
  approvalLabel: {
    color: '#ffffff',
    fontSize: 15,
  },
});
