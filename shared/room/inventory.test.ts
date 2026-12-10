import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import { HOTBAR, type ItemStack } from "../items";
import { WEAPON } from "../combat/weapons";
import { COMBAT_DEBUG, type CombatModule } from "./combat";
import type { Player, RoomModule } from "./module";
import { SLOTS, addTo, moveIn, type InventoryModule, type Slots } from "./inventory";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const join = (name: string, key: string): Extract<ClientMsg, { t: "join" }> => ({ t: "join", room: "BAGS", name, look, level: 1, key });
const empty = (): Slots => Array(SLOTS).fill(null);

function setup(save?: unknown) {
  COMBAT_DEBUG.on = true;
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let seed = 7;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const room = new Room({ code: "BAGS", now: () => t, rng, send: (to, msg) => sent.push({ to, msg }) });
  if (save) room.restoreRun(save as Record<string, unknown>);
  const internals = room as unknown as { players: Map<string, { x: number; z: number }>; modules: RoomModule[] };
  const mod = <T>(name: string) => internals.modules.find((m) => m.name === name) as T;
  const a = room.join("s1", join("Ann", "ka"))!;
  const b = room.join("s2", join("Ben", "kb"))!;
  const put = (id: string, x: number, z: number) => Object.assign(internals.players.get(id)!, { x, z });
  put(a, 0, -512);
  put(b, 2, -512);
  const inv = mod<InventoryModule>("inventory");
  /** The last inventory the host sent this player. */
  const bag = (id: string) => sent.filter((s) => s.to === id && s.msg.t === "inventory").map((s) => s.msg as Extract<ServerMsg, { t: "inventory" }>).pop()!;
  const of = <T extends ServerMsg["t"]>(type: T) => sent.filter(({ msg }) => msg.t === type).map(({ msg }) => msg as Extract<ServerMsg, { t: T }>);
  const advance = (ms: number) => { t += ms; room.tick(); };
  const pl = (id: string) => internals.players.get(id) as unknown as Player;
  return { room, a, b, sent, inv, mod, bag, of, put, advance, pl };
}

test("stacking: tops up matching stacks, then fills slots; ammo and loot go to the backpack first; overflow comes back", () => {
  const s = empty();
  assert.equal(addTo(s, { id: "burger", n: 7 }), 0);
  assert.deepEqual([s[0], s[1]], [{ id: "burger", n: 5 }, { id: "burger", n: 2 }]);
  assert.equal(addTo(s, { id: "burger", n: 1 }), 0);
  assert.equal(s[1]!.n, 3, "tops up before opening a new slot");
  addTo(s, { id: "ammo_light", n: 30 });
  assert.equal(s[HOTBAR]!.id, "ammo_light", "ammo skips the hotbar");
  const full = empty().map((): ItemStack => ({ id: "gold_bar", n: 3 }));
  assert.equal(addTo(full, { id: "gold_bar", n: 2 }), 2);
  const p = empty();
  addTo(p, { id: "potion", n: 1, data: { name: "Liquid Courage" } });
  addTo(p, { id: "potion", n: 1, data: { name: "Bad Idea" } });
  assert.ok(p[0] && p[1], "potions with different effects don't stack");
});

test("move / split: merge onto the same item, split into an empty slot, swap whole stacks, refuse junk", () => {
  const s = empty();
  s[0] = { id: "soda", n: 4 };
  s[1] = { id: "soda", n: 3 };
  s[2] = { id: "pistol", n: 1 };
  assert.ok(moveIn(s, 0, 1, 2));
  assert.deepEqual([s[0], s[1]], [{ id: "soda", n: 2 }, { id: "soda", n: 5 }]);
  assert.equal(moveIn(s, 0, 1), false, "target stack is full");
  assert.ok(moveIn(s, 1, 9, 2), "split into the backpack");
  assert.deepEqual([s[1], s[9]], [{ id: "soda", n: 3 }, { id: "soda", n: 2 }]);
  assert.ok(moveIn(s, 2, 0), "swap");
  assert.deepEqual([s[0], s[2]], [{ id: "pistol", n: 1 }, { id: "soda", n: 2 }]);
  assert.equal(moveIn(s, 1, 0, 1), false, "half a stack can't swap");
  for (const [f, t, n] of [[-1, 0], [0, SLOTS], [0.5, 1], [5, 6], [1, 1], [1, 3, 0], [1, 3, 99], [1, 3, "2"]] as [unknown, unknown, unknown][]) assert.equal(moveIn(s, f, t, n), false, `${f}->${t} x${n}`);
});

test("select: hotbar slots or -1 (empty hands, the default); the host answers with the inventory", () => {
  const s = setup();
  s.room.handle(s.a, { t: "inv_select", slot: 3 });
  assert.equal(s.bag(s.a).selected, 3);
  s.room.handle(s.a, { t: "inv_select", slot: HOTBAR });
  s.room.handle(s.a, { t: "inv_select", slot: 1.5 });
  assert.equal(s.bag(s.a).selected, 3, "backpack slots and junk are refused");
  s.room.handle(s.a, { t: "inv_select", slot: -1 });
  assert.equal(s.bag(s.a).selected, -1);
});

test("give: only to a crewmate within 3 m, only what you have, never into a full backpack", () => {
  const s = setup();
  s.inv.add(s.a, "potion", 3, { name: "Liquid Courage" });
  s.room.handle(s.a, { t: "inv_give", to: s.b, slot: 0, n: 1 });
  assert.equal(s.inv.count(s.a, "potion"), 2);
  assert.deepEqual(s.bag(s.b).slots[0], { id: "potion", n: 1, data: { name: "Liquid Courage" } });
  assert.ok(s.of("feed").some((f) => f.text.includes("Ann gave you")));
  s.put(s.b, 10, -512);
  s.room.handle(s.a, { t: "inv_give", to: s.b, slot: 0 });
  assert.equal(s.inv.count(s.b, "potion"), 1, "out of reach");
  s.put(s.b, 2, -512);
  for (const m of [{ to: s.a, slot: 0 }, { to: "nobody", slot: 0 }, { to: s.b, slot: 5 }, { to: s.b, slot: 0, n: 9 }, { to: s.b, slot: 99 }]) s.room.handle(s.a, { t: "inv_give", ...m });
  assert.deepEqual([s.inv.count(s.a, "potion"), s.inv.count(s.b, "potion")], [2, 1], "junk gives change nothing");
  s.inv.remove(s.b, "potion", 1);
  for (let i = 0; i < SLOTS; i++) s.inv.add(s.b, "gold_bar", 3);
  s.room.handle(s.a, { t: "inv_give", to: s.b, slot: 0 });
  assert.equal(s.inv.count(s.a, "potion"), 2, "full backpack: the potions stay with Ann");
});

test("drop -> a pickup anyone can grab (in reach); it lies in the snapshot beside dropped cash", () => {
  const s = setup();
  s.inv.add(s.a, "jewel", 4);
  s.room.handle(s.a, { t: "inv_drop", slot: HOTBAR, n: 3 });
  assert.equal(s.inv.count(s.a, "jewel"), 1);
  s.advance(100);
  const snap = s.sent.filter((x) => x.to === s.b && x.msg.t === "snap").pop()!.msg as Extract<ServerMsg, { t: "snap" }>;
  const pk = snap.pickups!.find((p) => p.item === "jewel")!;
  assert.equal(pk.n, 3);
  s.put(s.b, 20, -512);
  s.room.handle(s.b, { t: "pickup", id: pk.id });
  assert.equal(s.inv.count(s.b, "jewel"), 0, "too far");
  s.put(s.b, 1, -512);
  s.room.handle(s.b, { t: "pickup", id: pk.id });
  assert.equal(s.inv.count(s.b, "jewel"), 3);
  s.room.handle(s.a, { t: "pickup", id: pk.id });
  assert.equal(s.inv.count(s.a, "jewel"), 1, "gone once grabbed");
});

test("use: food heals (not at full health), potions go through the P1 hook, a used item is spent", () => {
  const s = setup();
  const combat = s.mod<CombatModule>("combat");
  s.inv.add(s.a, "burger", 2);
  s.room.handle(s.a, { t: "inv_use", slot: 0 });
  assert.equal(s.inv.count(s.a, "burger"), 2, "full health: not eaten");
  combat.damage(s.pl(s.a), 50, null, "fists");
  s.room.handle(s.a, { t: "inv_use", slot: 0 });
  assert.equal(s.inv.count(s.a, "burger"), 1);
  assert.ok(s.of("arsenal").pop()!.hp > 50);
  const drunk: string[] = [];
  s.inv.uses.potion = (_p, st) => (drunk.push(String(st.data?.name)), true);
  s.inv.add(s.a, "potion", 1, { name: "Fizzwhizz" });
  s.room.handle(s.a, { t: "inv_use", slot: 1 });
  assert.deepEqual(drunk, ["Fizzwhizz"]);
  assert.equal(s.inv.count(s.a, "potion"), 0);
});


test("eating heals by food type and says how much; at full health you're not hungry", () => {
  const s = setup();
  const combat = s.mod<CombatModule>("combat");
  const hp = () => s.of("arsenal").filter((x) => x.hp !== undefined).pop()!.hp;
  const eat = (id: "burger" | "pie" | "crisps" | "soda" | "grog") => {
    s.advance(10_000);
    combat.damage(s.pl(s.a), 90, null, "fists"); // down to 10
    s.inv.add(s.a, id, 1);
    const before = hp();
    s.room.handle(s.a, { t: "inv_use", slot: 0 });
    return hp() - before;
  };
  const got: Record<string, number> = {};
  for (const id of ["crisps", "soda", "grog", "burger", "pie"] as const) {
    got[id] = eat(id);
    combat.heal(s.a, 100);
  }
  assert.deepEqual(got, { crisps: 15, soda: 20, grog: 25, burger: 40, pie: 60 });
  const feed = s.of("feed").map((f) => f.text).filter((t) => /Pie/i.test(t)).pop() ?? "";
  assert.match(feed, /\+60/);
});
test("combat ammo comes from the inventory: the gun in hand fires, reloads spend ammo items, a dropped gun can't fire", () => {
  const s = setup();
  s.room.handle(s.a, { t: "debug_give", item: "pistol" });
  const reserve = WEAPON.pistol.mag * 3;
  assert.equal(s.inv.count(s.a, "ammo_light"), reserve);
  assert.equal(s.of("held").pop()!.weapon, "pistol", "a debug gun goes into your hand");
  const shoot = () => s.room.handle(s.a, { t: "shoot", weapon: "pistol", ox: 0, oy: 1.3, oz: -512, dx: 0, dy: 0, dz: 1 });
  shoot();
  s.advance(400);
  shoot();
  s.room.handle(s.a, { t: "reload" });
  s.advance(WEAPON.pistol.reloadMs + 50);
  assert.equal(s.inv.count(s.a, "ammo_light"), reserve - 2, "the reload took 2 rounds from the backpack");
  const ars = s.of("arsenal").pop()!;
  assert.deepEqual([ars.held, ars.guns[0].mag, ars.guns[0].ammo], ["pistol", WEAPON.pistol.mag, reserve - 2]);
  s.room.handle(s.a, { t: "inv_select", slot: -1 });
  assert.equal(s.of("held").pop()!.weapon, "fists", "holstered");
  const shots = s.of("shot").length;
  s.advance(400);
  shoot();
  assert.equal(s.of("shot").length, shots, "no gun in hand, no shot");
});

test("save / restore: items come back for the same player key; junk in the save is cleaned", () => {
  const s = setup();
  s.inv.add(s.a, "gold_bar", 2);
  s.inv.add(s.a, "potion", 1, { name: "Liquid Courage" });
  const save = JSON.parse(JSON.stringify(s.room.save())) as Record<string, { bags: Record<string, unknown[]> }>;
  const [k] = Object.keys(save.inventory.bags);
  assert.ok(!k.includes("ka"), "keyed by a hash, never the raw player key");
  save.inventory.bags.junk = [{ id: "nuke", n: 1 }, { id: "watch", n: 999 }, "x", { id: "soda", n: -2 }];
  const r = setup(save);
  assert.equal(r.inv.count(r.a, "gold_bar"), 2);
  assert.equal(r.inv.count(r.a, "potion"), 1);
  assert.equal(r.inv.count(r.b, "gold_bar"), 0);
  const junk = (r.inv as unknown as { ledger: Map<string, Slots> }).ledger.get("junk")!;
  assert.deepEqual(junk.slice(0, 4), [null, { id: "watch", n: 5 }, null, null]);
});

test("robbing a container can turn up items as well as cash", () => {
  const s = setup();
  const got: ItemStack[] = [];
  for (let i = 0; i < 20; i++) got.push(...s.inv.loot(s.pl(s.a), "jewels"));
  assert.ok(got.some((x) => x.id === "jewel"));
  assert.equal(s.inv.count(s.a, "jewel") + s.inv.count(s.a, "watch") > 0, true);
});
