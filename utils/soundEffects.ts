export interface SoundEffectMeta {
  id: string;
  label: string;
  hint: string;
}

export const SOUNDBOARD_EFFECTS: SoundEffectMeta[] = [
  { id: 'airhorn', label: 'Hype Horn', hint: 'Celebrate a big moment' },
  { id: 'rimshot', label: 'Rimshot', hint: 'Ba-dum-tss for jokes' },
  { id: 'applause', label: 'Applause', hint: 'Group cheer' },
  { id: 'drumroll', label: 'Drumroll', hint: 'Build suspense' },
  { id: 'victory', label: 'Victory Chime', hint: 'Level-up fanfare' },
  { id: 'buzzer', label: 'Buzzer', hint: 'Wrong answer buzz' },
];

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx) {
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

export function playSoundEffect(effectId: string): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  switch (effectId) {
    case 'airhorn': {
      [0, 0.14].forEach((offset, i) => {
        const dur = i === 0 ? 0.11 : 0.35;
        [370, 554.37, 740].forEach((freq) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq, now + offset);
          gain.gain.setValueAtTime(0.001, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.055, now + offset + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + offset);
          osc.stop(now + offset + dur + 0.02);
        });
      });
      break;
    }

    case 'rimshot': {
      const hit = (t: number, freq: number, dur: number, vol = 0.12) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        osc.frequency.exponentialRampToValueAtTime(60, t + dur);
        gain.gain.setValueAtTime(vol, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + dur + 0.01);
      };
      hit(now, 220, 0.09);
      hit(now + 0.12, 220, 0.09);
      hit(now + 0.25, 160, 0.14);

      // Crash cymbal noise tail
      const bufSize = Math.floor(ctx.sampleRate * 0.45);
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(3200, now + 0.36);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.09, now + 0.36);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start(now + 0.36);
      break;
    }

    case 'applause': {
      for (let c = 0; c < 14; c++) {
        const start = now + c * 0.055 + Math.random() * 0.02;
        const bufSize = Math.floor(ctx.sampleRate * 0.06);
        const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
        const noise = ctx.createBufferSource();
        noise.buffer = buf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(900 + Math.random() * 1400, start);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.08, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.055);
        noise.connect(bp);
        bp.connect(gain);
        gain.connect(ctx.destination);
        noise.start(start);
      }
      break;
    }

    case 'drumroll': {
      for (let i = 0; i < 16; i++) {
        const t = now + i * 0.05;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(160 + (i % 2) * 18, t);
        osc.frequency.exponentialRampToValueAtTime(75, t + 0.045);
        gain.gain.setValueAtTime(0.04 + i * 0.006, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.05);
      }
      break;
    }

    case 'victory': {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        const t = now + idx * 0.085;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.exponentialRampToValueAtTime(0.11, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.3);
      });
      break;
    }

    case 'buzzer': {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(125, now);
      osc.frequency.linearRampToValueAtTime(95, now + 0.35);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.4);
      break;
    }
  }
}

export function startIncomingRingtone(): () => void {
  if (typeof window === 'undefined') return () => {};
  let stopped = false;
  let intervalId: number | null = null;
  let activeNodes: Array<{ osc: OscillatorNode; gain: GainNode }> = [];

  const playBurst = () => {
    if (stopped) return;
    const ctx = getAudioContext();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    // Two gentle harmonic chimes per ring cycle
    [0, 0.36].forEach((offset) => {
      [523.25, 659.25].forEach((freq) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + offset);
          gain.gain.setValueAtTime(0.0001, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.085, now + offset + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.28);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + offset);
          osc.stop(now + offset + 0.3);
          activeNodes.push({ osc, gain });
        } catch {
          // ignore audio failure
        }
      });
    });

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate([260, 120, 260]);
      } catch {
        // ignore vibration restriction
      }
    }
  };

  const unlockAndPlay = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().then(() => {
        if (!stopped) playBurst();
      }).catch(() => {});
    } else {
      playBurst();
    }
  };

  unlockAndPlay();
  window.addEventListener('pointerdown', unlockAndPlay, { once: true });
  window.addEventListener('keydown', unlockAndPlay, { once: true });
  intervalId = window.setInterval(playBurst, 2200);

  return () => {
    stopped = true;
    if (intervalId !== null) window.clearInterval(intervalId);
    window.removeEventListener('pointerdown', unlockAndPlay);
    window.removeEventListener('keydown', unlockAndPlay);
    for (const node of activeNodes) {
      try {
        node.osc.stop();
        node.osc.disconnect();
        node.gain.disconnect();
      } catch {
        // already stopped
      }
    }
    activeNodes = [];
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(0);
      } catch {
        // ignore
      }
    }
  };
}

export function startOutgoingRingback(): () => void {
  if (typeof window === 'undefined') return () => {};
  let stopped = false;
  let intervalId: number | null = null;

  const playTone = () => {
    if (stopped) return;
    const ctx = getAudioContext();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    [440, 480].forEach((freq) => {
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.035, now + 0.04);
        gain.gain.setValueAtTime(0.035, now + 0.72);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.82);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.85);
      } catch {
        // ignore
      }
    });
  };

  playTone();
  intervalId = window.setInterval(playTone, 2800);

  return () => {
    stopped = true;
    if (intervalId !== null) window.clearInterval(intervalId);
  };
}
