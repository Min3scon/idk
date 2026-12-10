// Punchy synthesised gun sounds (Web Audio, no files): a filtered noise crack plus a pitch-dropping thump,
// quieter and duller with distance. Nodes are created per shot (Web Audio nodes are one-shot by design).

import type { WeaponId } from "../../shared/combat/weapons";
import { playSample } from "../audio/samples";
import { sfxBus } from "../ui/sounds";

interface Voice { cut: number; len: number; vol: number; f0: number; thump: number }
const GUN: Partial<Record<WeaponId, Voice>> = {
  pistol: { cut: 3600, len: 0.13, vol: 0.8, f0: 170, thump: 0.7 },
  smg: { cut: 4200, len: 0.07, vol: 0.55, f0: 210, thump: 0.4 },
  shotgun: { cut: 2200, len: 0.32, vol: 1, f0: 110, thump: 1 },
  rifle: { cut: 5200, len: 0.15, vol: 0.85, f0: 140, thump: 0.65 },
  launcher: { cut: 900, len: 0.3, vol: 0.7, f0: 260, thump: 0.5 },
};

/** Recorded pops (CC0) per weapon; rate = pitch. The launcher stays synth. Synth is the fallback until the file has loaded. */
const GUN_SAMPLE: Partial<Record<WeaponId, { id: "gun_pop" | "gun_big"; vol: number; rate: number }>> = {
  pistol: { id: "gun_pop", vol: 1, rate: 1 }, smg: { id: "gun_pop", vol: 0.7, rate: 1.3 }, rifle: { id: "gun_pop", vol: 1, rate: 0.8 }, shotgun: { id: "gun_big", vol: 1, rate: 0.85 },
};

function burst(cut: number, len: number, vol: number, f0: number, thump: number, delay = 0, type: BiquadFilterType = "lowpass") {
  const b = sfxBus();
  if (!b || vol < 0.02) return;
  const { ac, out, noise } = b;
  const t = ac.currentTime + 0.005 + delay;
  const g = ac.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + len);
  const f = ac.createBiquadFilter();
  f.type = type;
  f.frequency.value = cut;
  const src = ac.createBufferSource();
  src.buffer = noise;
  src.connect(f).connect(g).connect(out);
  src.start(t, Math.random() * 0.5, len + 0.05);
  if (thump <= 0) return;
  const o = ac.createOscillator();
  const og = ac.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(38, t + 0.14);
  og.gain.setValueAtTime(vol * thump, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
  o.connect(og).connect(out);
  o.start(t);
  o.stop(t + 0.18);
}

function tone(freq: number, len: number, vol: number, delay = 0, type: OscillatorType = "square") {
  const b = sfxBus();
  if (!b) return;
  const t = b.ac.currentTime + 0.005 + delay;
  const o = b.ac.createOscillator(), g = b.ac.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + len);
  o.connect(g).connect(b.out);
  o.start(t);
  o.stop(t + len + 0.02);
}

const fall = (dist: number) => 1 / (1 + dist / 14);

/** A gun going off `dist` metres away. */
export function gunSound(w: WeaponId, dist: number) {
  const v = GUN[w];
  if (!v) return;
  const k = fall(dist);
  const smp = GUN_SAMPLE[w];
  if (smp && playSample(smp.id, { dist, vol: smp.vol, rate: smp.rate })) {
    if (dist < 10 && w !== "launcher") playSample("shell", { delay: 0.3 + Math.random() * 0.15, vol: w === "shotgun" ? 1.4 : 1 });
    return;
  }
  burst(v.cut * (dist > 40 ? 0.45 : 1), v.len * (1 + dist / 80), v.vol * k, v.f0, v.thump * k);
  if (dist < 10 && w !== "launcher") playSample("shell", { delay: 0.3 + Math.random() * 0.15, vol: w === "shotgun" ? 1.4 : 1 });
}

export function boomSound(dist: number) {
  const k = fall(dist * 0.6);
  if (playSample("explosion", { dist: dist * 0.6, rate: 0.9 })) return;
  burst(600, 0.9, 1.1 * k, 70, 1.2 * k);
  // Firework crackle.
  for (let i = 0; i < 6; i++) burst(6000, 0.05, 0.35 * k, 0, 0, 0.18 + i * 0.07 + Math.random() * 0.05, "highpass");
}

export function reloadSound() {
  if (playSample("reload_a")) { playSample("reload_b", { delay: 0.35 }); return; }
  tone(900, 0.04, 0.12);
  tone(520, 0.05, 0.14, 0.25);
  tone(1200, 0.03, 0.12, 0.45);
}

export function emptySound() {
  if (playSample("empty")) return;
  tone(1500, 0.025, 0.1, 0, "triangle");
}

/** Hit confirm for the shooter: a bright tick; heavier on a headshot, a two-note ding when they go down. */
export function hitSound(head: boolean, down: boolean) {
  tone(head ? 2200 : 1700, 0.05, 0.13, 0, "sine");
  if (down) { tone(1320, 0.12, 0.16, 0.06, "triangle"); tone(1980, 0.18, 0.16, 0.14, "triangle"); }
}
