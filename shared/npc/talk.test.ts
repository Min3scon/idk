// Context-aware talk lines (ticket N3): what someone says when you talk to them depends on who they are, where they
// are, what you did to them, and what they can see (you on the floor, a gun in your hand, stars over your head...).
import { test } from "node:test";
import assert from "node:assert/strict";
import { JOBS, type Person } from "./life";
import { LINES, fill, talkLine, type TalkCtx } from "./talk";

const P = (o: Partial<Person> = {}): Person => ({ job: "local", temper: "chill", armed: false, cash: 20, ...o });
const seq = (s: number) => { let a = s * 9301 + 49297; return () => ((a = (a * 9301 + 49297) % 233280) / 233280); };
const C = (o: Partial<TalkCtx> = {}): TalkCtx => ({ hour: 12, name: "Ann", cash: 300, bank: 0, ...o });
const from = (pool: readonly string[], c: TalkCtx) => new Set(pool.map((t) => fill(t, c)));

test("downed: whoever they are, they notice you're on the floor (no small talk)", () => {
  const c = C({ downed: true }), all = from([...LINES.ctx.downed, ...LINES.ctx.downedRude, ...LINES.ctx.downedMedic], c);
  for (const job of JOBS) for (let s = 0; s < 15; s++) {
    const line = talkLine(P({ job, temper: (["chill", "grumpy", "nervous"] as const)[s % 3] }), null, c, seq(s));
    assert.ok(all.has(line), `${job}: "${line}"`);
  }
});

test("broke, rich, night, wanted, a stolen car, a crime, a fight, a potion: noticed sometimes, mixed with chatter", () => {
  const cases: [Partial<TalkCtx>, readonly string[]][] = [
    [{ cash: 3, bank: 0 }, LINES.ctx.broke], [{ cash: 5000 }, LINES.ctx.rich], [{ hour: 23 }, LINES.ctx.night],
    [{ stars: 1 }, LINES.ctx.wanted], [{ stolenCar: true }, LINES.ctx.stolenCar], [{ crime: "near" }, LINES.ctx.crimeNear],
    [{ crime: "you" }, LINES.ctx.crimeYou], [{ crewFight: true }, LINES.ctx.crewFight], [{ tipsy: true }, LINES.ctx.tipsy],
  ];
  for (const [o, pool] of cases) {
    const c = C(o), set = from(pool, c);
    let hits = 0;
    for (let s = 0; s < 300; s++) if (set.has(talkLine(P({ job: (["office", "surfer", "chef"] as const)[s % 3] }), null, c, seq(s)))) hits++;
    assert.ok(hits > 300 * 0.15 && hits < 300 * 0.8, `${JSON.stringify(o)}: ${hits}/300`);
    let none = 0; // and never when it isn't true
    for (let s = 0; s < 100; s++) if (set.has(talkLine(P(), null, C(), seq(s)))) none++;
    assert.equal(none, 0, `${JSON.stringify(o)} without the context`);
  }
});

test("a weapon in hand or lots of stars: nearly everyone reacts; cops know you're wanted", () => {
  const count = (o: Partial<TalkCtx>, pool: readonly string[], person: Partial<Person> = {}) => {
    const c = C(o), set = from(pool, c);
    let n = 0;
    for (let s = 0; s < 200; s++) if (set.has(talkLine(P(person), null, c, seq(s)))) n++;
    return n;
  };
  assert.ok(count({ armed: true }, [...LINES.ctx.armed, ...LINES.ctx.armedNervous]) > 140);
  assert.ok(count({ armed: true }, LINES.ctx.armedNervous, { temper: "nervous" }) > 40, "nervous people panic their own way");
  assert.ok(count({ stars: 4 }, LINES.ctx.wantedHigh) > 120);
  assert.ok(count({ stars: 1 }, LINES.ctx.copWanted, { job: "police" }) > 160);
});

test("no repeats: the same person never says the same thing twice in a row of 12 chats", () => {
  for (const job of JOBS) {
    const recent: string[] = [], rng = seq(job.length);
    for (let i = 0; i < 12; i++) {
      const l = talkLine(P({ job }), i ? "talked" : null, C({ district: "beach" }), rng, recent);
      assert.ok(!recent.includes(l), `${job} repeated "${l}"`);
      recent.push(l);
    }
  }
});

test("shop staff talk about their own shop, by name", () => {
  const c = C({ shop: { kind: "gun", name: "Bang Bros" } }), set = from(LINES.shop.gun, c);
  let n = 0, named = 0;
  for (let s = 0; s < 200; s++) { const l = talkLine(P({ job: "clerk" }), null, c, seq(s)); if (set.has(l)) n++; if (l.includes("Bang Bros")) named++; }
  assert.ok(n > 100, `gun shop lines ${n}/200`);
  assert.ok(named > 0 && !from(LINES.shop.gun, c).has("Welcome to {shop}. Safety first. And second. And third."));
});

test("plenty of lines everywhere, all school-safe", () => {
  const all: string[] = [];
  const need = (what: string, pool: readonly string[] | undefined, n: number) => { assert.ok((pool?.length ?? 0) >= n, `${what}: ${pool?.length}`); all.push(...pool!); };
  for (const [k, v] of Object.entries(LINES.job)) need(`job ${k}`, v, 12);
  for (const [k, v] of Object.entries(LINES.temper)) need(`temper ${k}`, v, 8);
  for (const k of ["downtown", "strip", "casino", "beach", "oldtown", "suburb", "hills", "industrial", "outskirts"] as const) need(`place ${k}`, LINES.place[k], 8);
  for (const [k, v] of Object.entries(LINES.shop)) need(`shop ${k}`, v, 10);
  for (const [k, v] of Object.entries(LINES.ctx)) need(`ctx ${k}`, v, k === "armedNervous" ? 4 : 6);
  for (const [k, v] of Object.entries(LINES.memory)) need(`memory ${k}`, v, 6);
  assert.ok(all.length >= 600, `${all.length} lines`);
  assert.equal(new Set(all).size, all.length, "no line twice");
  const bad = /\b(damn|hell|crap|bloody|blood|kill|dead|drugs?|weed|cocaine|beer|vodka|whisky|drunk|stupid)\b/i;
  for (const l of all) assert.ok(!bad.test(l), `not school-safe: "${l}"`);
});

test("what you did to them comes first, even over a gun or you lying on the floor", () => {
  assert.match(talkLine(P(), "jacked", C({ armed: true, downed: true }), seq(1)), /car/i);
  assert.ok(from(LINES.memory.hurt, C()).has(talkLine(P({ job: "doctor" }), "hurt", C({ downed: true }), seq(2))));
});
