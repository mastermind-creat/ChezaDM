import React, { useEffect, useRef, useState } from 'react';
import { Room as LiveKitRoom, RoomEvent, Track } from 'livekit-client';
import {
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Users,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';

export const CallModal: React.FC = () => {
  const { activeCall, endActiveCall, requestCallToken, theme } = useApp();
  const [status, setStatus] = useState<'connecting' | 'connected' | 'error'>('connecting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(activeCall?.kind !== 'video');
  const [remoteCount, setRemoteCount] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);

  const lkRoomRef = useRef<LiveKitRoom | null>(null);
  const localVideoRef = useRef<HTMLDivElement>(null);
  const remoteMediaRef = useRef<HTMLDivElement>(null);
  const t = THEMES[theme];

  useEffect(() => {
    if (!activeCall) return;
    setStatus('connecting');
    setErrorMessage(null);
    setElapsedSec(0);
    setMicMuted(false);
    setCameraOff(activeCall.kind !== 'video');

    let cancelled = false;
    const lkRoom = new LiveKitRoom({
      adaptiveStream: true,
      dynacast: true,
    });
    lkRoomRef.current = lkRoom;

    const attachTrack = (track: Track) => {
      if (track.kind === Track.Kind.Video && remoteMediaRef.current) {
        const el = track.attach();
        el.className = 'w-full h-full object-cover rounded-2xl bg-slate-900';
        remoteMediaRef.current.appendChild(el);
      } else if (track.kind === Track.Kind.Audio && remoteMediaRef.current) {
        const el = track.attach();
        remoteMediaRef.current.appendChild(el);
      }
    };

    const detachTrack = (track: Track) => {
      track.detach().forEach((el) => el.remove());
    };

    lkRoom.on(RoomEvent.ParticipantConnected, () => {
      setRemoteCount(lkRoom.remoteParticipants.size);
    });
    lkRoom.on(RoomEvent.ParticipantDisconnected, () => {
      setRemoteCount(lkRoom.remoteParticipants.size);
    });
    lkRoom.on(RoomEvent.TrackSubscribed, (track) => {
      attachTrack(track);
      setRemoteCount(lkRoom.remoteParticipants.size);
    });
    lkRoom.on(RoomEvent.TrackUnsubscribed, (track) => {
      detachTrack(track);
    });
    lkRoom.on(RoomEvent.LocalTrackPublished, (pub) => {
      if (pub.track && pub.track.kind === Track.Kind.Video && localVideoRef.current) {
        const el = pub.track.attach();
        el.className = 'w-full h-full object-cover rounded-xl';
        localVideoRef.current.innerHTML = '';
        localVideoRef.current.appendChild(el);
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
        const { token, url } = await requestCallToken(activeCall.roomId);
        if (cancelled) return;
        await lkRoom.connect(url, token);
        if (cancelled) {
          lkRoom.disconnect();
          return;
        }
        await lkRoom.localParticipant.setMicrophoneEnabled(true);
        if (activeCall.kind === 'video') {
          await lkRoom.localParticipant.setCameraEnabled(true);
        }
        setRemoteCount(lkRoom.remoteParticipants.size);
        setStatus('connected');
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
  }, [activeCall?.callId]);

  useEffect(() => {
    if (status !== 'connected') return;
    const timer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  if (!activeCall) return null;

  const toggleMic = async () => {
    const lkRoom = lkRoomRef.current;
    if (!lkRoom) return;
    const nextMuted = !micMuted;
    await lkRoom.localParticipant.setMicrophoneEnabled(!nextMuted).catch(() => {});
    setMicMuted(nextMuted);
  };

  const toggleCam = async () => {
    const lkRoom = lkRoomRef.current;
    if (!lkRoom) return;
    const nextOff = !cameraOff;
    await lkRoom.localParticipant.setCameraEnabled(!nextOff).catch(() => {});
    setCameraOff(nextOff);
  };

  const mins = Math.floor(elapsedSec / 60);
  const secs = elapsedSec % 60;
  const formattedTime = `${mins}:${secs.toString().padStart(2, '0')}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Voice and video call"
      className="fixed inset-0 z-[270] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl rounded-3xl bg-slate-900 border border-slate-800 text-white shadow-2xl overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-bold truncate">
              {activeCall.peerName || activeCall.roomName}
            </p>
            <p className="text-xs text-slate-400">
              {status === 'connecting'
                ? 'Connecting call...'
                : status === 'connected'
                  ? `${formattedTime} · ${remoteCount + 1} in call`
                  : 'Call unavailable'}
            </p>
          </div>
          <button
            type="button"
            onClick={endActiveCall}
            aria-label="Close call"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative min-h-[300px] sm:min-h-[360px] bg-slate-950 flex items-center justify-center p-4">
          {status === 'connecting' && (
            <div className="flex flex-col items-center gap-3 text-slate-300">
              <Loader2 className="w-8 h-8 animate-spin text-[#007BFF]" />
              <p className="text-sm font-medium">
                Joining {activeCall.kind === 'video' ? 'video' : 'voice'} call...
              </p>
            </div>
          )}

          {status === 'error' && (
            <div className="max-w-sm text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-slate-800 mx-auto flex items-center justify-center text-slate-300">
                <Users className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold">{errorMessage}</p>
              <p className="text-xs text-slate-400">
                Configure LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET on the server to connect live calls.
              </p>
            </div>
          )}

          <div
            ref={remoteMediaRef}
            className={`w-full h-full grid gap-3 ${
              remoteCount > 1 ? 'grid-cols-2' : 'grid-cols-1'
            } ${status !== 'connected' ? 'hidden' : ''}`}
          />

          {status === 'connected' && remoteCount === 0 && (
            <div className="pointer-events-none flex flex-col items-center gap-2 text-slate-400">
              <div className="w-16 h-16 rounded-full bg-slate-800 flex items-center justify-center">
                <Users className="w-7 h-7" />
              </div>
              <p className="text-xs font-medium">Waiting for participant to join...</p>
            </div>
          )}

          {status === 'connected' && !cameraOff && (
            <div
              ref={localVideoRef}
              className="absolute bottom-4 right-4 w-32 h-24 rounded-xl overflow-hidden border border-slate-700 bg-slate-900 shadow-lg"
            />
          )}
        </div>

        <div className={`px-6 py-4 border-t border-slate-800 flex items-center justify-center gap-4 ${t.text}`}>
          <button
            type="button"
            onClick={toggleMic}
            disabled={status !== 'connected'}
            aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
            className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors disabled:opacity-40 ${
              micMuted ? 'bg-rose-500 text-white' : 'bg-slate-800 hover:bg-slate-700 text-white'
            }`}
          >
            {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={toggleCam}
            disabled={status !== 'connected'}
            aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}
            className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors disabled:opacity-40 ${
              cameraOff ? 'bg-slate-800 hover:bg-slate-700 text-slate-300' : 'bg-[#007BFF] text-white'
            }`}
          >
            {cameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={endActiveCall}
            aria-label="End call"
            className="px-5 h-12 rounded-full bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm flex items-center gap-2 transition-colors"
          >
            <PhoneOff className="w-4 h-4" />
            <span>End</span>
          </button>
        </div>
      </div>
    </div>
  );
};
