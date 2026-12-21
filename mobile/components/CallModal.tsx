/**
 * CallModal — full voice & video calling powered by ChezaDM's LiveKit SFU
 * via a short-lived single-use session ticket inside react-native-webview,
 * with native microphone/camera permissions, vibration, earpiece/speaker audio
 * routing, real signaling, reaction bursts, and browser fallback.
 */
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  Vibration,
  View,
} from 'react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image } from 'expo-image';
import { Audio } from 'expo-av';
import * as ImagePicker from 'expo-image-picker';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ExternalLink,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RotateCcw,
  Smile,
  SwitchCamera,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react-native';
import { getApiBase } from '@shared/services/apiClient';
import { useAuth } from '../context/AuthContext';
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

const CALL_REACTIONS = ['❤️', '🔥', '😂', '👏', '😮'];

type CallPhase = 'incoming' | 'outgoing' | 'connecting' | 'connected' | 'error';

function getInitials(name: string): string {
  return (name || 'C')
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
  roomName,
  kind,
  callerName,
  callerAvatar,
  isIncoming,
  onClose,
}: CallModalProps) {
  const insets = useSafeAreaInsets();
  const { token } = useAuth();
  const { accent } = useTheme();

  const [phase, setPhase] = useState<CallPhase>(isIncoming ? 'incoming' : 'outgoing');
  const [callUrl, setCallUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(kind !== 'video');
  const [speakerOn, setSpeakerOn] = useState(kind === 'video');
  const [remoteCount, setRemoteCount] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [showReactionTray, setShowReactionTray] = useState(false);

  const webViewRef = useRef<WebView | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const endingRef = useRef(false);

  const sendWebCmd = useCallback((cmd: string | { type: 'reaction'; emoji: string }) => {
    const serialized = JSON.stringify(cmd);
    webViewRef.current?.injectJavaScript(
      `window.__chezaCallCmd && window.__chezaCallCmd(${serialized}); true;`
    );
  }, []);

  const restoreAudioMode = useCallback(async () => {
    try {
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
        playsInSilentModeIOS: true,
        playThroughEarpieceAndroid: false,
        staysActiveInBackground: false,
      });
    } catch {
      // ignore
    }
  }, []);

  const applyCallAudioRoute = useCallback(async (useSpeaker: boolean) => {
    try {
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
        playThroughEarpieceAndroid: !useSpeaker,
        staysActiveInBackground: true,
        shouldDuckAndroid: true,
      });
    } catch {
      // ignore
    }
  }, []);

  const ensurePermissions = useCallback(async (needsVideo: boolean): Promise<boolean> => {
    const mic = await Audio.requestPermissionsAsync();
    if (!mic.granted) {
      setErrorMsg('Microphone permission is required for calls.');
      setPhase('error');
      return false;
    }
    if (needsVideo) {
      const cam = await ImagePicker.requestCameraPermissionsAsync();
      if (!cam.granted) {
        // Degrade gracefully to audio-only if camera permission is denied
        setCameraOff(true);
      }
    }
    return true;
  }, []);

  const startLiveKitSession = useCallback(async () => {
    if (!token) {
      setErrorMsg('Please sign in again to start a call.');
      setPhase('error');
      return;
    }
    setErrorMsg(null);
    setPhase('connecting');

    const ok = await ensurePermissions(kind === 'video');
    if (!ok) return;

    await applyCallAudioRoute(speakerOn);

    try {
      const apiBase = getApiBase().replace(/\/+$/, '');
      const res = await fetch(`${apiBase}/api/calls/mobile-session`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          roomId,
          callId,
          roomName,
          kind,
          peerName: callerName || roomName,
          peerAvatar: callerAvatar,
        }),
      });
      const data = (await res.json()) as { ticket?: string; error?: string };
      if (!res.ok || !data?.ticket) {
        throw new Error(data?.error || 'Could not connect to call server.');
      }
      setCallUrl(`${apiBase}/mobile-call?ticket=${encodeURIComponent(data.ticket)}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to connect to call.');
      setPhase('error');
    }
  }, [
    token,
    ensurePermissions,
    kind,
    applyCallAudioRoute,
    speakerOn,
    roomId,
    callId,
    roomName,
    callerName,
    callerAvatar,
  ]);

  const cleanupAndClose = useCallback(() => {
    if (endingRef.current) return;
    endingRef.current = true;
    Vibration.cancel();
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    void restoreAudioMode();
    onClose();
  }, [onClose, restoreAudioMode]);

  // Remote hangup / decline signaling
  useWS<{ callId: string }>('CALL_END', (data) => {
    if (data.callId !== callId) return;
    cleanupAndClose();
  });

  useWS<{ callId: string; action?: string }>('CALL_RESPONSE', (data) => {
    if (data.callId !== callId) return;
    if (data.action === 'decline' || data.action === 'busy') {
      cleanupAndClose();
      return;
    }
    if (data.action === 'accept' && !isIncoming && !callUrl && phase === 'outgoing') {
      void startLiveKitSession();
    }
  });

  // Reset state whenever call modal opens
  useEffect(() => {
    if (!visible) return;
    endingRef.current = false;
    setCallUrl(null);
    setErrorMsg(null);
    setMuted(false);
    setCameraOff(kind !== 'video');
    setSpeakerOn(kind === 'video');
    setRemoteCount(0);
    setElapsed(0);
    setShowReactionTray(false);

    if (isIncoming) {
      setPhase('incoming');
    } else {
      setPhase('outgoing');
      void startLiveKitSession();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, callId, isIncoming, kind]);

  // Incoming ring vibration
  useEffect(() => {
    if (!visible || phase !== 'incoming') {
      Vibration.cancel();
      return;
    }
    Vibration.vibrate([0, 700, 500], true);
    return () => {
      Vibration.cancel();
    };
  }, [visible, phase]);

  // Restore audio route when unmounting
  useEffect(() => {
    return () => {
      Vibration.cancel();
      if (timerRef.current) clearInterval(timerRef.current);
      void restoreAudioMode();
    };
  }, [restoreAudioMode]);

  // Switch earpiece / speaker dynamically while in call
  useEffect(() => {
    if (phase === 'connecting' || phase === 'connected') {
      void applyCallAudioRoute(speakerOn);
    }
  }, [speakerOn, phase, applyCallAudioRoute]);

  // Start call duration timer ONLY once connected with a peer
  useEffect(() => {
    if (phase !== 'connected' || remoteCount < 1) {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    if (!timerRef.current) {
      timerRef.current = setInterval(() => {
        setElapsed((e) => e + 1);
      }, 1000);
    }
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [phase, remoteCount]);

  function handleAccept() {
    Vibration.cancel();
    send({ type: 'CALL_RESPONSE', callId, roomId, action: 'accept' });
    void startLiveKitSession();
  }

  function handleDecline() {
    Vibration.cancel();
    send({ type: 'CALL_RESPONSE', callId, roomId, action: 'decline' });
    cleanupAndClose();
  }

  function handleEnd() {
    sendWebCmd('hangup');
    send({ type: 'CALL_END', callId, roomId });
    cleanupAndClose();
  }

  function handleWebMessage(event: WebViewMessageEvent) {
    try {
      const data = JSON.parse(event.nativeEvent.data) as {
        type?: string;
        muted?: boolean;
        cameraOff?: boolean;
        remoteCount?: number;
        message?: string;
      };
      if (data.type === 'connected') {
        setPhase('connected');
        if (typeof data.remoteCount === 'number') setRemoteCount(data.remoteCount);
      } else if (data.type === 'state') {
        if (typeof data.muted === 'boolean') setMuted(data.muted);
        if (typeof data.cameraOff === 'boolean') setCameraOff(data.cameraOff);
        if (typeof data.remoteCount === 'number') setRemoteCount(data.remoteCount);
      } else if (data.type === 'error') {
        setErrorMsg(data.message || 'Call connection failed.');
        setPhase('error');
      } else if (data.type === 'ended') {
        cleanupAndClose();
      }
    } catch {
      // ignore malformed bridge message
    }
  }

  function handleToggleMute() {
    const next = !muted;
    setMuted(next);
    sendWebCmd(next ? 'mute' : 'unmute');
  }

  function handleToggleCamera() {
    const nextOff = !cameraOff;
    setCameraOff(nextOff);
    sendWebCmd(nextOff ? 'cameraOff' : 'cameraOn');
  }

  function handleSendReaction(emoji: string) {
    setShowReactionTray(false);
    sendWebCmd({ type: 'reaction', emoji });
  }

  const kindLabel = kind === 'video' ? 'Video call' : 'Voice call';
  const showWebView = Boolean(callUrl && (phase === 'connecting' || phase === 'connected'));

  return (
    <Modal
      visible={visible}
      transparent={false}
      animationType="slide"
      statusBarTranslucent
      onRequestClose={phase === 'incoming' ? handleDecline : handleEnd}
    >
      <View style={styles.container}>
        {/* LiveKit WebView Stage */}
        {showWebView && callUrl ? (
          <WebView
            ref={webViewRef}
            source={{ uri: callUrl }}
            style={styles.webview}
            originWhitelist={['https://*', 'http://*']}
            javaScriptEnabled
            domStorageEnabled
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            mediaCapturePermissionGrantType="grant"
            allowsFullscreenVideo
            setSupportMultipleWindows={false}
            onMessage={handleWebMessage}
            onError={() => {
              setErrorMsg('Could not load call view. Check your connection.');
              setPhase('error');
            }}
            renderLoading={() => (
              <View style={styles.webviewLoading}>
                <ActivityIndicator color={accent.hex} size="large" />
              </View>
            )}
            startInLoadingState
          />
        ) : (
          <View style={[styles.stageFallback, { paddingTop: insets.top + 32 }]}>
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
                  <Text style={styles.avatarInitials}>{getInitials(callerName)}</Text>
                </View>
              )}
            </View>
            <Text style={styles.callerName}>{callerName || roomName}</Text>
            <Text style={styles.kindLabel}>
              {phase === 'incoming'
                ? `Incoming ${kindLabel.toLowerCase()}…`
                : phase === 'error'
                ? errorMsg || 'Call unavailable'
                : 'Ringing…'}
            </Text>

            {phase === 'error' && (
              <View style={styles.errorActions}>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { backgroundColor: accent.hex }]}
                  onPress={() => void startLiveKitSession()}
                  activeOpacity={0.85}
                >
                  <RotateCcw color="#ffffff" size={16} />
                  <Text style={styles.secondaryBtnText}>Retry</Text>
                </TouchableOpacity>
                {callUrl && (
                  <TouchableOpacity
                    style={[styles.secondaryBtn, styles.secondaryBtnOutline]}
                    onPress={() => void Linking.openURL(callUrl)}
                    activeOpacity={0.85}
                  >
                    <ExternalLink color="#ffffff" size={16} />
                    <Text style={styles.secondaryBtnText}>Open in browser</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>
        )}

        {/* Top timer pill while connected */}
        {(phase === 'connecting' || phase === 'connected') && (
          <View style={[styles.topOverlay, { top: insets.top + 10 }]} pointerEvents="none">
            <View style={styles.statusPill}>
              <Text style={styles.statusPillText}>
                {phase === 'connected' && remoteCount > 0
                  ? formatDuration(elapsed)
                  : phase === 'connected'
                  ? 'Ringing…'
                  : 'Connecting…'}
              </Text>
            </View>
          </View>
        )}

        {/* Bottom controls */}
        <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 18) + 10 }]}>
          {phase === 'incoming' ? (
            <View style={styles.incomingButtons}>
              <View style={styles.btnCol}>
                <TouchableOpacity
                  style={[styles.circleBtn, { backgroundColor: '#EF4444' }]}
                  onPress={handleDecline}
                  activeOpacity={0.82}
                >
                  <PhoneOff color="#ffffff" size={28} />
                </TouchableOpacity>
                <Text style={styles.btnLabel}>Decline</Text>
              </View>
              <View style={styles.btnCol}>
                <TouchableOpacity
                  style={[styles.circleBtn, { backgroundColor: '#10B981' }]}
                  onPress={handleAccept}
                  activeOpacity={0.82}
                >
                  <Phone color="#ffffff" size={28} />
                </TouchableOpacity>
                <Text style={styles.btnLabel}>Accept</Text>
              </View>
            </View>
          ) : phase === 'error' ? (
            <View style={styles.incomingButtons}>
              <TouchableOpacity
                style={[styles.circleBtn, { backgroundColor: '#EF4444' }]}
                onPress={handleEnd}
                activeOpacity={0.82}
              >
                <PhoneOff color="#ffffff" size={26} />
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.controlsWrap}>
              {showReactionTray && (
                <View style={styles.reactionTray}>
                  {CALL_REACTIONS.map((emoji) => (
                    <TouchableOpacity
                      key={emoji}
                      onPress={() => handleSendReaction(emoji)}
                      style={styles.reactionBtn}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.reactionEmoji}>{emoji}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <View style={styles.activeButtons}>
                {/* Mute */}
                <View style={styles.btnCol}>
                  <TouchableOpacity
                    style={[
                      styles.circleBtnSmall,
                      { backgroundColor: muted ? '#ffffff' : 'rgba(255,255,255,0.16)' },
                    ]}
                    onPress={handleToggleMute}
                    activeOpacity={0.8}
                  >
                    {muted ? (
                      <MicOff color="#0F172A" size={21} />
                    ) : (
                      <Mic color="#ffffff" size={21} />
                    )}
                  </TouchableOpacity>
                  <Text style={styles.btnLabel}>{muted ? 'Unmute' : 'Mute'}</Text>
                </View>

                {/* Speaker / Earpiece */}
                <View style={styles.btnCol}>
                  <TouchableOpacity
                    style={[
                      styles.circleBtnSmall,
                      { backgroundColor: speakerOn ? accent.hex : 'rgba(255,255,255,0.16)' },
                    ]}
                    onPress={() => setSpeakerOn((v) => !v)}
                    activeOpacity={0.8}
                  >
                    {speakerOn ? (
                      <Volume2 color="#ffffff" size={21} />
                    ) : (
                      <VolumeX color="#ffffff" size={21} />
                    )}
                  </TouchableOpacity>
                  <Text style={styles.btnLabel}>{speakerOn ? 'Speaker' : 'Earpiece'}</Text>
                </View>

                {/* Video toggle */}
                <View style={styles.btnCol}>
                  <TouchableOpacity
                    style={[
                      styles.circleBtnSmall,
                      { backgroundColor: !cameraOff ? '#ffffff' : 'rgba(255,255,255,0.16)' },
                    ]}
                    onPress={handleToggleCamera}
                    activeOpacity={0.8}
                  >
                    {cameraOff ? (
                      <VideoOff color="#ffffff" size={21} />
                    ) : (
                      <Video color="#0F172A" size={21} />
                    )}
                  </TouchableOpacity>
                  <Text style={styles.btnLabel}>{cameraOff ? 'Video' : 'Cam on'}</Text>
                </View>

                {/* Flip camera when video active, else Reactions */}
                {!cameraOff ? (
                  <View style={styles.btnCol}>
                    <TouchableOpacity
                      style={[
                        styles.circleBtnSmall,
                        { backgroundColor: 'rgba(255,255,255,0.16)' },
                      ]}
                      onPress={() => sendWebCmd('flipCamera')}
                      activeOpacity={0.8}
                    >
                      <SwitchCamera color="#ffffff" size={21} />
                    </TouchableOpacity>
                    <Text style={styles.btnLabel}>Flip</Text>
                  </View>
                ) : (
                  <View style={styles.btnCol}>
                    <TouchableOpacity
                      style={[
                        styles.circleBtnSmall,
                        {
                          backgroundColor: showReactionTray
                            ? accent.hex
                            : 'rgba(255,255,255,0.16)',
                        },
                      ]}
                      onPress={() => setShowReactionTray((v) => !v)}
                      activeOpacity={0.8}
                    >
                      <Smile color="#ffffff" size={21} />
                    </TouchableOpacity>
                    <Text style={styles.btnLabel}>React</Text>
                  </View>
                )}

                {/* End */}
                <View style={styles.btnCol}>
                  <TouchableOpacity
                    style={[
                      styles.circleBtnSmall,
                      { backgroundColor: '#EF4444' },
                      Platform.OS === 'android' && { elevation: 3 },
                    ]}
                    onPress={handleEnd}
                    activeOpacity={0.82}
                  >
                    <PhoneOff color="#ffffff" size={22} />
                  </TouchableOpacity>
                  <Text style={styles.btnLabel}>End</Text>
                </View>
              </View>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#020617',
  },
  webview: {
    flex: 1,
    backgroundColor: '#020617',
  },
  webviewLoading: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#020617',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stageFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  avatarWrapper: {
    marginBottom: 22,
  },
  avatar: {
    width: 108,
    height: 108,
    borderRadius: 54,
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    color: '#ffffff',
    fontSize: 36,
    fontWeight: '700',
  },
  callerName: {
    color: '#ffffff',
    fontSize: 26,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 6,
  },
  kindLabel: {
    color: 'rgba(255,255,255,0.68)',
    fontSize: 15,
    textAlign: 'center',
  },
  errorActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 24,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
  secondaryBtnOutline: {
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  secondaryBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
  topOverlay: {
    position: 'absolute',
    right: 14,
    zIndex: 20,
  },
  statusPill: {
    backgroundColor: 'rgba(15,23,42,0.78)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  statusPillText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  bottomBar: {
    backgroundColor: 'rgba(2,6,23,0.92)',
    paddingTop: 14,
    paddingHorizontal: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.1)',
  },
  controlsWrap: {
    alignItems: 'center',
    gap: 12,
  },
  reactionTray: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: 'rgba(15,23,42,0.96)',
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  reactionBtn: {
    padding: 4,
  },
  reactionEmoji: {
    fontSize: 24,
  },
  incomingButtons: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    width: '100%',
    paddingVertical: 8,
  },
  activeButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    paddingHorizontal: 4,
  },
  btnCol: {
    alignItems: 'center',
    gap: 6,
  },
  circleBtn: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleBtnSmall: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnLabel: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 11,
    fontWeight: '500',
  },
});
