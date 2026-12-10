// Player settings: saved in localStorage, live-updated via onSettingsChange.
import { ACTIONS, DEFAULT_BINDINGS, type Bindings } from "../input";
import { PRESETS, type Shadows } from "./settings-logic";

export interface Settings {
  /** Preset the graphics values below came from; "auto" = low on weak/touch devices, else high. */
  quality: "auto" | "low" | "medium" | "high";
  masterVolume: number; // 0..1
  musicVolume: number; // 0..1
  sfxVolume: number; // 0..1
  radioVolume: number; // 0..1
  voiceVolume: number; // 0..1
  lookSensitivity: number; // 0.3..3, default 1
  /** Multiplier on look sensitivity while aiming. */
  aimSensitivity: number; // 0.2..2
  invertY: boolean;
  /** Smooth the mouse look a little (off = raw). */
  mouseSmooth: boolean;
  fov: number; // 60..100 (vertical, landscape)
  camDistance: number; // 2.5..8 metres behind the player
  cameraShake: boolean;
  headBob: boolean;
  renderScale: number; // 0.5..1
  shadows: Shadows;
  crowdDensity: number; // 0.5 / 1 / 1.5
  trafficDensity: number; // 0.5 / 1 / 1.5
  maxFps: 0 | 30 | 60; // 0 = uncapped
  showFps: boolean;
  showDrawCalls: boolean;
  subtitles: boolean;
  /** Show the full-screen BIG WIN / big loss celebrations. */
  winScreens: boolean;
  reduceMotion: boolean;
  /** How far the city is drawn (m); "auto" = 400 on high quality, 250 on low. */
  drawDistance: "auto" | 250 | 400 | 600;
  crosshair: "none" | "dot" | "cross";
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
  radioVolume: 0.8,
  voiceVolume: 0.8,
  lookSensitivity: 1,
  aimSensitivity: 0.7,
  invertY: false,
  mouseSmooth: false,
  fov: 62,
  camDistance: 4.6,
  cameraShake: true,
  headBob: false,
  ...PRESETS.high,
  maxFps: 0,
  showFps: false,
  showDrawCalls: false,
  subtitles: true,
  winScreens: true,
  reduceMotion: typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches,
  crosshair: "dot",
  bindings: DEFAULT_BINDINGS,
  drawDistance: "auto",
};

const clamp = (v: unknown, lo: number, hi: number, d: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const oneOf = <T>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d);
/** Saved bindings, falling back to the default for any action that is missing or malformed. */
function bindings(v: unknown): Bindings {
  const raw = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const out = { ...DEFAULT_BINDINGS };
  for (const a of ACTIONS) {
    const keys = raw[a];
    if (Array.isArray(keys) && keys.every((k) => typeof k === "string") && keys.length <= 2) out[a] = keys as string[];
  }
  return out;
}

/** Turn whatever was saved (any version, any junk) into valid settings. */
export function parseSettings(parsed: unknown): Settings {
  const raw = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  const d = DEFAULT_SETTINGS;
  return {
    quality: oneOf(raw.quality, ["auto", "low", "medium", "high"] as const, d.quality),
    masterVolume: clamp(raw.masterVolume, 0, 1, d.masterVolume),
    musicVolume: clamp(raw.musicVolume, 0, 1, d.musicVolume),
    sfxVolume: clamp(raw.sfxVolume, 0, 1, d.sfxVolume),
    radioVolume: clamp(raw.radioVolume, 0, 1, d.radioVolume),
    voiceVolume: clamp(raw.voiceVolume, 0, 1, d.voiceVolume),
    lookSensitivity: clamp(raw.lookSensitivity, 0.3, 3, d.lookSensitivity),
    aimSensitivity: clamp(raw.aimSensitivity, 0.2, 2, d.aimSensitivity),
    invertY: bool(raw.invertY, d.invertY),
    mouseSmooth: bool(raw.mouseSmooth, d.mouseSmooth),
    fov: clamp(raw.fov, 60, 100, d.fov),
    camDistance: clamp(raw.camDistance, 2.5, 8, d.camDistance),
    cameraShake: bool(raw.cameraShake, d.cameraShake),
    headBob: bool(raw.headBob, d.headBob),
    renderScale: clamp(raw.renderScale, 0.5, 1, d.renderScale),
    drawDistance: oneOf(raw.drawDistance, ["auto", 250, 400, 600] as const, d.drawDistance),
    shadows: oneOf(raw.shadows, ["off", "low", "high"] as const, d.shadows),
    crowdDensity: oneOf(raw.crowdDensity, [0.5, 1, 1.5] as const, d.crowdDensity),
    trafficDensity: oneOf(raw.trafficDensity, [0.5, 1, 1.5] as const, d.trafficDensity),
    maxFps: oneOf(raw.maxFps, [0, 30, 60] as const, d.maxFps),
    showFps: bool(raw.showFps, d.showFps),
    showDrawCalls: bool(raw.showDrawCalls, d.showDrawCalls),
    subtitles: bool(raw.subtitles, d.subtitles),
    winScreens: bool(raw.winScreens, d.winScreens),
    reduceMotion: bool(raw.reduceMotion, d.reduceMotion),
    crosshair: oneOf(raw.crosshair, ["none", "dot", "cross"] as const, d.crosshair),
    bindings: bindings(raw.bindings),
  };
}

let current: Settings | null = null;
const listeners = new Set<(s: Settings) => void>();

export function loadSettings(): Settings {
  if (current) return { ...current };
  let raw: unknown = {};
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem(OLD_KEY) ?? "{}");
  } catch {
    /* corrupt or unavailable storage: use defaults */
  }
  current = parseSettings(raw);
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
