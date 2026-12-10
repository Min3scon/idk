// All sounds are synthesised with WebAudio: no files to load.
// The AudioContext is created on the first user gesture (browsers block audio before that).

import { playSample, preload, type SampleId } from "../audio/samples";

export type SoundName = "click" | "chip" | "card" | "win" | "bigwin" | "lose" | "tick" | "alarm" | "spin" | "gameover" | "coin" | "flop" | "whoosh" | "punch" | "ko" | "trombone" | "wanted";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let muted = (() => {
  try {
    return localStorage.getItem("ll-muted") === "1";
  } catch {
    return false;
  }
})();
const VOLUME = 0.55;

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : VOLUME * volScale;
    master.connect(comp);
    comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") void ctx.resume();
  if (!warmed) { warmed = true; preload(["ui_click", "step_concrete", "step_grass", "punch", "whoosh", "cash", "card", "chip", "door_open", "car_door", "car_bonk"]); }
}
let warmed = false;

if (typeof window !== "undefined") {
  for (const ev of ["pointerdown", "keydown", "touchend"] as const) window.addEventListener(ev, ensure, { capture: true, passive: true });
}

function tone(freq: number, at: number, dur: number, type: OscillatorType = "sine", vol = 0.25, freqEnd?: number) {
  if (!ctx || !master) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(master);
  o.start(at);
  o.stop(at + dur + 0.02);
}

function noise(at: number, dur: number, vol: number, fFrom: number, fTo: number, type: BiquadFilterType = "lowpass") {
  if (!ctx || !master || !noiseBuf) return;
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(fFrom, at);
  f.frequency.exponentialRampToValueAtTime(fTo, at + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  s.connect(f).connect(g).connect(master);
  s.start(at);
  s.stop(at + dur + 0.02);
}

/** Which recorded sample (public/sfx) backs each synth sound; the synth voice stays as the fallback until it has loaded. */
export const SAMPLE_FOR: Partial<Record<SoundName, SampleId>> = { click: "ui_click", chip: "chip", card: "card", win: "win", bigwin: "bigwin", lose: "lose", tick: "wheel_tick", coin: "cash", flop: "thud", whoosh: "whoosh", punch: "punch", ko: "punch_heavy" };

export function playSound(name: SoundName): void {
  if (muted || !ctx) return;
  const smp = SAMPLE_FOR[name];
  if (smp && playSample(smp)) { if (name === "bigwin") playSample("cash", { delay: 0.25 }); return; }
  const t = ctx.currentTime + 0.01;
  switch (name) {
    case "click":
      tone(1400, t, 0.05, "triangle", 0.12);
      break;
    case "chip":
      tone(2200, t, 0.05, "square", 0.05);
      tone(3100, t + 0.04, 0.06, "triangle", 0.1);
      noise(t, 0.05, 0.08, 6000, 3000, "bandpass");
      break;
    case "spin":
      for (let i = 0; i < 9; i++) {
        const at = t + i * 0.055 + i * i * 0.004;
        tone(900 + (i % 2) * 300, at, 0.03, "square", 0.05);
      }
      break;
    case "win":
      [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.07, 0.18, "triangle", 0.2));
      break;
    case "bigwin":
      [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, t + i * 0.07, 0.25, "triangle", 0.2));
      [523, 659, 784].forEach((f) => tone(f * 2, t + 0.45, 0.7, "sine", 0.12));
      for (let i = 0; i < 8; i++) tone(2400 + Math.random() * 1600, t + 0.45 + i * 0.06, 0.08, "sine", 0.05);
      break;
    case "lose":
      tone(392, t, 0.18, "triangle", 0.18, 370);
      tone(294, t + 0.16, 0.35, "triangle", 0.18, 220);
      break;
    case "tick":
      tone(1050, t, 0.04, "sine", 0.14);
      break;
    case "card":
      noise(t, 0.09, 0.25, 4000, 1200, "bandpass");
      tone(600, t, 0.04, "triangle", 0.05);
      break;
    case "coin":
      tone(1319, t, 0.08, "square", 0.07);
      tone(1760, t + 0.07, 0.25, "triangle", 0.18);
      noise(t + 0.06, 0.18, 0.06, 9000, 5000, "highpass");
      break;
    case "wanted": // the WANTED sting: two brassy stabs and a siren whoop
      tone(196, t, 0.16, "sawtooth", 0.14);
      tone(147, t + 0.17, 0.34, "sawtooth", 0.16);
      tone(620, t + 0.22, 0.4, "square", 0.05, 1150);
      break;
    case "alarm":
      for (let i = 0; i < 4; i++) {
        tone(880, t + i * 0.3, 0.14, "square", 0.08);
        tone(660, t + i * 0.3 + 0.15, 0.14, "square", 0.08);
      }
      break;
    case "gameover":
      [392, 370, 349, 330].forEach((f, i) => tone(f, t + i * 0.32, 0.3, "sawtooth", 0.08));
      tone(262, t + 1.3, 1.1, "sawtooth", 0.1, 196);
      noise(t + 1.3, 0.8, 0.15, 1200, 80);
      break;
    case "whoosh":
      noise(t, 0.12, 0.08, 2400, 600);
      break;
    case "punch":
      tone(140, t, 0.12, "square", 0.18, 60);
      noise(t, 0.09, 0.22, 1800, 200);
      break;
    case "ko":
      tone(160, t, 0.14, "square", 0.2, 50);
      noise(t, 0.15, 0.25, 2000, 150);
      [1568, 1319, 1568, 1319].forEach((f, i) => tone(f, t + 0.2 + i * 0.12, 0.1, "triangle", 0.07));
      break;
    case "flop":
      tone(300, t, 0.35, "triangle", 0.2, 90);
      noise(t + 0.05, 0.2, 0.12, 600, 100);
      break;
    case "trombone": // sad trombone: wah, wah, wah, waaaah
      [196, 185, 175, 165].forEach((f, i) => tone(f, t + i * 0.4, i === 3 ? 1.1 : 0.34, "sawtooth", 0.07, i === 3 ? f * 0.93 : f * 0.98));
      break;
  }
}

export function setMuted(m: boolean): void {
  muted = m;
  try {
    localStorage.setItem("ll-muted", m ? "1" : "0");
  } catch {
    /* private mode */
  }
  if (master) master.gain.value = m ? 0 : VOLUME * volScale;
  if (m && typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
}

export const isMuted = () => muted;

let volScale = 1;
export const getSfxVolume = () => volScale;
/** Sound-effect volume from settings (master × sfx, 0..1). */
export function setSfxVolume(v: number): void {
  volScale = v;
  if (master && !muted) master.gain.value = VOLUME * v;
}

/** Goofy casino announcer via speechSynthesis (respects mute). */
/** Called with every announcer line (the HUD shows it as a subtitle). */
export const announceHooks: ((text: string) => void)[] = [];
export function announce(text: string): void {
  for (const f of announceHooks) f(text);
  if (muted || typeof speechSynthesis === "undefined") return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.1;
    u.pitch = 1.3;
    u.volume = 0.5;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch {
    /* no speech */
  }
}

/** Raw access for effects synthesised elsewhere (combat guns): null until audio can start. Same master volume / mute. */
export function sfxBus(): { ac: AudioContext; out: GainNode; noise: AudioBuffer } | null {
  ensure();
  return ctx && master && noiseBuf ? { ac: ctx, out: master, noise: noiseBuf } : null;
}
