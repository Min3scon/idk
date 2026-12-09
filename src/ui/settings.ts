// Player settings: saved in localStorage, live-updated via onSettingsChange.
import { ACTIONS, DEFAULT_BINDINGS, type Bindings } from "../input";
export interface Settings {
  quality: "auto" | "low" | "high";
  masterVolume: number; // 0..1
  musicVolume: number; // 0..1
  sfxVolume: number; // 0..1
  lookSensitivity: number; // 0.3..3, default 1
  invertY: boolean;
  showFps: boolean;
  /** Show the full-screen BIG WIN / big loss celebrations. */
  winScreens: boolean;
  reduceMotion: boolean;
  /** How far the city is drawn (m); "auto" = 400 on high quality, 250 on low. */
  drawDistance: "auto" | 250 | 400 | 600;
  /** Action -> key codes (defaults in src/input.ts). */
  bindings: Bindings;
}

const KEY = "lucky-lobby-settings-v2";
/** v1 had no bindings; its values carry over the first time v2 loads. */
const OLD_KEY = "lucky-lobby-settings-v1";

export const DEFAULT_SETTINGS: Settings = {
  quality: "auto",
  masterVolume: 0.8,
  musicVolume: 0.6,
  sfxVolume: 0.8,
  lookSensitivity: 1,
  invertY: false,
  showFps: false,
  winScreens: true,
  reduceMotion: typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches,
  bindings: DEFAULT_BINDINGS,
  drawDistance: "auto",
};

const clamp = (v: unknown, lo: number, hi: number, d: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
/** Saved bindings, falling back to the default for any action that is missing or malformed. */
function bindings(v: unknown): Bindings {
  const raw = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const out = { ...DEFAULT_BINDINGS };
  for (const a of ACTIONS) {
    const keys = raw[a];
    if (Array.isArray(keys) && keys.every((k) => typeof k === "string")) out[a] = keys as string[];
  }
  return out;
}

let current: Settings | null = null;
const listeners = new Set<(s: Settings) => void>();

export function loadSettings(): Settings {
  if (current) return { ...current };
  let raw: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem(OLD_KEY) ?? "{}");
    if (parsed && typeof parsed === "object") raw = parsed as Record<string, unknown>;
  } catch {
    /* corrupt or unavailable storage: use defaults */
  }
  const d = DEFAULT_SETTINGS;
  current = {
    quality: raw.quality === "low" || raw.quality === "high" || raw.quality === "auto" ? raw.quality : d.quality,
    masterVolume: clamp(raw.masterVolume, 0, 1, d.masterVolume),
    musicVolume: clamp(raw.musicVolume, 0, 1, d.musicVolume),
    sfxVolume: clamp(raw.sfxVolume, 0, 1, d.sfxVolume),
    lookSensitivity: clamp(raw.lookSensitivity, 0.3, 3, d.lookSensitivity),
    invertY: bool(raw.invertY, d.invertY),
    showFps: bool(raw.showFps, d.showFps),
    winScreens: bool(raw.winScreens, d.winScreens),
    reduceMotion: bool(raw.reduceMotion, d.reduceMotion),
    drawDistance: raw.drawDistance === 250 || raw.drawDistance === 400 || raw.drawDistance === 600 ? raw.drawDistance : "auto",
    bindings: bindings(raw.bindings),
  };
  return { ...current };
}

export function saveSettings(s: Settings): void {
  current = { ...s };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* storage full or blocked: settings still apply for this session */
  }
  for (const cb of listeners) cb({ ...current });
}

/** Subscribe to settings changes. Returns an unsubscribe function. */
export function onSettingsChange(cb: (s: Settings) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
