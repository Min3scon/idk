// School-safe goofy NPC voices, synthesised: a squeaky "eep!" yelp and a low "oof". No words, nothing scary.
import { sfxBus } from "../ui/sounds";
import { distGain } from "./logic";
import { voiceGain } from "./mix";

function voice(f0: number, f1: number, len: number, vol: number, type: OscillatorType, vib: number) {
  const b = sfxBus();
  if (!b || vol < 0.02) return;
  const t = b.ac.currentTime + 0.005;
  const o = b.ac.createOscillator(), g = b.ac.createGain(), lp = b.ac.createBiquadFilter(), lfo = b.ac.createOscillator(), d = b.ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len);
  lfo.frequency.value = 22; d.gain.value = vib; lfo.connect(d).connect(o.frequency);
  lp.type = "lowpass"; lp.frequency.value = 2200;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(lp).connect(g).connect(b.out);
  o.start(t); lfo.start(t); o.stop(t + len + 0.02); lfo.stop(t + len + 0.02);
}

/** "Eep!" when an NPC is hit; `pitch` varies the person (0.8..1.3). */
export const yelp = (dist: number, pitch = 0.8 + Math.random() * 0.5) => voice(520 * pitch, 900 * pitch, 0.16, 0.16 * distGain(dist) * voiceGain(), "triangle", 25);
/** "Oof" when an NPC goes down. */
export const oof = (dist: number, pitch = 0.8 + Math.random() * 0.4) => voice(220 * pitch, 110 * pitch, 0.22, 0.2 * distGain(dist) * voiceGain(), "sawtooth", 6);
