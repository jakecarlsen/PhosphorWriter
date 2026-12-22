export type KeyclickKind = 'char' | 'space' | 'enter' | 'backspace';

/**
 * Pure classifier determining whether a keyboard event should emit a soft
 * 1980s terminal keyclick, and which acoustic profile to use.
 */
export function getKeyclickKind(
  key: string,
  modifiers: { ctrlKey: boolean; metaKey: boolean; altKey: boolean }
): KeyclickKind | null {
  if (modifiers.ctrlKey || modifiers.metaKey || modifiers.altKey) {
    return null;
  }
  if (key === 'Enter') return 'enter';
  if (key === 'Backspace' || key === 'Delete') return 'backspace';
  if (key === ' ' || key === 'Spacebar') return 'space';
  if (key.length === 1) return 'char';
  return null;
}

export interface KeyclickAcousticParams {
  /** Center frequency for bandpass click filter (Hz) */
  filterFreq: number;
  /** Filter Q resonance */
  q: number;
  /** Short oscillator body frequency (Hz) */
  bodyFreq: number;
  /** Peak gain (0..1) — intentionally subtle for hours-long novel writing */
  gain: number;
  /** Envelope decay duration in seconds */
  durationSec: number;
}

/**
 * Pure acoustic parameter lookup for synthesized vintage terminal keyclicks.
 */
export function getKeyclickParams(kind: KeyclickKind): KeyclickAcousticParams {
  switch (kind) {
    case 'enter':
      return { filterFreq: 1450, q: 2.2, bodyFreq: 210, gain: 0.085, durationSec: 0.042 };
    case 'space':
      return { filterFreq: 1150, q: 1.8, bodyFreq: 175, gain: 0.072, durationSec: 0.036 };
    case 'backspace':
      return { filterFreq: 1650, q: 2.4, bodyFreq: 245, gain: 0.06, durationSec: 0.028 };
    case 'char':
    default:
      return { filterFreq: 2400, q: 2.6, bodyFreq: 320, gain: 0.055, durationSec: 0.024 };
  }
}

let sharedAudioCtx: AudioContext | null = null;
let cachedNoiseBuffer: AudioBuffer | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtxCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtxCtor) return null;

  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new AudioCtxCtor();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {
      // Ignore autoplay blocks
    });
  }
  return sharedAudioCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (cachedNoiseBuffer && cachedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return cachedNoiseBuffer;
  }
  const length = Math.max(1, Math.floor(ctx.sampleRate * 0.045));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    // Exponentially tapered white-noise burst for a crisp tactile keyswitch transient
    const decay = Math.exp((-i / length) * 7.5);
    channel[i] = (Math.random() * 2 - 1) * decay;
  }
  cachedNoiseBuffer = buffer;
  return buffer;
}

/**
 * Plays a subtle, low-fatigue 1980s terminal keyswitch click via Web Audio API.
 * Safe no-op if Web Audio is unavailable or blocked.
 */
export function playTerminalKeyclick(kind: KeyclickKind): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const params = getKeyclickParams(kind);
    // Slight organic pitch variation (±5%) so rapid typing sounds natural, not robotic
    const jitter = 0.95 + Math.random() * 0.1;

    // 1. Filtered noise transient (plastic keycap click)
    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(params.filterFreq * jitter, now);
    filter.Q.setValueAtTime(params.q, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(params.gain, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.0008, now + params.durationSec);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);

    noise.start(now);
    noise.stop(now + params.durationSec + 0.005);

    // 2. Soft low-frequency chassis thock
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(params.bodyFreq * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(70, now + params.durationSec);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(params.gain * 0.48, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.0008, now + params.durationSec);

    osc.connect(bodyGain);
    bodyGain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + params.durationSec + 0.005);
  } catch {
    // Ignore audio context restrictions
  }
}
