import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "./room";
import type { ClientMsg, ServerMsg, Look } from "./protocol";
import type { CreateTable, TableLogic } from "./tables/types";
import { BANK, FLOOR, SPAWN, TABLES } from "./layout";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const join = (name: string, key: string): Extract<ClientMsg, { t: "join" }> => ({ t: "join", room: "ABCD", name, look, level: 1, key });

/** New players spawn at the RV; casino tests start them at the casino entrance instead. */
function atCasino(s: ReturnType<typeof setup>, id: string) {
  const players = (s.room as unknown as { players: Map<string, { x: number; z: number }> }).players;
  Object.assign(players.get(id)!, { x: SPAWN.x, z: SPAWN.z });
}

function setup(opts: { realTables?: boolean } = {}) {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let seed = 1;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // Stub tables: a single stake-less table per spot (lets tests drive the wallet directly).
  const stub: CreateTable = (spot) => {
    const logic: TableLogic = {
      state: { kind: "roulette", id: spot.id, phase: "betting", seats: [], bets: [], result: null, payouts: {}, deadline: 0 },
      sit: () => 0, leave: () => {}, handle: () => null, tick: () => {}, reset: () => {},
    };
    return logic;
  };
  const room = new Room({ code: "ABCD", now: () => t, rng, send: (to, msg) => sent.push({ to, msg }), createTable: opts.realTables ? undefined : stub });
  const r = room as unknown as { take(p: string, a: number, r: string): boolean; give(p: string | null, a: number, r: string): void };
  return {
    room, sent, advance: (ms: number) => { t += ms; room.tick(); }, now: () => t,
    take: (p: string, a: number) => r.take(p, a, "test"), give: (a: number) => r.give(null, a, "test"),
    last: <T extends ServerMsg["t"]>(type: T, to?: string | null) =>
      [...sent].reverse().find((s) => s.msg.t === type && (to === undefined || s.to === to))?.msg as Extract<ServerMsg, { t: T }> | undefined,
  };
}

test("join: first player is host, welcome sent, name sanitised, max 8", () => {
  const s = setup();
  const a = s.room.join("s1", join("Al\u0007ice", "ka"))!;
  const b = s.room.join("s2", join("Bob", "kb"))!;
  assert.equal(s.room.hostId, a);
  assert.equal(s.last("welcome", b)!.you, b);
  assert.equal(s.last("welcome", a)!.state.players[0].name, "Alice");
  assert.equal(s.last("join")!.player.id, b);
  for (let i = 0; i < 6; i++) assert.ok(s.room.join("x", join("P" + i, "k" + i)));
  assert.equal(s.room.join("x", join("Late", "late")), null);
  s.room.disconnect(a);
  assert.equal(s.room.hostId, b);
});

test("reconnect with key keeps id, removed after 60 s", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  s.room.join("s2", join("Bob", "kb"));
  s.room.disconnect(a);
  assert.equal(s.last("player")!.player.connected, false);
  s.advance(5000);
  assert.equal(s.room.join("s3", join("Alice", "ka")), a);
  assert.equal(s.last("welcome", a)!.you, a);
  s.room.disconnect(a);
  s.advance(61_000);
  assert.equal(s.last("leave")!.id, a);
  assert.notEqual(s.room.join("s4", join("Alice", "ka")), a);
});

test("start run: money/target, round advance, missed target", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  const b = s.room.join("s2", join("Bob", "kb"))!;
  s.room.handle(b, { t: "start" });
  assert.equal(s.room.phase, "lobby");
  s.room.handle(a, { t: "start" });
  let st = s.last("state")!.state;
  assert.deepEqual([st.phase, st.money, st.target, st.round], ["playing", 1000, 2000, 1]);
  s.give(1500);
  assert.equal(s.last("wallet")!.money, 2500);
  s.advance(180_001);
  st = s.last("state")!.state;
  assert.equal(st.round, 2);
  assert.equal(st.target, 3200);
  assert.equal(s.last("feed")!.text, "Round 2! Target 3200");
  s.advance(180_001);
  st = s.last("state")!.state;
  assert.equal(st.phase, "gameover");
  assert.equal(st.endReason, "missed_target");
  assert.equal(st.bestRound, 2);
  s.room.handle(a, { t: "start" });
  assert.equal(s.last("state")!.state.money, 1000);
});

test("broke mode and bankruptcy; bets need playing phase", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  assert.equal(s.take(a, 100), false); // lobby
  s.room.handle(a, { t: "start" });
  assert.equal(s.take(a, 5000), false);
  assert.ok(s.take(a, 600));
  assert.equal(s.room.brokeMode, true);
  assert.equal(s.last("feed")!.kind, "danger");
  assert.ok(s.take(a, 395));
  s.advance(50);
  const st = s.last("state")!.state;
  assert.equal(st.phase, "gameover");
  assert.equal(st.endReason, "bankrupt");
});

test("challenges: reward, cooldown, bad token, timing", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  s.room.handle(a, { t: "challenge_start", kind: "lasers" });
  assert.match(s.last("error", a)!.msg, /Start the run/);
  s.room.handle(a, { t: "start" });
  s.room.handle(a, { t: "challenge_start", kind: "lasers" });
  const go = s.last("challenge_go", a)!;
  assert.equal(go.emergency, false);
  s.room.handle(a, { t: "challenge_end", kind: "lasers", token: "nope", score: 1 });
  assert.match(s.last("error", a)!.msg, /Invalid/);
  // token consumed by the failed attempt? no: wrong token leaves challenge running
  // Anti-cheat: the server must actually see the player run down the track.
  for (let x = 46; x <= 68; x += 4) {
    s.advance(1000);
    s.room.handle(a, { t: "move", x, z: 0, ry: 0, anim: "walk" });
  }
  s.advance(4_000);
  s.room.handle(a, { t: "challenge_end", kind: "lasers", token: go.token, score: 2 });
  const res = s.last("challenge_result")!;
  assert.equal(res.reward, 400);
  assert.equal(s.room.money, 1400);
  assert.equal(s.room.stats.challenges, 1);
  assert.ok(s.last("challenges", a)!.challenges.find((c) => c.kind === "lasers")!.readyAt > s.now());
  s.room.handle(a, { t: "challenge_start", kind: "lasers" });
  assert.match(s.last("error", a)!.msg, /Cooling/);
  // too fast
  s.room.handle(a, { t: "challenge_start", kind: "courier" });
  const go2 = s.last("challenge_go", a)!;
  s.advance(1000);
  s.room.handle(a, { t: "challenge_end", kind: "courier", token: go2.token, score: 1 });
  assert.match(s.last("error", a)!.msg, /timing/);
  assert.equal(s.room.money, 1400);
  // Count the Shoe: not observable by movement, so it needs a longer minimum duration.
  s.room.handle(a, { t: "challenge_start", kind: "counter" });
  const go3 = s.last("challenge_go", a)!;
  s.advance(12_000);
  s.room.handle(a, { t: "challenge_end", kind: "counter", token: go3.token, score: 1 });
  assert.match(s.last("error", a)!.msg, /timing/);
});

test("chat broadcast, rate limit, emotes", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  s.room.handle(a, { t: "chat", text: " hi\n there " });
  assert.deepEqual(s.last("chat"), { t: "chat", id: a, name: "Alice", text: "hi there" });
  const n = s.sent.length;
  s.room.handle(a, { t: "chat", text: "spam" });
  assert.equal(s.sent.length, n);
  s.advance(800);
  s.room.handle(a, { t: "chat", text: "x".repeat(141) });
  assert.equal(s.last("chat")!.text, "hi there");
  s.room.handle(a, { t: "emote", emoji: "💩" });
  assert.equal(s.last("emote"), undefined);
  s.room.handle(a, { t: "emote", emoji: "🔥" });
  assert.equal(s.last("emote")!.emoji, "🔥");
});

test("anti-cheat: arena is off-limits and challenge scores are capped by the observed path", () => {
  const s = setup({ realTables: false });
  const a = s.room.join("s1", join("Oli", "ko"))!;
  s.room.handle(a, { t: "start" });
  // Walking into the arena without a challenge: refused (it's a locked building in the town).
  s.advance(60_000);
  s.room.handle(a, { t: "move", x: 60, z: 0, ry: 0, anim: "walk" });
  s.advance(100);
  assert.ok(s.last("snap")!.players[0].x < 39);
  // Claiming a perfect laser run without running: no reward.
  s.room.handle(a, { t: "challenge_start", kind: "lasers" });
  const go = s.last("challenge_go", a)!;
  s.advance(12_000);
  s.room.handle(a, { t: "challenge_end", kind: "lasers", token: go.token, score: 1 });
  assert.equal(s.last("challenge_result")!.reward, 0);
  // Vault: walking only half the minimum path caps the score at 50%.
  s.room.handle(a, { t: "challenge_start", kind: "vault" });
  const gv = s.last("challenge_go", a)!;
  for (let i = 1; i <= 4; i++) {
    s.advance(1000);
    s.room.handle(a, { t: "move", x: 42 + (i % 2) * 5, z: 0, ry: 0, anim: "walk" });
  }
  s.advance(8_000);
  s.room.handle(a, { t: "challenge_end", kind: "vault", token: gv.token, score: 1 });
  assert.equal(s.last("challenge_result")!.score, 0.5);
});

test("real tables: sit needs reach, move clamps, snap sent", () => {
  const s = setup({ realTables: true });
  const a = s.room.join("s1", join("Alice", "ka"))!;
  atCasino(s, a);
  s.room.handle(a, { t: "sit", table: "bj-1" });
  assert.match(s.last("error", a)!.msg, /closer/);
  const spot = TABLES[0];
  s.advance(5000); // walking there takes time: the server rejects teleports
  s.room.handle(a, { t: "move", x: spot.x, z: spot.z + 3, ry: 0, anim: "walk" });
  s.room.handle(a, { t: "sit", table: "bj-1" });
  assert.equal(s.last("player")!.player.seat?.table, "bj-1");
  s.room.handle(a, { t: "stand" });
  assert.equal(s.last("player")!.player.seat, null);
  // Teleport attempt: rejected, the player stays where the server last saw them.
  const before = s.last("player")!.player;
  s.room.handle(a, { t: "move", x: 999, z: -999, ry: 0, anim: "walk" });
  s.advance(100);
  const p = s.last("snap")!.players[0];
  assert.deepEqual([p.x, p.z], [before.x, before.z]);
});

test("punching: range, cooldown, 3 hits knock out, wake at entrance, immunity", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  const b = s.room.join("s2", join("Bob", "kb"))!;
  const pa = s.last("welcome", b)!.state.players.find((p) => p.id === a)!;
  const punches = () => s.sent.filter((x) => x.msg.t === "punch").length;
  s.advance(1000);
  s.room.handle(b, { t: "move", x: pa.x + 1, z: pa.z, ry: 0, anim: "idle" });
  const hit = () => s.room.handle(a, { t: "punch", target: b });
  hit();
  assert.equal(s.last("punch")!.hp, 2);
  hit(); // cooldown: ignored
  assert.equal(punches(), 1);
  s.advance(700); hit();
  s.advance(700); hit();
  assert.equal(s.last("punch")!.ko, true);
  // knocked out: can't be punched again
  s.advance(700); hit();
  assert.equal(punches(), 3);
  // wakes at the entrance after the knock-out, then is briefly immune
  s.advance(6000);
  const w = s.last("wake")!;
  assert.equal(w.id, b);
  s.room.handle(a, { t: "move", x: w.x + 1, z: w.z, ry: 0, anim: "idle" });
  s.advance(700); hit();
  assert.equal(punches(), 3);
  // after immunity: out of range does nothing, unknown target does nothing
  s.advance(6000);
  s.room.handle(b, { t: "move", x: w.x + 1 + 6, z: w.z, ry: 0, anim: "idle" });
  hit();
  s.room.handle(a, { t: "punch", target: "nobody" });
  assert.equal(punches(), 3);
});

test("piggy bank: deposit at the booth, savings count toward target, withdraw fee", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  s.room.handle(a, { t: "start" });
  const start = s.room.money;
  s.room.handle(a, { t: "bank", action: "deposit", amount: 100 });
  assert.equal(s.room.savings, 0, "too far from the booth");
  // walk to the booth (respecting the speed check)
  atCasino(s, a);
  let x = SPAWN.x, z = SPAWN.z;
  while (Math.hypot(x - BANK.x, z - BANK.z) > 1) {
    s.advance(250);
    const d = Math.hypot(BANK.x - x, BANK.z - z), step = Math.min(1.2, d);
    x += ((BANK.x - x) / d) * step; z += ((BANK.z - z) / d) * step;
    s.room.handle(a, { t: "move", x, z, ry: 0, anim: "walk" });
  }
  s.room.handle(a, { t: "bank", action: "deposit", amount: start + 1 });
  assert.equal(s.room.savings, 0, "can't deposit more than the wallet");
  s.room.handle(a, { t: "bank", action: "deposit", amount: 200 });
  assert.equal(s.room.savings, 200);
  assert.equal(s.room.money, start - 200);
  s.room.handle(a, { t: "bank", action: "withdraw", amount: 100 });
  assert.equal(s.room.savings, 100);
  assert.equal(s.room.money, start - 200 + 90);
  // emptying the wallet isn't bankruptcy while savings remain
  s.take(a, s.room.money);
  s.advance(100);
  assert.equal(s.room.phase, "playing");
});

test("picking up: grab in reach, carry moves them, throw lands ahead, struggle frees", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  const b = s.room.join("s2", join("Bob", "kb"))!;
  const pa = s.last("welcome", b)!.state.players.find((p) => p.id === a)!;
  s.advance(1000);
  s.room.handle(b, { t: "move", x: pa.x + 1, z: pa.z, ry: 0, anim: "idle" });
  s.room.handle(a, { t: "grab", target: b });
  assert.equal(s.last("grab")!.target, b);
  // carried player can't walk; carrier drags them
  s.advance(300);
  s.room.handle(b, { t: "move", x: pa.x + 1.5, z: pa.z, ry: 0, anim: "idle" });
  s.room.handle(a, { t: "move", x: pa.x, z: pa.z - 1, ry: Math.PI, anim: "walk" });
  // throw: lands THROW_DIST ahead of the carrier (facing -z)
  s.room.handle(a, { t: "grab" });
  const r = s.last("release")!;
  assert.equal(r.thrown, true);
  assert.ok(Math.abs(r.x - pa.x) < 1e-6 && Math.abs(r.z - (pa.z - 1 - 4)) < 1e-6);
  // immune right after landing
  s.room.handle(a, { t: "grab", target: b });
  assert.equal(s.sent.filter((x) => x.msg.t === "grab").length, 1);
  // later: grab again, wriggle free
  s.advance(5000);
  s.room.handle(b, { t: "move", x: pa.x, z: pa.z - 2, ry: 0, anim: "idle" });
  s.room.handle(a, { t: "grab", target: b });
  assert.equal(s.sent.filter((x) => x.msg.t === "grab").length, 2);
  for (let i = 0; i < 8; i++) { s.advance(150); s.room.handle(b, { t: "struggle" }); }
  assert.equal(s.last("release")!.thrown, false);
  // auto put-down after CARRY_MAX_MS
  s.advance(5000);
  s.room.handle(a, { t: "grab", target: b });
  s.advance(10500);
  assert.equal(s.sent.filter((x) => x.msg.t === "release").length, 3);
});

test("cars: buy in showroom with team money, drive with speed check, passengers, exit, sell", async () => {
  const { DEALERSHIP } = await import("./town");
  const { CARS, CAR_RESALE } = await import("./cars");
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  const b = s.room.join("s2", join("Bob", "kb"))!;
  s.room.handle(a, { t: "start" });
  const players = (s.room as unknown as { players: Map<string, { x: number; z: number; lastMoveAt: number }> }).players;
  const spec = CARS[0];
  s.room.handle(a, { t: "buy_car", model: spec.model, color: spec.colors[0] });
  assert.equal(s.last("car"), undefined, "must be in the showroom");
  const sr = DEALERSHIP.showroom, cx = (sr.minX + sr.maxX) / 2, cz = (sr.minZ + sr.maxZ) / 2;
  for (const id of [a, b]) Object.assign(players.get(id)!, { x: cx, z: cz });
  const before = s.room.money;
  s.room.handle(a, { t: "buy_car", model: spec.model, color: spec.colors[0] });
  const car = s.last("car")!.car;
  assert.equal(s.room.money, before - spec.price);
  // get in: walk next to it
  Object.assign(players.get(a)!, { x: car.x + 1, z: car.z });
  Object.assign(players.get(b)!, { x: car.x - 1, z: car.z });
  s.room.handle(a, { t: "car_enter", car: car.id });
  s.room.handle(b, { t: "car_enter", car: car.id });
  const inCar = s.last("car")!.car;
  assert.equal(inCar.driver, a);
  assert.deepEqual(inCar.passengers, spec.seats > 1 ? [b] : []);
  // can't punch someone in a car
  s.room.handle(b, { t: "punch", target: a });
  // drive: legal step moves the car and riders, a teleport is refused
  s.advance(1000);
  s.room.handle(a, { t: "car_move", x: car.x + 5, z: car.z, ry: 0, speed: 5 });
  s.advance(100);
  s.room.handle(a, { t: "car_move", x: car.x + 500, z: car.z, ry: 0, speed: 5 });
  s.advance(100);
  const snap = s.last("snap")!;
  assert.ok(Math.abs(snap.cars![0].x - (car.x + 5)) < 1e-6, "teleport refused");
  assert.ok(Math.abs(players.get(a)!.x - (car.x + 5)) < 1e-6);
  // passenger can't steer
  s.room.handle(b, { t: "car_move", x: car.x, z: car.z, ry: 0, speed: 0 });
  assert.ok(Math.abs(s.last("snap")!.cars![0].x - (car.x + 5)) < 1e-6);
  // exit puts you beside the car
  s.room.handle(a, { t: "car_exit" });
  s.room.handle(b, { t: "car_exit" });
  const out = s.last("car")!.car;
  assert.equal(out.driver, null);
  assert.ok(Math.hypot(players.get(a)!.x - out.x, players.get(a)!.z - out.z) > 0.5);
  // sell from the showroom, half price back
  for (const id of [a]) Object.assign(players.get(id)!, { x: cx, z: cz });
  const m = s.room.money;
  s.room.handle(a, { t: "sell_car", car: car.id });
  assert.equal(s.last("car")!.gone, true);
  assert.equal(s.room.money, m + Math.floor(spec.price * CAR_RESALE));
});

test("new players start at the RV in the outskirts, walk away from it, and may run", async () => {
  const { RV_SPOT } = await import("./town");
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  const p = s.last("welcome", a)!.state.players[0];
  assert.ok(Math.hypot(p.x - RV_SPOT.x, p.z - RV_SPOT.z) < 1.5, `spawned at ${p.x}, ${p.z}`);
  s.advance(1000);
  s.room.handle(a, { t: "move", x: p.x + 5, z: p.z, ry: 0, anim: "run" });
  s.advance(100);
  const q = s.last("snap")!.players[0];
  assert.ok(Math.abs(q.x - (p.x + 5)) < 0.1, "the move was accepted");
  assert.equal(q.anim, "run");
});
