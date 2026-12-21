import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ConnectionQuality,
  RemoteParticipant,
  Room as LiveKitRoom,
  RoomEvent,
  Track,
} from 'livekit-client';
import {
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Smile,
  SwitchCamera,
  Users,
  Video,
  VideoOff,
  Wifi,
} from 'lucide-react';

interface MobileCallSessionData {
  roomId: string;
  roomName: string;
  callId: string;
  kind: 'audio' | 'video';
  url: string;
  token: string;
  displayName: string;
  peerName: string;
  peerAvatar?: string;
}

interface RemotePeerView {
  identity: string;
  name: string;
  videoTrack: Track | null;
  screenTrack: Track | null;
  audioTracks: Track[];
  isAudioMuted: boolean;
  isVideoMuted: boolean;
  isSpeaking: boolean;
  quality: ConnectionQuality;
}

interface FloatingReaction {
  id: string;
  emoji: string;
  sender: string;
  slot: number;
}

type CallBridgeCommand =
  | 'mute'
  | 'unmute'
  | 'toggleMic'
  | 'cameraOn'
  | 'cameraOff'
  | 'toggleCamera'
  | 'flipCamera'
  | 'hangup'
  | { type: 'reaction'; emoji: string };

declare global {
  interface Window {
    ReactNativeWebView?: {
      postMessage: (message: string) => void;
    };
    __chezaCallCmd?: (cmd: CallBridgeCommand) => void;
  }
}

const CALL_REACTIONS = ['❤️', '🔥', '😂', '👏', '😮'];
const REACTION_LEFT_CLASSES = [
  'left-[16%]',
  'left-[32%]',
  'left-[48%]',
  'left-[64%]',
  'left-[78%]',
];

function postBridge(payload: Record<string, unknown>) {
  try {
    window.ReactNativeWebView?.postMessage(JSON.stringify(payload));
  } catch {
    // ignore bridge errors
  }
}

function getInitials(name: string): string {
  return (name || 'C')
    .split(/\s+/)
    .map((w) => w[0] ?? '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

const TrackVideoView: React.FC<{
  track: Track | null;
  mirrored?: boolean;
  className?: string;
}> = ({ track, mirrored = false, className = '' }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !track) return;
    track.attach(el);
    el.play().catch(() => {});
    return () => {
      track.detach(el);
    };
  }, [track]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted
      className={`${className} ${mirrored ? 'scale-x-[-1]' : ''}`}
    />
  );
};

const TrackAudioPlayer: React.FC<{ track: Track }> = ({ track }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    track.attach(el);
    el.play().catch(() => {});
    return () => {
      track.detach(el);
    };
  }, [track]);

  return <audio ref={audioRef} autoPlay playsInline className="hidden" />;
};

function qualityColor(q: ConnectionQuality): string {
  if (q === ConnectionQuality.Excellent || q === ConnectionQuality.Good) return 'text-emerald-400';
  if (q === ConnectionQuality.Poor) return 'text-amber-400';
  if (q === ConnectionQuality.Lost) return 'text-rose-400';
  return 'text-slate-400';
}

function readRemotePeerView(p: RemoteParticipant): RemotePeerView {
  let videoTrack: Track | null = null;
  let screenTrack: Track | null = null;
  const audioTracks: Track[] = [];
  let isAudioMuted = true;
  let isVideoMuted = true;

  p.trackPublications.forEach((pub) => {
    const track = pub.track ?? null;
    if (pub.source === Track.Source.ScreenShare && track && !pub.isMuted) {
      screenTrack = track;
    } else if (pub.source === Track.Source.Camera) {
      isVideoMuted = pub.isMuted || !track;
      if (track && !pub.isMuted) videoTrack = track;
    } else if (pub.kind === Track.Kind.Audio) {
      isAudioMuted = pub.isMuted || !track;
      if (track) audioTracks.push(track);
    }
  });

  return {
    identity: p.identity,
    name: p.name || p.identity || 'Participant',
    videoTrack,
    screenTrack,
    audioTracks,
    isAudioMuted,
    isVideoMuted,
    isSpeaking: p.isSpeaking,
    quality: p.connectionQuality,
  };
}

export const MobileCallPage: React.FC = () => {
  const isEmbedded = Boolean(
    typeof window !== 'undefined' && window.ReactNativeWebView
  );
  const [session, setSession] = useState<MobileCallSessionData | null>(null);
  const [status, setStatus] = useState<'claiming' | 'connecting' | 'connected' | 'reconnecting' | 'error' | 'ended'>('claiming');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [remotePeers, setRemotePeers] = useState<RemotePeerView[]>([]);
  const [localVideoTrack, setLocalVideoTrack] = useState<Track | null>(null);
  const [localSpeaking, setLocalSpeaking] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(true);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [quality, setQuality] = useState<ConnectionQuality>(ConnectionQuality.Unknown);
  const [pipCornerRight, setPipCornerRight] = useState(true);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [showReactionTray, setShowReactionTray] = useState(false);

  const lkRoomRef = useRef<LiveKitRoom | null>(null);
  const micMutedRef = useRef(false);
  const cameraOffRef = useRef(true);
  const facingModeRef = useRef<'user' | 'environment'>('user');
  const slotCounterRef = useRef(0);
  const disposedRef = useRef(false);

  const pushReaction = useCallback((emoji: string, sender: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const slot = slotCounterRef.current % REACTION_LEFT_CLASSES.length;
    slotCounterRef.current += 1;
    setReactions((prev) => [...prev.slice(-6), { id, emoji, sender, slot }]);
    window.setTimeout(() => {
      setReactions((prev) => prev.filter((r) => r.id !== id));
    }, 2200);
  }, []);

  const syncRoomState = useCallback((room: LiveKitRoom) => {
    const peers: RemotePeerView[] = [];
    room.remoteParticipants.forEach((p) => {
      peers.push(readRemotePeerView(p));
    });
    setRemotePeers(peers);

    let localCam: Track | null = null;
    room.localParticipant.trackPublications.forEach((pub) => {
      if (pub.source === Track.Source.Camera && pub.track && !pub.isMuted) {
        localCam = pub.track;
      }
    });
    setLocalVideoTrack(localCam);
    setLocalSpeaking(room.localParticipant.isSpeaking);
    setQuality(room.localParticipant.connectionQuality);

    const muted = !room.localParticipant.isMicrophoneEnabled;
    const camOff = !room.localParticipant.isCameraEnabled;
    micMutedRef.current = muted;
    cameraOffRef.current = camOff;
    setMicMuted(muted);
    setCameraOff(camOff);

    postBridge({
      type: 'state',
      muted,
      cameraOff: camOff,
      facingMode: facingModeRef.current,
      participantCount: peers.length + 1,
      remoteCount: peers.length,
      quality: room.localParticipant.connectionQuality,
    });
  }, []);

  const disconnectAndEnd = useCallback(async () => {
    disposedRef.current = true;
    const room = lkRoomRef.current;
    lkRoomRef.current = null;
    if (room) {
      await room.disconnect().catch(() => {});
    }
    setStatus('ended');
    postBridge({ type: 'ended' });
  }, []);

  const sendReaction = useCallback(
    async (emoji: string) => {
      setShowReactionTray(false);
      pushReaction(emoji, 'You');
      postBridge({ type: 'reaction', emoji, sender: 'You' });
      const room = lkRoomRef.current;
      if (!room) return;
      try {
        const encoded = new TextEncoder().encode(
          JSON.stringify({ type: 'call_reaction', emoji })
        );
        const data = new Uint8Array(
          encoded.buffer as ArrayBuffer,
          encoded.byteOffset,
          encoded.byteLength
        );
        await room.localParticipant.publishData(data, { reliable: true });
      } catch {
        // ignore data publish errors
      }
    },
    [pushReaction]
  );

  const toggleMic = useCallback(async (forceMuted?: boolean) => {
    const room = lkRoomRef.current;
    if (!room) return;
    const nextMuted = typeof forceMuted === 'boolean' ? forceMuted : !micMutedRef.current;
    await room.localParticipant.setMicrophoneEnabled(!nextMuted).catch(() => {});
    micMutedRef.current = nextMuted;
    setMicMuted(nextMuted);
    syncRoomState(room);
  }, [syncRoomState]);

  const toggleCam = useCallback(async (forceOff?: boolean) => {
    const room = lkRoomRef.current;
    if (!room) return;
    const nextOff = typeof forceOff === 'boolean' ? forceOff : !cameraOffRef.current;
    await room.localParticipant
      .setCameraEnabled(!nextOff, !nextOff ? { facingMode: facingModeRef.current } : undefined)
      .catch(() => {});
    cameraOffRef.current = nextOff;
    setCameraOff(nextOff);
    syncRoomState(room);
  }, [syncRoomState]);

  const flipCamera = useCallback(async () => {
    const room = lkRoomRef.current;
    if (!room || cameraOffRef.current) return;
    const nextFacing = facingModeRef.current === 'user' ? 'environment' : 'user';
    facingModeRef.current = nextFacing;
    setFacingMode(nextFacing);
    await room.localParticipant.setCameraEnabled(false).catch(() => {});
    await room.localParticipant.setCameraEnabled(true, { facingMode: nextFacing }).catch(() => {});
    syncRoomState(room);
  }, [syncRoomState]);

  // Register global command handler for native React Native WebView
  useEffect(() => {
    window.__chezaCallCmd = (cmd: CallBridgeCommand) => {
      if (typeof cmd === 'object' && cmd && cmd.type === 'reaction') {
        void sendReaction(cmd.emoji);
        return;
      }
      switch (cmd) {
        case 'mute':
          void toggleMic(true);
          break;
        case 'unmute':
          void toggleMic(false);
          break;
        case 'toggleMic':
          void toggleMic();
          break;
        case 'cameraOn':
          void toggleCam(false);
          break;
        case 'cameraOff':
          void toggleCam(true);
          break;
        case 'toggleCamera':
          void toggleCam();
          break;
        case 'flipCamera':
          void flipCamera();
          break;
        case 'hangup':
          void disconnectAndEnd();
          break;
        default:
          break;
      }
    };
    postBridge({ type: 'ready' });
    return () => {
      delete window.__chezaCallCmd;
    };
  }, [toggleMic, toggleCam, flipCamera, disconnectAndEnd, sendReaction]);

  // Claim single-use call ticket & join LiveKit SFU
  useEffect(() => {
    let active = true;
    disposedRef.current = false;

    const boot = async () => {
      const params = new URLSearchParams(window.location.search);
      const ticket = params.get('ticket')?.trim() || '';
      if (!ticket) {
        setStatus('error');
        setErrorMsg('Missing call session ticket.');
        postBridge({ type: 'error', message: 'Missing call session ticket.' });
        return;
      }

      try {
        const res = await fetch('/api/calls/mobile-session/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({ ticket }),
        });
        const data = (await res.json()) as MobileCallSessionData & { error?: string };
        if (!active || disposedRef.current) return;
        if (!res.ok || !data?.url || !data?.token) {
          const msg = data?.error || 'Could not start call session.';
          setStatus('error');
          setErrorMsg(msg);
          postBridge({ type: 'error', message: msg });
          return;
        }

        setSession(data);
        setCameraOff(data.kind !== 'video');
        cameraOffRef.current = data.kind !== 'video';
        setStatus('connecting');

        const room = new LiveKitRoom({
          adaptiveStream: true,
          dynacast: true,
          stopLocalTrackOnUnpublish: true,
        });
        lkRoomRef.current = room;

        const onSync = () => {
          if (active && !disposedRef.current) syncRoomState(room);
        };

        room.on(RoomEvent.ParticipantConnected, onSync);
        room.on(RoomEvent.ParticipantDisconnected, onSync);
        room.on(RoomEvent.TrackSubscribed, onSync);
        room.on(RoomEvent.TrackUnsubscribed, onSync);
        room.on(RoomEvent.TrackMuted, onSync);
        room.on(RoomEvent.TrackUnmuted, onSync);
        room.on(RoomEvent.LocalTrackPublished, onSync);
        room.on(RoomEvent.LocalTrackUnpublished, onSync);
        room.on(RoomEvent.ActiveSpeakersChanged, onSync);
        room.on(RoomEvent.ConnectionQualityChanged, onSync);

        room.on(RoomEvent.Reconnecting, () => {
          if (!active || disposedRef.current) return;
          setStatus('reconnecting');
          postBridge({ type: 'reconnecting' });
        });

        room.on(RoomEvent.Reconnected, () => {
          if (!active || disposedRef.current) return;
          setStatus('connected');
          syncRoomState(room);
          postBridge({
            type: 'connected',
            participantCount: room.remoteParticipants.size + 1,
            remoteCount: room.remoteParticipants.size,
          });
        });

        room.on(RoomEvent.Disconnected, () => {
          if (!active || disposedRef.current) return;
          setStatus('ended');
          postBridge({ type: 'ended' });
        });

        room.on(RoomEvent.DataReceived, (payload, participant) => {
          if (!active || disposedRef.current) return;
          try {
            const parsed = JSON.parse(new TextDecoder().decode(payload));
            if (parsed?.type === 'call_reaction' && typeof parsed.emoji === 'string') {
              const sender = participant?.name || participant?.identity || 'Guest';
              pushReaction(parsed.emoji, sender);
              postBridge({ type: 'reaction', emoji: parsed.emoji, sender });
            }
          } catch {
            // ignore malformed data packets
          }
        });

        await room.connect(data.url, data.token, { autoSubscribe: true });
        if (!active || disposedRef.current) {
          await room.disconnect().catch(() => {});
          return;
        }

        // Enable mic first so audio connects immediately; then camera if video call
        await room.localParticipant.setMicrophoneEnabled(true).catch(() => {
          micMutedRef.current = true;
          setMicMuted(true);
        });
        if (data.kind === 'video') {
          await room.localParticipant
            .setCameraEnabled(true, { facingMode: facingModeRef.current })
            .catch(() => {
              cameraOffRef.current = true;
              setCameraOff(true);
            });
        }

        setStatus('connected');
        syncRoomState(room);
        postBridge({
          type: 'connected',
          participantCount: room.remoteParticipants.size + 1,
          remoteCount: room.remoteParticipants.size,
        });
      } catch (err) {
        if (!active || disposedRef.current) return;
        const msg = err instanceof Error ? err.message : 'Unable to connect to call.';
        setStatus('error');
        setErrorMsg(msg);
        postBridge({ type: 'error', message: msg });
      }
    };

    void boot();

    return () => {
      active = false;
      disposedRef.current = true;
      const room = lkRoomRef.current;
      lkRoomRef.current = null;
      if (room) {
        void room.disconnect().catch(() => {});
      }
    };
  }, [syncRoomState, pushReaction]);

  const screenSharePeer = remotePeers.find((p) => p.screenTrack !== null) ?? null;
  const gridColsClass =
    remotePeers.length <= 1 ? 'grid-cols-1' : 'grid-cols-2';
  const showPeerAvatarStage = remotePeers.length === 0 || (remotePeers.length === 1 && !remotePeers[0].videoTrack && !screenSharePeer);
  const heroName = remotePeers[0]?.name || session?.peerName || session?.roomName || 'Call';

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-950 text-white select-none flex flex-col">
      {/* Remote audio tracks */}
      {remotePeers.map((peer) =>
        peer.audioTracks.map((track, idx) => (
          <TrackAudioPlayer key={`${peer.identity}-a-${idx}`} track={track} />
        ))
      )}

      {/* Subtle status bar inside call stage */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 z-20 flex items-center justify-between">
        <div className="flex items-center gap-2 rounded-full bg-slate-900/75 px-3 py-1 text-xs font-medium backdrop-blur-md">
          <Wifi className={`h-3.5 w-3.5 ${qualityColor(quality)}`} />
          <span className="max-w-[160px] truncate">{heroName}</span>
          {remotePeers.length > 0 && (
            <span className="flex items-center gap-1 text-slate-300">
              <Users className="h-3 w-3" />
              {remotePeers.length + 1}
            </span>
          )}
        </div>
        {status === 'reconnecting' && (
          <div className="flex items-center gap-1.5 rounded-full bg-amber-500/90 px-3 py-1 text-xs font-semibold text-slate-950">
            <Loader2 className="h-3 w-3 animate-spin" />
            Reconnecting…
          </div>
        )}
      </div>

      {/* Main call viewport */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center">
        {status === 'claiming' || status === 'connecting' ? (
          <div className="flex flex-col items-center gap-4 px-6 text-center">
            {session?.peerAvatar ? (
              <img
                src={session.peerAvatar}
                alt={heroName}
                className="h-24 w-24 rounded-full object-cover ring-4 ring-white/15 animate-pulse"
              />
            ) : (
              <div className="flex h-24 w-24 items-center justify-center rounded-full bg-rose-600 text-3xl font-bold ring-4 ring-white/15 animate-pulse">
                {getInitials(heroName)}
              </div>
            )}
            <div className="space-y-1">
              <p className="text-lg font-semibold">{heroName}</p>
              <p className="flex items-center justify-center gap-2 text-sm text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin" />
                Connecting audio &amp; video…
              </p>
            </div>
          </div>
        ) : status === 'error' ? (
          <div className="flex max-w-xs flex-col items-center gap-3 px-6 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-500/20 text-rose-400">
              <PhoneOff className="h-6 w-6" />
            </div>
            <p className="text-base font-semibold">Call unavailable</p>
            <p className="text-sm text-slate-400">{errorMsg || 'Unable to connect right now.'}</p>
          </div>
        ) : status === 'ended' ? (
          <div className="flex flex-col items-center gap-2 text-center">
            <p className="text-lg font-semibold">Call ended</p>
          </div>
        ) : screenSharePeer && screenSharePeer.screenTrack ? (
          <div className="h-full w-full bg-black flex items-center justify-center">
            <TrackVideoView
              track={screenSharePeer.screenTrack}
              className="h-full w-full object-contain"
            />
          </div>
        ) : showPeerAvatarStage ? (
          <div className="flex flex-col items-center gap-4 px-6 text-center">
            <div
              className={`relative rounded-full p-1 transition-all duration-200 ${
                remotePeers[0]?.isSpeaking
                  ? 'ring-4 ring-emerald-400 shadow-[0_0_28px_rgba(52,211,153,0.45)]'
                  : 'ring-2 ring-white/15'
              }`}
            >
              {session?.peerAvatar ? (
                <img
                  src={session.peerAvatar}
                  alt={heroName}
                  className="h-28 w-28 rounded-full object-cover"
                />
              ) : (
                <div className="flex h-28 w-28 items-center justify-center rounded-full bg-gradient-to-br from-rose-500 to-indigo-600 text-3xl font-bold">
                  {getInitials(heroName)}
                </div>
              )}
            </div>
            <div className="space-y-1">
              <p className="text-xl font-semibold">{heroName}</p>
              <p className="text-sm text-slate-400">
                {remotePeers.length === 0
                  ? 'Waiting for participant to join…'
                  : remotePeers[0].isAudioMuted
                  ? 'Muted'
                  : remotePeers[0].isSpeaking
                  ? 'Speaking…'
                  : 'Connected'}
              </p>
            </div>
          </div>
        ) : (
          <div className={`grid h-full w-full gap-1.5 p-1.5 ${gridColsClass}`}>
            {remotePeers.map((peer) => (
              <div
                key={peer.identity}
                className={`relative flex items-center justify-center overflow-hidden rounded-2xl bg-slate-900 ${
                  peer.isSpeaking ? 'ring-2 ring-emerald-400' : 'ring-1 ring-white/10'
                }`}
              >
                {peer.videoTrack ? (
                  <TrackVideoView
                    track={peer.videoTrack}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-20 w-20 items-center justify-center rounded-full bg-slate-800 text-2xl font-bold text-slate-200">
                    {getInitials(peer.name)}
                  </div>
                )}
                <div className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium backdrop-blur-sm">
                  <span className="max-w-[120px] truncate">{peer.name}</span>
                  {peer.isAudioMuted && <MicOff className="h-3 w-3 text-rose-400" />}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Local video PiP */}
        {localVideoTrack && !cameraOff && status === 'connected' && (
          <button
            type="button"
            onClick={() => setPipCornerRight((r) => !r)}
            aria-label="Move local video preview"
            className={`absolute bottom-4 z-20 h-36 w-24 overflow-hidden rounded-2xl bg-slate-900 shadow-2xl transition-all duration-200 ${
              pipCornerRight ? 'right-3' : 'left-3'
            } ${localSpeaking ? 'ring-2 ring-emerald-400' : 'ring-2 ring-white/25'}`}
          >
            <TrackVideoView
              track={localVideoTrack}
              mirrored={facingMode === 'user'}
              className="h-full w-full object-cover"
            />
          </button>
        )}

        {/* Floating call reactions */}
        {reactions.map((r) => (
          <div
            key={r.id}
            className={`pointer-events-none absolute bottom-20 z-30 flex flex-col items-center animate-bounce ${
              REACTION_LEFT_CLASSES[r.slot] || 'left-[48%]'
            }`}
          >
            <span className="text-4xl drop-shadow-lg">{r.emoji}</span>
            <span className="mt-0.5 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-medium text-white">
              {r.sender}
            </span>
          </div>
        ))}
      </div>

      {/* Standalone browser fallback controls (hidden when hosted in native RN WebView) */}
      {!isEmbedded && status !== 'ended' && (
        <div className="relative z-30 flex flex-col items-center gap-3 bg-gradient-to-t from-black via-slate-950/90 to-transparent px-4 pb-8 pt-6">
          {showReactionTray && (
            <div className="flex items-center gap-2 rounded-full bg-slate-900/95 px-3 py-2 ring-1 ring-white/15">
              {CALL_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => void sendReaction(emoji)}
                  className="text-2xl transition-transform active:scale-125"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void toggleMic()}
              aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
              className={`flex h-12 w-12 items-center justify-center rounded-full transition ${
                micMuted ? 'bg-white text-slate-950' : 'bg-white/15 text-white'
              }`}
            >
              {micMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>
            <button
              type="button"
              onClick={() => void toggleCam()}
              aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}
              className={`flex h-12 w-12 items-center justify-center rounded-full transition ${
                cameraOff ? 'bg-white/15 text-white' : 'bg-white text-slate-950'
              }`}
            >
              {cameraOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
            </button>
            {!cameraOff && (
              <button
                type="button"
                onClick={() => void flipCamera()}
                aria-label="Flip camera"
                className="flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white"
              >
                <SwitchCamera className="h-5 w-5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowReactionTray((s) => !s)}
              aria-label="Send reaction"
              className="flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white"
            >
              <Smile className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => void disconnectAndEnd()}
              aria-label="End call"
              className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-600 text-white"
            >
              <PhoneOff className="h-6 w-6" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default MobileCallPage;
