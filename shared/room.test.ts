import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "./room";
import type { ClientMsg, ServerMsg, Look } from "./protocol";
import type { CreateTable, TableLogic } from "./tables/types";
import type { RoomApi, RoomModule } from "./room/module";
import { BANK, FLOOR, SPAWN, TABLES, tableMax } from "./layout";
import { SHARK_OFFICE, bankLog, bustFine, keyHash as keyHashOf, type EconomyModule } from "./room/economy";
import { DAY_MINUTES, timeOfDay } from "./room/clock";

/** Real ms per game day and game hour. */
const DAY = DAY_MINUTES * 60_000, HOUR = DAY / 24;

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const join = (name: string, key: string, pkey?: string): Extract<ClientMsg, { t: "join" }> => ({ t: "join", room: "ABCD", name, look, level: 1, key, ...(pkey ? { pkey } : {}) });

/** New players spawn at the RV; casino tests start them at the casino entrance instead. */
function atCasino(s: ReturnType<typeof setup>, id: string) {
  const players = (s.room as unknown as { players: Map<string, { x: number; z: number }> }).players;
  Object.assign(players.get(id)!, { x: SPAWN.x, z: SPAWN.z });
}

function setup(opts: { realTables?: boolean; at?: number } = {}) {
  let t = opts.at ?? 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let seed = 1;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // Stub tables: any bet message takes its amount from the bettor through the table host.
  const stub: CreateTable = (spot, host) => ({
    state: { kind: "roulette", id: spot.id, phase: "betting", seats: [], bets: [], result: null, payouts: {}, deadline: 0 },
    sit: () => 0, leave: () => {}, tick: () => {}, reset: () => {},
    handle: (pid, msg) => (host.take(pid, (msg as { amount: number }).amount, "bet") ? null : "Not enough cash"),
  });
  // The room as other modules (police, robberies...) see it: hooks and host rules.
  let api!: RoomApi;
  const hooks: RoomModule = { name: "test", init: (a) => { api = a; } };
  const room = new Room({ code: "ABCD", now: () => t, rng, send: (to, msg) => sent.push({ to, msg }), createTable: opts.realTables ? undefined : stub, modules: [hooks] });
  const players = (room as unknown as { players: Map<string, { x: number; z: number }> }).players;
  return {
    room, sent, now: () => t, api: () => api,
    advance: (ms: number) => { t += ms; room.tick(); },
    /** Host starts; random casino events (which move cash) are parked. */
    start: (id: string) => { for (const p of room.fullState().players) if (p.id !== id) room.handle(p.id, { t: "ready", on: true }); room.handle(id, { t: "start" }); room.nextEventAt = Number.MAX_SAFE_INTEGER; },
    /** [their cash, the crew bank] as everyone sees it. */
    money: (id: string) => { const st = room.fullState(), p = st.players.find((q) => q.id === id)!; return [p.cash, st.crewBank]; },
    /** The economy module (the crew bank, its log). */
    eco: () => api.mod<EconomyModule>("economy"),
    /** Teleport (skips walking past the speed check). */
    place: (id: string, x: number, z: number) => Object.assign(players.get(id)!, { x, z }),
    count: (type: ServerMsg["t"]) => sent.filter((x) => x.msg.t === type).length,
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
  assert.equal(s.room.join("s4", join("Alice", "ka")), a, "back later: the same id, like the money (Z11 item 4)");
});

test("start: only the host starts; lobby then playing; late joiners join straight in with $300", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  const b = s.room.join("s2", join("Bob", "kb"))!;
  assert.equal(s.last("welcome", a)!.state.phase, "lobby");
  s.room.handle(b, { t: "start" });
  assert.match(s.last("error", b)!.msg, /host/);
  s.start(a);
  assert.equal(s.last("state")!.state.phase, "playing");
  const c = s.room.join("s3", join("Cat", "kc"))!;
  assert.equal(s.last("welcome", c)!.state.phase, "playing");
  assert.deepEqual(s.money(c), [300, 0]);
});

test("give_cash: hand-over to a player within 3 m, from your own cash only", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  const b = s.room.join("s2", join("Bob", "kb"))!;
  assert.deepEqual(s.money(a), [300, 0]);
  s.place(a, 0, 20);
  s.place(b, 3.5, 20);
  s.room.handle(a, { t: "give_cash", to: b, amount: 100 });
  assert.match(s.last("error", a)!.msg, /closer/);
  s.place(b, 2.5, 20);
  s.room.handle(a, { t: "give_cash", to: b, amount: 301 });
  assert.match(s.last("error", a)!.msg, /cash/);
  s.room.handle(a, { t: "give_cash", to: a, amount: 50 });
  s.room.handle(a, { t: "give_cash", to: b, amount: 100.7 });
  assert.deepEqual([s.money(a), s.money(b)], [[200, 0], [400, 0]]);
  assert.deepEqual(s.last("hand_over"), { t: "hand_over", from: a, to: b, amount: 100 });
  assert.equal(s.count("hand_over"), 1);
});

test("crew bank: one account; deposit anywhere, withdraw at an ATM; whole dollars, never more than there is", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  const b = s.room.join("s2", join("Bob", "kb"))!;
  s.place(a, 150, 150); // nowhere near a cash machine: the phone
  s.room.handle(a, { t: "bank", action: "deposit", amount: 301 });
  assert.match(s.last("error", a)!.msg, /cash/);
  for (const amount of [0, -5, 0.5, NaN, "100" as unknown as number]) s.room.handle(a, { t: "bank", action: "deposit", amount });
  s.room.handle(a, { t: "bank", action: "deposit", amount: 250.9 });
  assert.deepEqual([s.money(a), s.money(b)], [[50, 250], [300, 250]], "everyone sees one balance");
  s.room.handle(b, { t: "bank", action: "withdraw", amount: 100 });
  assert.match(s.last("error", b)!.msg, /ATM/);
  s.place(b, BANK.x + 3.5, BANK.z);
  s.room.handle(b, { t: "atm", action: "withdraw", amount: 100 });
  assert.match(s.last("error", b)!.msg, /ATM/);
  s.place(b, BANK.x + 2.5, BANK.z);
  s.room.handle(b, { t: "atm", action: "withdraw", amount: 251 });
  assert.match(s.last("error", b)!.msg, /crew bank/);
  s.room.handle(b, { t: "bank", action: "withdraw", amount: 200 }); // Bob takes what Alice put in
  assert.deepEqual([s.money(a), s.money(b)], [[50, 50], [500, 50]]);
  assert.deepEqual(s.last("wallet", b), { t: "wallet", money: 500, delta: 200, by: b, reason: "crew bank withdrawal" });
});

test("crew bank: every move is logged (who, amount, game day and time) and announced to the crew; 30 kept", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  const b = s.room.join("s2", join("Lucas", "kb"))!;
  s.start(a);
  s.api().give(b, 5000, "test");
  s.room.handle(b, { t: "bank", action: "deposit", amount: 800 });
  s.place(b, BANK.x + 2, BANK.z);
  s.room.handle(b, { t: "bank", action: "withdraw", amount: 500 });
  const t = timeOfDay(s.room.fullState().clock, s.now());
  assert.deepEqual(s.eco().log, [
    { who: "Lucas", n: 800, k: "in", day: t.day, min: t.hour * 60 + t.minute },
    { who: "Lucas", n: 500, k: "out", day: t.day, min: t.hour * 60 + t.minute },
  ]);
  const feed = s.sent.filter((m) => m.msg.t === "feed" && /crew bank/.test(m.msg.text));
  assert.deepEqual(feed.map((m) => [m.to, (m.msg as { text: string }).text]), [[null, "Lucas put $800 in the crew bank"], [null, "Lucas took $500 from the crew bank"]]);
  assert.deepEqual(bankLog(s.last("state")!.state), s.eco().log, "clients read the log from the state");
  for (let i = 0; i < 40; i++) { s.advance(50); s.room.handle(b, { t: "bank", action: i % 2 ? "withdraw" : "deposit", amount: 10 + i }); }
  assert.equal(s.eco().log.length, 30);
  assert.equal(s.eco().log[29].n, 49, "newest last");
});

test("crew bank: no phone banking with the police on you (an ATM still works)", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  s.start(a);
  s.api().mod<{ name: string; set(pid: string, n: number): void } & RoomModule>("wanted").set(a, 2);
  s.place(a, 150, 150);
  s.room.handle(a, { t: "bank", action: "deposit", amount: 100 });
  assert.match(s.last("error", a)!.msg, /cops/);
  s.place(a, BANK.x + 2, BANK.z);
  s.room.handle(a, { t: "bank", action: "deposit", amount: 100 });
  assert.deepEqual(s.money(a), [200, 100]);
});

test("casino: a bet comes out of the bettor's cash", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  const b = s.room.join("s2", join("Bob", "kb"))!;
  s.start(a);
  const spot = TABLES[0];
  s.place(a, spot.x, spot.z);
  s.room.handle(a, { t: "sit", table: spot.id });
  s.room.handle(a, { t: "play", table: spot.id, amount: 120 });
  assert.deepEqual([s.money(a), s.money(b)], [[180, 0], [300, 0]]);
  s.room.handle(a, { t: "play", table: spot.id, amount: 181 });
  assert.match(s.last("error", a)!.msg, /cash/);
  assert.deepEqual(s.money(a), [180, 0]);
});

test("casino: fixed table maxes, no chapter limits (Z20)", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  s.start(a);
  const bj = TABLES[0], slot = TABLES.find((t) => t.game === "slots")!;
  assert.deepEqual([tableMax(bj.id), tableMax(slot.id), tableMax("hl-bj")], [1_000, 100, 50_000]);
  s.place(a, bj.x, bj.z);
  s.room.handle(a, { t: "sit", table: bj.id });
  s.room.handle(a, { t: "play", table: bj.id, amount: 1_001 });
  assert.match(s.last("error", a)!.msg, /Table max \$1,000/);
  s.room.handle(a, { t: "play", table: bj.id, amount: 250 }); // chapter 1: was over the old $25 story limit
  assert.deepEqual(s.money(a), [50, 0]);
  s.place(a, slot.x, slot.z);
  s.room.handle(a, { t: "sit", table: slot.id });
  s.room.handle(a, { t: "play", table: slot.id, amount: 101 });
  assert.match(s.last("error", a)!.msg, /Table max \$100/);
});

test("challenges: reward to the doer's cash, cooldown, bad token, timing", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  s.room.handle(a, { t: "challenge_start", kind: "lasers" });
  assert.match(s.last("error", a)!.msg, /Start the run/);
  s.start(a);
  s.room.handle(a, { t: "challenge_start", kind: "lasers" });
  const go = s.last("challenge_go", a)!;
  assert.equal(go.emergency, false);
  s.room.handle(a, { t: "challenge_end", kind: "lasers", token: "nope", score: 1 });
  assert.match(s.last("error", a)!.msg, /Invalid/);
  // Anti-cheat: the server must actually see the player run down the track.
  for (let x = 46; x <= 68; x += 4) {
    s.advance(1000);
    s.room.handle(a, { t: "move", x, z: 0, ry: 0, anim: "walk" });
  }
  s.advance(4_000);
  s.room.handle(a, { t: "challenge_end", kind: "lasers", token: go.token, score: 2 });
  assert.equal(s.last("challenge_result")!.reward, 400);
  assert.deepEqual(s.money(a), [700, 0]);
  assert.ok(s.last("challenges", a)!.challenges.find((c) => c.kind === "lasers")!.readyAt > s.now());
  s.room.handle(a, { t: "challenge_start", kind: "lasers" });
  assert.match(s.last("error", a)!.msg, /Cooling/);
  // too fast
  s.room.handle(a, { t: "challenge_start", kind: "courier" });
  const go2 = s.last("challenge_go", a)!;
  s.advance(1000);
  s.room.handle(a, { t: "challenge_end", kind: "courier", token: go2.token, score: 1 });
  assert.match(s.last("error", a)!.msg, /timing/);
  assert.deepEqual(s.money(a), [700, 0]);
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
test("act: an action start is relayed to everyone; unknown kinds, junk targets and spam are dropped", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  s.room.handle(a, { t: "act", kind: "smash", target: "c7" });
  assert.deepEqual(s.last("act"), { t: "act", id: a, kind: "smash", target: "c7" });
  assert.equal(s.sent.filter((x) => x.msg.t === "act").at(-1)!.to, null);
  const n = s.count("act");
  s.room.handle(a, { t: "act", kind: "cpr" }); // too soon after the last one
  assert.equal(s.count("act"), n);
  s.advance(200);
  s.room.handle(a, { t: "act", kind: "moonwalk" } as never);
  s.room.handle(a, { t: "act", kind: "give", target: "x".repeat(80) });
  assert.equal(s.count("act"), n + 1);
  assert.deepEqual(s.last("act"), { t: "act", id: a, kind: "give" });
});
test("anti-cheat: arena is off-limits and challenge scores are capped by the observed path", () => {
  const s = setup({ realTables: false });
  const a = s.room.join("s1", join("Oli", "ko"))!;
  s.start(a);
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

test("cars: buy in showroom with the buyer's cash, drive with speed check, passengers, exit, sell", async () => {
  const { DEALERSHIP } = await import("./town");
  const { CARS, CAR_RESALE } = await import("./cars");
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  const b = s.room.join("s2", join("Bob", "kb"))!;
  s.start(a);
  const players = (s.room as unknown as { players: Map<string, { x: number; z: number; lastMoveAt: number }> }).players;
  const spec = CARS[0];
  s.room.handle(a, { t: "buy_car", model: spec.model, color: spec.colors[0] });
  assert.equal(s.last("car"), undefined, "must be in the showroom");
  const sr = DEALERSHIP.showroom, cx = (sr.minX + sr.maxX) / 2, cz = (sr.minZ + sr.maxZ) / 2;
  for (const id of [a, b]) Object.assign(players.get(id)!, { x: cx, z: cz });
  s.api().give(a, 100_000, "test");
  const before = s.money(a)[0];
  s.room.handle(a, { t: "buy_car", model: spec.model, color: spec.colors[0] });
  const car = s.last("car")!.car;
  assert.equal(s.money(a)[0], before - spec.price);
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
  const m = s.money(a)[0];
  s.room.handle(a, { t: "sell_car", car: car.id });
  assert.equal(s.last("car")!.gone, true);
  assert.equal(s.money(a)[0], m + Math.floor(spec.price * CAR_RESALE));
});

test("clock: 08:00 on day 1, a day lasts DAY_MINUTES (40) real minutes; timeOfDay gives day, hour, minute and night", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  const { clock } = s.last("welcome", a)!.state;
  assert.equal(clock.dayMs, 40 * 60_000);
  assert.deepEqual(timeOfDay(clock, s.now()), { day: 1, hour: 8, minute: 0, night: 0 });
  assert.deepEqual(timeOfDay(clock, s.now() + 12.5 * HOUR), { day: 1, hour: 20, minute: 30, night: 0.75 });
  assert.deepEqual(timeOfDay(clock, s.now() + 18 * HOUR), { day: 2, hour: 2, minute: 0, night: 1 });
});

test("room settings: host only, validated, broadcast; a new day length keeps the time of day", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  const b = s.room.join("s2", join("Bob", "kb"))!;
  assert.deepEqual(s.last("welcome", a)!.state.settings, { friendlyFire: true, shark: "normal", dayMinutes: 40, crowd: 1, traffic: 1 });
  s.room.handle(b, { t: "room_settings", settings: { shark: "off" } });
  assert.match(s.last("error", b)!.msg, /host/);
  s.advance(6 * HOUR); // 14:00
  s.room.handle(a, { t: "room_settings", settings: { dayMinutes: 60, shark: "brutal", crowd: 1.5, traffic: 7 as never, friendlyFire: false } });
  const st = s.last("state")!.state;
  assert.deepEqual(st.settings, { friendlyFire: false, shark: "brutal", dayMinutes: 60, crowd: 1.5, traffic: 1 });
  assert.equal(st.clock.dayMs, 60 * 60_000);
  assert.deepEqual(timeOfDay(st.clock, s.now()), { day: 1, hour: 14, minute: 0, night: 0 });
  s.start(a);
  assert.equal(s.last("state")!.state.debt, 50_000);
});

// The run starts at dawn (ClockModule.startRun: 07:24 when the film hands over, 70.0 s in), so day 2, 06:00 is this far in.
const TO_6AM = Math.round((30 - (7.4 - (70_000 / DAY) * 24)) * HOUR);

test("shark: collects max($400, 4%) at 06:00 from the crew bank first, then cash, split evenly", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  const b = s.room.join("s2", join("Bob", "kb"))!;
  s.start(a);
  s.eco().crewBank = 800;
  s.advance(TO_6AM - 1); // day 2, 05:59
  assert.equal(s.last("state")!.state.debt, 25_000);
  s.advance(1);
  assert.deepEqual([s.money(a), s.money(b)], [[200, 0], [200, 0]]);
  const st = s.last("state")!.state;
  assert.deepEqual([st.debt, st.sharkHeat], [24_000, 0]);
  assert.deepEqual(s.eco().log.map((m) => [m.who, m.n, m.k]), [["Sal", 800, "shark"]], "the bank part is in the log");
  // Nothing silent: each pocket gets a wallet line, the crew one line naming every part.
  assert.deepEqual([s.last("wallet", a), s.last("wallet", b)], [
    { t: "wallet", money: 200, delta: -100, by: a, reason: "Sal's 06:00 collection" },
    { t: "wallet", money: 200, delta: -100, by: b, reason: "Sal's 06:00 collection" },
  ]);
  assert.equal(s.last("feed")!.text, "Sal's 06:00 collection: $1,000 ($800 from the crew bank, $100 from Alice, $100 from Bob). Keep the crew bank topped up so he leaves your pockets alone.");
  s.advance(HOUR); // 07:00: once a day
  assert.equal(s.last("state")!.state.debt, 24_000);
});

test("shark: a short collection adds a 20% fee and heat (max 3, -1 per good morning); never a game over; it leaves everyone $100 (Q4 #8)", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  s.start(a);
  const day = DAY;
  const st = () => s.last("state")!.state;
  s.advance(TO_6AM);
  assert.deepEqual(s.money(a), [100, 0], "never down to nothing");
  assert.deepEqual([st().debt, st().sharkHeat, st().phase], [24_960, 1, "playing"]); // paid 200 of 1000, +160 fee
  s.advance(day);
  assert.deepEqual([st().debt, st().sharkHeat, st().phase], [25_160, 2, "playing"]); // 999 unpaid, +200
  s.advance(day);
  s.advance(day);
  assert.equal(st().sharkHeat, 3);
  s.eco().crewBank = 5_000;
  s.advance(day);
  assert.equal(st().sharkHeat, 2);
  assert.equal(s.room.phase, "playing");
});

test("pay_debt: from cash within 4 m of the shark's office; clearing it broadcasts debt_cleared once", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  s.start(a);
  s.api().give(a, 30_000, "test");
  s.place(a, SHARK_OFFICE.x + 4.5, SHARK_OFFICE.z);
  s.room.handle(a, { t: "pay_debt", amount: 100 });
  assert.match(s.last("error", a)!.msg, /office/);
  s.place(a, SHARK_OFFICE.x + 3.5, SHARK_OFFICE.z);
  s.room.handle(a, { t: "pay_debt", amount: 1000 });
  assert.deepEqual([s.money(a)[0], s.last("state")!.state.debt], [29_300, 24_000]);
  s.room.handle(a, { t: "pay_debt", amount: 99_999 }); // pays what's left
  assert.deepEqual([s.money(a)[0], s.last("state")!.state.debt], [5_300, 0]);
  s.room.handle(a, { t: "pay_debt", amount: 10 });
  s.advance(DAY); // no collection on a cleared debt
  assert.deepEqual(s.money(a), [5_300, 0]);
  assert.equal(s.count("debt_cleared"), 1);
  assert.equal(s.room.phase, "playing");
});

test("pay_debt from the crew bank: a wire from anywhere, logged; never more than the bank or the debt", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  s.start(a);
  s.eco().crewBank = 30_000;
  s.place(a, 150, 150);
  s.room.handle(a, { t: "pay_debt", amount: 1000, from: "cash" });
  assert.match(s.last("error", a)!.msg, /office/);
  s.room.handle(a, { t: "pay_debt", amount: 1000, from: "bank" });
  assert.deepEqual([s.money(a), s.last("state")!.state.debt], [[300, 29_000], 24_000]);
  assert.equal(s.last("feed")!.text, "Alice paid Sal $1,000 from the crew bank");
  s.eco().crewBank = 500;
  s.room.handle(a, { t: "pay_debt", amount: 600, from: "bank" });
  assert.match(s.last("error", a)!.msg, /crew bank/);
  s.eco().crewBank = 30_000;
  s.room.handle(a, { t: "pay_debt", amount: 99_999, from: "bank" });
  assert.deepEqual([s.money(a), s.last("state")!.state.debt, s.count("debt_cleared")], [[300, 6_000], 0, 1]);
});

test("hooks: wasted drops 10% of cash as a pickup anyone near can grab for 60 s; busted loses 30%", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  const b = s.room.join("s2", join("Bob", "kb"))!;
  const economy = s.api().mod<EconomyModule>("economy");
  s.place(a, 0, 20);
  s.place(b, 10, 20);
  economy.wasted(a);
  assert.deepEqual(s.money(a), [270, 0]);
  s.advance(100);
  const drop = s.last("snap", b)!.pickups![0];
  assert.deepEqual([drop.x, drop.z, drop.amount], [0, 20, 30]);
  s.room.handle(b, { t: "pickup", id: drop.id });
  assert.match(s.last("error", b)!.msg, /closer/);
  s.place(b, 1, 20);
  s.room.handle(b, { t: "pickup", id: drop.id });
  s.room.handle(a, { t: "pickup", id: drop.id }); // already gone
  assert.deepEqual([s.money(a), s.money(b)], [[270, 0], [330, 0]]);
  economy.wasted(a); // 27 on the floor, nobody takes it
  s.advance(60_001);
  assert.deepEqual(s.last("snap", b)!.pickups ?? [], []);
  economy.busted(b, 3); // 3+ stars: 30%
  assert.deepEqual(s.money(b), [231, 0]);
  // Q4 #8: the arrest fine is 10% a star (at most 30%)
  assert.deepEqual([bustFine(1000, 0), bustFine(1000, 1), bustFine(1000, 2), bustFine(1000, 3), bustFine(1000, 5)], [100, 100, 200, 300, 300]);
});

test("saves: written by room code, restored in a new room; money comes back by player key", async () => {
  const { readSave, writeSave } = await import("../src/net/migrate");
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka", "alice-browser-key"))!;
  s.start(a);
  s.api().give(a, 700, "test");
  s.eco().crewBank = 50;
  s.room.handle(a, { t: "room_settings", settings: { shark: "chill" } });
  s.advance(TO_6AM); // day 2, 06:00: the shark collects
  const before = s.last("state")!.state;
  const kv = new Map<string, string>();
  const storage = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v) };
  writeSave(storage, s.room);
  assert.equal(readSave(storage, "WXYZ"), null);

  const s2 = setup({ at: 9_000_000 });
  s2.room.restoreRun(readSave(storage, "ABCD")!);
  const b = s2.room.join("s1", join("Bob", "kb", "bob-browser-key"))!;
  const a2 = s2.room.join("s2", join("Alice", "new-session", "alice-browser-key"))!;
  const st = s2.last("welcome", a2)!.state;
  assert.deepEqual(s2.money(a2), s.money(a));
  assert.deepEqual(s2.money(b), [300, 0]);
  assert.deepEqual([st.phase, st.debt, st.sharkHeat, st.settings.shark], ["playing", before.debt, before.sharkHeat, "chill"]);
  assert.deepEqual(timeOfDay(st.clock, s2.now()), timeOfDay(before.clock, s.now()));
  s2.advance(1000); // this morning was already collected
  assert.deepEqual(s2.money(a2), s.money(a));
});

test("migration: each player's money rides in the RunSnapshot to the next host (keys never broadcast)", async () => {
  const { parseSnapshot, restoreRun, takeSnapshot } = await import("../src/net/migrate");
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka", "alice-browser-key"))!;
  const b = s.room.join("s2", join("Bob", "kb", "bob-browser-key"))!;
  s.start(a);
  s.api().give(b, 1234, "test");
  const seen = s.room.fullState();
  assert.ok(!JSON.stringify(seen).includes("bob-browser-key"));
  const snap = parseSnapshot(JSON.parse(JSON.stringify(takeSnapshot(seen, s.now(), 5000))), "ABCD", 5000)!;
  const s2 = setup({ at: 7_000_000 });
  restoreRun(s2.room, snap);
  const b2 = s2.room.join("x", join("Bob", "kb", "bob-browser-key"))!;
  assert.deepEqual(s2.money(b2), [1534, 0]);
  assert.equal(s2.last("welcome", b2)!.state.phase, "playing");
});

test("new players start at the RV in the outskirts, walk away from it, and may run", async () => {
  const { RV_SPOT } = await import("./town");
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  const p = s.last("welcome", a)!.state.players[0];
  assert.ok(Math.hypot(p.x - RV_SPOT.x, p.z - RV_SPOT.z) < 4, `spawned beside the RV at ${p.x}, ${p.z}`);
  s.advance(1000);
  s.room.handle(a, { t: "move", x: p.x + 5, z: p.z, ry: 0, anim: "run" });
  s.advance(100);
  const q = s.last("snap")!.players[0];
  assert.ok(Math.abs(q.x - (p.x + 5)) < 0.1, "the move was accepted");
  assert.equal(q.anim, "run");
});

test("the welcome carries my own cash as money, and broadcasts never zero it", () => {
  const s = setup();
  const a = s.room.join("ka", join("Ann", "ka"))!;
  const welcome = s.sent.find((m) => m.to === a && m.msg.t === "welcome")!.msg as Extract<ServerMsg, { t: "welcome" }>;
  const cash = s.room.fullState().players.find((p) => p.id === a)!.cash;
  assert.ok(cash > 0);
  assert.equal(welcome.state.money, cash, "table panels read state.money as my wallet");
  s.start(a);
  const states = s.sent.filter((m) => m.msg.t === "state").map((m) => (m.msg as Extract<ServerMsg, { t: "state" }>).state);
  assert.ok(states.length > 0);
  for (const st of states) assert.ok(!("money" in st), "a broadcast state must not reset everyone's wallet to 0");
});

test("two tabs of one browser (same pkey) keep their own money through a save, whoever rejoins first", async () => {
  const { readSave, writeSave } = await import("../src/net/migrate");
  for (const order of [["ka", "kb"], ["kb", "ka"]]) {
    const s = setup();
    const a = s.room.join("s1", join("Host", "ka", "same-browser"))!;
    const b = s.room.join("s2", join("Tab2", "kb", "same-browser"))!;
    s.start(a);
    s.api().give(a, 587, "test"); // host has $887, the second tab keeps $300
    const kv = new Map<string, string>();
    const storage = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v) };
    writeSave(storage, s.room);
    const s2 = setup({ at: 9_000_000 });
    s2.room.restoreRun(readSave(storage, "ABCD")!);
    const ids: Record<string, string> = {};
    for (const k of order) ids[k] = s2.room.join("x" + k, join(k, k, "same-browser"))!;
    assert.deepEqual(s2.money(ids.ka), [887, 0], `host money, ${order} rejoined`);
    assert.deepEqual(s2.money(ids.kb), [300, 0], `tab 2 money, ${order} rejoined`);
  }
});

test("an old solo save (pkey \"local\", before per-browser keys) comes back under this browser's key", async () => {
  const { readSave, writeSave } = await import("../src/net/migrate");
  const storage = () => { const kv = new Map<string, string>(); return { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v) }; };
  const old = setup();
  const o = old.room.join("local", join("Jack", "local"))!; // old solo: key "local", no pkey
  old.start(o);
  old.api().give(o, 494, "test");
  const fresh = storage();
  writeSave(fresh, old.room);
  // Opened once on a newer build before this fix: the browser key got an untouched $300 next to it.
  const reopened = setup({ at: 5_000_000 });
  reopened.room.restoreRun(readSave(fresh, "ABCD")!);
  reopened.room.join("x", join("Jack", "tab", "browser-key"));
  const twice = storage();
  writeSave(twice, reopened.room);
  for (const [why, st] of [["only the old key", fresh], ["old key + untouched start wallet", twice]] as const) {
    const s2 = setup({ at: 9_000_000 });
    s2.room.restoreRun(readSave(st, "ABCD", "browser-key")!);
    const me = s2.room.join("x", join("Jack", "tab", "browser-key"))!;
    assert.deepEqual(s2.money(me), [794, 0], why);
  }
  // Progress of its own under the browser key (it played on at $300) is never swapped away.
  const own = setup({ at: 9_000_000 });
  own.room.restoreRun(readSave(twice, "ABCD")!);
  own.api().give(own.room.join("x", join("Jack", "tab", "browser-key"))!, 50, "test");
  const later = storage();
  writeSave(later, own.room);
  const s3 = setup({ at: 9_500_000 });
  s3.room.restoreRun(readSave(later, "ABCD", "browser-key")!);
  assert.deepEqual(s3.money(s3.room.join("x", join("Jack", "tab", "browser-key"))!), [350, 0]);
});

test("Continue: the most recently written save game's room code", async () => {
  const { latestSave, writeSave } = await import("../src/net/migrate");
  const kv = new Map<string, string>();
  const storage = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v), get length() { return kv.size; }, key: (i: number) => [...kv.keys()][i] ?? null };
  assert.equal(latestSave(storage), null);
  kv.set("luckylobby.save.JUNK", "{nope");
  writeSave(storage, { code: "NEWER", save: () => ({}) }, 2000);
  writeSave(storage, { code: "OLDER", save: () => ({}) }, 1000);
  kv.set("luckylobby.player", "x");
  assert.equal(latestSave(storage), "NEWER");
});

test("a client's copy of the save game never replaces one further along (a fresh run under the same code)", async () => {
  const { keepSave, readSave } = await import("../src/net/migrate");
  const kv = new Map<string, string>();
  const storage = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v) };
  const run = (elapsed: number, cash: number) => ({ clock: { elapsed, dayMs: 1_440_000 }, economy: { money: { k: [cash, 0] } } });
  keepSave(storage, "ABCD", run(50_000, 887));
  keepSave(storage, "ABCD", run(1_000, 300)); // someone opened the code fresh: yesterday's run stays
  assert.deepEqual(readSave(storage, "ABCD"), run(50_000, 887));
  keepSave(storage, "ABCD", run(80_000, 1200)); // the same run, later (a friend hosted on)
  assert.deepEqual(readSave(storage, "ABCD"), run(80_000, 1200));
});

test("save round trip: the whole room (every module's saveRun) comes back as it was saved", async () => {
  const { readSave, writeSave } = await import("../src/net/migrate");
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka", "alice-key"))!;
  const b = s.room.join("s2", join("Lucas", "kb", "lucas-key"))!;
  s.start(a);
  s.api().give(b, 900, "test");
  s.room.handle(b, { t: "bank", action: "deposit", amount: 700 });
  s.advance(TO_6AM); // a morning collection, a day on the clock
  const kv = new Map<string, string>();
  const storage = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v) };
  s.room.disconnect(b); // Lucas went home earlier: his cash waits in the ledger
  writeSave(storage, s.room);
  const saved = s.room.save();
  const s2 = setup({ at: 9_000_000 });
  s2.room.restoreRun(readSave(storage, "ABCD")!);
  assert.deepEqual(s2.room.save(), JSON.parse(JSON.stringify(saved)));
  const a2 = s2.room.join("x1", join("Alice", "new", "alice-key"))!;
  const b2 = s2.room.join("x2", join("Lucas", "new2", "lucas-key"))!;
  assert.deepEqual([s2.money(a2), s2.money(b2)], [s.money(a), [s.api().player(b)!.cash, s.money(a)[1]]]);
  assert.deepEqual(s2.eco().log, s.eco().log);
});

test("old saves: everyone's personal bank merges into the crew bank (cash stays personal)", () => {
  const s = setup();
  s.room.restoreRun({ economy: { phase: "playing", debt: 20_000, money: { [keyHashOf("alice-key")]: [120, 800], [keyHashOf("lucas-key")]: [40, 1200] } } });
  const a = s.room.join("s1", join("Alice", "ka", "alice-key"))!;
  const b = s.room.join("s2", join("Lucas", "kb", "lucas-key"))!;
  assert.deepEqual([s.money(a), s.money(b)], [[120, 2000], [40, 2000]]);
  assert.deepEqual(s.eco().log.map((m) => [m.who, m.n, m.k]), [["Old accounts", 2000, "in"]]);
  // A new save restores as saved (no merging twice).
  const s2 = setup();
  s2.room.restoreRun(s.room.save());
  assert.equal(s2.eco().crewBank, 2000);
});

test("save slots: crew names, chapter (if a story module saves one), game day, crew bank, last played; max 3", async () => {
  const { MAX_SLOTS, deleteSave, keepSave, listSaves, writeSave } = await import("../src/net/migrate");
  const kv = new Map<string, string>();
  const storage = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v), removeItem: (k: string) => void kv.delete(k), get length() { return kv.size; }, key: (i: number) => [...kv.keys()][i] ?? null };
  const s = setup();
  const a = s.room.join("s1", join("Jack", "ka", "jack-key"))!;
  s.room.join("s2", join("Lucas", "kb", "lucas-key"));
  s.start(a);
  s.room.handle(a, { t: "bank", action: "deposit", amount: 250 });
  s.advance(TO_6AM + 60_000); // day 2
  writeSave(storage, { code: "ABCD", save: () => ({ ...s.room.save(), story: { chapter: 2 } }) }, 5000);
  writeSave(storage, { code: "OLD1", save: () => ({ economy: { money: { x: [10, 300], y: [5, 200] } } }) }, 1000);
  kv.set("luckylobby.save.JUNK", "{nope");
  const slots = listSaves(storage);
  assert.deepEqual(slots.map((x) => x.code), ["ABCD", "OLD1"]);
  assert.deepEqual(slots[0], { code: "ABCD", at: 5000, crew: ["Jack", "Lucas"], chapter: 2, day: 2, bank: 0, debt: s.room.fullState().debt });
  assert.deepEqual(slots[1], { code: "OLD1", at: 1000, crew: [], chapter: null, day: 1, bank: 500, debt: 0 });
  // A friend's crew is kept as a copy only while there's a free slot.
  keepSave(storage, "FRND", { economy: {} }, 6000);
  keepSave(storage, "MORE", { economy: {} }, 7000);
  assert.equal(listSaves(storage).length, MAX_SLOTS);
  assert.ok(!listSaves(storage).some((x) => x.code === "MORE"));
  deleteSave(storage, "OLD1");
  assert.deepEqual(listSaves(storage).map((x) => x.code), ["FRND", "ABCD"]);
});

test("the host saves soon after a big moment: a purchase, a crew bank move, the debt paid", async () => {
  const { bigMoment } = await import("../src/net/migrate");
  assert.ok(bigMoment({ t: "feed", text: "Lucas put $800 in the crew bank", kind: "win" }));
  assert.ok(bigMoment({ t: "feed", text: "Jack bought a Hilltop House", kind: "big" }));
  assert.ok(bigMoment({ t: "wallet", money: 1, delta: -500, by: "p1", reason: "bought a Pistol" }));
  assert.ok(bigMoment({ t: "debt_cleared" }));
  assert.ok(!bigMoment({ t: "wallet", money: 1, delta: -5, by: "p1", reason: "bet" }));
  assert.ok(!bigMoment({ t: "feed", text: "A car is on fire", kind: "danger" }));
});

test("casino event news waits while the whole crew is out in the desert (Q4 #14)", () => {
  const s = setup();
  const a = s.room.join("s1", join("Alice", "ka"))!;
  s.start(a);
  s.place(a, -2335, -395); // the Rover's camp
  s.room.nextEventAt = 0;
  s.advance(1000);
  assert.equal(s.last("event"), undefined, "no casino toast in the desert");
  s.place(a, 0, -512); // in town
  s.advance(1000);
  assert.ok(s.last("event")?.event, "back in town: the news comes");
});
