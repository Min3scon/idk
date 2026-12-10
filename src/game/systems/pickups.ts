// Pickups: dropped cash and items lying around (the snapshot's `pickups`), drawn as small spinning tokens coloured
// by item kind (cash is green). interact.ts asks nearPickup() for its prompt; the host checks the range on grab.

import { BoxGeometry, Mesh, MeshLambertMaterial } from "three";
import { ITEMS, type ItemKind } from "../../../shared/items";
import { PICKUP_RANGE } from "../../../shared/room/economy";
import type { ServerMsg } from "../../../shared/protocol";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { groundY } from "../../../shared/terrain";

type Pick = NonNullable<Extract<ServerMsg, { t: "snap" }>["pickups"]>[number];
const GEO = new BoxGeometry(0.34, 0.22, 0.34);
const mat = (c: number) => new MeshLambertMaterial({ color: c, emissive: c, emissiveIntensity: 0.25 });
const CASH = mat(0x4caf50);
const KIND: Record<ItemKind, MeshLambertMaterial> = {
  weapon: mat(0x5a5f6b), ammo: mat(0xc9a227), potion: mat(0xb34dff), ingredient: mat(0x6bbf3a),
  valuable: mat(0xffd34d), food: mat(0xff8a3d), tool: mat(0x8d6e63), key: mat(0xe0e0e0),
};

let ctx: GameCtx;
let list: Pick[] = [];
const meshes = new Map<string, Mesh>();

/** The pickup within grabbing reach, with its prompt, or null. */
export function nearPickup(): { id: string; label: string } | null {
  let best: Pick | null = null, bd = PICKUP_RANGE - 0.3;
  for (const k of list) {
    const d = Math.hypot(k.x - ctx.me.x, k.z - ctx.me.z);
    if (d < bd) { bd = d; best = k; }
  }
  if (!best) return null;
  return { id: best.id, label: best.item ? `Pick up ${ITEMS[best.item].name}${(best.n ?? 1) > 1 ? ` x${best.n}` : ""}` : `Grab $${best.amount}` };
}

function sync(next: Pick[]) {
  list = next;
  for (const [id, m] of meshes) if (!next.some((k) => k.id === id)) { ctx.scene.remove(m); meshes.delete(id); }
  for (const k of next) {
    let m = meshes.get(k.id);
    if (!m) {
      m = new Mesh(GEO, k.item ? KIND[ITEMS[k.item].kind] : CASH);
      meshes.set(k.id, m);
      ctx.scene.add(m);
    }
    m.position.x = k.x;
    m.position.z = k.z;
  }
}

export const pickupsSystem: System = {
  name: "pickups",
  init(c) {
    ctx = c;
  },
  update(_dt, now) {
    const t = now / 1000;
    // shortcut: flat ground at y=0; sample the terrain height here once W2's hills land.
    for (const m of meshes.values()) {
      m.rotation.y = t * 2;
      m.position.y = groundY(m.position.x, m.position.z) + 0.3 + Math.sin(t * 3 + m.position.x) * 0.06;
    }
  },
  onMessage(m) {
    if (m.t === "snap") sync(m.pickups ?? []);
    else if (m.t === "welcome") sync([]);
  },
};
