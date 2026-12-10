// Ambience by area and time of day, synthesised (no CC0 recordings fit): traffic hum, waves, crowd murmur as filtered
// noise beds; birds by day and crickets by night as scheduled chirps. Levels come from ambienceMix (logic.ts).
import type { District } from "../../shared/town";
import { sfxBus } from "../ui/sounds";
import { ambienceMix, type Ambience } from "./logic";

type Bed = { gain: GainNode; lfo?: GainNode };
let beds: Record<"traffic" | "waves" | "crowd", Bed> | null = null;
let level: Ambience = { birds: 0, waves: 0, traffic: 0, crickets: 0, crowd: 0 };
let nextBird = 0, nextCricket = 0;

function bed(ac: AudioContext, out: AudioNode, noise: AudioBuffer, type: BiquadFilterType, freq: number, q: number, swell = 0): Bed {
  const src = ac.createBufferSource(); src.buffer = noise; src.loop = true;
  const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const gain = ac.createGain(); gain.gain.value = 0;
  src.connect(f).connect(gain).connect(out);
  src.start();
  if (!swell) return { gain };
  // slow swell (waves): an LFO into a second gain stage
  const wob = ac.createGain(); wob.gain.value = 0.6;
  const lfo = ac.createOscillator(); lfo.frequency.value = swell;
  const depth = ac.createGain(); depth.gain.value = 0.4;
  lfo.connect(depth).connect(wob.gain); lfo.start();
  f.disconnect(); f.connect(wob).connect(gain);
  return { gain };
}

function chirp(ac: AudioContext, out: AudioNode, vol: number) {
  const t = ac.currentTime + 0.02, base = 2400 + Math.random() * 1800;
  for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) {
    const o = ac.createOscillator(), g = ac.createGain(), s = t + i * 0.09;
    o.type = "sine";
    o.frequency.setValueAtTime(base, s); o.frequency.exponentialRampToValueAtTime(base * (1.2 + Math.random() * 0.5), s + 0.06);
    g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(vol, s + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.07);
    o.connect(g).connect(out); o.start(s); o.stop(s + 0.1);
  }
}
function cricket(ac: AudioContext, out: AudioNode, vol: number) {
  const t = ac.currentTime + 0.02, f = 4200 + Math.random() * 600;
  for (let i = 0; i < 4; i++) {
    const o = ac.createOscillator(), g = ac.createGain(), s = t + i * 0.055;
    o.type = "sine"; o.frequency.value = f;
    g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(vol, s + 0.005); g.gain.linearRampToValueAtTime(0, s + 0.04);
    o.connect(g).connect(out); o.start(s); o.stop(s + 0.05);
  }
}

/** Call every frame. `lamps` = daylightAt(hour).lamps. */
export function updateAmbience(dt: number, district: District, lamps: number, indoors: boolean): void {
  if (typeof navigator !== "undefined" && navigator.userActivation && !navigator.userActivation.hasBeenActive) return; // no audio before a click
  const b = sfxBus();
  if (!b) return;
  const { ac, out, noise } = b;
  beds ??= {
    traffic: bed(ac, out, noise, "lowpass", 260, 0.7),
    waves: bed(ac, out, noise, "lowpass", 700, 0.5, 0.11),
    crowd: bed(ac, out, noise, "bandpass", 650, 1.2),
  };
  level = ambienceMix(district, lamps, indoors);
  const t = ac.currentTime;
  beds.traffic.gain.gain.setTargetAtTime(level.traffic * 0.12, t, 1.5);
  beds.waves.gain.gain.setTargetAtTime(level.waves * 0.2, t, 1.5);
  beds.crowd.gain.gain.setTargetAtTime(level.crowd * 0.07, t, 1.5);
  if ((nextBird -= dt) <= 0) { nextBird = 1.5 + Math.random() * 4; if (Math.random() < level.birds) chirp(ac, out, 0.05 * level.birds); }
  if ((nextCricket -= dt) <= 0) { nextCricket = 0.5 + Math.random() * 1.2; if (Math.random() < level.crickets) cricket(ac, out, 0.025 * level.crickets); }
}

export const currentAmbience = (): Ambience => level;
