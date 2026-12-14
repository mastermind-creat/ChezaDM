/**
 * PollModal — create a poll with 2–6 options.
 */
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BarChart3,
  Plus,
  Trash2,
  X,
} from 'lucide-react-native';
import { generateShortID } from '@shared/utils/id';
import type { PollData } from '@shared/types';
import { useTheme } from '../context/ThemeContext';
import { send } from '../services/wsClient';

export interface PollModalProps {
  visible: boolean;
  roomId: string;
  onClose: () => void;
}

export default function PollModal({ visible, roomId, onClose }: PollModalProps) {
  const insets = useSafeAreaInsets();
  const { theme, accent } = useTheme();

  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);

  const validOptions = options.map((o) => o.trim()).filter(Boolean);
  const canSubmit = question.trim().length > 0 && validOptions.length >= 2;

  function handleCreate() {
    if (!canSubmit) return;
    const poll: PollData = {
      question: question.trim(),
      options: validOptions.map((text, idx) => ({
        id: `opt-${idx}-${Date.now()}`,
        text,
        votes: [],
      })),
    };
    send({
      type: 'CHAT_MESSAGE',
      messageType: 'POLL',
      content: JSON.stringify(poll),
      id: generateShortID(),
      roomId,
    });
    // Reset and close.
    setQuestion('');
    setOptions(['', '']);
    onClose();
  }

  function updateOption(index: number, text: string) {
    const next = [...options];
    next[index] = text;
    setOptions(next);
  }

  function addOption() {
    if (options.length >= 6) return;
    setOptions([...options, '']);
  }

  function removeOption(index: number) {
    if (options.length <= 2) return;
    setOptions(options.filter((_, i) => i !== index));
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
          {
            paddingBottom: insets.bottom + 16,
            backgroundColor: theme.card,
          },
        ]}
      >
        {/* Handle */}
        <View style={[styles.handle, { backgroundColor: theme.border }]} />

        {/* Header */}
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <BarChart3 color={accent.hex} size={20} />
          <Text style={[styles.headerTitle, { color: theme.text }]}>Create Poll</Text>
          <TouchableOpacity onPress={onClose} hitSlop={8} style={{ marginLeft: 'auto' }}>
            <X color={theme.muted} size={20} />
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Question */}
          <Text style={[styles.fieldLabel, { color: theme.muted }]}>Question</Text>
          <TextInput
            style={[
              styles.questionInput,
              { color: theme.text, borderColor: theme.border, backgroundColor: theme.bg },
            ]}
            value={question}
            onChangeText={setQuestion}
            placeholder="Ask the room something…"
            placeholderTextColor={theme.muted}
            multiline
            maxLength={200}
          />

          {/* Options */}
          <Text style={[styles.fieldLabel, { color: theme.muted, marginTop: 16 }]}>Options</Text>
          {options.map((opt, idx) => (
            <View key={idx} style={styles.optionRow}>
              <TextInput
                style={[
                  styles.optionInput,
                  { color: theme.text, borderColor: theme.border, backgroundColor: theme.bg },
                ]}
                value={opt}
                onChangeText={(t) => updateOption(idx, t)}
                placeholder={`Option ${idx + 1}`}
                placeholderTextColor={theme.muted}
                maxLength={80}
              />
              {options.length > 2 && (
                <TouchableOpacity
                  onPress={() => removeOption(idx)}
                  hitSlop={8}
                  style={styles.removeOptionBtn}
                >
                  <Trash2 color="#EF4444" size={18} />
                </TouchableOpacity>
              )}
            </View>
          ))}

          {options.length < 6 && (
            <TouchableOpacity onPress={addOption} style={styles.addOptionBtn} activeOpacity={0.7}>
              <Plus color={accent.hex} size={16} />
              <Text style={[styles.addOptionText, { color: accent.hex }]}>Add option</Text>
            </TouchableOpacity>
          )}

          {/* Action buttons */}
          <View style={styles.footerRow}>
            <TouchableOpacity
              style={[styles.cancelBtn, { borderColor: theme.border, backgroundColor: theme.bg }]}
              onPress={onClose}
              activeOpacity={0.8}
            >
              <Text style={[styles.cancelBtnText, { color: theme.text }]}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.submitBtn,
                { backgroundColor: canSubmit ? accent.hex : theme.border },
              ]}
              onPress={handleCreate}
              disabled={!canSubmit}
              activeOpacity={0.8}
            >
              <Text style={styles.submitBtnText}>Post Poll</Text>
            </TouchableOpacity>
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
    maxHeight: '80%',
  },
  handle: {
    width: 40,
    height: 5,
    borderRadius: 3,
    alignSelf: 'center',
    marginVertical: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  scrollContent: {
    padding: 20,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  questionInput: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    minHeight: 56,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    gap: 8,
  },
  optionInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  removeOptionBtn: {
    padding: 6,
  },
  addOptionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    marginBottom: 16,
  },
  addOptionText: {
    fontSize: 13,
    fontWeight: '600',
  },
  footerRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  cancelBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 14,
  },
  cancelBtnText: {
    fontSize: 15,
    fontWeight: '600',
  },
  submitBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    paddingVertical: 14,
  },
  submitBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
});
