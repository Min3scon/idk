// The map, drawn once into offscreen canvases and shared by the minimap (blitted under a rotate/scale every redraw)
// and the big map: the island at 8 m per pixel (shaded relief, contours, sea depth, desert, beaches; from the
// shared/terrain.ts height grid), the city on top at 1 px per metre (ground, parks, buildings, streets), and the
// highways as vector strokes. Plus label spots for districts and landmarks.

import { HEIGHTS, HIGHWAY_LINES, LANDMARKS, WATER_Y, WORLD, coast, desertWeight } from "../../shared/terrain";
import { CITY_BOUNDS as B, ROADS, SEA_Z, TOWN, type District } from "../../shared/town";

export const MAP_COL = { ground: "#2b2046", block: "#33265a", building: "#4a3a78", road: "#b9a9e0", highway: "#e0d2ff", sea: "#17466b", park: "#2c5a4b", lawn: "#2f3a5c", sand: "#8c7653", water: "#1d5d84" };

let layer: HTMLCanvasElement | null = null;
/** The city at 1 px per metre over CITY_BOUNDS; clear over the sea so the island layer shows through. */
export function cityLayer(): HTMLCanvasElement {
  if (layer) return layer;
  const c = document.createElement("canvas");
  c.width = B.maxX - B.minX;
  c.height = B.maxZ - B.minZ;
  const g = c.getContext("2d")!;
  g.translate(-B.minX, -B.minZ);
  g.fillStyle = MAP_COL.ground;
  g.fillRect(B.minX, B.minZ, c.width, SEA_Z - B.minZ);
  g.fillStyle = MAP_COL.block;
  for (const b of TOWN.blocks) g.fillRect(b.minX, b.minZ, b.maxX - b.minX, b.maxZ - b.minZ);
  for (const a of TOWN.areas) {
    const col = a.kind === "park" ? MAP_COL.park : a.kind === "lawn" ? MAP_COL.lawn : a.kind === "sand" ? MAP_COL.sand : a.kind === "pond" ? MAP_COL.water : null;
    if (!col || a.maxX < B.minX || a.minX > B.maxX) continue;
    g.fillStyle = col;
    g.fillRect(a.minX, a.minZ, a.maxX - a.minX, a.maxZ - a.minZ);
  }
  g.fillStyle = MAP_COL.building;
  for (const b of TOWN.buildings) g.fillRect(b.x - b.w / 2, b.z - b.d / 2, b.w, b.d);
  g.lineCap = "square";
  for (const r of ROADS) {
    g.strokeStyle = r.width >= 20 ? MAP_COL.highway : MAP_COL.road;
    g.lineWidth = r.width * 0.6;
    g.beginPath();
    g.moveTo(r.ax, r.az);
    g.lineTo(r.bx, r.bz);
    g.stroke();
  }
  return (layer = c);
}

const rgb = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const LAND = { low: rgb("#3d6b4f"), hill: rgb("#5b7a50"), rock: rgb("#7a7088"), snow: rgb("#e6e2f6"), dune: rgb("#b88f58"), dune2: rgb("#a47a48"), beach: rgb("#c4a46c"), deep: rgb("#17466b"), shallow: rgb("#23648f") };
let island: HTMLCanvasElement | null = null;
/** The island at one pixel per height-grid node: colour by height and biome, lit from the north-west, 40 m contours. */
export function islandLayer(): HTMLCanvasElement {
  if (island) return island;
  const { h: H, nx: NX, nz: NZ, step: S } = HEIGHTS;
  const c = document.createElement("canvas");
  c.width = NX; c.height = NZ;
  const g = c.getContext("2d")!, img = g.createImageData(NX, NZ), px = img.data;
  const at = (i: number, j: number) => H[Math.min(NX - 1, Math.max(0, i)) + Math.min(NZ - 1, Math.max(0, j)) * NX];
  const mix = (a: number[], b: number[], t: number, o: number[]) => { for (let k = 0; k < 3; k++) o[k] = a[k] + (b[k] - a[k]) * t; return o; };
  const cl = (t: number) => Math.max(0, Math.min(1, t));
  const o = [0, 0, 0], d = [0, 0, 0];
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const h = H[i + j * NX], x = WORLD.minX + i * S, z = WORLD.minZ + j * S, p = (i + j * NX) * 4;
    if (h < WATER_Y) {
      mix(LAND.shallow, LAND.deep, cl(-h / 8), o);
    } else {
      const dw = desertWeight(x, z);
      mix(LAND.low, LAND.hill, cl(h / 120), o);
      mix(o, LAND.rock, cl((h - 150) / 120), o);
      mix(o, LAND.snow, cl((h - 250) / 40), o);
      if (dw > 0) mix(o, mix(LAND.dune, LAND.dune2, cl(h / 40), d), dw, o);
      if (h < 3 && coast(x, z) < 60) mix(o, LAND.beach, 0.8, o);
      // relief: light from the north-west (up-left on the map), slopes exaggerated
      const gx = (at(i + 1, j) - at(i - 1, j)) / (2 * S) * 3, gz = (at(i, j + 1) - at(i, j - 1)) / (2 * S) * 3;
      const lit = cl((gx + 1.2 + gz) / (Math.hypot(gx, 1, gz) * 1.855)); // normal . light (-1, 1.2, -1); flat = 0.65
      for (let k = 0; k < 3; k++) o[k] *= 0.4 + 0.9 * lit;
      if (h > 20 && (Math.floor(h / 40) !== Math.floor(at(i + 1, j) / 40) || Math.floor(h / 40) !== Math.floor(at(i, j + 1) / 40))) for (let k = 0; k < 3; k++) o[k] *= 0.78;
    }
    px[p] = o[0]; px[p + 1] = o[1]; px[p + 2] = o[2]; px[p + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return (island = c);
}

let hwys: { path: Path2D; width: number }[] | null = null;
/** Draws the island, the city and the highways in world units (the caller has set up the world-to-screen transform). */
export function drawWorld(g: CanvasRenderingContext2D) {
  const S = HEIGHTS.step, isl = islandLayer(), city = cityLayer();
  g.drawImage(isl, WORLD.minX - S / 2, WORLD.minZ - S / 2, isl.width * S, isl.height * S);
  g.drawImage(city, B.minX, B.minZ, city.width, city.height);
  hwys ??= HIGHWAY_LINES.map((l) => { const p = new Path2D(); l.x.forEach((x, i) => (i ? p.lineTo(x, l.z[i]) : p.moveTo(x, l.z[i]))); return { path: p, width: l.width }; });
  g.lineCap = "round"; g.lineJoin = "round";
  for (const h of hwys) { g.strokeStyle = "#1b0f2e"; g.lineWidth = h.width * 0.6 + 6; g.stroke(h.path); }
  for (const h of hwys) { g.strokeStyle = MAP_COL.highway; g.lineWidth = h.width * 0.6 + 2; g.stroke(h.path); }
}

const NAMES: Partial<Record<District, string>> = {
  casino: "Casino", strip: "The Strip", downtown: "Downtown", oldtown: "Old Town", suburb: "Suburbs", hills: "The Hills",
  beach: "Beach", industrial: "Docks", outskirts: "Outskirts", desert: "Dustbowl Desert",
};
export const districtName = (d: District) => NAMES[d] ?? d;

let labels: { name: string; x: number; z: number }[] | null = null;
/** One label per district, at the middle of its blocks, plus the island's landmarks. */
export function districtLabels() {
  if (labels) return labels;
  const acc = new Map<District, [number, number, number]>();
  for (const b of TOWN.blocks) {
    const a = acc.get(b.district) ?? [0, 0, 0];
    const w = (b.maxX - b.minX) * (b.maxZ - b.minZ);
    acc.set(b.district, [a[0] + ((b.minX + b.maxX) / 2) * w, a[1] + ((b.minZ + b.maxZ) / 2) * w, a[2] + w]);
  }
  return (labels = [...acc].filter(([d]) => d !== "casino" && NAMES[d]) // the casino blip names itself; its label sat on The Strip's
    .map(([d, [x, z, w]]) => ({ name: districtName(d), x: x / w, z: z / w })).concat(LANDMARKS));
}
