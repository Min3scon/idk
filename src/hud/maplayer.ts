// The city drawn once into an offscreen canvas at 1 px per metre (ground, parks, sea, buildings, roads), shared by the
// minimap (blitted under a rotate/scale every redraw) and the big map. Plus district label spots.

import { ROADS, SEA_Z, TOWN, TOWN_BOUNDS as B, type District } from "../../shared/town";

export const MAP_COL = { ground: "#2b2046", block: "#33265a", building: "#4a3a78", road: "#b9a9e0", highway: "#e0d2ff", sea: "#17466b", park: "#2c5a4b", lawn: "#2f3a5c", sand: "#8c7653", water: "#1d5d84" };

let layer: HTMLCanvasElement | null = null;
export function cityLayer(): HTMLCanvasElement {
  if (layer) return layer;
  const c = document.createElement("canvas");
  c.width = B.maxX - B.minX;
  c.height = B.maxZ - B.minZ;
  const g = c.getContext("2d")!;
  g.translate(-B.minX, -B.minZ);
  g.fillStyle = MAP_COL.ground;
  g.fillRect(B.minX, B.minZ, c.width, c.height);
  g.fillStyle = MAP_COL.sea;
  g.fillRect(B.minX, SEA_Z, c.width, B.maxZ - SEA_Z);
  g.fillStyle = MAP_COL.block;
  for (const b of TOWN.blocks) g.fillRect(b.minX, b.minZ, b.maxX - b.minX, b.maxZ - b.minZ);
  for (const a of TOWN.areas) {
    const col = a.kind === "park" ? MAP_COL.park : a.kind === "lawn" ? MAP_COL.lawn : a.kind === "sand" ? MAP_COL.sand : a.kind === "pond" ? MAP_COL.water : null;
    if (!col) continue;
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

const NAMES: Partial<Record<District, string>> = {
  casino: "Casino", strip: "The Strip", downtown: "Downtown", oldtown: "Old Town", suburb: "Suburbs", hills: "The Hills",
  beach: "Beach", industrial: "Docks", outskirts: "Outskirts",
};
export const districtName = (d: District) => NAMES[d] ?? d;

let labels: { name: string; x: number; z: number }[] | null = null;
/** One label per district, at the middle of its blocks. */
export function districtLabels() {
  if (labels) return labels;
  const acc = new Map<District, [number, number, number]>();
  for (const b of TOWN.blocks) {
    const a = acc.get(b.district) ?? [0, 0, 0];
    const w = (b.maxX - b.minX) * (b.maxZ - b.minZ);
    acc.set(b.district, [a[0] + ((b.minX + b.maxX) / 2) * w, a[1] + ((b.minZ + b.maxZ) / 2) * w, a[2] + w]);
  }
  return (labels = [...acc].filter(([d]) => d !== "casino" && NAMES[d]) // the casino blip names itself; its label sat on The Strip's
    .map(([d, [x, z, w]]) => ({ name: districtName(d), x: x / w, z: z / w })));
}
