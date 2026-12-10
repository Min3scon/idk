// Ticket H2: the home potion lab through the host Room: lab gear from the bag, placed in a home you own, saved,
// and what each piece adds to a brew there. Home is the safe base; the Rover can draw a little heat.
import { test } from "node:test";
import assert from "node:assert/strict";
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

test("lab gear: a piece from your bag goes down on a free grid spot in a home you own, and picks back up into the bag", () => {
  const s = setup(), furn = () => s.homes.home(s.l.id)!.furn;
  s.ann.p.cash = 1000;
  s.place("lab_cauldron");
  assert.equal(furn().length, 0, "nothing in the bag to place");
  assert.match(s.errors(s.ann.id).pop() ?? "", /Bubbling Cauldron/);
  s.inv.add(s.ann.id, "lab_cauldron", 1);
  const spot = s.place("lab_cauldron");
  assert.deepEqual(furn(), [spot]);
  assert.equal(s.inv.count(s.ann.id, "lab_cauldron"), 0, "it left the bag");
  assert.equal(s.ann.p.cash, 1000, "placing gear is free: you paid at the shop");
  s.inv.add(s.ann.id, "lab_cauldron", 1);
  s.place("lab_cauldron");
  assert.equal(furn().length, 1, "one of each piece per home");
  // the crew can't rearrange your lab
  Object.assign(s.ben.p, { x: s.l.door.x, z: s.l.door.z });
  s.ben.send({ t: "enter", building: s.l.building });
  s.ben.send({ t: "home_furn", listing: s.l.id, remove: 0 });
  assert.equal(furn().length, 1);
  // picking up gives the piece back (no refund in cash)
  s.ann.send({ t: "home_furn", listing: s.l.id, remove: 0 });
  assert.equal(furn().length, 0);
  assert.equal(s.inv.count(s.ann.id, "lab_cauldron"), 2);
  assert.equal(s.ann.p.cash, 1000);
});

test("every home layout has room for the whole lab (grid from the room bounds, clear of doors and furniture)", () => {
  for (const l of LISTINGS) {
    const it = interiorFor(l.building), placed: Placed[] = [];
    for (const k of LAB_KINDS) {
      const p = freeSpot(it, placed, k) ?? freeSpot(it, placed, k, 1);
      assert.ok(p, `${l.id} (${l.kind}): no room for the ${LAB[k].name}`);
      placed.push(p!);
    }
  }
});

test("the lab is saved with the home and comes back on restore", () => {
  const s = setup();
  for (const k of LAB_KINDS) { s.inv.add(s.ann.id, k, 1); s.place(k); }
  assert.equal(s.homes.home(s.l.id)!.furn.length, LAB_KINDS.length);
  const save = s.room.save();
  const t = setup(save);
  assert.deepEqual(t.homes.home(s.l.id)!.furn, s.homes.home(s.l.id)!.furn);
});

const brewed = (s: ReturnType<typeof setup>, id: string) => {
  const f = s.sent.filter((m) => m.to === id && m.msg.t === "feed").map((m) => (m.msg as { text: string }).text).filter((t) => t.startsWith("Brewed")).pop() ?? "";
  const m = /^Brewed (\d+) .*Worth about \$(\d+)/.exec(f);
  return m ? { bottles: +m[1], value: +m[2] } : null;
};
const brew = (s: ReturnType<typeof setup>, who: { send(m: ClientMsg): void }, name: string) => who.send({ t: "potion_brew", base: "fizz", mix: ["glowberry"], name, q: 0 });

test("a home lab makes better batches: more bottles, fewer stirs, higher value; brew at the corner or at any lab piece", () => {
  const s = setup(), wanted = s.mod<WantedModule>("wanted");
  s.ann.p.cash = 1000;
  s.inv.add(s.ann.id, "glowberry", 5);
  Object.assign(s.ann.p, homeSpots(s.it).brew.at);
  brew(s, s.ann, "Plain Fizz");
  const plain = brewed(s, s.ann.id)!;
  assert.equal(plain.bottles, 5, "the corner alone: a normal batch");
  const spots: Placed[] = [];
  for (const k of LAB_KINDS) { s.inv.add(s.ann.id, k, 1); spots.push(s.place(k)); }
  assert.deepEqual(labPower(LAB_KINDS), { bottles: 5, value: 0.25, stirs: 2, minQ: 0.5 });
  Object.assign(s.ann.p, frontOf(pieceOf(spots[0])!));
  brew(s, s.ann, "Lab Fizz");
  const lab = brewed(s, s.ann.id)!;
  assert.equal(lab.bottles, 5 + 3 + 2 + 1, "cauldron +3, bottling table +2, a flat stir counts half (+1)");
  assert.equal(lab.value, Math.round(plain.value * 1.25), "rack +15%, fridge +10%");
  assert.equal(wanted.stars(s.ann.id), 0);
});

test("home is the safe base: brewing at home never draws the police; brewing in the Rover can draw light heat", () => {
  const s = setup(), wanted = s.mod<WantedModule>("wanted");
  s.ann.p.cash = s.ben.p.cash = 1000;
  s.inv.add(s.ann.id, "glowberry", 5);
  s.inv.add(s.ben.id, "glowberry", 5);
  Object.assign(s.ann.p, homeSpots(s.it).brew.at);
  s.ctl.forced = 0; // the unluckiest roll
  brew(s, s.ann, "Home Fizz");
  s.ctl.forced = null;
  assert.equal(brewed(s, s.ann.id)?.bottles, 5);
  assert.equal(wanted.stars(s.ann.id), 0, "never at home");
  Object.assign(s.ben.p, RV_BREW);
  s.ctl.forced = 0.99;
  brew(s, s.ben, "Rover Fizz");
  assert.equal(wanted.stars(s.ben.id), 0, "a lucky Rover brew");
  s.ctl.forced = 0;
  brew(s, s.ben, "Rover Fizz 2");
  s.ctl.forced = null;
  assert.equal(wanted.stars(s.ben.id), 1, "someone smelled the fizz: one star");
});
