// Procedural Web Audio API forensic workstation audio cues (zero external assets)

export type KeyClickKind = 'char' | 'space' | 'enter' | 'backspace' | 'tab';

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let globalSoundEnabled = true;
let globalSoundVolume = 0.7;
let bootAudioPlayedThisLoad = false;
let bootAudioScheduled = false;
let bootAudioElement: HTMLAudioElement | null = null;

function clampVolume(v: number): number {
  if (!Number.isFinite(v)) return 0.7;
  return Math.max(0, Math.min(1, v));
}

/**
 * Plays the subtle /audio/boot-up.wav clip using an HTML5 Audio element
 * only after a genuine user interaction to comply with browser autoplay policy.
 */
export function playBootUpClip(): void {
  if (bootAudioPlayedThisLoad || typeof window === 'undefined' || typeof Audio === 'undefined') {
    return;
  }
  bootAudioPlayedThisLoad = true;
  if (!globalSoundEnabled || globalSoundVolume <= 0) {
    return;
  }
  try {
    if (!bootAudioElement) {
      bootAudioElement = new Audio('/audio/boot-up.wav');
      bootAudioElement.preload = 'auto';
    }
    bootAudioElement.volume = Math.max(0, Math.min(1, globalSoundVolume * 0.45));
    bootAudioElement.currentTime = 0;
    const maybePromise = bootAudioElement.play();
    if (maybePromise && typeof maybePromise.catch === 'function') {
      void maybePromise.catch(() => undefined);
    }
  } catch {
    // ignore playback errors in headless / restricted environments
  }
}

export function scheduleBootUpAudioOnFirstInteraction(): () => void {
  if (bootAudioPlayedThisLoad || bootAudioScheduled || typeof window === 'undefined') {
    return () => undefined;
  }
  bootAudioScheduled = true;

  const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart'];
  const cleanup = () => {
    bootAudioScheduled = false;
    for (const evt of events) {
      window.removeEventListener(evt, handleFirstInteraction, true);
    }
  };

  const handleFirstInteraction = () => {
    cleanup();
    playBootUpClip();
  };

  for (const evt of events) {
    window.addEventListener(evt, handleFirstInteraction, { capture: true, passive: true });
  }

  return cleanup;
}

export function setGlobalSoundEnabled(enabled: boolean): void {
  globalSoundEnabled = enabled;
  if (bootAudioElement) {
    bootAudioElement.muted = !enabled;
  }
  if (masterGain && audioCtx) {
    masterGain.gain.setValueAtTime(
      enabled ? globalSoundVolume : 0,
      audioCtx.currentTime
    );
  }
}

export function setGlobalSoundVolume(volume: number): void {
  globalSoundVolume = clampVolume(volume);
  if (bootAudioElement) {
    bootAudioElement.volume = Math.max(0, Math.min(1, globalSoundVolume * 0.45));
  }
  if (masterGain && audioCtx) {
    masterGain.gain.setValueAtTime(
      globalSoundEnabled ? globalSoundVolume : 0,
      audioCtx.currentTime
    );
  }
}

function getOutput(): { ctx: AudioContext; out: GainNode } | null {
  if (!globalSoundEnabled || globalSoundVolume <= 0 || typeof window === 'undefined') {
    return null;
  }
  try {
    if (!audioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (!masterGain) {
      masterGain = audioCtx.createGain();
      masterGain.gain.setValueAtTime(
        globalSoundEnabled ? globalSoundVolume : 0,
        audioCtx.currentTime
      );
      masterGain.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }
    return { ctx: audioCtx, out: masterGain };
  } catch {
    return null;
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.04); // 40ms reusable noise buffer
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    // Slightly shaped decay noise so switch transients sound crisp, not hissy
    channel[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.35));
  }
  noiseBuffer = buffer;
  return buffer;
}

/**
 * Tactile low-profile mechanical switch click (filtered snap transient + damped body thock).
 */
export function playMechanicalKeyClick(kind: KeyClickKind = 'char'): void {
  const audio = getOutput();
  if (!audio) return;
  const { ctx, out } = audio;

  try {
    const now = ctx.currentTime;
    const jitter = 0.94 + Math.random() * 0.12;

    // 1. Dry switch contact transient (short band-passed noise burst)
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const baseFilterHz =
      kind === 'space'
        ? 1550
        : kind === 'enter'
        ? 1750
        : kind === 'tab'
        ? 2900
        : kind === 'backspace'
        ? 1950
        : 2450;
    filter.frequency.setValueAtTime(baseFilterHz * jitter, now);
    filter.Q.setValueAtTime(1.8, now);

    const snapGain = ctx.createGain();
    const snapLevel = kind === 'enter' ? 0.095 : kind === 'space' ? 0.08 : 0.065;
    snapGain.gain.setValueAtTime(snapLevel, now);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.014);

    src.connect(filter);
    filter.connect(snapGain);
    snapGain.connect(out);
    src.start(now);
    src.stop(now + 0.016);

    // 2. Keycap housing bottom-out body resonance
    const bodyOsc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    bodyOsc.type = 'triangle';
    const startHz =
      kind === 'space'
        ? 195
        : kind === 'enter'
        ? 230
        : kind === 'tab'
        ? 390
        : kind === 'backspace'
        ? 250
        : 310;
    const endHz = kind === 'space' || kind === 'enter' ? 88 : 130;
    bodyOsc.frequency.setValueAtTime(startHz * jitter, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(endHz, now + 0.02);

    const bodyLevel = kind === 'enter' ? 0.055 : kind === 'space' ? 0.048 : 0.032;
    bodyGain.gain.setValueAtTime(bodyLevel, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.024);

    bodyOsc.connect(bodyGain);
    bodyGain.connect(out);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.026);
  } catch {
    // ignore
  }
}

export function playKeyTick(): void {
  playMechanicalKeyClick('char');
}

export function playTabCompleteTick(): void {
  playMechanicalKeyClick('tab');
}

/**
 * Restrained forensic terminal mount/startup chime (soft low-pass diagnostic triad).
 */
export function playTerminalStartupChime(): void {
  const audio = getOutput();
  if (!audio) return;
  const { ctx, out } = audio;

  try {
    const now = ctx.currentTime;
    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(1900, now);
    lpf.connect(out);

    const notes = [
      { freq: 440.0, delay: 0, dur: 0.14, level: 0.045 },      // A4
      { freq: 659.25, delay: 0.055, dur: 0.16, level: 0.042 }, // E5
      { freq: 880.0, delay: 0.11, dur: 0.24, level: 0.038 },   // A5
    ];

    for (const n of notes) {
      const t = now + n.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(n.level, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + n.dur);
      osc.connect(gain);
      gain.connect(lpf);
      osc.start(t);
      osc.stop(t + n.dur + 0.01);
    }
  } catch {
    // ignore
  }
}

/**
 * Deep, muted forensic error thud (sub-drop + damped low-pass thump).
 */
export function playErrorThud(): void {
  const audio = getOutput();
  if (!audio) return;
  const { ctx, out } = audio;

  try {
    const now = ctx.currentTime;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(340, now);
    lpf.connect(out);

    // Sub-bass impact
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(132, now);
    subOsc.frequency.exponentialRampToValueAtTime(48, now + 0.11);
    subGain.gain.setValueAtTime(0.11, now);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.125);
    subOsc.connect(subGain);
    subGain.connect(lpf);
    subOsc.start(now);
    subOsc.stop(now + 0.13);

    // Subtle muted housing body thud
    const bodyOsc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime(185, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(68, now + 0.075);
    bodyGain.gain.setValueAtTime(0.065, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    bodyOsc.connect(bodyGain);
    bodyGain.connect(lpf);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.09);
  } catch {
    // ignore
  }
}

export function playAlertThud(): void {
  playErrorThud();
}

export function playUiBlip(): void {
  const audio = getOutput();
  if (!audio) return;
  const { ctx, out } = audio;

  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(780, now + 0.045);
    gain.gain.setValueAtTime(0.038, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.06);
  } catch {
    // ignore
  }
}

export function playVerifiedChime(): void {
  const audio = getOutput();
  if (!audio) return;
  const { ctx, out } = audio;

  try {
    const now = ctx.currentTime;
    const notes = [587.33, 880]; // D5 -> A5 crisp fifth
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.065, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  } catch {
    // ignore
  }
}

export function playRadioChirp(): void {
  const audio = getOutput();
  if (!audio) return;
  const { ctx, out } = audio;

  try {
    const now = ctx.currentTime;
    const tones = [987.77, 1318.51, 987.77]; // B5 -> E6 -> B5 tactical dispatch pulse
    tones.forEach((freq, idx) => {
      const t = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.05, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.06);
    });
  } catch {
    // ignore
  }
}
