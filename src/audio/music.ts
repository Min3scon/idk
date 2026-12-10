// House Money audio: WebAudio-synthesized lounge music + sound effects.
// No audio files, no dependencies. AudioContext is created lazily.

import { playSample } from "./samples";

type Intensity = 0 | 1 | 2;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let musicBus: GainNode | null = null;
let sfxBus: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;

let started = false;
let muted = false;
let intensity: Intensity = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let nextTime = 0;
let step = 0; // eighth-note step counter

const MUSIC_VOL = 0.12;
const SFX_VOL = 0.3;
/** Player volume settings, 0..1. */
const vol = { master: 1, music: 1, sfx: 1 };
const LOOKAHEAD = 0.1;
const TICK_MS = 25;

function getCtx(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor: typeof AudioContext | undefined =
    typeof window !== "undefined"
      ? window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;
  if (!Ctor) return null;
  ctx = new Ctor();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : vol.master;
  master.connect(ctx.destination);
  musicBus = ctx.createGain();
  musicBus.gain.value = 0;
  musicBus.connect(master);
  sfxBus = ctx.createGain();
  sfxBus.gain.value = SFX_VOL * vol.sfx;
  sfxBus.connect(master);
  // 1 second of white noise, reused for hats and sfx
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibility);
  }
  return ctx;
}

function ready(): AudioContext | null {
  const c = getCtx();
  if (c && c.state === "suspended") void c.resume();
  return c;
}

function ramp(param: AudioParam, value: number, time = 0.15): void {
  if (!ctx) return;
  const t = ctx.currentTime;
  param.cancelScheduledValues(t);
  param.setValueAtTime(param.value, t);
  param.linearRampToValueAtTime(value, t + time);
}

const midi = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);

// ---------- voices ----------

function tone(
  dest: AudioNode,
  freq: number,
  t: number,
  dur: number,
  vol: number,
  type: OscillatorType = "triangle",
  attack = 0.01,
): void {
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noise(
  dest: AudioNode,
  t: number,
  dur: number,
  vol: number,
  filterType: BiquadFilterType,
  freq: number,
  q = 1,
  attack = 0.002,
): BiquadFilterNode | null {
  if (!ctx || !noiseBuf) return null;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = filterType;
  f.frequency.setValueAtTime(freq, t);
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(dest);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.05);
  return f;
}

// ---------- music ----------

// ii-V-I-VI in F: Gm7, C7, Fmaj7, D7 (one bar each, 8 eighths per bar)
const CHORDS: { root: number; notes: number[]; walk: number[] }[] = [
  { root: 43, notes: [58, 62, 65, 69], walk: [43, 46, 50, 49] }, // Gm7
  { root: 36, notes: [58, 60, 64, 67], walk: [36, 40, 43, 42] }, // C7
  { root: 41, notes: [57, 60, 64, 65], walk: [41, 45, 48, 44] }, // Fmaj7
  { root: 38, notes: [57, 60, 62, 66], walk: [38, 42, 45, 44] }, // D7
];

// Bouncy melody (per bar, 8 eighths; 0 = rest)
const MELODY: number[][] = [
  [74, 0, 77, 74, 72, 0, 70, 0],
  [72, 0, 76, 0, 79, 76, 72, 0],
  [77, 76, 74, 0, 72, 0, 69, 0],
  [74, 0, 72, 0, 69, 66, 69, 0],
];

function bpm(): number {
  return intensity === 2 ? 125 : 100;
}

function scheduleStep(s: number, t: number): void {
  if (!musicBus) return;
  const beat = 60 / bpm();
  const bar = Math.floor(s / 8) % CHORDS.length;
  const pos = s % 8;
  const chord = CHORDS[bar]!;
  const swing = pos % 2 === 1 ? beat * 0.16 : 0; // swung eighths
  const tt = t + swing;

  // Walking bass on quarter notes
  if (pos % 2 === 0) {
    const n = chord.walk[pos / 2]!;
    tone(musicBus, midi(n), tt, beat * 0.9, 0.55, "triangle", 0.008);
  }

  // Comping chords: beat 2 and the "and" of 3 (Charleston-ish)
  if (pos === 2 || pos === 5) {
    for (const n of chord.notes) {
      tone(musicBus, midi(n), tt, beat * (pos === 2 ? 0.7 : 0.45), 0.09, "sine", 0.012);
      tone(musicBus, midi(n) * 1.003, tt, beat * 0.5, 0.03, "triangle", 0.012);
    }
  }

  // Swing hi-hat: on every quarter, plus swung upbeat before 2 and 4
  if (pos % 2 === 0 || pos === 3 || pos === 7) {
    const accent = pos === 2 || pos === 6 ? 0.22 : 0.12;
    noise(musicBus, tt, 0.05, accent, "highpass", 7000, 0.7);
  }

  // Intensity 1+: bouncy melody
  if (intensity >= 1) {
    const m = MELODY[bar]![pos]!;
    if (m) tone(musicBus, midi(m), tt, beat * 0.45, 0.13, "square", 0.006);
  }

  // Intensity 2: tense ostinato on every eighth (straight, not swung)
  if (intensity === 2) {
    const pat = [0, 1, 0, 6, 0, 1, 0, 7];
    const n = chord.root + 24 + pat[pos]!;
    tone(musicBus, midi(n), t, beat * 0.25, 0.06, "sawtooth", 0.004);
    if (pos === 0 || pos === 4) noise(musicBus, t, 0.12, 0.25, "lowpass", 180, 1); // kick-ish thump
  }
}

function scheduler(): void {
  if (!ctx) return;
  if (nextTime < ctx.currentTime) nextTime = ctx.currentTime + 0.05;
  while (nextTime < ctx.currentTime + LOOKAHEAD) {
    scheduleStep(step, nextTime);
    nextTime += 60 / bpm() / 2;
    step = (step + 1) % (CHORDS.length * 8);
  }
}

function startTimer(): void {
  if (timer !== null || !started) return;
  if (typeof document !== "undefined" && document.hidden) return;
  if (ctx) nextTime = ctx.currentTime + 0.05;
  timer = setInterval(scheduler, TICK_MS);
}

function stopTimer(): void {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

function onVisibility(): void {
  if (document.hidden) stopTimer();
  else {
    if (ctx && ctx.state === "suspended") void ctx.resume();
    startTimer();
  }
}

// ---------- public API ----------

export function startMusic(): void {
  const c = ready();
  if (!c || !musicBus) return;
  if (started) return;
  started = true;
  ramp(musicBus.gain, MUSIC_VOL * vol.music, 1.0);
  startTimer();
}

export function setMusicIntensity(level: 0 | 1 | 2): void {
  intensity = level;
}

export function setMusicMuted(m: boolean): void {
  muted = m;
  if (master) ramp(master.gain, m ? 0 : vol.master, 0.2);
}

/** Apply the player's volume settings (each 0..1). */
export function setVolumes(master_: number, music: number, sfx: number): void {
  vol.master = master_;
  vol.music = music;
  vol.sfx = sfx;
  if (master && !muted) master.gain.value = master_;
  if (musicBus && timer) musicBus.gain.value = MUSIC_VOL * music;
  if (sfxBus) sfxBus.gain.value = SFX_VOL * sfx;
}

export function footstep(): void {
  const c = ready();
  if (!c || !sfxBus) return;
  const t = c.currentTime;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = "sine";
  const f = 85 + Math.random() * 30;
  o.frequency.setValueAtTime(f, t);
  o.frequency.exponentialRampToValueAtTime(f * 0.5, t + 0.08);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.35, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
  o.connect(g).connect(sfxBus);
  o.start(t);
  o.stop(t + 0.15);
  noise(sfxBus, t, 0.05, 0.08, "lowpass", 600 + Math.random() * 300, 0.7);
}

export function cardDeal(): void {
  if (playSample("card")) return;
  const c = ready();
  if (!c || !sfxBus) return;
  const t = c.currentTime;
  const f = noise(sfxBus, t, 0.09, 0.35, "bandpass", 1500, 1.2, 0.01);
  if (f) f.frequency.exponentialRampToValueAtTime(5500, t + 0.08);
}

export function chipClack(): void {
  if (playSample("chip")) return;
  const c = ready();
  if (!c || !sfxBus) return;
  const t = c.currentTime;
  for (let i = 0; i < 2; i++) {
    const tt = t + i * (0.035 + Math.random() * 0.02);
    noise(sfxBus, tt, 0.03, 0.4, "bandpass", 3000 + Math.random() * 1500, 6);
    tone(sfxBus, 2200 + Math.random() * 600, tt, 0.04, 0.08, "square", 0.001);
  }
}

export function rouletteTick(): void {
  if (playSample("wheel_tick")) return;
  const c = ready();
  if (!c || !sfxBus) return;
  const t = c.currentTime;
  noise(sfxBus, t, 0.015, 0.3, "highpass", 4000, 1, 0.001);
  tone(sfxBus, 1800 + Math.random() * 200, t, 0.02, 0.06, "sine", 0.001);
}

function crowd(up: boolean): void {
  const c = ready();
  if (!c || !sfxBus) return;
  const t = c.currentTime;
  const dur = up ? 1.1 : 1.0;
  // Filtered noise swell
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.Q.value = 1.5;
  f.frequency.setValueAtTime(up ? 700 : 900, t);
  f.frequency.linearRampToValueAtTime(up ? 1600 : 400, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.4, t + 0.2);
  g.gain.linearRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(sfxBus);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.05);
  // Goofy "voices": a few detuned vowel-ish oscillators sweeping
  for (let i = 0; i < 4; i++) {
    const o = c.createOscillator();
    const vg = c.createGain();
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1200;
    o.type = "sawtooth";
    const base = (up ? 220 : 200) * (1 + i * 0.13 + Math.random() * 0.04);
    o.frequency.setValueAtTime(base, t);
    o.frequency.exponentialRampToValueAtTime(up ? base * 1.7 : base * 0.6, t + dur * 0.8);
    vg.gain.setValueAtTime(0, t);
    vg.gain.linearRampToValueAtTime(0.035, t + 0.15);
    vg.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(lp).connect(vg).connect(sfxBus);
    o.start(t + i * 0.03);
    o.stop(t + dur + 0.05);
  }
}

export function crowdCheer(): void {
  crowd(true);
}

export function crowdGroan(): void {
  crowd(false);
}
