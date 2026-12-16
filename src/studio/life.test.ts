import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mapActivity, type Activity, type GhComment, type GhIssue } from "./activity";
import { Life, type Doing, type Plan } from "./life";
import { SPOT } from "./room";
import { TEAM, type Key } from "./team";

const load = <T>(f: string): T => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8"));
const DATA = { issues: load<GhIssue[]>("issues.json"), comments: load<GhComment[]>("comments.json") };
const FIVE = mapActivity(DATA, Date.parse("2026-12-16T12:16:00Z"));
const FREE = TEAM.map((t): Activity => ({ key: t.key, state: "free" }));
function seeded(s: number) {
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Run the plans like the scene does (4 s of walking, then the plan's time), calling back after every step. */
function simulate(life: Life, secs: number, each: (now: number, k: Key, p: Plan) => void, start = 0) {
  const until = new Map<Key, number>(TEAM.map((t) => [t.key, start]));
  let now = start;
  while (now < start + secs) {
    for (const k of life.interrupts) until.set(k, now);
    const [k, t] = [...until].sort((a, b) => a[1] - b[1])[0];
    now = t;
    const p = life.next(k, now);
    life.arrived(k, p);
    until.set(k, now + 4 + p.secs);
    life.watch(now, () => ({ x: -6, z: 2, ry: 0 }));
    each(now, k, p);
  }
}

const OWNER_OK = new Set<Doing>(["type", "test", "coffee", "stretch", "eatDesk", "drift", "back"]);

test("owners of real work stay at work: never the sofa, TV, a meal or a book", () => {
  const life = new Life(seeded(1));
  life.setActivity(FIVE, 0);
  const owners = FIVE.filter((a) => a.state === "working" || a.state === "testing").map((a) => a.key);
  assert.deepEqual(owners.sort(), ["ai", "art", "combat", "qa", "vehicles", "world"], "Ruth tests too: no meeting at 12:16");
  const seen = new Set<Doing>();
  simulate(life, 4 * 3600, (_, k, p) => {
    if (!owners.includes(k)) return;
    seen.add(p.doing);
    assert.ok(OWNER_OK.has(p.doing), `${k} ${p.doing}`);
    if (p.spot) assert.ok(!["sofa", "lounge", "read", "dine"].includes(SPOT.get(p.spot)!.area), `${k} at ${p.spot}`);
    if (p.doing === "coffee") assert.ok(p.secs <= 8, "a quick refill");
  });
  for (const d of ["type", "test", "coffee", "stretch", "eatDesk"] as Doing[]) assert.ok(seen.has(d), `owners also ${d}`);
});

test("the panel reviews and the meeting meets at the meeting table; testers stand at the test wall", () => {
  const life = new Life(seeded(2));
  life.setActivity(FIVE, 0);
  simulate(life, 600, (_, k, p) => {
    const a = life.acts.get(k)!;
    if (a.state === "reviewing" || a.state === "meeting") assert.equal(SPOT.get(p.spot!)!.area, "meet", `${k} ${p.spot}`);
    if (a.state === "testing" && p.doing === "test") assert.ok(p.spot!.startsWith("test") || p.spot!.startsWith("desk"), `${k} ${p.spot}`);
  });
  assert.equal(life.line("combat", false), "Working on #40: testing");
  assert.equal(life.line("safety", false), "Reviewing #45");
});

test("free time is varied and spread out: never everyone in one place, at most 3 in the lounge", () => {
  const life = new Life(seeded(3));
  life.setActivity(FREE, 0);
  const did = new Set<Doing>();
  simulate(life, 3 * 3600, () => {
    const areas = new Map<string, number>();
    for (const [id] of life.holds) { const a = SPOT.get(id)!.area; areas.set(a, (areas.get(a) ?? 0) + 1); }
    assert.ok((areas.get("sofa") ?? 0) + (areas.get("lounge") ?? 0) <= 3, "lounge full");
    for (const [a, n] of areas) assert.ok(n <= 4, `${n} in ${a}`);
    const spots = [...life.current.values()].map((p) => p.spot).filter(Boolean);
    assert.equal(new Set(spots).size, spots.length, "two people on one spot");
    for (const p of life.current.values()) did.add(p.doing);
  });
  for (const d of ["cook", "eat", "tv", "chat", "water", "read", "window", "board"] as Doing[]) assert.ok(did.has(d), `nobody did ${d}`);
  assert.match(life.line("art", false), /^Free: /);
});

test("real work arriving drops what you're doing and sends you to your desk", () => {
  const life = new Life(seeded(4));
  life.setActivity(FREE, 0);
  simulate(life, 300, () => {});
  life.interrupts.clear();
  life.setActivity(FREE.map((a) => (a.key === "network" ? { ...a, state: "working", issue: 41, title: "Tank garage", stage: "in progress" } : a)), 300);
  assert.deepEqual([...life.interrupts], ["network"]);
  const p = life.next("network", 300);
  assert.deepEqual([p.doing, p.spot], ["type", "desk9"]);
  assert.equal(life.line("network", true), "Working on #41: in progress (heading to their desk)");
});

test("a drifting owner gets fetched by Maya with their real issue, and goes back", () => {
  const life = new Life(seeded(5));
  life.setActivity(FIVE.map((a) => (a.state === "meeting" ? { key: a.key, state: "free" } : a)), 0);
  let scold: Plan | undefined, back: Key | undefined;
  simulate(life, 6 * 3600, (_, k, p) => {
    if (p.doing === "scold" && !scold) scold = p;
    if (p.doing === "back" && !back) back = k;
  });
  assert.ok(scold && back, "a drift and a telling-off happen within hours");
  const who = TEAM.find((t) => t.key === back)!;
  assert.ok(scold!.say!.includes(who.first), scold!.say);
  assert.ok(scold!.say!.length <= 60);
  assert.ok(/#\d+|"/.test(scold!.say!), "names the issue");
});
