// Sample player for the files in public/sfx (built from src/audio/catalog.json by D:\.tmp\ll\sfx-scripts\build.mjs).
// Routes through the same bus as the synthesised sounds (src/ui/sounds.ts: master volume + mute), loads each sound
// lazily on first use (that first play returns false so the caller falls back to its synth voice), pools voices.
import { sfxBus } from "../ui/sounds";
import catalog from "./catalog.json";
import { distGain, pickVariant } from "./logic";

export type SampleId = keyof typeof catalog;
export const SAMPLE_IDS = Object.keys(catalog) as SampleId[];
export const sampleInfo = (id: SampleId) => catalog[id] as { files: string[]; vol: number; trigger: string; loop?: boolean };

const MAX_VOICES = 4; // per sound id: more than that and the oldest keeps going, the new one is dropped
const buffers = new Map<string, AudioBuffer[]>();
const loading = new Map<string, Promise<number>>();
const last = new Map<string, number>();
const active = new Map<string, number>();
const base = () => import.meta.env.BASE_URL;

/** Fetch + decode every variant of a sound. Resolves to the number decoded. */
export function loadSample(id: SampleId): Promise<number> {
  if (buffers.has(id)) return Promise.resolve(buffers.get(id)!.length);
  const p = loading.get(id) ?? load(id);
  loading.set(id, p);
  return p;
}
async function load(id: SampleId): Promise<number> {
  const b = sfxBus();
  if (!b) return 0;
  try {
    const out = await Promise.all(sampleInfo(id).files.map(async (_, i) => {
      const r = await fetch(`${base()}sfx/${id}_${i}.ogg`);
      if (!r.ok) throw new Error(`${id}_${i}: ${r.status}`);
      return b.ac.decodeAudioData(await r.arrayBuffer());
    }));
    buffers.set(id, out);
    return out.length;
  } catch (e) {
    console.warn("sfx load failed", e);
    return 0;
  } finally { loading.delete(id); }
}

/** Warm sounds up one per idle slot so loading never competes with a frame. */
export function preload(ids: SampleId[]): void {
  let i = 0;
  const next = () => { if (i < ids.length) { void loadSample(ids[i++]!).then(() => setTimeout(next, 30)); } };
  next();
}

let worldRate = 1;
/** Every sample and loop plays this much faster (potions: 1.5 = chipmunk world, 0.7 = slow and low). */
export const setWorldRate = (r: number) => { worldRate = r; };
export interface PlayOpts { dist?: number; vol?: number; rate?: number; delay?: number }
/** Play a variant of `id`. Returns false when it isn't loaded yet (start loading, caller uses its synth voice) or is muted/far. */
export function playSample(id: SampleId, o: PlayOpts = {}): boolean {
  const bufs = buffers.get(id);
  if (!bufs) { void loadSample(id); return false; }
  const b = sfxBus();
  if (!b) return false;
  const g = sampleInfo(id).vol * (o.vol ?? 1) * distGain(o.dist ?? 0);
  if (g < 0.02) return true; // too quiet to hear: counts as played
  if ((active.get(id) ?? 0) >= MAX_VOICES) return true;
  const n = pickVariant(bufs.length, last.get(id) ?? -1, Math.random());
  last.set(id, n);
  const src = b.ac.createBufferSource(), gn = b.ac.createGain();
  src.buffer = bufs[n]!;
  src.playbackRate.value = (o.rate ?? 1) * worldRate * (0.94 + Math.random() * 0.12);
  gn.gain.value = g;
  src.connect(gn).connect(b.out);
  active.set(id, (active.get(id) ?? 0) + 1);
  src.onended = () => active.set(id, Math.max(0, (active.get(id) ?? 1) - 1));
  src.start(b.ac.currentTime + 0.005 + (o.delay ?? 0));
  return true;
}

export interface LoopHandle { set(rate: number, vol: number): void; stop(): void }
/** A looping sound (engines). Null until it is loaded; the caller retries next frame. */
export function startLoop(id: SampleId): LoopHandle | null {
  const bufs = buffers.get(id), b = sfxBus();
  if (!bufs) { void loadSample(id); return null; }
  if (!b) return null;
  const src = b.ac.createBufferSource(), gn = b.ac.createGain();
  src.buffer = bufs[0]!; src.loop = true;
  gn.gain.value = 0;
  src.connect(gn).connect(b.out);
  src.start();
  const vol = sampleInfo(id).vol;
  return {
    set(rate, v) { const t = b.ac.currentTime; src.playbackRate.setTargetAtTime(rate * worldRate, t, 0.08); gn.gain.setTargetAtTime(v * vol, t, 0.1); },
    stop() { const t = b.ac.currentTime; gn.gain.setTargetAtTime(0, t, 0.05); src.stop(t + 0.3); },
  };
}

/** Sound at the start of searching a container, by kind (drawer, register, safe, jewels, locker). */
const SEARCH: Record<string, SampleId> = { drawer: "drawer", locker: "drawer", register: "register", safe: "safe_dial", jewels: "glass_smash" };
export const searchSound = (kind: string): boolean => playSample(SEARCH[kind] ?? "drawer");
/** Sound when the loot comes out: the safe clunks open, the rest is the cash pickup. */
export const lootedSound = (kind: string): void => { if (kind === "safe") playSample("safe_open"); };
