// Car sounds, synthesised with WebAudio (own small context; src/ui/sounds.ts owns the UI sounds).
// Honks are goofy and different per model; the engine hum is for the car I drive only and stays quiet.
import { carSpec, type CarModel } from "../../shared/cars";
import { radioGain } from "../audio/mix";
import { distGain, engineClassOf, engineRate } from "../audio/logic";
import { playSample, startLoop, type LoopHandle, type SampleId } from "../audio/samples";
import { getSfxVolume, isMuted } from "../ui/sounds";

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

/** The sfx slider applies here too (this file has its own AudioContext). */
function applyVol() { if (out) out.gain.value = 0.5 * getSfxVolume(); }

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
  hatchback: { type: "square", vol: 0.1, blasts: [[[740], 0, 0.09], [[740], 0.13, 0.12]] }, // beep beep
  muscle: { type: "sawtooth", vol: 0.16, blasts: [[[147, 185], 0, 0.6]], bend: 0.95 }, // brawny blat
  van: { type: "sawtooth", vol: 0.13, blasts: [[[330, 392], 0, 0.4]] },
  police: { type: "square", vol: 0.12, blasts: [[[600], 0, 0.3]], bend: 1.6 }, // whoop
  swat: { type: "sawtooth", vol: 0.18, blasts: [[[110, 165], 0, 0.7]] },
  ambulance: { type: "triangle", vol: 0.15, blasts: [[[880], 0, 0.2], [[660], 0.22, 0.2]] },
  bus: { type: "sawtooth", vol: 0.16, blasts: [[[175, 220, 262], 0, 0.8]], bend: 0.97 },
  rv: { type: "sawtooth", vol: 0.15, blasts: [[[196, 247], 0, 0.35], [[196, 247], 0.45, 0.6]], bend: 0.98 },
  truck: { type: "sawtooth", vol: 0.17, blasts: [[[131, 165], 0, 0.3], [[131, 165], 0.35, 0.6]] }, // air horn
  armoredVan: { type: "sawtooth", vol: 0.14, blasts: [[[196, 247], 0, 0.45]] },
  tank: { type: "sawtooth", vol: 0.22, blasts: [[[73, 77], 0, 1.0]], bend: 0.8 }, // the earth itself honks
  lowrider: { type: "square", vol: 0.1, blasts: [[[392], 0, 0.1], [[392], 0.12, 0.1], [[392], 0.24, 0.1], [[523], 0.36, 0.25], [[659], 0.64, 0.25]] }, // la cucaracha-ish
  beachBuggy: { type: "triangle", vol: 0.12, blasts: [[[988], 0, 0.08], [[1319], 0.1, 0.14]], bend: 1.05 },
};

/** Looping skid hiss (filtered noise). amount 0..1 (0 = silent). */
export function startSkid(): { set(amount: number): void; stop(): void } | null {
  const c = ensure();
  if (!c || !out || !noise) return null;
  const src = c.createBufferSource(), f = c.createBiquadFilter(), gn = c.createGain();
  src.buffer = noise; src.loop = true;
  f.type = "bandpass"; f.frequency.value = 1400; f.Q.value = 3;
  gn.gain.value = 0;
  src.connect(f); f.connect(gn); gn.connect(out);
  src.start();
  return {
    set(a) { gn.gain.setTargetAtTime(isMuted() ? 0 : Math.min(1, a) * 0.12, c.currentTime, 0.05); f.frequency.setTargetAtTime(1100 + a * 600, c.currentTime, 0.05); },
    stop() { gn.gain.setTargetAtTime(0, c.currentTime, 0.05); src.stop(c.currentTime + 0.3); },
  };
}

/** Looping siren: police/swat wail, ambulance hi-lo. vol 0..1 (scale for distance). */
export function startSiren(model: CarModel): { setVolume(v: number): void; stop(): void } | null {
  const c = ensure();
  if (!c || !out) return null;
  const hiLo = model === "ambulance";
  const o = c.createOscillator(), lfo = c.createOscillator(), depth = c.createGain(), gn = c.createGain();
  o.type = "square"; o.frequency.value = hiLo ? 800 : 720;
  lfo.type = hiLo ? "square" : "triangle"; lfo.frequency.value = hiLo ? 1.4 : 0.35;
  depth.gain.value = hiLo ? 150 : 280;
  lfo.connect(depth); depth.connect(o.frequency);
  gn.gain.value = 0;
  o.connect(gn); gn.connect(out);
  o.start(); lfo.start();
  // recorded siren loop (CC0) once its file has loaded; the synth wail covers the first moments. The Radio slider scales it.
  let loop: LoopHandle | null = null;
  const sid: SampleId = hiLo ? "siren_yelp" : "siren_wail";
  return {
    setVolume(v) {
      const k = isMuted() ? 0 : Math.max(0, Math.min(1, v));
      loop ??= startLoop(sid);
      loop?.set(1, k * radioGain());
      gn.gain.setTargetAtTime(loop ? 0 : k * 0.05, c.currentTime, 0.1);
    },
    stop() { loop?.stop(); gn.gain.setTargetAtTime(0, c.currentTime, 0.05); o.stop(c.currentTime + 0.3); lfo.stop(c.currentTime + 0.3); },
  };
}

/** Recorded horns: [sample, rate = pitch]. Sports, limo and lowrider keep their synth jingles. */
const HONK_SAMPLE: Partial<Record<CarModel, ["horn_car" | "horn_goofy", number]>> = {
  putt: ["horn_goofy", 1.3], hatchback: ["horn_goofy", 1.1], beachBuggy: ["horn_goofy", 1.4], taxi: ["horn_goofy", 0.9],
  sedan: ["horn_car", 1], police: ["horn_car", 1.2], ambulance: ["horn_car", 1.3], van: ["horn_car", 0.85], rv: ["horn_car", 0.8],
  pickup: ["horn_car", 0.7], armoredVan: ["horn_car", 0.7], muscle: ["horn_car", 0.65], swat: ["horn_car", 0.6], bus: ["horn_car", 0.55],
  truck: ["horn_car", 0.5], monster: ["horn_car", 0.4], tank: ["horn_car", 0.35],
};

/** Play a model's horn. vol 0..1 (scale for distance). */
export function playHonk(model: CarModel, vol = 1): void {
  if (isMuted() || vol <= 0.01) return;
  const hs = HONK_SAMPLE[model];
  if (hs && playSample(hs[0], { vol, rate: hs[1] })) return;
  const c = ensure();
  if (!c) return;
  applyVol();
  const h = HONKS[model], t = c.currentTime + 0.01;
  for (const [freqs, at, dur] of h.blasts) for (const f of freqs) note(f, t + at, dur, h.type, h.vol * vol, h.bend ?? 1, (Math.random() - 0.5) * 12);
}

/** Crunch for a crash: strength in m/s of speed lost (louder and deeper the harder), dist (m) from the listener. */
export function playBonk(strength: number, dist = 0): void {
  if (isMuted()) return;
  const c = ensure();
  if (!c || !out || !noise) return;
  applyVol();
  const v = Math.min(1, strength / 16), t = c.currentTime + 0.005, far = distGain(dist);
  if (far < 0.05) return;
  if (playSample(strength > 7 ? "car_crash" : "car_bonk", { vol: 0.3 + v * 0.7, rate: 1.2 - v * 0.4, dist })) return;
  note(140 - v * 50, t, 0.18, "sine", (0.25 * v + 0.05) * far, 0.5);
  const src = c.createBufferSource(), f = c.createBiquadFilter(), gn = c.createGain();
  src.buffer = noise;
  f.type = "lowpass"; f.frequency.value = 700;
  gn.gain.setValueAtTime((0.25 * v + 0.04) * far, t);
  gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
  src.connect(f); f.connect(gn); gn.connect(out);
  src.start(t); src.stop(t + 0.22);
}

export interface Engine {
  /** speed m/s, top = the car's top speed, throttle 0..1. */
  set(speed: number, top: number, throttle: number): void;
  stop(): void;
}

const BASE: Partial<Record<CarModel, number>> = { putt: 70, monster: 38, sports: 55, muscle: 40, tank: 28, bus: 34, truck: 36, swat: 36, armoredVan: 38, beachBuggy: 62, hatchback: 58, police: 50 };

/** A quiet two-oscillator hum whose pitch follows speed. Returns null if audio isn't available yet. */
export function startEngine(model: CarModel): Engine | null {
  const c = ensure();
  if (!c || !out) return null;
  const base = BASE[model] ?? 45;
  // per class: gears (fake shifts), pitch rise inside a gear, jump per gear. Military = one long growl.
  const cls = carSpec(model)?.class ?? "civilian";
  const { gears, rise, jump } = cls === "military" ? { gears: 1, rise: 1.1, jump: 0 } : cls === "emergency" ? { gears: 5, rise: 0.7, jump: 0.4 } : { gears: 4, rise: 0.6, jump: 0.35 };
  const o1 = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), gn = c.createGain();
  o1.type = "sawtooth"; o2.type = "square";
  o1.frequency.value = base; o2.frequency.value = base * 0.5;
  f.type = "lowpass"; f.frequency.value = 380;
  gn.gain.value = 0;
  o1.connect(f); o2.connect(f); f.connect(gn); gn.connect(out);
  o1.start(); o2.start();
  let stopped = false, loop: LoopHandle | null = null;
  const loopId: SampleId = ({ civ: "engine_civ", emg: "engine_emg", mil: "engine_mil" } as const)[engineClassOf(cls)];
  return {
    set(speed, top, throttle) {
      if (stopped || !ctx) return;
      applyVol();
      // recorded engine under the synth hum: starts once its file has loaded, pitch follows speed per class
      loop ??= startLoop(loopId);
      loop?.set(engineRate(speed, top, engineClassOf(cls)), 0.35 + throttle * 0.4 + Math.min(1, Math.abs(speed) / Math.max(1, top)) * 0.25);
      const k = Math.min(1.2, Math.abs(speed) / Math.max(1, top));
      // fake gear changes: pitch climbs then dips a little at each "shift"
      const gear = Math.min(gears - 1, Math.floor(k * gears));
      const p = base * (1 + (k * gears - gear) * rise + gear * jump);
      const now = ctx.currentTime;
      o1.frequency.setTargetAtTime(p, now, 0.08);
      o2.frequency.setTargetAtTime(p * 0.5, now, 0.08);
      f.frequency.setTargetAtTime(300 + throttle * 500 + k * 300, now, 0.1);
      gn.gain.setTargetAtTime(isMuted() || loop ? 0 : 0.025 + throttle * 0.02 + k * 0.015, now, 0.1);
    },
    stop() {
      if (stopped || !ctx) return;
      stopped = true;
      loop?.stop();
      const now = ctx.currentTime;
      gn.gain.setTargetAtTime(0, now, 0.06);
      o1.stop(now + 0.4); o2.stop(now + 0.4);
    },
  };
}
