import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Audio } from 'expo-av';
import { Pause, Play } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';

export interface VoiceNoteBubbleProps {
  src: string;
  durationSec?: number;
  waveform?: number[];
  isMe: boolean;
}

const DEFAULT_BARS = [
  0.32, 0.54, 0.78, 0.45, 0.88, 0.62, 0.4, 0.72, 0.92, 0.58,
  0.35, 0.68, 0.84, 0.5, 0.74, 0.6, 0.42, 0.79, 0.64, 0.38,
  0.55, 0.7, 0.48, 0.34,
];

const SPEEDS = [1, 1.5, 2];

function formatTimeSec(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const rounded = Math.floor(sec);
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

export default function VoiceNoteBubble({
  src,
  durationSec = 0,
  waveform,
  isMe,
}: VoiceNoteBubbleProps) {
  const { theme, accent } = useTheme();

  const soundRef = useRef<Audio.Sound | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [duration, setDuration] = useState(durationSec);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const bars =
    Array.isArray(waveform) && waveform.length >= 8
      ? waveform.slice(0, 24).map((v) => Math.max(0.18, Math.min(1, v)))
      : DEFAULT_BARS;

  // Unload on unmount
  useEffect(() => {
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      soundRef.current?.unloadAsync().catch(() => {});
    };
  }, []);

  const stopInterval = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const handlePlay = useCallback(async () => {
    if (loadFailed) return;
    try {
      await Audio.setAudioModeAsync({ playsInSilentModeIOS: true });

      if (soundRef.current === null) {
        const { sound, status } = await Audio.Sound.createAsync(
          { uri: src },
          { shouldPlay: false, rate: SPEEDS[speedIdx], shouldCorrectPitch: true }
        );
        soundRef.current = sound;
        if (status.isLoaded && status.durationMillis) {
          setDuration(status.durationMillis / 1000);
        }
        sound.setOnPlaybackStatusUpdate((s: import('expo-av').AVPlaybackStatus) => {
          if (!s.isLoaded) return;
          if (s.didJustFinish) {
            setIsPlaying(false);
            setCurrentSec(0);
            stopInterval();
          }
        });
      }

      await soundRef.current.playAsync();
      setIsPlaying(true);

      intervalRef.current = setInterval(async () => {
        const status = await soundRef.current?.getStatusAsync();
        if (status?.isLoaded) {
          setCurrentSec((status.positionMillis ?? 0) / 1000);
        }
      }, 200);
    } catch {
      setLoadFailed(true);
    }
  }, [src, loadFailed, speedIdx, stopInterval]);

  const handlePause = useCallback(async () => {
    stopInterval();
    try {
      await soundRef.current?.pauseAsync();
    } catch {
      // ignore
    }
    setIsPlaying(false);
  }, [stopInterval]);

  const handleTogglePlay = useCallback(() => {
    if (isPlaying) {
      handlePause();
    } else {
      handlePlay();
    }
  }, [isPlaying, handlePlay, handlePause]);

  const handleCycleSpeed = useCallback(async () => {
    const next = (speedIdx + 1) % SPEEDS.length;
    setSpeedIdx(next);
    try {
      await soundRef.current?.setRateAsync(SPEEDS[next], true);
    } catch {
      // ignore
    }
  }, [speedIdx]);

  const progress = duration > 0 ? Math.min(1, currentSec / duration) : 0;

  const playedColor = accent.hex;
  const unplayedColor = isMe ? 'rgba(255,255,255,0.35)' : `${theme.muted}66`; // 40% opacity via hex

  return (
    <View style={styles.container}>
      {/* Play/Pause button */}
      <TouchableOpacity
        style={[
          styles.playBtn,
          { backgroundColor: isMe ? 'rgba(255,255,255,0.2)' : accent.hex },
        ]}
        onPress={handleTogglePlay}
        activeOpacity={0.75}
      >
        {isPlaying ? (
          <Pause color="#fff" size={16} />
        ) : (
          <Play color="#fff" size={16} style={{ marginLeft: 2 }} />
        )}
      </TouchableOpacity>

      {/* Waveform + time row */}
      <View style={styles.rightSection}>
        {/* Waveform bars */}
        <View style={styles.waveform}>
          {bars.map((amp, idx) => {
            const barRatio = (idx + 1) / bars.length;
            const filled = barRatio <= progress;
            return (
              <View
                key={idx}
                style={[
                  styles.bar,
                  {
                    height: Math.round(amp * 24),
                    backgroundColor: filled ? playedColor : unplayedColor,
                  },
                ]}
              />
            );
          })}
        </View>

        {/* Duration + speed row */}
        <View style={styles.bottomRow}>
          <Text style={[styles.durationText, { color: isMe ? 'rgba(255,255,255,0.85)' : theme.muted }]}>
            {isPlaying || currentSec > 0
              ? formatTimeSec(currentSec)
              : formatTimeSec(duration)}
          </Text>
          <TouchableOpacity
            style={[
              styles.speedBtn,
              { backgroundColor: isMe ? 'rgba(255,255,255,0.15)' : theme.border },
            ]}
            onPress={handleCycleSpeed}
          >
            <Text style={[styles.speedText, { color: isMe ? '#fff' : theme.text }]}>
              {SPEEDS[speedIdx]}x
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 200,
    maxWidth: 280,
    paddingVertical: 2,
  },
  playBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  rightSection: {
    flex: 1,
    gap: 4,
  },
  waveform: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 28,
    gap: 2,
  },
  bar: {
    flex: 1,
    borderRadius: 2,
    minHeight: 4,
  },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  durationText: {
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
  speedBtn: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  speedText: {
    fontSize: 10,
    fontWeight: '600',
  },
});
