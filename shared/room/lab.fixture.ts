// Test kit for H2 (lab.test.ts, curfew.test.ts): a Room where Ann owns the cheapest home and stands inside it.
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import { LISTINGS, canPlace, type Listing, type Placed } from "../homes";
import { interiorFor, type Interior } from "../interiors";
import { LAB, LAB_KINDS, labPower, type LabKind } from "../lab";
import { frontOf, homeSpots, pieceOf } from "../homes";
import { RV_BREW } from "../rv";
import type { WantedModule } from "./wanted";
import type { Player, RoomModule } from "./module";
import type { HomesModule } from "./homes";
import type { InventoryModule } from "./inventory";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const cheapest = (k: Listing["kind"]) => LISTINGS.filter((l) => l.kind === k).sort((a, b) => a.price - b.price)[0];

/** The first free grid spot for a piece, scanning the room bounds (works for any layout). */
export function freeSpot(it: Interior, placed: Placed[], kind: LabKind, q = 0): Placed | null {
  const b = it.bounds;
  for (let x = Math.ceil(b.minX); x < b.maxX; x += 0.5) for (let z = Math.ceil(b.minZ); z < b.maxZ; z += 0.5) {
    const p = { kind, x, z, q };
    if (canPlace(it, placed, p)) return p;
  }
  return null;
}

export function setup(save?: unknown, kind: Listing["kind"] = "house") {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const ctl = { forced: null as number | null };
  const room = new Room({ code: "LAB1", now: () => t, rng: () => ctl.forced ?? rand(), send: (to, msg) => sent.push({ to, msg }) });
  if (save) room.restoreRun(save as Record<string, unknown>);
  const internals = room as unknown as { players: Map<string, Player>; modules: RoomModule[] };
  const mod = <T,>(n: string) => internals.modules.find((m) => m.name === n) as T;
  const join = (name: string, key: string) => {
    const id = room.join(`s-${key}`, { t: "join", room: "LAB1", name, look, level: 1, key, pkey: `pk-${key}` })!;
    return { id, p: internals.players.get(id)!, send: (m: ClientMsg) => room.handle(id, m) };
  };
  const ann = join("Ann", "a"), ben = join("Ben", "b");
  const l = cheapest(kind), homes = mod<HomesModule>("homes"), inv = mod<InventoryModule>("inventory");
  if (!save) {
    Object.assign(ann.p, { x: l.door.x, z: l.door.z, cash: l.price });
    ann.send({ t: "home_buy", listing: l.id });
  }
  Object.assign(ann.p, { x: l.door.x, z: l.door.z });
  ann.send({ t: "enter", building: l.building });
  const errors = (to: string) => sent.filter((s) => s.to === to && s.msg.t === "error").map((s) => (s.msg as { msg: string }).msg);
  return {
    room, sent, ctl, mod, ann, ben, l, homes, inv, errors, it: interiorFor(l.building),
    advance: (ms: number) => { for (let k = 0; k < ms; k += 100) { t += 100; room.tick(); } },
    place: (kind: LabKind, who = ann) => {
      const spot = freeSpot(interiorFor(l.building), homes.home(l.id)!.furn, kind)!;
      who.send({ t: "home_furn", listing: l.id, ...spot });
      return spot;
    },
  };
}

