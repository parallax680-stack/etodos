import { FocusEffectKind } from './focusEffects';

export interface ToneStep {
  delaySec: number;
  freqStart: number;
  freqEnd?: number;
  durationSec: number;
  gain: number;
  type: OscillatorType;
}

export interface SoundProfile {
  clickMs?: number;
  clickFreq?: number;
  clickGain?: number;
  tones: ToneStep[];
}

export const FOCUS_SOUND_PROFILES: Record<FocusEffectKind, SoundProfile> = {
  start: {
    clickMs: 18,
    clickFreq: 1900,
    clickGain: 0.09,
    tones: [
      { delaySec: 0.01, freqStart: 523.25, durationSec: 0.16, gain: 0.12, type: 'triangle' },
      { delaySec: 0.09, freqStart: 783.99, durationSec: 0.26, gain: 0.13, type: 'sine' },
    ],
  },
  resume: {
    clickMs: 16,
    clickFreq: 2100,
    clickGain: 0.08,
    tones: [
      { delaySec: 0.01, freqStart: 587.33, durationSec: 0.14, gain: 0.11, type: 'triangle' },
      { delaySec: 0.08, freqStart: 880.0, durationSec: 0.22, gain: 0.11, type: 'sine' },
    ],
  },
  pause: {
    clickMs: 15,
    clickFreq: 1350,
    clickGain: 0.07,
    tones: [
      { delaySec: 0.01, freqStart: 659.25, durationSec: 0.13, gain: 0.09, type: 'sine' },
      { delaySec: 0.085, freqStart: 523.25, durationSec: 0.2, gain: 0.08, type: 'sine' },
    ],
  },
  lap: {
    clickMs: 14,
    clickFreq: 2600,
    clickGain: 0.1,
    tones: [
      { delaySec: 0.008, freqStart: 880.0, durationSec: 0.14, gain: 0.1, type: 'triangle' },
      { delaySec: 0.012, freqStart: 1760.0, durationSec: 0.18, gain: 0.045, type: 'sine' },
    ],
  },
  finish: {
    clickMs: 16,
    clickFreq: 1800,
    clickGain: 0.07,
    tones: [
      { delaySec: 0.01, freqStart: 523.25, durationSec: 0.22, gain: 0.12, type: 'triangle' },
      { delaySec: 0.11, freqStart: 659.25, durationSec: 0.24, gain: 0.12, type: 'triangle' },
      { delaySec: 0.21, freqStart: 783.99, durationSec: 0.28, gain: 0.13, type: 'sine' },
      { delaySec: 0.32, freqStart: 1046.5, durationSec: 0.52, gain: 0.14, type: 'sine' },
    ],
  },
  complete: {
    clickMs: 14,
    clickFreq: 2000,
    clickGain: 0.06,
    tones: [
      { delaySec: 0.0, freqStart: 587.33, durationSec: 0.24, gain: 0.13, type: 'triangle' },
      { delaySec: 0.12, freqStart: 739.99, durationSec: 0.24, gain: 0.13, type: 'triangle' },
      { delaySec: 0.24, freqStart: 880.0, durationSec: 0.3, gain: 0.13, type: 'sine' },
      { delaySec: 0.36, freqStart: 1174.66, durationSec: 0.62, gain: 0.15, type: 'sine' },
    ],
  },
  reset: {
    clickMs: 14,
    clickFreq: 1100,
    clickGain: 0.06,
    tones: [
      {
        delaySec: 0.01,
        freqStart: 520,
        freqEnd: 290,
        durationSec: 0.18,
        gain: 0.08,
        type: 'triangle',
      },
    ],
  },
  break: {
    tones: [
      { delaySec: 0.0, freqStart: 392.0, durationSec: 0.32, gain: 0.1, type: 'sine' },
      { delaySec: 0.14, freqStart: 493.88, durationSec: 0.36, gain: 0.1, type: 'sine' },
      { delaySec: 0.28, freqStart: 587.33, durationSec: 0.48, gain: 0.11, type: 'sine' },
    ],
  },
  owl_tap: {
    tones: [
      // Charming soft two-syllable owl hoot ("hu-huuu!")
      {
        delaySec: 0.0,
        freqStart: 520,
        freqEnd: 455,
        durationSec: 0.12,
        gain: 0.12,
        type: 'sine',
      },
      {
        delaySec: 0.0,
        freqStart: 1040,
        freqEnd: 910,
        durationSec: 0.09,
        gain: 0.028,
        type: 'triangle',
      },
      {
        delaySec: 0.17,
        freqStart: 585,
        freqEnd: 415,
        durationSec: 0.26,
        gain: 0.13,
        type: 'sine',
      },
      {
        delaySec: 0.17,
        freqStart: 1170,
        freqEnd: 830,
        durationSec: 0.19,
        gain: 0.025,
        type: 'triangle',
      },
    ],
  },
  clock_tap: {
    clickMs: 14,
    clickFreq: 2350,
    clickGain: 0.11,
    tones: [
      { delaySec: 0.006, freqStart: 1180, durationSec: 0.18, gain: 0.08, type: 'sine' },
      { delaySec: 0.01, freqStart: 2360, durationSec: 0.11, gain: 0.035, type: 'triangle' },
    ],
  },
};

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function playMechanicalClick(
  ctx: AudioContext,
  now: number,
  durationMs: number,
  centerFreq: number,
  gainAmount: number
) {
  const sampleCount = Math.max(64, Math.floor((ctx.sampleRate * durationMs) / 1000));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    const env = Math.pow(1 - i / sampleCount, 3.2);
    data[i] = (Math.random() * 2 - 1) * env;
  }

  const noise = ctx.createBufferSource();
  noise.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(centerFreq, now);
  filter.Q.setValueAtTime(2.6, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(gainAmount, now);
  gain.gain.exponentialRampToValueAtTime(0.0008, now + durationMs / 1000);

  noise.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + durationMs / 1000 + 0.01);
}

/**
 * Plays a warm, zero-dependency procedural Web Audio effect for the 3D clock & owl.
 * Never throws if Web Audio is unavailable or blocked by autoplay policy.
 */
export function playFocusSound(kind: FocusEffectKind, enabled = true): boolean {
  if (!enabled) return false;
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    const profile = FOCUS_SOUND_PROFILES[kind];
    if (!profile) return false;

    const now = ctx.currentTime + 0.004;

    if (profile.clickMs && profile.clickFreq && profile.clickGain) {
      playMechanicalClick(ctx, now, profile.clickMs, profile.clickFreq, profile.clickGain);
    }

    for (const step of profile.tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = now + step.delaySec;
      const end = start + step.durationSec;

      osc.type = step.type;
      osc.frequency.setValueAtTime(step.freqStart, start);
      if (step.freqEnd && step.freqEnd !== step.freqStart) {
        osc.frequency.exponentialRampToValueAtTime(step.freqEnd, end);
      }

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(step.gain, start + Math.min(0.016, step.durationSec * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.0006, end);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(end + 0.02);
    }

    return true;
  } catch {
    return false;
  }
}
