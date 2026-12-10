// Pure sound maths (no WebAudio, unit-tested): variant picking, distance falloff, engine pitch, ambience mix, footstep surface.
import { districtOf, isIndoors, onRoad, type District } from "../../shared/town";
import { desertWeight, roadDist } from "../../shared/terrain";
import { inRvRoom } from "../../shared/rv";
import type { InteriorKind } from "../../shared/interiors";

/** Pick a variant index, never the same as `last` when there is a choice. `rnd` is 0..1. */
export function pickVariant(n: number, last: number, rnd: number): number {
  if (n <= 1) return 0;
  const i = Math.floor(rnd * (n - 1));
  return i >= last && last >= 0 ? i + 1 : i;
}

/** Volume factor for a sound `dist` metres away (1 at your feet). `ref` is the distance where it halves. */
export const distGain = (dist: number, ref = 14): number => 1 / (1 + Math.max(0, dist) / ref);

export type EngineClass = "civ" | "emg" | "mil";
export const engineClassOf = (cls: string): EngineClass => (cls === "military" ? "mil" : cls === "emergency" ? "emg" : "civ");

const GEARS: Record<EngineClass, { gears: number; rise: number; jump: number }> = {
  civ: { gears: 4, rise: 0.6, jump: 0.35 },
  emg: { gears: 5, rise: 0.7, jump: 0.4 },
  mil: { gears: 1, rise: 1.1, jump: 0 }, // one long growl
};
/** Playback rate for an engine loop: climbs inside a gear, dips at each fake shift. 0.7..2 (0.8 = idle of the recording). */
export function engineRate(speed: number, top: number, cls: EngineClass): number {
  const { gears, rise, jump } = GEARS[cls];
  const k = Math.min(1.2, Math.abs(speed) / Math.max(1, top));
  const gear = Math.min(gears - 1, Math.floor(k * gears));
  const r = 0.8 + (k * gears - gear) * rise * 0.55 + gear * jump * 0.35;
  return Math.max(0.7, Math.min(2, r));
}

export interface Ambience { birds: number; waves: number; traffic: number; crickets: number; crowd: number }
const GREEN = new Set<District>(["suburb", "hills", "outskirts", "beach", "oldtown"]);
const BUSY = new Set<District>(["strip", "downtown", "casino", "industrial"]);
/** Layer levels 0..1 for a district at a time of day. `lamps` is daylightAt(hour).lamps (0 day .. 1 night). */
export function ambienceMix(district: District, lamps: number, indoors: boolean): Ambience {
  const day = 1 - Math.min(1, lamps * 1.5), night = Math.min(1, lamps * 1.5);
  const green = GREEN.has(district), busy = BUSY.has(district);
  const a: Ambience = {
    birds: green ? 0.7 * day : 0.15 * day,
    waves: district === "beach" ? 1 : 0,
    traffic: busy ? 0.5 + 0.3 * day : district === "suburb" || district === "oldtown" ? 0.2 : 0,
    crickets: green ? 0.7 * night : 0,
    crowd: district === "casino" ? 0.8 : district === "strip" ? 0.4 : 0,
  };
  if (indoors) { a.birds = a.waves = a.crickets = 0; a.traffic *= 0.2; if (district !== "casino") a.crowd = 0; }
  return a;
}

export type Surface = "concrete" | "grass" | "wood" | "carpet" | "sand" | "tile" | "metal";
const FLOORS: Partial<Record<InteriorKind, Surface>> = {
  shop: "tile", diner: "tile", bank: "tile", police: "tile", hospital: "tile", office: "tile", chapel: "tile", warehouse: "concrete",
};
/** What your feet land on at (x, z). `room` = the interior you're in (null outdoors, in the casino or in the Rover). */
export function surfaceAt(x: number, z: number, room: InteriorKind | null): Surface {
  if (inRvRoom(x, z)) return "metal";
  if (room) return FLOORS[room] ?? "wood";
  if (isIndoors(x, z)) return "carpet";
  if (onRoad(x, z) || roadDist(x, z) < 7) return "concrete";
  const district = districtOf(x, z);
  if (district === "beach" || desertWeight(x, z) > 0.5) return "sand";
  return GREEN.has(district) && district !== "oldtown" ? "grass" : "concrete";
}
