import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { Look, ServerMsg } from "../protocol";
import type { RoomApi, RoomModule } from "./module";
import { CAST, CAT_STOOL, CHAPTERS, JOB_PAY, STASH_BUILDING, STORY_DEBT_FIRST, jobPay } from "../story";
import { LISTINGS } from "../homes";
import { interiorFor } from "../interiors";
import type { InteriorsModule } from "./interiors";
import { TABLES, VAULT } from "../layout";
import type { StoryModule } from "./story";
import type { EconomyModule } from "./economy";
import type { InventoryModule } from "./inventory";
import type { NpcsModule } from "./npcs";
import type { WantedModule } from "./wanted";
import type { PotionsModule } from "./potions";
import type { RobbingModule } from "./robbing";
import { timeOfDay, type ClockModule } from "./clock";
import { SHARK_OFFICE } from "./economy";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };

function setup() {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let api!: RoomApi;
  const spy: RoomModule = { name: "spy", init: (a) => { api = a; } };
  let seed = 7;
  const room = new Room({ code: "ABCD", now: () => t, rng: () => ((seed = (seed * 16807) % 2147483647) / 2147483647), send: (to, msg) => sent.push({ to, msg }), modules: [spy] });
  const players = (room as unknown as { players: Map<string, { x: number; z: number; cash: number }> }).players;
  const mod = <T extends RoomModule>(name: string) => api.mod<T>(name);
  const join = (key: string) => room.join(`s-${key}`, { t: "join", room: "ABCD", name: key, look, level: 1, key, pkey: `pk-${key}` })!;
  const story = () => mod<StoryModule>("story");
  return {
    room, sent, api: () => api, mod, join, story,
    p: (id: string) => players.get(id)!,
    start: (host: string) => { for (const q of room.fullState().players) if (q.id !== host) room.handle(q.id, { t: "ready", on: true }); room.handle(host, { t: "start" }); room.nextEventAt = Number.MAX_SAFE_INTEGER; },
    advance: (ms: number) => { for (let k = 0; k < ms; k += 250) { t += 250; room.tick(); } },
    at: () => [story().ch, story().m],
    /** `lead` starts the current job (phone > Story), the others accept the invite. */
    job: (lead: string, ...more: string[]) => { room.handle(lead, { t: "story_start" }); for (const q of more) room.handle(q, { t: "story_join" }); },
    last: <T extends ServerMsg["t"]>(type: T, to?: string | null) => [...sent].reverse().find((s) => s.msg.t === type && (to === undefined || s.to === to))?.msg as Extract<ServerMsg, { t: T }> | undefined,
    castOf: (who: string) => [...(mod<NpcsModule>("npcs") as unknown as { npcs: Map<string, { id: string; name: string; x: number; z: number; mood: string }> }).npcs.values()].filter((n) => n.name === who),
  };
}

test("a new run starts at chapter 1, mission 1 and the room state says so", () => {
  const s = setup();
  const a = s.join("a");
  s.start(a);
  assert.deepEqual(s.at(), [1, 0]);
  const st = s.room.fullState();
  assert.equal(st.chapter, 1);
  assert.deepEqual(st.story, { ch: 1, m: 0, count: [0], need: [1], cut: null, pending: null, job: null });
});

test("no chapter bet limits (Z20): the table max in chapter 1 already; a guest can't jump chapters", () => {
  const s = setup();
  const a = s.join("a"), b = s.join("b");
  s.start(a);
  Object.assign(s.p(a), { x: TABLES[0].x, z: TABLES[0].z + 3 }); // inside The House
  s.room.handle(a, { t: "rr_bet", amount: 1_001 });
  assert.match(s.last("error", a)!.msg, /Max bet is \$1,000/);
  const before = s.sent.length;
  s.room.handle(a, { t: "rr_bet", amount: 200 });
  assert.ok(!s.sent.slice(before).some((x) => x.msg.t === "error"), "$200 in chapter 1 (the old limit was $25)");
  s.room.handle(b, { t: "story_jump", ch: 5, m: 0 });
  assert.deepEqual(s.at(), [1, 0]);
  s.room.handle(a, { t: "story_jump", ch: 5, m: 0 });
  assert.deepEqual(s.at(), [5, 0]);
});

test("the high-limit tables: $50,000 on you in any chapter (Z20), Nana's VIP pass from chapter 5", () => {
  const s = setup();
  const a = s.join("a");
  s.start(a);
  const hl = TABLES.find((t) => t.zone === "high")!;
  Object.assign(s.p(a), { x: hl.x, z: hl.z + 1 });
  s.room.handle(a, { t: "sit", table: hl.id });
  assert.match(s.last("error", a)!.msg, /50,000/);
  s.p(a).cash = 50_000;
  const e1 = s.sent.filter((x) => x.msg.t === "error").length;
  s.room.handle(a, { t: "sit", table: hl.id });
  assert.equal(s.sent.filter((x) => x.msg.t === "error").length, e1, "$50k in chapter 1 gets you in");
  s.room.handle(a, { t: "stand" });
  s.p(a).cash = 0;
  s.room.handle(a, { t: "story_jump", ch: 5, m: 0 });
  const n = s.sent.filter((x) => x.msg.t === "error").length;
  s.room.handle(a, { t: "sit", table: hl.id });
  assert.equal(s.sent.filter((x) => x.msg.t === "error").length, n, "the crew's in");
});

test("chapter 1: taste-test, sell to the Gravel Twins with a potion in hand, pay Knuckles", () => {
  const s = setup();
  const a = s.join("a");
  s.start(a);
  s.room.handle(a, { t: "story_jump", ch: 1, m: 1 });
  s.api().send(null, { t: "potion_fx", id: a, fx: ["burps"], ms: 1000 }); // no job started: it doesn't count
  assert.deepEqual(s.at(), [1, 1]);
  s.job(a);
  s.api().send(null, { t: "potion_fx", id: "npc-9", fx: ["burps"], ms: 1000 }); // someone else drinking doesn't count
  assert.deepEqual(s.at(), [1, 1]);
  s.api().send(null, { t: "potion_fx", id: a, fx: ["burps"], ms: 1000 });
  assert.deepEqual(s.at(), [1, 2]);
  s.advance(1100);
  s.job(a);
  const twin = s.castOf(CAST.twinA.name)[0];
  assert.ok(twin, "the twins are at the motel");
  assert.equal(s.castOf(CAST.twinB.name).length, 1);
  // empty hands: just chat
  Object.assign(s.p(a), { x: twin.x + 1, z: twin.z });
  s.room.handle(a, { t: "npc_talk", id: twin.id });
  assert.deepEqual(s.story().count, [0]);
  const inv = s.mod<InventoryModule>("inventory");
  inv.add(a, "potion", 3, { name: "Test Fizz", base: "fizz", effects: ["burps"], value: 40 });
  s.room.handle(a, { t: "inv_select", slot: 0 });
  const cash = s.p(a).cash;
  s.room.handle(a, { t: "npc_talk", id: twin.id });
  assert.equal(s.p(a).cash, cash + 40);
  assert.equal(inv.count(a, "potion"), 2);
  assert.deepEqual(s.story().count, [1]);
  assert.deepEqual(s.story().need, [2]); // 3 x 0.7 for a crew of one
  s.room.handle(a, { t: "npc_talk", id: twin.id });
  assert.deepEqual(s.at(), [1, 3], "on to Knuckles");
  s.advance(1100);
  s.job(a);
  assert.equal(s.castOf(CAST.twinA.name).length, 0, "the twins go home");
  const k = s.castOf(CAST.knuckles.name)[0];
  Object.assign(s.p(a), { x: k.x + 1, z: k.z, cash: STORY_DEBT_FIRST - 1 });
  s.room.handle(a, { t: "npc_talk", id: k.id });
  assert.deepEqual(s.at(), [1, 3], "not enough cash");
  const eco = s.mod<EconomyModule>("economy"), debt = eco.debt;
  s.p(a).cash = 1000;
  s.room.handle(a, { t: "npc_talk", id: k.id });
  assert.equal(eco.debt, debt - STORY_DEBT_FIRST);
  assert.equal(s.p(a).cash, 1000 - STORY_DEBT_FIRST + JOB_PAY[0], "paid Knuckles, then paid for the job");
  assert.deepEqual(s.at(), [1, 4]);
});

test("Z21: a chapter's scene never starts by itself: it plays when a player starts the chapter's first job, for the job crew; skip is their vote", () => {
  const s = setup();
  const a = s.join("a"), b = s.join("b");
  s.start(a);
  Object.assign(s.p(a), { x: 300, z: -300 });
  Object.assign(s.p(b), { x: 300, z: -300 });
  s.room.handle(a, { t: "story_jump", ch: 1, m: 4 });
  s.job(a);
  s.story().hit("rover_city");
  assert.deepEqual(s.at(), [2, 0]);
  assert.equal(s.room.fullState().story!.job, null, "the job is over");
  assert.equal(s.room.fullState().story!.cut, null, "no scene forced on anyone mid-play");
  assert.equal(s.room.fullState().story!.pending, "ch2");
  const meet = CHAPTERS[1].meet!;
  for (const q of [a, b]) Object.assign(s.p(q), { x: meet.x + 1, z: meet.z, realm: null });
  s.advance(60_000);
  assert.equal(s.room.fullState().story!.cut, null, "the whole crew standing at the old meeting spot starts nothing");
  s.story().hit("nana"); // no job: nothing counts
  assert.deepEqual([s.at(), s.story().count], [[2, 0], [0]]);
  const sent = s.sent.length;
  s.job(b);
  const st = s.room.fullState().story!;
  assert.equal(st.cut!.id, "ch2", "b chose to start it: the scene rolls");
  assert.deepEqual(st.job, { leader: b, crew: [b] });
  assert.equal(st.pending, null);
  const inv = s.last("story", a) as { ev: string; by: string; title: string };
  assert.deepEqual([inv.ev, inv.by, inv.title], ["invite", "b", CHAPTERS[1].missions[0].title]);
  assert.ok(!s.sent.slice(sent).some((x) => x.to === b && x.msg.t === "story"), "no invite to the leader");
  s.room.handle(a, { t: "story_skip", on: true }); // not in the job: no vote
  assert.equal(s.room.fullState().story!.cut!.votes, 0);
  s.room.handle(a, { t: "story_join" });
  s.room.handle(a, { t: "story_skip", on: true });
  assert.deepEqual([s.room.fullState().story!.cut!.votes, s.room.fullState().story!.cut!.need], [1, 2]);
  s.room.handle(b, { t: "story_skip", on: true });
  assert.equal(s.room.fullState().story!.cut, null);
  assert.deepEqual(s.room.fullState().story!.job!.crew, [b, a], "the job carries on after its scene");
  // paying Sal at the office names who paid; a scene nobody skips ends on its own
  s.room.handle(a, { t: "story_jump", ch: 2, m: 4 });
  const eco = s.mod<EconomyModule>("economy");
  s.advance(1100);
  for (const [who, x] of [[a, 1], [b, -1]] as const) Object.assign(s.p(who), { x: SHARK_OFFICE.x + x, z: SHARK_OFFICE.z, cash: 600, realm: null });
  s.room.handle(a, { t: "pay_debt", amount: 500 });
  s.room.handle(b, { t: "pay_debt", amount: 500 });
  assert.ok(eco.debt > 0);
  s.advance(1100);
  const done = [...s.sent].reverse().find((x) => x.msg.t === "story" && x.msg.ev === "done")!.msg as { title: string; who: string[]; pay: number };
  assert.match(done.title, /Pay Sal/);
  assert.deepEqual([...done.who].sort(), ["a", "b"]);
  assert.equal(done.pay, jobPay(2, 2));
  s.job(a);
  assert.equal(s.room.fullState().story!.cut!.id, "ch3");
  s.advance(14_000);
  assert.equal(s.room.fullState().story!.cut, null);
});

test("'lose the cops' waits for the crew's own chase: nobody gets a star forced on them; escaping finishes it", () => {
  const s = setup();
  const a = s.join("a");
  s.start(a);
  Object.assign(s.p(a), { x: 300, z: -300 });
  s.room.handle(a, { t: "story_jump", ch: 2, m: 3 });
  s.job(a);
  s.advance(30_000);
  assert.equal(s.mod<WantedModule>("wanted").stars(a), 0);
  assert.deepEqual(s.at(), [2, 3]);
  s.api().send(null, { t: "escaped", id: a, stars: 1, bonus: 0 });
  assert.deepEqual(s.at(), [2, 4]);
});

test("crew jobs: parts different players do at once, counts scale with the crew, the done line names everyone; solo does every part", () => {
  const s = setup();
  const a = s.join("a"), b = s.join("b"), c = s.join("c");
  s.start(a);
  const pm = s.mod<PotionsModule>("potions");
  [a, b, c].forEach((q, i) => Object.assign(s.p(q), { x: 300 + i * 100, z: -300 })); // apart: no CO1 lookout cuts
  s.room.handle(a, { t: "story_jump", ch: 2, m: 1 });
  s.job(a, b, c);
  assert.deepEqual(s.story().need, [3, 1], "sell 3 x 0.9 for three players, one car");
  s.api().send(b, { t: "car_promoted", local: 1, id: "c1" }); // b drives
  assert.deepEqual(s.story().count, [0, 1]);
  s.api().send(c, { t: "car_promoted", local: 1, id: "c2" }); // a second car doesn't count twice
  assert.deepEqual(s.story().count, [0, 1]);
  pm.emit({ ev: "sale", by: a, cash: 50, street: true, first: true }); // a and c sell
  pm.emit({ ev: "sale", by: c, cash: 50, street: true, first: false });
  assert.deepEqual(s.at(), [2, 1]);
  const cash = [a, b, c].map((q) => s.p(q).cash);
  pm.emit({ ev: "sale", by: a, cash: 50, street: true, first: false });
  assert.deepEqual(s.at(), [2, 2]);
  const done = [...s.sent].reverse().find((x) => x.msg.t === "story" && x.msg.ev === "done")!.msg as { title: string; who: string[] };
  assert.equal(done.title, "Get the business going");
  assert.deepEqual([...done.who].sort(), ["a", "b", "c"]);
  assert.deepEqual([a, b, c].map((q, i) => s.p(q).cash - cash[i]), [880, 880, 880], "everyone in the job: $800 + 10% crew bonus");
  // solo: one player does both parts in turn
  const s2 = setup();
  const d = s2.join("d");
  s2.start(d);
  s2.room.handle(d, { t: "story_jump", ch: 2, m: 1 });
  s2.job(d);
  for (let i = 0; i < s2.story().need[0]; i++) s2.mod<PotionsModule>("potions").emit({ ev: "sale", by: d, cash: 50, street: true, first: i === 0 });
  assert.deepEqual(s2.at(), [2, 1]);
  s2.api().send(d, { t: "car_promoted", local: 1, id: "c1" });
  assert.deepEqual(s2.at(), [2, 2]);
});

test("the heist: cracking the vault clears the debt, pays out and brings the police", () => {
  const s = setup();
  const a = s.join("a");
  s.start(a);
  s.room.handle(a, { t: "story_jump", ch: 5, m: 2 });
  s.job(a);
  Object.assign(s.p(a), { x: VAULT.x + 10, z: VAULT.z + 1 });
  s.room.handle(a, { t: "story_act", id: "vault" });
  assert.deepEqual(s.at(), [5, 2], "too far");
  Object.assign(s.p(a), { x: VAULT.x, z: VAULT.z + 1.5 });
  const cash = s.p(a).cash;
  s.room.handle(a, { t: "story_act", id: "vault" });
  assert.equal(s.mod<EconomyModule>("economy").debt, 0);
  assert.equal(s.p(a).cash, cash + 5000 + JOB_PAY[4], "the vault's $5,000 and the job's pay");
  assert.equal(s.mod<WantedModule>("wanted").stars(a), 3);
  assert.deepEqual(s.at(), [5, 3]);
  // the last mission ends the story: the finale plays when someone chooses to watch it, then free play
  s.room.handle(a, { t: "story_jump", ch: 5, m: 4 });
  s.job(a);
  Object.assign(s.p(a), { x: CAT_STOOL.x + 1, z: CAT_STOOL.z, realm: null });
  s.room.handle(a, { t: "story_act", id: "cat" });
  assert.deepEqual(s.at(), [6, 0]);
  s.advance(1100);
  assert.equal(s.room.fullState().story!.cut, null);
  s.job(a);
  assert.equal(s.room.fullState().story!.cut!.id, "end");
  s.advance(27_000);
  assert.deepEqual([s.room.fullState().story!.cut, s.room.fullState().story!.job], [null, null], "the finale's job ends with it");
});

test("ROB1 hooks: quick cash is a shop robbery plus a pinched pocket", () => {
  const s = setup();
  const a = s.join("a"), b = s.join("b");
  s.start(a);
  s.room.handle(a, { t: "story_jump", ch: 2, m: 2 });
  s.job(a, b);
  s.mod<RobbingModule>("robbing").hooks.onEvent({ ev: "pinch", by: b, npc: "npc-1", loot: { kind: "cash", cash: 12 } as never, first: true });
  assert.deepEqual(s.story().count, [0, 1]);
  s.api().send(null, { t: "shop", ev: "robbed", building: 1, by: a, clerk: "npc-2", cash: 300 });
  assert.deepEqual(s.at(), [2, 3]);
});

test("progress is saved and restored; junk is clamped", () => {
  const s = setup();
  const a = s.join("a");
  s.start(a);
  s.room.handle(a, { t: "story_jump", ch: 3, m: 3 });
  s.job(a);
  s.story().hit("sell");
  const data = s.story().saveRun();
  const s2 = setup();
  s2.story().restoreRun(data);
  assert.deepEqual([s2.story().ch, s2.story().m, s2.story().count], [3, 3, [1]]);
  // a crew job keeps each part's progress; a scene that was waiting still waits
  s.room.handle(a, { t: "story_jump", ch: 3, m: 2 });
  s.story().hit("cauldron");
  s2.story().restoreRun({ ...s.story().saveRun(), pending: "ch3" });
  assert.deepEqual([s2.story().m, s2.story().count, s2.story().pending, s2.story().job], [2, [0, 1], "ch3", null]);
  s2.story().restoreRun({ ch: 99, m: -3, count: 1e9, need: "x", pending: "nope" });
  assert.deepEqual([s2.story().ch, s2.story().m, s2.story().count, s2.story().pending], [6, 0, [0], null]);
  s2.story().restoreRun({ ch: 2, m: 1, count: 4, need: 9 }); // an old save (one number): the first part keeps it
  assert.deepEqual(s2.story().count, [4, 0]);
  s2.story().restoreRun(null);
  assert.equal(CHAPTERS.length, 5);
});

test("EMP1 hooks: potion sales count for sell missions, Nana vouches for the dealer mission, hiring one ends chapter 3", () => {
  const s = setup();
  const a = s.join("a");
  s.start(a);
  const pm = s.mod<PotionsModule>("potions");
  s.room.handle(a, { t: "story_jump", ch: 3, m: 3 });
  s.job(a);
  const need = s.story().need[0];
  for (let i = 0; i < need; i++) pm.emit({ ev: "sale", by: a, cash: 50, street: true, first: i === 0 });
  assert.deepEqual(s.at(), [3, 4]);
  s.job(a);
  assert.ok(pm.rep >= 60, "rank Corner Brewer: one dealer slot");
  pm.emit({ ev: "dealer", by: a, name: "Dee" });
  assert.deepEqual(s.at(), [4, 0]);
});

test("reaching Fortune Bay after 16:00 skips to 08:00 the next morning, so the city starts in daylight", () => {
  const s = setup();
  const a = s.join("a");
  s.start(a);
  const clock = s.mod<ClockModule>("clock");
  const hourIs = (h: number) => { clock.clock = { epoch: 1_000_000 - (h / 24) * clock.clock.dayMs, dayMs: clock.clock.dayMs }; };
  s.room.handle(a, { t: "story_jump", ch: 1, m: CHAPTERS[0].missions.length - 1 });
  s.job(a);
  hourIs(20);
  s.story().hit("rover_city");
  assert.deepEqual(s.at(), [2, 0]);
  const t = timeOfDay(clock.clock, s.api().now());
  assert.deepEqual([t.day, t.hour], [2, 8]);
  // By day the clock is left alone.
  const s2 = setup();
  const b = s2.join("b");
  s2.start(b);
  const c2 = s2.mod<ClockModule>("clock");
  s2.room.handle(b, { t: "story_jump", ch: 1, m: CHAPTERS[0].missions.length - 1 });
  s2.job(b);
  c2.clock = { epoch: 1_000_000 - (11 / 24) * c2.clock.dayMs, dayMs: c2.clock.dayMs };
  const before = c2.clock.epoch;
  s2.story().hit("rover_city");
  assert.equal(c2.clock.epoch, before);
});

// Q6 R17: a mission must not wait for an event the crew already caused before it started. Every mission whose event
// can't simply be done again is polled from the room's state; each case sets that state up first, then jumps there.
const already: [string, number, number, (s: ReturnType<typeof setup>, a: string) => void][] = [
  ["a dealer hired before 'Hire your first dealer'", 3, 4, (s, a) => {
    const pm = s.mod<PotionsModule>("potions");
    pm.addRep(60);
    s.p(a).cash = 600;
    s.room.handle(a, { t: "potion_dealer", action: "hire" });
    assert.equal(pm.dealers.length, 1);
  }],
  ["a mixed recipe found before 'Brew a mixed potion' (and the cauldron part)", 3, 2, (s) => {
    const pm = s.mod<PotionsModule>("potions");
    pm.recipes.push({ name: "Test Mix", base: "fizz", mix: ["a", "b"] } as never);
    pm.cauldron = 1;
  }],
  ["a home bought before 'Buy a home'", 3, 0, (s, a) => {
    const l = [...LISTINGS].sort((x, y) => x.price - y.price)[0];
    Object.assign(s.p(a), { x: l.door.x, z: l.door.z, cash: l.price });
    s.room.handle(a, { t: "home_buy", listing: l.id });
  }],
  ["the stash house raided earlier today", 4, 1, (s) => {
    const day = timeOfDay(s.mod<ClockModule>("clock").clock, s.api().now()).day;
    (s.mod<InteriorsModule>("interiors") as unknown as { looted: Map<string, number> }).looted.set(interiorFor(STASH_BUILDING).containers[0].id, day);
  }],
  ["the whole debt paid off before 'Pay Sal at his office'", 2, 4, (s) => { s.mod<EconomyModule>("economy").debt = 0; }],
];
for (const [what, ch, m, before] of already) {
  test(`already done: ${what} finishes the mission on the next poll`, () => {
    const s = setup();
    const a = s.join("a");
    s.start(a);
    Object.assign(s.p(a), { x: 300, z: -300 });
    before(s, a);
    s.room.handle(a, { t: "story_jump", ch, m });
    assert.deepEqual(s.at(), [ch, m]);
    s.advance(1100);
    assert.deepEqual(s.at(), [ch, m], "no job started: it waits");
    s.job(a);
    s.advance(1100);
    assert.notDeepEqual(s.at(), [ch, m], "it moved on");
  });
}

// Z21: the story as GTA Online style jobs.
test("Z21: no job starts by itself; one player starts it, one accepts, one ignores and free-roams: only the job crew counts and is paid", () => {
  const s = setup();
  const a = s.join("a"), b = s.join("b"), c = s.join("c");
  s.start(a);
  const pm = s.mod<PotionsModule>("potions");
  [a, b, c].forEach((q, i) => Object.assign(s.p(q), { x: 300 + i * 100, z: -300 })); // apart: no CO1 lookout cuts
  s.room.handle(a, { t: "story_jump", ch: 2, m: 1 });
  s.advance(120_000);
  for (const q of [a, b, c]) pm.emit({ ev: "sale", by: q, cash: 50, street: true, first: false });
  s.api().send(c, { t: "car_promoted", local: 1, id: "c1" });
  assert.deepEqual([s.story().count, s.room.fullState().story!.job, s.room.fullState().story!.cut], [[0, 0], null, null], "free roam: nothing counts, nothing starts");
  s.job(a);
  for (const q of [b, c]) assert.equal((s.last("story", q) as { ev: string }).ev, "invite");
  s.room.handle(b, { t: "story_join" });
  assert.deepEqual(s.room.fullState().story!.job, { leader: a, crew: [a, b] });
  const n = s.sent.length;
  pm.emit({ ev: "sale", by: c, cash: 50, street: true, first: false }); // c ignored the invite: free-roaming, not counted
  s.api().send(c, { t: "car_promoted", local: 1, id: "c2" });
  assert.deepEqual(s.story().count, [0, 0]);
  s.api().send(b, { t: "car_promoted", local: 1, id: "c3" });
  const cash = [a, b, c].map((q) => s.p(q).cash);
  for (let i = 0; i < s.story().need[0]; i++) pm.emit({ ev: "sale", by: a, cash: 50, street: true, first: false });
  assert.deepEqual(s.at(), [2, 2]);
  assert.deepEqual([a, b, c].map((q, i) => s.p(q).cash - cash[i]), [jobPay(2, 2), jobPay(2, 2), 0]);
  assert.ok(!s.sent.slice(n).some((x) => x.to === c && x.msg.t === "story" && x.msg.ev === "line"), "no story lines for the free roamer");
  assert.equal(s.room.fullState().story!.job, null, "a job ends when it's done; the next one waits to be started");
  // c starting while a crewmate runs a job joins it instead of starting another
  s.job(b);
  s.room.handle(c, { t: "story_start" });
  assert.deepEqual(s.room.fullState().story!.job, { leader: b, crew: [b, c] });
});

test("Z21: quitting: the leader hands over, the last one out ends the job and its progress is kept; a reload stays in", () => {
  const s = setup();
  const a = s.join("a"), b = s.join("b");
  s.start(a);
  s.room.handle(a, { t: "story_jump", ch: 2, m: 1 });
  s.job(a, b);
  s.api().send(b, { t: "car_promoted", local: 1, id: "c1" });
  s.room.disconnect(b); // a reload: still in the job
  s.join("b");
  assert.deepEqual(s.room.fullState().story!.job!.crew, [a, b]);
  s.room.handle(a, { t: "story_quit" });
  assert.deepEqual(s.room.fullState().story!.job, { leader: b, crew: [b] });
  s.room.handle(b, { t: "story_quit" });
  assert.equal(s.room.fullState().story!.job, null);
  assert.deepEqual(s.story().count, [0, 1], "progress kept for next time");
  s.job(a);
  assert.deepEqual(s.story().count, [0, 1]);
});

test("Z21: job pay: a chapter's jobs pay about an hour of potion selling at that stage, +10% each with crewmates", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((ch) => jobPay(ch, 1) * CHAPTERS[ch - 1].missions.length), [2000, 4000, 6000, 8000, 10000]);
  assert.equal(jobPay(3, 4), 1320);
  assert.equal(jobPay(6, 2), 0, "free play has no jobs");
});
