// The opening film's sound (ticket C1): synthesised on the sfx bus, so the master and sfx sliders and mute apply.
// Everything routes through one film gain, so skipping silences it at once. Recorded one-shots come from samples.ts.
import { sfxBus } from "../ui/sounds";

let out: GainNode | null = null, ac: AudioContext | null = null, noise: AudioBuffer | null = null;

/** Open the film's bus (call once per film). */
export function openScore(bus = sfxBus()): void { // (an offline level check passes its own bus)
  if (!bus) return;
  ({ ac, noise } = bus);
  out = ac.createGain();
  out.connect(bus.out);
}
/** Fade everything the film is still playing (skip or end). */
export function closeScore(): void {
  if (!out || !ac) return;
  const g = out;
  g.gain.setTargetAtTime(0, ac.currentTime, 0.08);
  setTimeout(() => g.disconnect(), 600);
  out = null;
}

function tone(type: OscillatorType, freq: number, at: number, len: number, vol: number, dest: AudioNode | null = out, glideTo?: number) {
  if (!ac || !dest) return;
  const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at;
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.02, len / 4));
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + len + 0.05);
}
function hiss(at: number, len: number, vol: number, freq: number, q = 1, dest: AudioNode | null = out) {
  if (!ac || !noise || !dest) return;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), t = ac.currentTime + at;
  s.buffer = noise; s.loop = true;
  f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.05, len / 3));
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  s.connect(f).connect(g).connect(dest);
  s.start(t); s.stop(t + len + 0.05);
}
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Crowd murmur under the casino scenes: band-passed noise that swells and falls. */
export function murmur(len: number, vol = 0.05): void {
  for (let i = 0; i < len / 1.4; i++) hiss(i * 1.4, 2.2, vol * (0.7 + 0.3 * Math.sin(i * 1.7)), 380 + (i % 3) * 140, 0.9);
}

let vampGain: GainNode | null = null;
/** Lounge jazz for the casino: walking bass, ride cymbal and soft Rhodes-ish chords at 116 bpm (bars of ii-V-I-vi). */
export function vamp(bars: number): void {
  if (!ac || !out) return;
  vampGain = ac.createGain();
  vampGain.gain.value = 1.6; // C2 level check: the bed sits about 4 dB under the crowd and the stings
  vampGain.connect(out);
  const beat = 60 / 116, prog = [[50, 53, 57, 60], [43, 47, 50, 53], [48, 52, 55, 59], [45, 48, 52, 55]]; // Dm7 G7 Cmaj7 Am7
  for (let bar = 0; bar < bars; bar++) {
    const ch = prog[bar % 4], t0 = bar * 4 * beat;
    for (let b = 0; b < 4; b++) {
      const walk = [ch[0], ch[1] + 12 - 12, ch[2], ch[2] + 2][b];
      tone("triangle", hz(walk - 12), t0 + b * beat, beat * 0.9, 0.11, vampGain);
      hiss(t0 + b * beat, 0.18, b % 2 ? 0.012 : 0.02, 7000, 2, vampGain); // ride
      if (b % 2) hiss(t0 + b * beat + beat * 0.66, 0.1, 0.008, 7000, 2, vampGain); // the swung skip note
    }
    for (const n of ch.slice(1)) for (const off of [0, 2.5]) tone("sine", hz(n + 12), t0 + off * beat, beat * 1.2, 0.022, vampGain);
  }
}
/** Pull the jazz out (the beat of silence before the ball lands), or bring it back. */
export function vampLevel(v: number, over = 0.25): void {
  if (ac && vampGain) vampGain.gain.setTargetAtTime(v, ac.currentTime, over / 3);
}

/** Slow-mo heartbeat: lub-dub. */
export function heartbeat(): void {
  tone("sine", 62, 0, 0.18, 0.3, out, 40);
  tone("sine", 58, 0.2, 0.2, 0.22, out, 38);
}
/** A low reverse swell into slow motion. */
export function swell(len = 1): void {
  if (!ac || !out) return;
  tone("sawtooth", 50, 0, len, 0.05, out, 110);
  hiss(0, len, 0.05, 900, 0.6);
}
/** The croupier's flick and the ball rattling round the rim; rate 0..1 slows the clicks (slow-mo). */
export function rattle(len: number, gap: number): void {
  for (let t = 0, g = gap; t < len; t += g, g *= 1.04) hiss(t, 0.03, 0.05, 3200, 4);
}
/** Ball drops: a few hard clacks, each further apart. */
export function clacks(): void {
  [0, 0.16, 0.36, 0.62].forEach((t, i) => { hiss(t, 0.05, 0.12 - i * 0.02, 2400, 5); tone("square", 900 - i * 80, t, 0.03, 0.03); });
}
/** "Wah wah wah waaah." */
export function sadTrombone(): void {
  [[58, 0, 0.45], [57, 0.5, 0.45], [56, 1.0, 0.45], [55, 1.5, 1.4]].forEach(([n, at, len]) => {
    tone("sawtooth", hz(n), at, len, 0.14, out, len > 1 ? hz(n) * 0.97 : undefined);
    tone("square", hz(n - 12), at, len, 0.05);
  });
}
/** Two honks from Sal's limo. */
export function honk(): void {
  for (const at of [0, 0.32]) { tone("square", 392, at, 0.22, 0.05); tone("square", 494, at, 0.22, 0.04); }
}
/** Morning birds. */
export function birds(len: number): void {
  for (let i = 0; i * 0.55 < len; i++) {
    const at = i * 0.55 + (i % 3) * 0.13, f = 2600 + ((i * 731) % 1400);
    tone("sine", f, at, 0.09, 0.025, out, f * 1.35);
    if (i % 2) tone("sine", f * 1.1, at + 0.12, 0.07, 0.02, out, f * 0.9);
  }
}
/** The title hit: a big brass chord with a cymbal crash. */
export function stab(): void {
  for (const n of [48, 55, 60, 64, 67, 72]) { tone("sawtooth", hz(n), 0, 1.6, 0.035, out, hz(n) * 0.995); tone("square", hz(n), 0.02, 0.8, 0.012); }
  hiss(0, 2.2, 0.09, 6000, 0.5);
  tone("sine", 55, 0, 0.6, 0.35, out, 35);
}
/** Whoosh for whip pans. */
export function whoosh(): void { hiss(0, 0.32, 0.12, 1400, 0.7); }
/** A thump: bodies landing, doors, heads on roofs. */
export function thump(vol = 0.3): void { tone("sine", 95, 0, 0.22, vol, out, 45); hiss(0, 0.08, vol * 0.3, 500, 1); }

/** Sal's voice: low square-wave syllables, one per few letters (deterministic, so both tabs mumble alike). */
export function mumble(text: string): void {
  const n = Math.min(30, Math.ceil(text.length / 3));
  if (!ac || !out) return;
  const f = ac.createBiquadFilter();
  f.type = "lowpass"; f.frequency.value = 900;
  f.connect(out);
  for (let i = 0; i < n; i++) tone("square", 105 + ((text.charCodeAt(i * 3 % text.length) * 37) % 80), i * 0.075, 0.07, 0.15, f); // (0.15: Sal clears the bed by 10 dB+ in the offline level check)
}
/** The croupier: higher, clipped. */
export function chirp(text: string): void {
  const n = Math.min(14, Math.ceil(text.length / 3));
  for (let i = 0; i < n; i++) tone("triangle", 260 + ((text.charCodeAt(i * 3 % text.length) * 53) % 120), i * 0.07, 0.06, 0.12);
}
