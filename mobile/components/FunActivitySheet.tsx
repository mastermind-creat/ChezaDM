import React, { useMemo, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Flame,
  Receipt,
  Shuffle,
  Swords,
  Timer,
  Trophy,
  X as XIcon,
} from 'lucide-react-native';
import { generateShortID } from '@shared/utils/id';
import { useTheme } from '../context/ThemeContext';
import { TRIVIA_BANK, ICEBREAKER_BANK } from '../../data/funPrompts';

export type FunActivityTab = 'trivia' | 'split' | 'icebreaker' | 'duel' | 'timer';

export interface FunActivitySheetProps {
  visible: boolean;
  initialTab?: FunActivityTab;
  onSend: (payload: object) => void;
  onClose: () => void;
}

export default function FunActivitySheet({
  visible,
  initialTab = 'trivia',
  onSend,
  onClose,
}: FunActivitySheetProps) {
  const { theme, accent } = useTheme();

  const [tab, setTab] = useState<FunActivityTab>(initialTab);

  // ── Trivia ──
  const [triviaMode, setTriviaMode] = useState<'bank' | 'custom'>('bank');
  const [triviaIndex, setTriviaIndex] = useState(0);
  const [customQuestion, setCustomQuestion] = useState('');
  const [customOptions, setCustomOptions] = useState(['', '', '', '']);
  const [customCorrectIndex, setCustomCorrectIndex] = useState(0);

  // ── Split ──
  const [splitTitle, setSplitTitle] = useState('');
  const [splitTotal, setSplitTotal] = useState('');
  const [splitCurrency, setSplitCurrency] = useState<'KES' | 'USD'>('KES');
  const [splitPeople, setSplitPeople] = useState('4');

  // ── Icebreaker ──
  const [iceIndex, setIceIndex] = useState(0);

  // ── Timer ──
  const [timerLabel, setTimerLabel] = useState('Focus Sprint');
  const [timerMinutes, setTimerMinutes] = useState('5');

  // Update active tab when initialTab changes (re-open)
  React.useEffect(() => {
    if (visible) setTab(initialTab);
  }, [visible, initialTab]);

  const activeTrivia = TRIVIA_BANK[triviaIndex % TRIVIA_BANK.length] ?? TRIVIA_BANK[0];
  const activeIcebreaker = ICEBREAKER_BANK[iceIndex % ICEBREAKER_BANK.length] ?? ICEBREAKER_BANK[0];

  const numericTotal = Number(splitTotal) || 0;
  const numericPeople = Math.max(2, Math.min(50, Number(splitPeople) || 2));
  const perPerson = numericTotal > 0 ? numericTotal / numericPeople : 0;

  // ── Send helpers ──

  function sendTrivia() {
    if (triviaMode === 'bank') {
      onSend({
        type: 'CHAT_MESSAGE',
        messageType: 'TRIVIA',
        content: JSON.stringify({
          category: activeTrivia.category,
          question: activeTrivia.question,
          options: activeTrivia.options,
          correctIndex: activeTrivia.correctIndex,
          points: activeTrivia.points,
          answers: {},
        }),
        id: generateShortID(),
      });
    } else {
      const cleaned = customOptions.map((o) => o.trim()).filter(Boolean);
      if (!customQuestion.trim() || cleaned.length < 2) return;
      onSend({
        type: 'CHAT_MESSAGE',
        messageType: 'TRIVIA',
        content: JSON.stringify({
          category: 'Custom',
          question: customQuestion.trim(),
          options: cleaned,
          correctIndex: Math.min(customCorrectIndex, cleaned.length - 1),
          points: 100,
          answers: {},
        }),
        id: generateShortID(),
      });
    }
    onClose();
  }

  function sendSplit() {
    if (!splitTitle.trim() || numericTotal <= 0) return;
    onSend({
      type: 'CHAT_MESSAGE',
      messageType: 'SPLIT',
      content: JSON.stringify({
        title: splitTitle.trim(),
        totalAmount: numericTotal,
        currency: splitCurrency,
        targetPeople: numericPeople,
        participants: [],
      }),
      id: generateShortID(),
    });
    onClose();
  }

  function sendIcebreaker() {
    onSend({
      type: 'CHAT_MESSAGE',
      messageType: 'ICEBREAKER',
      content: JSON.stringify({
        prompt: activeIcebreaker.prompt,
        optionA: activeIcebreaker.optionA,
        optionB: activeIcebreaker.optionB,
        votesA: [],
        votesB: [],
      }),
      id: generateShortID(),
    });
    onClose();
  }

  function sendDuel() {
    onSend({
      type: 'CHAT_MESSAGE',
      messageType: 'DUEL',
      content: JSON.stringify({
        board: Array(9).fill(null),
        currentTurn: 'X',
      }),
      id: generateShortID(),
    });
    onClose();
  }

  function sendTimer() {
    const mins = Math.max(0.5, Math.min(120, Number(timerMinutes) || 5));
    const durationMs = Math.round(mins * 60000);
    onSend({
      type: 'CHAT_MESSAGE',
      messageType: 'TIMER',
      content: JSON.stringify({
        label: timerLabel.trim() || 'Focus Sprint',
        durationMs,
        startedAt: Date.now(),
        isPaused: false,
      }),
      id: generateShortID(),
    });
    onClose();
  }

  const TABS: { id: FunActivityTab; label: string; Icon: React.ComponentType<{ color: string; size: number }> }[] = [
    { id: 'trivia', label: 'Trivia', Icon: Trophy },
    { id: 'split', label: 'Split', Icon: Receipt },
    { id: 'icebreaker', label: 'Debate', Icon: Flame },
    { id: 'duel', label: 'Duel', Icon: Swords },
    { id: 'timer', label: 'Timer', Icon: Timer },
  ];

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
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
          <View>
            <Text style={[styles.title, { color: theme.text }]}>Group Activities</Text>
            <Text style={[styles.subtitle, { color: theme.muted }]}>
              Drop live games, splits, and debates into the chat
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

        {/* Tab bar */}
        <View style={[styles.tabBar, { backgroundColor: theme.bg, borderColor: theme.border }]}>
          {TABS.map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <TouchableOpacity
                key={id}
                style={[
                  styles.tabBtn,
                  active && { backgroundColor: accent.hex },
                ]}
                onPress={() => setTab(id)}
              >
                <Icon color={active ? '#fff' : theme.muted} size={14} />
                <Text
                  style={[
                    styles.tabLabel,
                    { color: active ? '#fff' : theme.muted },
                  ]}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Tab content */}
        <ScrollView
          style={styles.content}
          contentContainerStyle={styles.contentPad}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* ── TRIVIA ── */}
          {tab === 'trivia' && (
            <View style={styles.tabContent}>
              {/* Mode toggle */}
              <View style={styles.modeRow}>
                <TouchableOpacity
                  style={[
                    styles.modeBtn,
                    triviaMode === 'bank' && { borderColor: accent.hex, backgroundColor: `${accent.hex}1A` },
                    triviaMode !== 'bank' && { borderColor: theme.border },
                  ]}
                  onPress={() => setTriviaMode('bank')}
                >
                  <Text style={[styles.modeBtnText, { color: triviaMode === 'bank' ? accent.hex : theme.muted }]}>
                    Question Bank
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.modeBtn,
                    triviaMode === 'custom' && { borderColor: accent.hex, backgroundColor: `${accent.hex}1A` },
                    triviaMode !== 'custom' && { borderColor: theme.border },
                  ]}
                  onPress={() => setTriviaMode('custom')}
                >
                  <Text style={[styles.modeBtnText, { color: triviaMode === 'custom' ? accent.hex : theme.muted }]}>
                    Custom
                  </Text>
                </TouchableOpacity>
              </View>

              {triviaMode === 'bank' ? (
                <View style={[styles.card, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                  <Text style={[styles.categoryBadge, { color: accent.hex }]}>
                    {activeTrivia.category}
                  </Text>
                  <Text style={[styles.questionText, { color: theme.text }]}>
                    {activeTrivia.question}
                  </Text>
                  {activeTrivia.options.map((opt, idx) => (
                    <View
                      key={idx}
                      style={[styles.optionRow, { borderColor: theme.border, backgroundColor: theme.card }]}
                    >
                      <Text style={[styles.optionLetter, { color: theme.muted }]}>
                        {String.fromCharCode(65 + idx)}.
                      </Text>
                      <Text style={[styles.optionText, { color: theme.text }]}>{opt}</Text>
                    </View>
                  ))}
                  <View style={styles.actionRow}>
                    <TouchableOpacity
                      style={[styles.secondaryBtn, { borderColor: theme.border, backgroundColor: theme.card }]}
                      onPress={() => setTriviaIndex((i) => i + 1)}
                    >
                      <Shuffle color={theme.text} size={14} />
                      <Text style={[styles.secondaryBtnText, { color: theme.text }]}>Next card</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.primaryBtn, { backgroundColor: accent.hex, flex: 1 }]}
                      onPress={sendTrivia}
                    >
                      <Text style={styles.primaryBtnText}>Drop Trivia into Chat</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : (
                <View style={styles.form}>
                  <TextInput
                    style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.bg }]}
                    value={customQuestion}
                    onChangeText={setCustomQuestion}
                    placeholder="Ask your trivia question…"
                    placeholderTextColor={theme.muted}
                    multiline
                  />
                  <Text style={[styles.fieldLabel, { color: theme.muted }]}>
                    Tap letter to mark correct answer
                  </Text>
                  {customOptions.map((opt, idx) => (
                    <View key={idx} style={styles.customOptRow}>
                      <TouchableOpacity
                        style={[
                          styles.correctBtn,
                          customCorrectIndex === idx
                            ? { backgroundColor: '#10B981' }
                            : { borderColor: theme.border, borderWidth: 1, backgroundColor: theme.bg },
                        ]}
                        onPress={() => setCustomCorrectIndex(idx)}
                      >
                        <Text style={{ color: customCorrectIndex === idx ? '#fff' : theme.muted, fontWeight: '700', fontSize: 12 }}>
                          {String.fromCharCode(65 + idx)}
                        </Text>
                      </TouchableOpacity>
                      <TextInput
                        style={[styles.customOptInput, { color: theme.text, borderColor: theme.border, backgroundColor: theme.bg }]}
                        value={opt}
                        onChangeText={(v) =>
                          setCustomOptions((prev) => prev.map((o, i) => (i === idx ? v : o)))
                        }
                        placeholder={`Option ${String.fromCharCode(65 + idx)}${idx < 2 ? ' (required)' : ''}`}
                        placeholderTextColor={theme.muted}
                      />
                    </View>
                  ))}
                  <TouchableOpacity
                    style={[
                      styles.primaryBtn,
                      { backgroundColor: accent.hex },
                      (!customQuestion.trim() || customOptions.filter((o) => o.trim()).length < 2) && { opacity: 0.4 },
                    ]}
                    onPress={sendTrivia}
                    disabled={!customQuestion.trim() || customOptions.filter((o) => o.trim()).length < 2}
                  >
                    <Text style={styles.primaryBtnText}>Launch Custom Trivia</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}

          {/* ── SPLIT ── */}
          {tab === 'split' && (
            <View style={styles.form}>
              <Text style={[styles.fieldLabel, { color: theme.muted }]}>What are you splitting?</Text>
              <TextInput
                style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.bg }]}
                value={splitTitle}
                onChangeText={setSplitTitle}
                placeholder="e.g., Nyama Choma, Road Trip Fuel"
                placeholderTextColor={theme.muted}
              />

              <Text style={[styles.fieldLabel, { color: theme.muted }]}>Total amount</Text>
              <View style={styles.amountRow}>
                <TextInput
                  style={[styles.input, { flex: 1, color: theme.text, borderColor: theme.border, backgroundColor: theme.bg }]}
                  value={splitTotal}
                  onChangeText={setSplitTotal}
                  placeholder="4000"
                  placeholderTextColor={theme.muted}
                  keyboardType="numeric"
                />
                <View style={styles.currencyBtns}>
                  {(['KES', 'USD'] as const).map((c) => (
                    <TouchableOpacity
                      key={c}
                      style={[
                        styles.currencyBtn,
                        splitCurrency === c
                          ? { backgroundColor: accent.hex }
                          : { borderColor: theme.border, borderWidth: 1, backgroundColor: theme.bg },
                      ]}
                      onPress={() => setSplitCurrency(c)}
                    >
                      <Text style={{ color: splitCurrency === c ? '#fff' : theme.muted, fontSize: 12, fontWeight: '600' }}>
                        {c}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <Text style={[styles.fieldLabel, { color: theme.muted }]}>Number of people</Text>
              <TextInput
                style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.bg }]}
                value={splitPeople}
                onChangeText={setSplitPeople}
                placeholder="4"
                placeholderTextColor={theme.muted}
                keyboardType="number-pad"
              />

              {perPerson > 0 && (
                <View style={[styles.perPersonCard, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                  <Text style={[styles.fieldLabel, { color: theme.muted }]}>Share per person</Text>
                  <Text style={[styles.perPersonAmount, { color: theme.text }]}>
                    {splitCurrency}{' '}
                    {perPerson.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </Text>
                </View>
              )}

              <TouchableOpacity
                style={[
                  styles.primaryBtn,
                  { backgroundColor: accent.hex },
                  (!splitTitle.trim() || numericTotal <= 0) && { opacity: 0.4 },
                ]}
                onPress={sendSplit}
                disabled={!splitTitle.trim() || numericTotal <= 0}
              >
                <Text style={styles.primaryBtnText}>Share Split Tracker</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* ── ICEBREAKER ── */}
          {tab === 'icebreaker' && (
            <View style={styles.tabContent}>
              <View style={[styles.card, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                <Text style={[styles.questionText, { color: theme.text }]}>
                  {activeIcebreaker.prompt}
                </Text>
                <View style={styles.iceOptions}>
                  <View style={[styles.iceOption, { borderColor: accent.hex, backgroundColor: `${accent.hex}1A` }]}>
                    <Text style={[styles.iceSideLabel, { color: accent.hex }]}>Side A</Text>
                    <Text style={[styles.iceOptionText, { color: theme.text }]}>
                      {activeIcebreaker.optionA}
                    </Text>
                  </View>
                  <View style={[styles.iceOption, { borderColor: '#10B981', backgroundColor: 'rgba(16,185,129,0.1)' }]}>
                    <Text style={[styles.iceSideLabel, { color: '#10B981' }]}>Side B</Text>
                    <Text style={[styles.iceOptionText, { color: theme.text }]}>
                      {activeIcebreaker.optionB}
                    </Text>
                  </View>
                </View>
                <View style={styles.actionRow}>
                  <TouchableOpacity
                    style={[styles.secondaryBtn, { borderColor: theme.border, backgroundColor: theme.card }]}
                    onPress={() => setIceIndex((i) => i + 1)}
                  >
                    <Shuffle color={theme.text} size={14} />
                    <Text style={[styles.secondaryBtnText, { color: theme.text }]}>Shuffle</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: accent.hex, flex: 1 }]}
                    onPress={sendIcebreaker}
                  >
                    <Text style={styles.primaryBtnText}>Start Debate</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}

          {/* ── DUEL ── */}
          {tab === 'duel' && (
            <View style={styles.tabContent}>
              <View style={[styles.card, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                <View style={styles.duelHeader}>
                  <Swords color={accent.hex} size={28} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.botName, { color: theme.text }]}>
                      Live Chat Tic-Tac-Toe Duel
                    </Text>
                    <Text style={[styles.subtitle, { color: theme.muted }]}>
                      You start as X. Anyone in the room can tap a square to join as O!
                    </Text>
                  </View>
                </View>
                {/* Preview grid */}
                <View style={styles.previewGrid}>
                  {['X', '', 'O', '', 'X', '', 'O', '', 'X'].map((mark, idx) => (
                    <View
                      key={idx}
                      style={[
                        styles.previewCell,
                        { borderColor: theme.border, backgroundColor: theme.card },
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: '700',
                          color:
                            mark === 'X'
                              ? accent.hex
                              : mark === 'O'
                              ? '#10B981'
                              : theme.border,
                        }}
                      >
                        {mark || '·'}
                      </Text>
                    </View>
                  ))}
                </View>
                <TouchableOpacity
                  style={[styles.primaryBtn, { backgroundColor: accent.hex }]}
                  onPress={sendDuel}
                >
                  <Text style={styles.primaryBtnText}>Drop Live Duel Board</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* ── TIMER ── */}
          {tab === 'timer' && (
            <View style={styles.form}>
              <Text style={[styles.fieldLabel, { color: theme.muted }]}>Timer label</Text>
              <TextInput
                style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.bg }]}
                value={timerLabel}
                onChangeText={setTimerLabel}
                placeholder="e.g., Focus Sprint, Game Round"
                placeholderTextColor={theme.muted}
              />

              <Text style={[styles.fieldLabel, { color: theme.muted }]}>Quick presets</Text>
              <View style={styles.presetsRow}>
                {['1', '2', '5', '15', '25'].map((p) => (
                  <TouchableOpacity
                    key={p}
                    style={[
                      styles.presetBtn,
                      timerMinutes === p
                        ? { backgroundColor: accent.hex }
                        : { borderColor: theme.border, borderWidth: 1, backgroundColor: theme.bg },
                    ]}
                    onPress={() => setTimerMinutes(p)}
                  >
                    <Text style={{ color: timerMinutes === p ? '#fff' : theme.muted, fontSize: 13, fontWeight: '600' }}>
                      {p}m
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={[styles.fieldLabel, { color: theme.muted }]}>Duration (minutes)</Text>
              <TextInput
                style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.bg }]}
                value={timerMinutes}
                onChangeText={setTimerMinutes}
                placeholder="5"
                placeholderTextColor={theme.muted}
                keyboardType="numeric"
              />

              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: accent.hex }]}
                onPress={sendTimer}
              >
                <Text style={styles.primaryBtnText}>Start Synced Room Timer</Text>
              </TouchableOpacity>
            </View>
          )}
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
    maxHeight: '90%',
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
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 12,
    gap: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
    lineHeight: 16,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  tabBar: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: 14,
    borderWidth: 1,
    padding: 4,
    gap: 2,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 10,
    gap: 2,
  },
  tabLabel: {
    fontSize: 10,
    fontWeight: '600',
  },
  content: {
    flex: 1,
  },
  contentPad: {
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  tabContent: {
    gap: 12,
  },
  form: {
    gap: 8,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  categoryBadge: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  questionText: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 20,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    gap: 8,
  },
  optionLetter: {
    fontSize: 11,
    fontFamily: 'monospace',
    width: 20,
  },
  optionText: {
    fontSize: 13,
    flex: 1,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    gap: 6,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  primaryBtn: {
    minHeight: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  primaryBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '500',
    marginBottom: 2,
  },
  input: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    fontSize: 14,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  modeBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  customOptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  correctBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  customOptInput: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    fontSize: 13,
  },
  amountRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
  },
  currencyBtns: {
    flexDirection: 'row',
    gap: 4,
    paddingTop: 2,
  },
  currencyBtn: {
    paddingHorizontal: 10,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  perPersonCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    marginVertical: 4,
  },
  perPersonAmount: {
    fontSize: 20,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  iceOptions: {
    flexDirection: 'row',
    gap: 8,
  },
  iceOption: {
    flex: 1,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  iceSideLabel: {
    fontSize: 10,
    fontWeight: '700',
    marginBottom: 4,
  },
  iceOptionText: {
    fontSize: 13,
    fontWeight: '600',
  },
  duelHeader: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
  },
  botName: {
    fontSize: 14,
    fontWeight: '700',
  },
  previewGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: 150,
    alignSelf: 'center',
    gap: 4,
    marginVertical: 8,
  },
  previewCell: {
    width: 44,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 4,
  },
  presetBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
});
