// Pure settings logic (no DOM): rebinding and quality presets. Tested in settings-logic.test.ts.
import { DEFAULT_BINDINGS, type Action, type Bindings } from "../input";

export type Shadows = "off" | "low" | "high";
export interface Preset { renderScale: number; drawDistance: 250 | 400 | 600; shadows: Shadows; crowdDensity: number; trafficDensity: number }

/** What each quality preset sets. "auto" picks low or high from the device (see resolvePreset). */
export const PRESETS: Record<"low" | "medium" | "high", Preset> = {
  low: { renderScale: 0.7, drawDistance: 250, shadows: "off", crowdDensity: 0.5, trafficDensity: 0.5 },
  medium: { renderScale: 0.85, drawDistance: 400, shadows: "low", crowdDensity: 1, trafficDensity: 1 },
  high: { renderScale: 1, drawDistance: 600, shadows: "high", crowdDensity: 1.5, trafficDensity: 1.5 },
};

/** Set one slot (0 or 1) of an action. Returns new bindings; the input is untouched. */
export function rebind(b: Bindings, action: Action, slot: 0 | 1, code: string): Bindings {
  const keys = [...b[action]];
  while (keys.length < slot) keys.push(code);
  keys[slot] = code;
  return { ...b, [action]: keys };
}

/** Other actions already using this key (the UI warns; both keep working). */
export function conflicts(b: Bindings, action: Action, code: string): Action[] {
  return (Object.keys(b) as Action[]).filter((a) => a !== action && b[a].includes(code));
}

export const resetBindings = (): Bindings =>
  Object.fromEntries(Object.entries(DEFAULT_BINDINGS).map(([a, k]) => [a, [...k]])) as Bindings;

export function keyLabel(code: string | undefined): string {
  if (!code) return "Unbound";
  if (code.startsWith("Mouse")) return ["Left Mouse", "Middle Mouse", "Right Mouse"][+code.slice(5)] ?? code;
  return code.replace(/^(Shift|Control|Alt)(Left|Right)$/, "$2 $1").replace(/^Key|^Digit|^Arrow/, "");
}

let keyB: Bindings | null = null;
const keyCache = new Map<Action, string>();
/** The key an on-screen prompt shows for an action: its first binding, so a rebound key is the one it names (Z16).
 *  Cached per bindings object (rebinding swaps the object), so prompts can ask every frame. */
export function keyOf(b: Bindings, a: Action): string {
  if (b !== keyB) { keyB = b; keyCache.clear(); }
  let k = keyCache.get(a);
  if (k === undefined) keyCache.set(a, (k = keyLabel(b[a][0])));
  return k;
}
