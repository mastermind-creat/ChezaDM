import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ConnectionQuality,
  LocalTrackPublication,
  RemoteParticipant,
  Room as LiveKitRoom,
  RoomEvent,
  Track,
} from 'livekit-client';
import {
  ArrowLeftRight,
  Eye,
  EyeOff,
  LayoutGrid,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  PhoneOff,
  Smile,
  SwitchCamera,
  UserPlus,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { resolveAvatarUrl } from '../utils/avatar';
import { startOutgoingRingback } from '../utils/soundEffects';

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
  leftPct: number;
}

const CALL_REACTIONS = ['❤️', '🔥', '😂', '👏', '😮'];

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

const TrackAudioPlayer: React.FC<{ track: Track; muted: boolean }> = ({ track, muted }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    track.attach(el);
    el.muted = muted;
    el.play().catch(() => {});
    return () => {
      track.detach(el);
    };
  }, [track]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.muted = muted;
    }
  }, [muted]);

  return <audio ref={audioRef} autoPlay playsInline className="hidden" />;
};

function formatDuration(sec: number): string {
  const mins = Math.floor(sec / 60);
  const secs = sec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const CallModal: React.FC = () => {
  const {
    activeCall,
    activeCallMinimized,
    setActiveCallMinimized,
    endActiveCall,
    requestCallToken,
    upgradeCallToVideo,
    inviteToActiveCall,
    friends,
    roomMembers,
    currentUser,
  } = useApp();

  const [status, setStatus] = useState<'connecting' | 'connected' | 'error'>('connecting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(activeCall?.kind !== 'video');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  const [localVideoTrack, setLocalVideoTrack] = useState<Track | null>(null);
  const [localScreenTrack, setLocalScreenTrack] = useState<Track | null>(null);
  const [localIsSpeaking, setLocalIsSpeaking] = useState(false);
  const [remotePeers, setRemotePeers] = useState<RemotePeerView[]>([]);

  // Focus & UI states
  const [focusTarget, setFocusTarget] = useState<'auto' | 'local' | string>('auto');
  const [layoutMode, setLayoutMode] = useState<'focus' | 'grid'>('focus');
  const [hidePip, setHidePip] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [showInviteSheet, setShowInviteSheet] = useState(false);
  const [invitedIds, setInvitedIds] = useState<Set<string>>(() => new Set());
  const [showReactionTray, setShowReactionTray] = useState(false);
  const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([]);

  const lkRoomRef = useRef<LiveKitRoom | null>(null);
  const canScreenShare =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function');

  const pushReaction = useCallback((emoji: string, sender: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const leftPct = 18 + Math.random() * 64;
    setFloatingReactions((prev) => [...prev.slice(-10), { id, emoji, sender, leftPct }]);
    window.setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((item) => item.id !== id));
    }, 2400);
  }, []);

  const syncRoomState = useCallback((lkRoom: LiveKitRoom) => {
    const localCamPub = lkRoom.localParticipant.getTrackPublication(Track.Source.Camera) as
      | LocalTrackPublication
      | undefined;
    const localScrPub = lkRoom.localParticipant.getTrackPublication(Track.Source.ScreenShare) as
      | LocalTrackPublication
      | undefined;

    setLocalVideoTrack(localCamPub?.track && !localCamPub.isMuted ? localCamPub.track : null);
    setLocalScreenTrack(localScrPub?.track && !localScrPub.isMuted ? localScrPub.track : null);
    setLocalIsSpeaking(lkRoom.localParticipant.isSpeaking);
    setIsScreenSharing(Boolean(localScrPub?.track && !localScrPub.isMuted));

    const peers: RemotePeerView[] = [];
    lkRoom.remoteParticipants.forEach((p: RemoteParticipant) => {
      const camPub = p.getTrackPublication(Track.Source.Camera);
      const scrPub = p.getTrackPublication(Track.Source.ScreenShare);
      const micPub = p.getTrackPublication(Track.Source.Microphone);

      const audioTracks: Track[] = [];
      p.audioTrackPublications.forEach((pub) => {
        if (pub.track && pub.isSubscribed) {
          audioTracks.push(pub.track);
        }
      });

      const videoTrack = camPub?.track && camPub.isSubscribed && !camPub.isMuted ? camPub.track : null;
      const screenTrack = scrPub?.track && scrPub.isSubscribed && !scrPub.isMuted ? scrPub.track : null;

      peers.push({
        identity: p.identity,
        name: p.name || p.identity,
        videoTrack,
        screenTrack,
        audioTracks,
        isAudioMuted: micPub ? micPub.isMuted : true,
        isVideoMuted: !videoTrack,
        isSpeaking: p.isSpeaking,
        quality: p.connectionQuality,
      });
    });

    setRemotePeers(peers);
  }, []);

  useEffect(() => {
    if (!activeCall) return;
    setStatus('connecting');
    setErrorMessage(null);
    setElapsedSec(0);
    setMicMuted(false);
    setSpeakerMuted(false);
    setCameraOff(activeCall.kind !== 'video');
    setFacingMode('user');
    setIsScreenSharing(false);
    setLocalVideoTrack(null);
    setLocalScreenTrack(null);
    setRemotePeers([]);
    setFocusTarget('auto');
    setLayoutMode('focus');
    setHidePip(false);
    setControlsVisible(true);
    setShowInviteSheet(false);
    setInvitedIds(new Set());
    setShowReactionTray(false);

    let cancelled = false;
    const lkRoom = new LiveKitRoom({
      adaptiveStream: true,
      dynacast: true,
    });
    lkRoomRef.current = lkRoom;

    const handleSync = () => {
      if (!cancelled) syncRoomState(lkRoom);
    };

    lkRoom.on(RoomEvent.ParticipantConnected, handleSync);
    lkRoom.on(RoomEvent.ParticipantDisconnected, handleSync);
    lkRoom.on(RoomEvent.TrackSubscribed, handleSync);
    lkRoom.on(RoomEvent.TrackUnsubscribed, handleSync);
    lkRoom.on(RoomEvent.TrackMuted, handleSync);
    lkRoom.on(RoomEvent.TrackUnmuted, handleSync);
    lkRoom.on(RoomEvent.LocalTrackPublished, handleSync);
    lkRoom.on(RoomEvent.LocalTrackUnpublished, handleSync);
    lkRoom.on(RoomEvent.ActiveSpeakersChanged, handleSync);
    lkRoom.on(RoomEvent.ConnectionQualityChanged, handleSync);
    lkRoom.on(RoomEvent.DataReceived, (payload, participant) => {
      try {
        const parsed = JSON.parse(new TextDecoder().decode(payload));
        if (parsed?.type === 'call_reaction' && typeof parsed.emoji === 'string') {
          pushReaction(parsed.emoji, participant?.name || 'Peer');
        }
      } catch {
        // ignore non-JSON data messages
      }
    });
    lkRoom.on(RoomEvent.Disconnected, () => {
      if (!cancelled) {
        setStatus('error');
        setErrorMessage('Call disconnected.');
      }
    });

    (async () => {
      try {
        const { token, url } = await requestCallToken(activeCall.roomId, activeCall.callId);
        if (cancelled) return;
        await lkRoom.connect(url, token);
        if (cancelled) {
          lkRoom.disconnect();
          return;
        }
        await lkRoom.localParticipant.setMicrophoneEnabled(true);
        if (activeCall.kind === 'video') {
          await lkRoom.localParticipant.setCameraEnabled(true, { facingMode: 'user' });
        }
        if (!cancelled) {
          syncRoomState(lkRoom);
          setStatus('connected');
        }
      } catch (err: any) {
        if (!cancelled) {
          setStatus('error');
          setErrorMessage(err?.message || 'Unable to connect to call server.');
        }
      }
    })();

    return () => {
      cancelled = true;
      lkRoom.disconnect();
      lkRoomRef.current = null;
    };
  }, [activeCall?.callId, syncRoomState, pushReaction]);

  // If call upgrades from audio -> video mid-call locally or remotely, sync camera state
  useEffect(() => {
    const lkRoom = lkRoomRef.current;
    if (!lkRoom || status !== 'connected' || !activeCall) return;
    if (activeCall.kind === 'video' && cameraOff) {
      // keep user's own camera optional when remote upgraded, only auto-enable if user tapped upgrade
    }
  }, [activeCall?.kind, status, cameraOff]);

  // Call timer starts once connected and (either remote joined or caller is waiting)
  useEffect(() => {
    if (status !== 'connected' || remotePeers.length === 0) return;
    const timer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status, remotePeers.length]);

  // Outgoing ringback tone while waiting for peer to answer
  useEffect(() => {
    if (!activeCall || !activeCall.isInitiator) return;
    if (status === 'error' || remotePeers.length > 0 || activeCall.answeredByPeer) return;
    const stop = startOutgoingRingback();
    return () => stop();
  }, [activeCall?.callId, activeCall?.isInitiator, activeCall?.answeredByPeer, status, remotePeers.length]);

  const toggleMic = async () => {
    const lkRoom = lkRoomRef.current;
    if (!lkRoom) return;
    const nextMuted = !micMuted;
    await lkRoom.localParticipant.setMicrophoneEnabled(!nextMuted).catch(() => {});
    setMicMuted(nextMuted);
    syncRoomState(lkRoom);
  };

  const toggleCam = async () => {
    const lkRoom = lkRoomRef.current;
    if (!lkRoom) return;
    const nextOff = !cameraOff;
    if (!nextOff && activeCall?.kind === 'audio') {
      upgradeCallToVideo();
    }
    await lkRoom.localParticipant
      .setCameraEnabled(!nextOff, !nextOff ? { facingMode } : undefined)
      .catch(() => {});
    setCameraOff(nextOff);
    syncRoomState(lkRoom);
  };

  const handleSwitchToVideo = async () => {
    const lkRoom = lkRoomRef.current;
    upgradeCallToVideo();
    if (lkRoom && status === 'connected') {
      await lkRoom.localParticipant.setCameraEnabled(true, { facingMode }).catch(() => {});
      setCameraOff(false);
      syncRoomState(lkRoom);
    } else {
      setCameraOff(false);
    }
  };

  const handleFlipCamera = async () => {
    const lkRoom = lkRoomRef.current;
    if (!lkRoom || cameraOff) return;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextFacing);
    await lkRoom.localParticipant.setCameraEnabled(false).catch(() => {});
    await lkRoom.localParticipant.setCameraEnabled(true, { facingMode: nextFacing }).catch(() => {});
    syncRoomState(lkRoom);
  };

  const handleToggleScreenShare = async () => {
    const lkRoom = lkRoomRef.current;
    if (!lkRoom || !canScreenShare) return;
    const next = !isScreenSharing;
    await lkRoom.localParticipant.setScreenShareEnabled(next).catch(() => {});
    syncRoomState(lkRoom);
  };

  const handleSendReaction = async (emoji: string) => {
    setShowReactionTray(false);
    pushReaction(emoji, currentUser?.name || 'You');
    const lkRoom = lkRoomRef.current;
    if (!lkRoom) return;
    try {
      const encoded = new TextEncoder().encode(JSON.stringify({ type: 'call_reaction', emoji }));
      const data = new Uint8Array(encoded.buffer as ArrayBuffer, encoded.byteOffset, encoded.byteLength);
      await lkRoom.localParticipant.publishData(data, { reliable: true });
    } catch {
      // ignore data publish errors
    }
  };

  const invitableContacts = useMemo(() => {
    const alreadyInCall = new Set<string>([
      ...(currentUser?.id ? [currentUser.id] : []),
      ...remotePeers.map((p) => p.identity),
    ]);
    const map = new Map<string, { id: string; name: string; username?: string; avatarUrl?: string; isOnline?: boolean }>();
    for (const m of roomMembers) {
      if (!alreadyInCall.has(m.id)) {
        map.set(m.id, { id: m.id, name: m.name, username: m.username, avatarUrl: m.avatarUrl });
      }
    }
    for (const f of friends) {
      if (!alreadyInCall.has(f.id)) {
        map.set(f.id, {
          id: f.id,
          name: f.name,
          username: f.username,
          avatarUrl: f.avatarUrl,
          isOnline: f.isOnline,
        });
      }
    }
    return Array.from(map.values());
  }, [friends, roomMembers, remotePeers, currentUser?.id]);

  if (!activeCall) return null;

  const hasRemoteVideoOrScreen = remotePeers.some((p) => Boolean(p.videoTrack || p.screenTrack));
  const hasLocalVideoOrScreen = Boolean(localVideoTrack || localScreenTrack);
  const isVideoStage =
    activeCall.kind === 'video' || !cameraOff || hasRemoteVideoOrScreen || hasLocalVideoOrScreen;

  // Determine which video/participant is in main focus vs PiP
  const primaryRemote =
    remotePeers.find((p) => p.screenTrack) ||
    remotePeers.find((p) => p.videoTrack) ||
    remotePeers[0] ||
    null;

  const focusedRemote =
    focusTarget === 'local'
      ? null
      : focusTarget === 'auto'
        ? primaryRemote
        : remotePeers.find((p) => p.identity === focusTarget) || primaryRemote;

  const isLocalMain = focusTarget === 'local' || (!focusedRemote && hasLocalVideoOrScreen);

  const localDisplayTrack = localScreenTrack || localVideoTrack;
  const focusedRemoteTrack = focusedRemote
    ? focusedRemote.screenTrack || focusedRemote.videoTrack
    : null;

  const pipShowsRemote = isLocalMain && Boolean(focusedRemote);
  const pipTrack = pipShowsRemote ? focusedRemoteTrack : localDisplayTrack;
  const pipMirrored = !pipShowsRemote && !localScreenTrack && facingMode === 'user';
  const pipLabel = pipShowsRemote
    ? focusedRemote?.name || 'Caller'
    : localScreenTrack
      ? 'Your screen'
      : 'You';

  const handleSwapFocus = () => {
    if (isLocalMain) {
      if (primaryRemote) setFocusTarget(primaryRemote.identity);
    } else {
      setFocusTarget('local');
    }
  };

  const formattedTime =
    remotePeers.length > 0
      ? formatDuration(elapsedSec)
      : activeCall.isInitiator
        ? 'Ringing...'
        : 'Connecting...';

  const displayTitle = activeCall.peerUsername
    ? `@${activeCall.peerUsername}`
    : activeCall.peerName || activeCall.roomName;

  const peerAvatarSrc = resolveAvatarUrl(
    activeCall.peerAvatarUrl,
    activeCall.peerUsername || activeCall.peerName || activeCall.roomName
  );
  const selfAvatarSrc = resolveAvatarUrl(
    currentUser?.avatarUrl,
    currentUser?.username || currentUser?.id || currentUser?.name
  );

  // Always mount remote audio players even when minimized!
  const remoteAudioPlayers = remotePeers.flatMap((peer) =>
    peer.audioTracks.map((track, idx) => (
      <TrackAudioPlayer
        key={`${peer.identity}-audio-${track.sid || idx}`}
        track={track}
        muted={speakerMuted}
      />
    ))
  );

  if (activeCallMinimized) {
    return (
      <>
        {remoteAudioPlayers}
        <div
          role="region"
          aria-label="Active call bar"
          className="fixed top-[max(0.75rem,env(safe-area-inset-top))] right-3 z-[270] bg-slate-900/95 backdrop-blur-xl text-white border border-white/15 rounded-2xl px-3 py-2 shadow-2xl flex items-center gap-2.5 max-w-[calc(100vw-1.5rem)] animate-pop-in"
        >
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
          </span>
          <img
            src={peerAvatarSrc}
            alt=""
            className="w-8 h-8 rounded-full object-cover shrink-0 bg-slate-800"
          />
          <button
            type="button"
            onClick={() => setActiveCallMinimized(false)}
            className="text-left min-w-0 pr-1"
          >
            <p className="text-xs font-bold truncate max-w-[120px]">{displayTitle}</p>
            <p className="text-[11px] text-emerald-400 font-mono tabular-nums">{formattedTime}</p>
          </button>
          <button
            type="button"
            onClick={toggleMic}
            aria-label={micMuted ? 'Unmute mic' : 'Mute mic'}
            className={`w-8 h-8 rounded-xl flex items-center justify-center ${
              micMuted ? 'bg-rose-500 text-white' : 'bg-white/10 hover:bg-white/20'
            }`}
          >
            {micMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setActiveCallMinimized(false)}
            aria-label="Expand call"
            className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={endActiveCall}
            aria-label="End call"
            className="w-8 h-8 rounded-xl bg-rose-600 hover:bg-rose-700 flex items-center justify-center"
          >
            <PhoneOff className="w-3.5 h-3.5" />
          </button>
        </div>
      </>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Voice and video call"
      className="fixed inset-0 z-[270] bg-slate-950 p-0 sm:p-6 sm:bg-slate-950/85 sm:backdrop-blur-md flex items-center justify-center"
    >
      {remoteAudioPlayers}

      <div className="relative w-full h-full sm:max-w-4xl sm:h-[min(88vh,740px)] sm:rounded-3xl sm:border sm:border-white/10 overflow-hidden bg-[#060913] text-white shadow-2xl flex flex-col">
        {/* MAIN STAGE */}
        {isVideoStage ? (
          <div
            className="absolute inset-0 bg-black"
            onClick={() => setControlsVisible((v) => !v)}
          >
            {status === 'connecting' ? (
              <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-[#070B14]">
                <img
                  src={peerAvatarSrc}
                  alt=""
                  className="w-20 h-20 rounded-full object-cover border-2 border-white/20 shadow-lg"
                />
                <Loader2 className="w-7 h-7 animate-spin text-[#007BFF]" />
                <p className="text-sm font-semibold text-slate-200">Connecting video call...</p>
              </div>
            ) : status === 'error' ? (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#070B14] space-y-3">
                <div className="w-14 h-14 rounded-2xl bg-white/10 flex items-center justify-center text-slate-300">
                  <Users className="w-7 h-7" />
                </div>
                <p className="text-base font-bold">{errorMessage}</p>
                <p className="text-xs text-slate-400 max-w-sm">
                  Configure LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET on the server to connect live calls.
                </p>
              </div>
            ) : layoutMode === 'grid' && remotePeers.length >= 2 ? (
              <div className="w-full h-full p-2 pt-20 pb-28 grid grid-cols-2 gap-2 auto-rows-fr bg-[#070B14]">
                {remotePeers.map((peer) => {
                  const pTrack = peer.screenTrack || peer.videoTrack;
                  return (
                    <button
                      key={peer.identity}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFocusTarget(peer.identity);
                        setLayoutMode('focus');
                      }}
                      className={`relative rounded-2xl overflow-hidden bg-slate-900 border ${
                        peer.isSpeaking ? 'border-emerald-400 ring-2 ring-emerald-400/50' : 'border-white/10'
                      }`}
                    >
                      {pTrack ? (
                        <TrackVideoView track={pTrack} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center gap-2">
                          <img
                            src={resolveAvatarUrl(undefined, peer.name)}
                            alt=""
                            className="w-16 h-16 rounded-full object-cover bg-slate-800"
                          />
                        </div>
                      )}
                      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between">
                        <span className="px-2 py-0.5 rounded-lg bg-black/60 backdrop-blur-md text-[11px] font-semibold truncate">
                          {peer.name}
                        </span>
                        {peer.isAudioMuted && (
                          <span className="w-6 h-6 rounded-full bg-rose-500/90 flex items-center justify-center">
                            <MicOff className="w-3 h-3" />
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFocusTarget('local');
                    setLayoutMode('focus');
                  }}
                  className="relative rounded-2xl overflow-hidden bg-slate-900 border border-white/10"
                >
                  {localDisplayTrack ? (
                    <TrackVideoView
                      track={localDisplayTrack}
                      mirrored={!localScreenTrack && facingMode === 'user'}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <img src={selfAvatarSrc} alt="" className="w-16 h-16 rounded-full object-cover" />
                    </div>
                  )}
                  <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-lg bg-black/60 backdrop-blur-md text-[11px] font-semibold">
                    You
                  </span>
                </button>
              </div>
            ) : isLocalMain ? (
              localDisplayTrack ? (
                <TrackVideoView
                  track={localDisplayTrack}
                  mirrored={!localScreenTrack && facingMode === 'user'}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-[#070B14]">
                  <img
                    src={selfAvatarSrc}
                    alt=""
                    className="w-24 h-24 rounded-full object-cover border-2 border-white/20"
                  />
                  <p className="text-sm font-semibold">Camera is off</p>
                </div>
              )
            ) : focusedRemote ? (
              focusedRemoteTrack ? (
                <TrackVideoView
                  track={focusedRemoteTrack}
                  className={`w-full h-full ${focusedRemote.screenTrack ? 'object-contain bg-black' : 'object-cover'}`}
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-[#070B14]">
                  <div className="relative">
                    {focusedRemote.isSpeaking && (
                      <span className="absolute -inset-3 rounded-full bg-[#007BFF]/30 animate-ping" />
                    )}
                    <img
                      src={peerAvatarSrc}
                      alt=""
                      className="relative w-24 h-24 rounded-full object-cover border-2 border-white/20"
                    />
                  </div>
                  <p className="text-base font-bold">{focusedRemote.name}</p>
                  <p className="text-xs text-slate-400">Camera is off</p>
                </div>
              )
            ) : (
              /* Waiting for remote participant: show full-bleed self preview + subtle ringing pill */
              <div className="relative w-full h-full bg-[#070B14]">
                {localDisplayTrack ? (
                  <TrackVideoView
                    track={localDisplayTrack}
                    mirrored={!localScreenTrack && facingMode === 'user'}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-3">
                    <img
                      src={peerAvatarSrc}
                      alt=""
                      className="w-24 h-24 rounded-full object-cover border-2 border-white/20"
                    />
                  </div>
                )}
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none bg-black/25">
                  <div className="px-4 py-2 rounded-full bg-black/60 backdrop-blur-md border border-white/15 flex items-center gap-2.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span className="text-xs font-semibold">
                      {activeCall.isInitiator
                        ? `Calling ${displayTitle}...`
                        : 'Waiting for participant...'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Floating PiP Corner Preview (shows non-focused participant; tap to swap!) */}
            {status === 'connected' && (remotePeers.length > 0 || isLocalMain) && (
              hidePip ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setHidePip(false);
                  }}
                  aria-label="Show video preview"
                  className="absolute bottom-[calc(6.5rem+env(safe-area-inset-bottom))] right-4 z-20 px-3 py-1.5 rounded-full bg-black/65 backdrop-blur-md border border-white/20 text-[11px] font-semibold flex items-center gap-1.5 shadow-lg"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Preview</span>
                </button>
              ) : (
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSwapFocus();
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSwapFocus();
                    }
                  }}
                  aria-label={`Switch focus to ${pipLabel}`}
                  className="absolute bottom-[calc(6.5rem+env(safe-area-inset-bottom))] right-4 z-20 w-28 h-40 sm:w-36 sm:h-48 rounded-2xl overflow-hidden border border-white/25 bg-slate-900/90 shadow-2xl cursor-pointer group"
                >
                  {pipTrack ? (
                    <TrackVideoView
                      track={pipTrack}
                      mirrored={pipMirrored}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 bg-slate-900">
                      <img
                        src={pipShowsRemote ? peerAvatarSrc : selfAvatarSrc}
                        alt=""
                        className="w-11 h-11 rounded-full object-cover border border-white/15"
                      />
                      <span className="text-[10px] text-slate-300 font-medium">Cam off</span>
                    </div>
                  )}

                  <div className="absolute inset-x-0 bottom-0 px-2 py-1 bg-gradient-to-t from-black/80 to-transparent flex items-center justify-between">
                    <span className="text-[10px] font-semibold truncate">{pipLabel}</span>
                    <ArrowLeftRight className="w-3 h-3 opacity-80 shrink-0" />
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setHidePip(true);
                    }}
                    aria-label="Hide preview"
                    className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/60 hover:bg-black/80 flex items-center justify-center opacity-85"
                  >
                    <EyeOff className="w-3 h-3" />
                  </button>
                </div>
              )
            )}

            {/* Multi-participant horizontal strip when 2+ remotes in focus mode */}
            {status === 'connected' && layoutMode === 'focus' && remotePeers.length > 1 && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-[calc(6.5rem+env(safe-area-inset-bottom))] left-4 right-36 z-20 flex items-center gap-2 overflow-x-auto scrollbar-hide"
              >
                {remotePeers.map((peer) => {
                  const selected = focusedRemote?.identity === peer.identity && !isLocalMain;
                  return (
                    <button
                      key={peer.identity}
                      type="button"
                      onClick={() => setFocusTarget(peer.identity)}
                      className={`shrink-0 px-2.5 py-1.5 rounded-xl bg-black/65 backdrop-blur-md border text-[11px] font-semibold flex items-center gap-1.5 ${
                        selected ? 'border-[#007BFF] text-white' : 'border-white/15 text-slate-300'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          peer.isSpeaking ? 'bg-emerald-400' : 'bg-slate-400'
                        }`}
                      />
                      <span className="truncate max-w-[90px]">{peer.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* AUDIO-ONLY VOICE CALL STAGE */
          <div className="flex-1 relative flex flex-col items-center justify-center px-6 pt-20 pb-36 bg-[#070B14] overflow-hidden">
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-[radial-gradient(circle_at_50%_38%,rgba(0,123,255,0.22),transparent_62%)] pointer-events-none"
            />

            {status === 'connecting' ? (
              <div className="relative z-10 flex flex-col items-center gap-4 text-center">
                <img
                  src={peerAvatarSrc}
                  alt=""
                  className="w-28 h-28 rounded-full object-cover border-4 border-white/15 shadow-2xl"
                />
                <Loader2 className="w-6 h-6 animate-spin text-[#007BFF]" />
                <p className="text-sm font-medium text-slate-300">Connecting voice call...</p>
              </div>
            ) : status === 'error' ? (
              <div className="relative z-10 max-w-sm text-center space-y-3">
                <div className="w-16 h-16 rounded-2xl bg-white/10 mx-auto flex items-center justify-center text-slate-300">
                  <Users className="w-7 h-7" />
                </div>
                <p className="text-base font-bold">{errorMessage}</p>
                <p className="text-xs text-slate-400">
                  Configure LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET on the server to connect live calls.
                </p>
              </div>
            ) : remotePeers.length > 1 ? (
              <div className="relative z-10 w-full max-w-md space-y-6 text-center">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 justify-items-center">
                  {remotePeers.map((peer) => (
                    <div key={peer.identity} className="flex flex-col items-center gap-2">
                      <div className="relative">
                        {peer.isSpeaking && (
                          <span className="absolute -inset-2 rounded-full bg-emerald-400/30 animate-ping" />
                        )}
                        <img
                          src={resolveAvatarUrl(undefined, peer.name)}
                          alt=""
                          className={`relative w-20 h-20 rounded-full object-cover border-2 ${
                            peer.isSpeaking ? 'border-emerald-400' : 'border-white/15'
                          }`}
                        />
                        {peer.isAudioMuted && (
                          <span className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-rose-500 flex items-center justify-center border-2 border-[#070B14]">
                            <MicOff className="w-3 h-3" />
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-semibold truncate max-w-[110px]">{peer.name}</p>
                    </div>
                  ))}
                </div>
                <p className="text-sm font-mono tabular-nums text-emerald-400">{formattedTime}</p>
              </div>
            ) : (
              <div className="relative z-10 flex flex-col items-center text-center">
                <div className="relative mb-6">
                  {(remotePeers[0]?.isSpeaking || localIsSpeaking || remotePeers.length === 0) && (
                    <>
                      <span className="absolute -inset-4 rounded-full border border-[#007BFF]/35 animate-ping" />
                      <span className="absolute -inset-8 rounded-full border border-[#007BFF]/15 animate-pulse" />
                    </>
                  )}
                  <img
                    src={peerAvatarSrc}
                    alt={displayTitle}
                    className="relative w-32 h-32 rounded-full object-cover border-4 border-white/15 shadow-2xl bg-slate-800"
                  />
                  {remotePeers[0]?.isAudioMuted && (
                    <span
                      title="Peer muted"
                      className="absolute bottom-1 right-1 w-8 h-8 rounded-full bg-rose-500 flex items-center justify-center border-2 border-[#070B14]"
                    >
                      <MicOff className="w-4 h-4" />
                    </span>
                  )}
                </div>

                <h2 className="text-2xl font-extrabold tracking-tight">{displayTitle}</h2>
                <p className="mt-1.5 text-sm font-mono tabular-nums text-emerald-400">
                  {formattedTime}
                </p>
                <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-[11px] text-slate-300">
                  <Wifi className="w-3 h-3 text-emerald-400" />
                  <span>Voice Call · Audio Only</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* FLOATING REACTIONS LAYER */}
        <div className="pointer-events-none absolute inset-0 z-30 overflow-hidden">
          {floatingReactions.map((r) => (
            <div
              key={r.id}
              style={{ left: `${r.leftPct}%` }}
              className="absolute bottom-28 flex flex-col items-center animate-slide-up"
            >
              <span className="text-3xl drop-shadow-lg">{r.emoji}</span>
              <span className="text-[10px] font-semibold bg-black/60 px-2 py-0.5 rounded-full mt-0.5">
                {r.sender}
              </span>
            </div>
          ))}
        </div>

        {/* FLOATING TOP CHROME */}
        <div
          className={`absolute top-0 inset-x-0 z-30 pt-[max(0.75rem,env(safe-area-inset-top))] px-4 pb-6 bg-gradient-to-b from-black/75 via-black/35 to-transparent flex items-center justify-between gap-2 transition-opacity duration-200 ${
            isVideoStage && !controlsVisible && status === 'connected'
              ? 'opacity-0 pointer-events-none'
              : 'opacity-100'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setActiveCallMinimized(true)}
              aria-label="Minimize call"
              title="Minimize to chat"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md flex items-center justify-center shrink-0"
            >
              <Minimize2 className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-bold truncate drop-shadow">{displayTitle}</p>
              <p className="text-[11px] text-slate-200/90 font-mono tabular-nums drop-shadow">
                {status === 'connecting'
                  ? 'Connecting...'
                  : status === 'error'
                    ? 'Call unavailable'
                    : `${formattedTime} · ${remotePeers.length + 1} in call`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isVideoStage && status === 'connected' && remotePeers.length > 0 && (
              <button
                type="button"
                onClick={handleSwapFocus}
                aria-label="Swap video focus"
                title="Switch focus between you and caller"
                className="h-10 px-3 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md text-xs font-semibold flex items-center gap-1.5"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{isLocalMain ? 'View Caller' : 'View Self'}</span>
              </button>
            )}

            {isVideoStage && remotePeers.length >= 2 && (
              <button
                type="button"
                onClick={() => setLayoutMode((m) => (m === 'focus' ? 'grid' : 'focus'))}
                aria-label="Toggle grid layout"
                title="Grid / Focus view"
                className={`w-10 h-10 rounded-full backdrop-blur-md flex items-center justify-center ${
                  layoutMode === 'grid' ? 'bg-[#007BFF] text-white' : 'bg-white/10 hover:bg-white/20'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowInviteSheet(true)}
              aria-label="Add participants"
              title="Add participants"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md flex items-center justify-center"
            >
              <UserPlus className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={endActiveCall}
              aria-label="Close call"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* FLOATING BOTTOM CONTROLS DOCK */}
        <div
          onClick={(e) => e.stopPropagation()}
          className={`absolute bottom-0 inset-x-0 z-30 pt-8 pb-[max(1.25rem,env(safe-area-inset-bottom))] px-4 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex flex-col items-center gap-3 transition-opacity duration-200 ${
            isVideoStage && !controlsVisible && status === 'connected'
              ? 'opacity-0 pointer-events-none'
              : 'opacity-100'
          }`}
        >
          {showReactionTray && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-slate-900/90 backdrop-blur-xl border border-white/15 shadow-xl animate-pop-in">
              {CALL_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => handleSendReaction(emoji)}
                  className="w-10 h-10 rounded-full hover:bg-white/10 text-xl flex items-center justify-center transition-transform active:scale-90"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center justify-center flex-wrap gap-2.5 sm:gap-3.5 px-3 py-2.5 rounded-3xl bg-white/10 backdrop-blur-xl border border-white/15 shadow-2xl">
            <button
              type="button"
              onClick={() => setSpeakerMuted((m) => !m)}
              disabled={status !== 'connected'}
              aria-label={speakerMuted ? 'Unmute call audio' : 'Mute call audio'}
              title={speakerMuted ? 'Audio muted' : 'Speaker on'}
              className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors disabled:opacity-40 ${
                speakerMuted ? 'bg-amber-500 text-white' : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
            >
              {speakerMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>

            <button
              type="button"
              onClick={toggleMic}
              disabled={status !== 'connected'}
              aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
              title={micMuted ? 'Unmute mic' : 'Mute mic'}
              className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors disabled:opacity-40 ${
                micMuted ? 'bg-rose-500 text-white' : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
            >
              {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>

            {isVideoStage ? (
              <>
                <button
                  type="button"
                  onClick={toggleCam}
                  disabled={status !== 'connected'}
                  aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}
                  title={cameraOff ? 'Turn camera on' : 'Turn camera off'}
                  className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors disabled:opacity-40 ${
                    cameraOff ? 'bg-white/15 hover:bg-white/25 text-slate-300' : 'bg-[#007BFF] text-white'
                  }`}
                >
                  {cameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                </button>

                <button
                  type="button"
                  onClick={handleFlipCamera}
                  disabled={status !== 'connected' || cameraOff}
                  aria-label="Flip camera"
                  title="Switch front/back camera"
                  className="w-12 h-12 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors disabled:opacity-40"
                >
                  <SwitchCamera className="w-5 h-5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleSwitchToVideo}
                disabled={status !== 'connected'}
                aria-label="Switch to video call"
                title="Switch to video call"
                className="h-12 px-4 rounded-full bg-[#007BFF] hover:bg-blue-600 text-white font-semibold text-xs flex items-center gap-2 transition-colors disabled:opacity-40"
              >
                <Video className="w-4 h-4" />
                <span>Video</span>
              </button>
            )}

            {canScreenShare && (
              <button
                type="button"
                onClick={handleToggleScreenShare}
                disabled={status !== 'connected'}
                aria-label={isScreenSharing ? 'Stop screen share' : 'Share screen'}
                title={isScreenSharing ? 'Stop screen share' : 'Share screen'}
                className={`hidden sm:flex w-12 h-12 rounded-full items-center justify-center transition-colors disabled:opacity-40 ${
                  isScreenSharing ? 'bg-emerald-500 text-white' : 'bg-white/15 hover:bg-white/25 text-white'
                }`}
              >
                <MonitorUp className="w-5 h-5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowReactionTray((v) => !v)}
              disabled={status !== 'connected'}
              aria-label="Send reaction"
              title="Send reaction"
              className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors disabled:opacity-40 ${
                showReactionTray ? 'bg-[#007BFF] text-white' : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
            >
              <Smile className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={endActiveCall}
              aria-label="End call"
              className="px-5 h-12 rounded-full bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm flex items-center gap-2 transition-colors shadow-lg"
            >
              <PhoneOff className="w-4 h-4" />
              <span>End</span>
            </button>
          </div>
        </div>

        {/* ADD PARTICIPANTS MODAL SHEET */}
        {showInviteSheet && (
          <div
            onClick={() => setShowInviteSheet(false)}
            className="absolute inset-0 z-40 bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-sm bg-slate-900 border border-white/15 rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-h-[70vh] flex flex-col gap-3 animate-slide-up"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold">Add to Call</h3>
                  <p className="text-xs text-slate-400">Invite friends or room members</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowInviteSheet(false)}
                  aria-label="Close invite list"
                  className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                {invitableContacts.length === 0 ? (
                  <p className="text-xs text-slate-400 py-8 text-center">
                    No other friends or members available to invite right now.
                  </p>
                ) : (
                  invitableContacts.map((person) => {
                    const alreadyInvited = invitedIds.has(person.id);
                    return (
                      <div
                        key={person.id}
                        className="flex items-center justify-between gap-3 p-2.5 rounded-2xl bg-white/5 border border-white/10"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative shrink-0">
                            <img
                              src={resolveAvatarUrl(person.avatarUrl, person.username || person.name)}
                              alt=""
                              className="w-10 h-10 rounded-full object-cover bg-slate-800"
                            />
                            {person.isOnline && (
                              <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-slate-900" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold truncate">{person.name}</p>
                            {person.username && (
                              <p className="text-[11px] text-slate-400 truncate">@{person.username}</p>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={alreadyInvited}
                          onClick={() => {
                            inviteToActiveCall(person.id);
                            setInvitedIds((prev) => new Set([...prev, person.id]));
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-colors ${
                            alreadyInvited
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-[#007BFF] hover:bg-blue-600 text-white'
                          }`}
                        >
                          {alreadyInvited ? 'Ringing...' : 'Invite'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
