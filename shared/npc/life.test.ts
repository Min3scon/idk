import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeLook } from "../look";
import { blockedDriver, dress, interiorCrowd, jacked, nextAct, personFor, planAt, provoked, talkLine, witness, JOBS, type Person } from "./life";
import { interiorFor, DOORS } from "../interiors";

const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]; };
const P = (o: Partial<Person> = {}): Person => ({ job: "local", temper: "chill", armed: false, cash: 20, ...o });

test("personality is deterministic from the seed and fits the district", () => {
  assert.deepEqual(personFor(1234, "beach"), personFor(1234, "beach"));
  const jobs = new Set<string>();
  for (let s = 1; s < 200; s++) jobs.add(personFor(s, "industrial").job);
  assert.ok(jobs.has("dock") && jobs.has("mechanic"));
  assert.ok(!jobs.has("surfer"), "no surfers at the docks");
  let armed = 0;
  for (let s = 1; s < 2001; s++) if (personFor(s, "downtown").armed) armed++;
  assert.ok(armed > 20 && armed < 200, `about 5% carry downtown, got ${armed}`);
});

test("every job's uniform is a valid look and changes the clothes", () => {
  const base = { color: "#f1b98a", hat: "none", outfit: "tee", accessory: "none" } as const;
  for (const j of JOBS) assert.ok(normalizeLook(dress({ ...base }, j)), j);
  assert.equal(dress({ ...base }, "doctor").colors?.top, "#f4f4f4");
  assert.equal(dress({ ...base }, "police").hat, "cap");
});

test("routines follow the room clock: workers work 9-17, everyone's home at 3am", () => {
  assert.equal(planAt("office", 10), "work");
  assert.equal(planAt("office", 12), "lunch");
  assert.equal(planAt("office", 8), "commute");
  assert.equal(planAt("tourist", 15), "leisure");
  assert.equal(planAt("tourist", 3), "home");
  assert.equal(planAt("nurse", 3), "work", "hospitals never close");
});

test("walkers stop to do things: phones, sitting on the beach, window shopping", () => {
  const a = nextAct(P({ job: "surfer" }), "leisure", "beach", seq(0.01, 0.9, 0.5));
  assert.ok(a && a.anim === "sit");
  const b = nextAct(P({ job: "office" }), "work", "downtown", seq(0.01, 0.1, 0.5));
  assert.ok(b && b.anim === "phone");
  assert.equal(nextAct(P(), "commute", "downtown", seq(0.99)), null, "commuters mostly keep walking");
});

test("witnesses: gunfire scatters people, fights get filmed, crashes draw a crowd; nobody joins in unprovoked", () => {
  const r = (s: number) => seq(s);
  assert.equal(witness(P({ temper: "nervous" }), "shoot", 4, r(0.5)), "cower");
  assert.equal(witness(P(), "shoot", 15, r(0.9)), "flee");
  assert.equal(witness(P({ temper: "chatty" }), "punch", 10, r(0.1)), "film");
  assert.equal(witness(P(), "car", 12, r(0.1)), "gawk");
  for (let s = 0; s < 1; s += 0.05) for (const k of ["punch", "shoot", "carjack", "car"] as const)
    assert.notEqual(witness(P({ temper: "brave", armed: true }), k, 5, r(s)), "fight");
});

test("carjacked drivers react by temperament: brave chase, armed brave pull a gun, nervous cower", () => {
  assert.equal(jacked(P({ temper: "brave" }), seq(0.5)), "chase");
  assert.equal(jacked(P({ temper: "brave", armed: true }), seq(0.5)), "fight");
  assert.equal(jacked(P({ temper: "nervous" }), seq(0.5)), "cower");
  assert.equal(jacked(P({ temper: "chill" }), seq(0.5)), "call");
});

test("provocation: armed people draw only after being shoved twice, shot at or robbed", () => {
  const armed = P({ armed: true, temper: "chill" });
  assert.equal(provoked(armed, "punch", 1, seq(0.5)), "flee");
  assert.equal(provoked(armed, "punch", 2, seq(0.5)), "draw");
  assert.equal(provoked(armed, "bullet", 1, seq(0.5)), "draw");
  assert.equal(provoked(P({ temper: "brave" }), "punch", 1, seq(0.5)), "fight");
  assert.equal(provoked(P({ temper: "nervous" }), "punch", 3, seq(0.5)), "cower");
});

test("a driver blocked by someone in the road waits, honks, then goes round (an angry one shoves through)", () => {
  assert.equal(blockedDriver("chill", 0.5), "wait");
  assert.equal(blockedDriver("chill", 2), "honk");
  assert.equal(blockedDriver("chill", 4), "around");
  assert.equal(blockedDriver("grumpy", 4), "honk");
  assert.equal(blockedDriver("grumpy", 6), "push");
});

test("talk: lines fit the job and remember what you did", () => {
  const l = talkLine(P({ job: "doctor" }), null, 10, seq(0));
  assert.ok(l.length > 3);
  assert.match(talkLine(P(), "jacked", 10, seq(0)), /car/i);
  assert.notEqual(talkLine(P(), "hurt", 10, seq(0)), talkLine(P(), null, 10, seq(0)));
});

test("interiors are peopled for their purpose: patients in hospital beds, praying in the chapel", () => {
  const find = (k: string) => DOORS.findIndex((d, i) => d && interiorFor(i).kind === k);
  const h = find("hospital"), c = find("chapel");
  assert.ok(h >= 0 && c >= 0);
  const hc = interiorCrowd(interiorFor(h), false, seq(0.3));
  assert.ok(hc.some((p) => p.anim === "sleep" && p.y > 0.5), "patients lie on beds");
  assert.ok(hc.some((p) => p.job === "doctor") && hc.some((p) => p.job === "nurse"));
  const cc = interiorCrowd(interiorFor(c), false, seq(0.3));
  assert.ok(cc.filter((p) => p.anim === "pray").length >= 3);
  assert.ok(cc.some((p) => p.job === "priest"));
});

test("diners and drinkers sit on the booth bench or chair, not in the table", () => {
  for (const kind of ["diner", "bar"]) {
    const i = DOORS.findIndex((d, j) => d && interiorFor(j).kind === kind);
    if (i < 0) continue;
    const it = interiorFor(i);
    const sat = interiorCrowd(it, false, seq(0.3)).filter((o) => o.anim === "sit");
    assert.ok(sat.length > 0, kind + " has sitters");
    for (const o of sat) {
      const near = Math.min(...it.furniture.filter((f) => f.kind === "booth" || f.kind === "dinette").map((f) => Math.hypot(o.x - f.x, o.z - f.z)));
      assert.ok(Math.abs(near - 0.7) < 0.01, kind + " sitter " + near.toFixed(2) + " m from the table centre");
    }
  }
});
