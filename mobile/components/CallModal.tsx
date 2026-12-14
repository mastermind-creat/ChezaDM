/**
 * CallModal — incoming call sheet + active call UI.
 * Full LiveKit RN integration is Phase 4.
 * Audio/video routing uses a TODO stub; actual A/V is deferred.
 */
import {
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useEffect, useRef, useState } from 'react';
import { Image } from 'expo-image';
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { send } from '../services/wsClient';
import { useWS } from '../hooks/useWS';

export interface CallModalProps {
  visible: boolean;
  callId: string;
  roomId: string;
  roomName: string;
  kind: 'audio' | 'video';
  callerName: string;
  callerAvatar?: string;
  isIncoming: boolean;
  onClose: () => void;
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .map((w) => w[0] ?? '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export default function CallModal({
  visible,
  callId,
  roomId,
  kind,
  callerName,
  callerAvatar,
  isIncoming,
  onClose,
}: CallModalProps) {
  const { theme, accent } = useTheme();
  const [phase, setPhase] = useState<'incoming' | 'active'>(
    isIncoming ? 'incoming' : 'active',
  );
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Close this sheet when the call ends remotely (peer hung up, declined, or
  // the server's ring timeout fired).
  useWS<{ callId: string }>('CALL_END', (data) => {
    if (data.callId !== callId) return;
    onClose();
  });

  useWS<{ callId: string; action?: string }>('CALL_RESPONSE', (data) => {
    if (data.callId !== callId) return;
    if (data.action === 'decline' || data.action === 'busy') onClose();
  });

  // Reset phase and timer whenever visible or isIncoming changes.
  useEffect(() => {
    setPhase(isIncoming ? 'incoming' : 'active');
    setElapsed(0);
  }, [visible, isIncoming]);

  // Start timer when in active phase.
  useEffect(() => {
    if (phase !== 'active') {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    setElapsed(0);
    timerRef.current = setInterval(() => {
      setElapsed((e) => e + 1);
    }, 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [phase]);

  function handleAccept() {
    send({ type: 'CALL_RESPONSE', callId, roomId, action: 'accept' });
    // TODO Phase 4: initiate LiveKit RN session here.
    setPhase('active');
  }

  function handleDecline() {
    send({ type: 'CALL_RESPONSE', callId, roomId, action: 'decline' });
    onClose();
  }

  function handleEnd() {
    send({ type: 'CALL_END', callId, roomId });
    onClose();
  }

  const kindLabel = kind === 'video' ? 'Video call' : 'Voice call';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleDecline}
    >
      <View style={[styles.overlay, { backgroundColor: 'rgba(0,0,0,0.85)' }]}>
        {/* Avatar */}
        <View style={styles.avatarWrapper}>
          {callerAvatar ? (
            <Image
              source={{ uri: callerAvatar }}
              style={styles.avatar}
              contentFit="cover"
            />
          ) : (
            <View
              style={[
                styles.avatar,
                styles.avatarFallback,
                { backgroundColor: accent.hex },
              ]}
            >
              <Text style={styles.avatarInitials}>
                {getInitials(callerName)}
              </Text>
            </View>
          )}
        </View>

        <Text style={[styles.callerName, { color: '#ffffff' }]}>
          {callerName}
        </Text>
        <Text style={[styles.kindLabel, { color: 'rgba(255,255,255,0.65)' }]}>
          {kindLabel}
        </Text>

        {phase === 'active' && (
          <Text style={[styles.connectingLabel, { color: 'rgba(255,255,255,0.5)' }]}>
            {/* TODO Phase 4: replace with actual LiveKit connection status */}
            Connecting…
          </Text>
        )}

        {/* Timer */}
        {phase === 'active' && (
          <Text style={[styles.timer, { color: '#ffffff' }]}>
            {formatDuration(elapsed)}
          </Text>
        )}

        {/* Buttons */}
        {phase === 'incoming' ? (
          <View style={styles.incomingButtons}>
            <View style={styles.incomingBtn}>
              <TouchableOpacity
                style={[styles.circleBtn, { backgroundColor: '#EF4444' }]}
                onPress={handleDecline}
                activeOpacity={0.8}
              >
                <PhoneOff color="#ffffff" size={28} />
              </TouchableOpacity>
              <Text style={[styles.btnLabel, { color: 'rgba(255,255,255,0.7)' }]}>
                Decline
              </Text>
            </View>
            <View style={styles.incomingBtn}>
              <TouchableOpacity
                style={[styles.circleBtn, { backgroundColor: '#10B981' }]}
                onPress={handleAccept}
                activeOpacity={0.8}
              >
                <Phone color="#ffffff" size={28} />
              </TouchableOpacity>
              <Text style={[styles.btnLabel, { color: 'rgba(255,255,255,0.7)' }]}>
                Accept
              </Text>
            </View>
          </View>
        ) : (
          <View style={styles.activeButtons}>
            {/* Mute */}
            <View style={styles.activeBtn}>
              <TouchableOpacity
                style={[
                  styles.circleBtn,
                  styles.circleBtnSmall,
                  { backgroundColor: muted ? accent.hex : 'rgba(255,255,255,0.15)' },
                ]}
                onPress={() => setMuted((v) => !v)}
                activeOpacity={0.8}
              >
                {muted ? (
                  <MicOff color="#ffffff" size={22} />
                ) : (
                  <Mic color="#ffffff" size={22} />
                )}
              </TouchableOpacity>
              <Text style={[styles.btnLabel, { color: 'rgba(255,255,255,0.7)' }]}>
                {muted ? 'Unmute' : 'Mute'}
              </Text>
            </View>

            {/* Speaker */}
            <View style={styles.activeBtn}>
              <TouchableOpacity
                style={[
                  styles.circleBtn,
                  styles.circleBtnSmall,
                  { backgroundColor: speakerOn ? accent.hex : 'rgba(255,255,255,0.15)' },
                ]}
                onPress={() => setSpeakerOn((v) => !v)}
                activeOpacity={0.8}
              >
                {speakerOn ? (
                  <Volume2 color="#ffffff" size={22} />
                ) : (
                  <VolumeX color="#ffffff" size={22} />
                )}
              </TouchableOpacity>
              <Text style={[styles.btnLabel, { color: 'rgba(255,255,255,0.7)' }]}>
                {speakerOn ? 'Speaker' : 'Earpiece'}
              </Text>
            </View>

            {/* Video icon (non-functional until Phase 4) */}
            {kind === 'video' && (
              <View style={styles.activeBtn}>
                <TouchableOpacity
                  style={[
                    styles.circleBtn,
                    styles.circleBtnSmall,
                    { backgroundColor: 'rgba(255,255,255,0.15)' },
                  ]}
                  activeOpacity={0.8}
                >
                  <Video color="#ffffff" size={22} />
                </TouchableOpacity>
                <Text style={[styles.btnLabel, { color: 'rgba(255,255,255,0.7)' }]}>
                  Camera
                </Text>
              </View>
            )}

            {/* End call */}
            <View style={styles.activeBtn}>
              <TouchableOpacity
                style={[styles.circleBtn, { backgroundColor: '#EF4444' }]}
                onPress={handleEnd}
                activeOpacity={0.8}
              >
                <PhoneOff color="#ffffff" size={28} />
              </TouchableOpacity>
              <Text style={[styles.btnLabel, { color: 'rgba(255,255,255,0.7)' }]}>
                End
              </Text>
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  avatarWrapper: {
    marginBottom: 20,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    color: '#ffffff',
    fontSize: 28,
    fontWeight: '700',
  },
  callerName: {
    fontSize: 24,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 6,
  },
  kindLabel: {
    fontSize: 15,
    textAlign: 'center',
    marginBottom: 4,
  },
  connectingLabel: {
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 4,
  },
  timer: {
    fontSize: 20,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 48,
    marginTop: 8,
    letterSpacing: 2,
  },
  incomingButtons: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    width: '70%',
    marginTop: 32,
  },
  incomingBtn: {
    alignItems: 'center',
    gap: 10,
  },
  activeButtons: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    width: '100%',
    marginTop: 24,
  },
  activeBtn: {
    alignItems: 'center',
    gap: 8,
  },
  circleBtn: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleBtnSmall: {
    width: 56,
    height: 56,
    borderRadius: 28,
  },
  btnLabel: {
    fontSize: 12,
    fontWeight: '500',
    textAlign: 'center',
  },
});
