// Building doors that swing open when someone walks up to them (Z4): shops, homes and the casino. Client-only and
// derived from positions everyone already has (me and the crew), so every screen moves the same doors with no traffic.
// A town door is baked into the merged kit walls (town-kit.ts), so while one is open a pooled leaf plus a dark
// doorway cover it (4 pooled at most, hidden when shut: no draw calls). The casino gets two glass doors of its own.
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, type Scene } from "three";
import { DOORS } from "../../shared/interiors";
import { CASINO_SHELL, TOWN_BUILDINGS } from "../../shared/town";
import { storeys } from "./town-kit";

const FACE = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const;
const RY = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
const HOUSE = new Set(["house", "mansion", "shack"]);
const SHOPS = new Set(["shop", "diner", "pawn", "gas", "tower", "office", "hotel", "bank"]); // town-kit.ts: glass shop doors
const SWING = 1.6, RATE = 3, SLOTS = 4;

/** A front door: leaf base centre (x, z) on the wall facing ry, trigger spot (tx, tz) within r, size w x h. */
export interface Door { x: number; z: number; ry: number; tx: number; tz: number; r: number; w: number; h: number; glass: boolean; o: number; slot: number }

export const TOWN_DOORS: Door[] = [];
TOWN_BUILDINGS.forEach((b, i) => {
  const at = DOORS[i];
  if (!at || b.style === "warehouse" || b.style === "stadium" || b.style === "trailer") return;
  const f = b.front, [nx, nz] = FACE[f], half = f % 2 === 0 ? b.d / 2 : b.w / 2, L = f % 2 === 0 ? b.w : b.d;
  const sx = L < 5 ? L / 3 : 1, sy = storeys(b).sh / 3.3, shop = SHOPS.has(b.style), house = HOUSE.has(b.style);
  TOWN_DOORS.push({ x: b.x + nx * half, z: b.z + nz * half, ry: RY[f], tx: at.x, tz: at.z, r: 1.8, w: (shop ? 1.5 : house ? 1.4 : 1.6) * sx, h: (house ? 2.5 : 2.6) * sy, glass: shop, o: 0, slot: -1 });
});
/** town-exterior.ts: the doorway is 6 m wide (DOOR_HW 3) and 3.2 m tall in the south face. */
const CASINO: Door = { x: 0, z: CASINO_SHELL.maxZ + 0.2, ry: 0, tx: 0, tz: CASINO_SHELL.maxZ, r: 4.5, w: 6, h: 3.2, glass: true, o: 0, slot: -1 };

/** Openness 0..1 eases towards `want` at RATE per second. */
export const easeDoor = (o: number, want: boolean, dt: number) => (want ? Math.min(1, o + RATE * dt) : Math.max(0, o - RATE * dt));

export function createDoors(scene: Scene) {
  const leafGeo = new BoxGeometry(1, 1, 0.07).translate(0.5, 0.5, 0); // hinge at its bottom-left edge
  const holeGeo = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const wood = new MeshLambertMaterial({ color: 0x6b4226 });
  const glass = new MeshLambertMaterial({ color: 0x9fd8e8, transparent: true, opacity: 0.6, depthWrite: false });
  const dark = new MeshBasicMaterial({ color: 0x0b0910, fog: false }); // unlit: an open doorway reads as dark at any time of day
  const root = new Group();
  root.name = "doors"; // world.ts NOT_INTERIOR: idle slots sit at the origin, inside the casino floor box
  scene.add(root);
  const slot = (hole: boolean) => {
    const g = new Group(), a = new Group(), b = new Group(), la = new Mesh(leafGeo, wood), lb = new Mesh(leafGeo, wood), h = new Mesh(holeGeo, dark);
    a.add(la); b.add(lb); g.add(a, b);
    if (hole) g.add(h);
    h.visible = hole;
    g.visible = false;
    root.add(g);
    /** Fit this slot to door d (one leaf, or two meeting in the middle for glass doors). */
    const bind = (d: Door) => {
      const two = d.glass, lw = two ? d.w / 2 : d.w, m = d.glass ? glass : wood;
      g.position.set(d.x, 0, d.z); g.rotation.y = d.ry;
      a.position.set(-d.w / 2, 0, 0.19); la.scale.set(lw, d.h, 1); la.material = m;
      b.position.set(d.w / 2, 0, 0.19); lb.scale.set(lw, d.h, 1); lb.material = m; b.visible = two;
      h.position.z = 0.16; h.scale.set(d.w, d.h, 1); // in front of the kit door (shopdoor.glb stands 0.1 proud)
    };
    const swing = (o: number) => { a.rotation.y = -o * SWING; b.rotation.y = Math.PI + o * SWING; }; // both swing out (+Z)
    return { g, bind, swing, door: null as Door | null };
  };
  const pool = Array.from({ length: SLOTS }, () => slot(true));
  const casino = slot(false);
  casino.bind(CASINO); casino.g.visible = true;

  const movers: { x: number; z: number }[] = [];
  const near = (d: Door) => { for (const p of movers) if (Math.hypot(p.x - d.tx, p.z - d.tz) < d.r) return true; return false; };
  let scan = 0;
  const open: Door[] = [];
  return {
    /** Everyone who can open a door this frame (me and the crew), as positions. */
    movers,
    update(dt: number) {
      casino.swing((CASINO.o = easeDoor(CASINO.o, near(CASINO), dt)));
      if ((scan -= dt) <= 0) { // who is at a door: a scan of every door 6 times a second
        scan = 1 / 6;
        for (const d of TOWN_DOORS) if (d.slot < 0 && near(d) && !open.includes(d)) open.push(d);
      }
      for (let i = open.length - 1; i >= 0; i--) {
        const d = open[i];
        if (d.slot < 0) { const s = pool.findIndex((p) => !p.door); if (s < 0) continue; d.slot = s; pool[s].door = d; pool[s].bind(d); pool[s].g.visible = true; }
        const p = pool[d.slot];
        p.swing((d.o = easeDoor(d.o, near(d), dt)));
        if (d.o > 0) continue;
        p.g.visible = false; p.door = null; d.slot = -1; open.splice(i, 1);
      }
    },
  };
}
