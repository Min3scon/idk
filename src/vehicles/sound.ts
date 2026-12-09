// Car sounds, synthesised with WebAudio (own small context; src/ui/sounds.ts owns the UI sounds).
// Honks are goofy and different per model; the engine hum is for the car I drive only and stays quiet.
import type { CarModel } from "../../shared/cars";
import { isMuted } from "../ui/sounds";

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let noise: AudioBuffer | null = null;

function ensure(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    out = ctx.createGain();
    out.gain.value = 0.5;
    const comp = ctx.createDynamicsCompressor();
    out.connect(comp);
    comp.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}
if (typeof window !== "undefined") {
  // contexts may only start after a gesture
  for (const ev of ["pointerdown", "keydown", "touchend"] as const) window.addEventListener(ev, () => { ensure(); }, { capture: true, passive: true });
}

function note(freq: number, at: number, dur: number, type: OscillatorType, vol: number, bend = 1, detune = 0) {
  if (!ctx || !out) return;
  const o = ctx.createOscillator(), gn = ctx.createGain(), f = ctx.createBiquadFilter();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (bend !== 1) o.frequency.exponentialRampToValueAtTime(freq * bend, at + dur);
  o.detune.value = detune;
  f.type = "lowpass";
  f.frequency.value = 2200;
  gn.gain.setValueAtTime(0.0001, at);
  gn.gain.exponentialRampToValueAtTime(vol, at + 0.015);
  gn.gain.setValueAtTime(vol, at + Math.max(0.02, dur - 0.04));
  gn.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(f); f.connect(gn); gn.connect(out);
  o.start(at); o.stop(at + dur + 0.02);
}

/** [freqs played together, start offset s, duration s] per blast. */
const HONKS: Record<CarModel, { type: OscillatorType; vol: number; blasts: [number[], number, number][]; bend?: number }> = {
  putt: { type: "square", vol: 0.12, blasts: [[[1180], 0, 0.08], [[1180], 0.12, 0.08]], bend: 1.1 }, // meep meep
  sedan: { type: "sawtooth", vol: 0.12, blasts: [[[392, 494], 0, 0.32]] }, // polite two-tone
  taxi: { type: "sawtooth", vol: 0.13, blasts: [[[415, 523], 0, 0.14], [[415, 523], 0.2, 0.5]] }, // impatient
  pickup: { type: "sawtooth", vol: 0.15, blasts: [[[233, 294], 0, 0.55]], bend: 0.96 }, // big dumb bwaaa
  sports: { type: "square", vol: 0.09, blasts: [[[523], 0, 0.1], [[659], 0.11, 0.1], [[784], 0.22, 0.1], [[1047], 0.33, 0.22]] }, // smug arpeggio
  limo: { type: "triangle", vol: 0.16, blasts: [[[587, 740], 0, 0.18], [[494, 622], 0.2, 0.18], [[440, 554], 0.4, 0.18], [[587, 740], 0.6, 0.4]] }, // fancy doorbell
  monster: { type: "sawtooth", vol: 0.2, blasts: [[[98, 104, 147], 0, 0.9]], bend: 0.85 }, // foghorn of doom
};

/** Play a model's horn. vol 0..1 (scale for distance). */
export function playHonk(model: CarModel, vol = 1): void {
  if (isMuted() || vol <= 0.01) return;
  const c = ensure();
  if (!c) return;
  const h = HONKS[model], t = c.currentTime + 0.01;
  for (const [freqs, at, dur] of h.blasts) for (const f of freqs) note(f, t + at, dur, h.type, h.vol * vol, h.bend ?? 1, (Math.random() - 0.5) * 12);
}

/** Thud for hitting a wall: strength in m/s of speed lost. */
export function playBonk(strength: number): void {
  if (isMuted()) return;
  const c = ensure();
  if (!c || !out || !noise) return;
  const v = Math.min(1, strength / 12), t = c.currentTime + 0.005;
  note(140 - v * 50, t, 0.18, "sine", 0.25 * v + 0.05, 0.5);
  const src = c.createBufferSource(), f = c.createBiquadFilter(), gn = c.createGain();
  src.buffer = noise;
  f.type = "lowpass"; f.frequency.value = 700;
  gn.gain.setValueAtTime(0.25 * v + 0.04, t);
  gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
  src.connect(f); f.connect(gn); gn.connect(out);
  src.start(t); src.stop(t + 0.22);
}

export interface Engine {
  /** speed m/s, top = the car's top speed, throttle 0..1. */
  set(speed: number, top: number, throttle: number): void;
  stop(): void;
}

/** A quiet two-oscillator hum whose pitch follows speed. Returns null if audio isn't available yet. */
export function startEngine(model: CarModel): Engine | null {
  const c = ensure();
  if (!c || !out) return null;
  const base = model === "putt" ? 70 : model === "monster" ? 38 : model === "sports" ? 55 : 45;
  const o1 = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), gn = c.createGain();
  o1.type = "sawtooth"; o2.type = "square";
  o1.frequency.value = base; o2.frequency.value = base * 0.5;
  f.type = "lowpass"; f.frequency.value = 380;
  gn.gain.value = 0;
  o1.connect(f); o2.connect(f); f.connect(gn); gn.connect(out);
  o1.start(); o2.start();
  let stopped = false;
  return {
    set(speed, top, throttle) {
      if (stopped || !ctx) return;
      const k = Math.min(1.2, Math.abs(speed) / Math.max(1, top));
      // fake gear changes: pitch climbs then dips a little at each "shift"
      const gear = Math.min(3, Math.floor(k * 4));
      const p = base * (1 + (k * 4 - gear) * 0.6 + gear * 0.35);
      const now = ctx.currentTime;
      o1.frequency.setTargetAtTime(p, now, 0.08);
      o2.frequency.setTargetAtTime(p * 0.5, now, 0.08);
      f.frequency.setTargetAtTime(300 + throttle * 500 + k * 300, now, 0.1);
      gn.gain.setTargetAtTime(isMuted() ? 0 : 0.025 + throttle * 0.02 + k * 0.015, now, 0.1);
    },
    stop() {
      if (stopped || !ctx) return;
      stopped = true;
      const now = ctx.currentTime;
      gn.gain.setTargetAtTime(0, now, 0.06);
      o1.stop(now + 0.4); o2.stop(now + 0.4);
    },
  };
}
