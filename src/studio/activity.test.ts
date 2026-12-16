import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clip, doingLine, mapActivity, ownersInComment, parseRoadmap, plain, signer, type Activity, type GhComment, type GhData, type GhIssue } from "./activity";

// Real answers from the GitHub API at 12:15 UTC on 16 Dec 2026, slimmed like data.ts stores them.
const load = <T>(f: string): T => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8"));
const ISSUES = load<GhIssue[]>("issues.json"), COMMENTS = load<GhComment[]>("comments.json");
const real = (): GhData => structuredClone({ issues: ISSUES, comments: COMMENTS });
const at = (iso: string) => Date.parse(iso);
const SIGN = "*— Maya Okafor, Producer · House Money dev team ([AI agents](https://github.com/Min3scon/idk#meet-the-dev-team))*";
/** Maya's status comment on an issue (first line, Owner line or none), posted and last updated at a time. */
const status = (issue: number, first: string, when: string, owner = ""): GhComment => ({
  issue_url: `https://api.github.com/repos/Min3scon/idk/issues/${issue}`, created_at: when, updated_at: when,
  body: `${first} · last update ${when.slice(11, 16)}\n\n${owner ? `Owner: ${owner}.\n\n` : ""}${SIGN}`,
});
/** The real data plus a live "team meeting in progress" status on #43, updated at a time. */
const withMeeting = (when: string): GhData => { const d = real(); d.comments.unshift(status(43, "**Status: team meeting in progress**", when)); return d; };
const of = (list: Activity[]) => Object.fromEntries(list.map((a) => [a.key, a]));
const states = (list: Activity[]) => Object.fromEntries(list.map((a) => [a.key, a.state]));

test("the roadmap table parses into rows with owners (two owners, next free engineer)", () => {
  const rows = parseRoadmap(ISSUES.find((i) => i.number === 44)!.body);
  assert.equal(rows.length, 12);
  assert.deepEqual(rows.find((r) => r.issue === 38)!.owners, ["world", "art"]);
  assert.deepEqual(rows.find((r) => r.report.startsWith("#42"))!.owners, []);
  assert.equal(rows[1].state, "Testing");
});

test("signatures, Owner lines and plain text", () => {
  const status = COMMENTS.find((c) => c.body.includes("Owner: Lena Fischer"))!;
  assert.equal(signer(status.body), "producer");
  assert.deepEqual(ownersInComment(status.body), ["perf"], "names after the Owner sentence don't count");
  assert.deepEqual(ownersInComment("Owner: Tomás Reyes, Gameplay engineer (world and systems)\n"), ["world"]);
  const p = plain(status.body);
  assert.ok(p.startsWith("Approved by the review panel"), p);
  assert.ok(!/Status:|\[x\]|Maya Okafor, Producer|\{\{/.test(p), p);
  assert.equal(plain("@someone thanks, see [the fix](https://x).\n\n*— Ellie Brooks, Community manager · House Money dev team ([AI agents](https://x))*"), "thanks, see the fix.");
  assert.equal(clip("one two three four", 12), "one two…");
});

test("real data at 12:16 (and a meeting): all five states at once", () => {
  const a = of(mapActivity(withMeeting("2026-12-16T12:10:00Z"), at("2026-12-16T12:16:00Z")));
  assert.deepEqual([a.ai.state, a.ai.issue, a.ai.stage], ["working", 32, "in progress"], "Kai: #34 and #32 both in progress; #32 has the newer status");
  assert.deepEqual([a.vehicles.state, a.vehicles.issue], ["working", 30]);
  assert.deepEqual([a.combat.state, a.combat.issue], ["testing", 40]);
  assert.deepEqual([a.world.state, a.world.issue, a.art.state, a.art.issue], ["testing", 38, "testing", 38], "#38 has two owners and the testing label");
  for (const k of ["safety", "director", "techlead", "advocate"]) assert.deepEqual([a[k].state, a[k].issue], ["reviewing", 45], k);
  assert.deepEqual([a.producer.state, a.producer.issue], ["meeting", 43], "Maya's live meeting status");
  assert.equal(a.qa.state, "meeting", "the meeting outranks Ruth's own testing");
  assert.equal(doingLine(a.qa), "In a meeting: #43");
  for (const k of ["network", "perf", "release"]) assert.equal(a[k].state, "free", k);
  assert.ok(a.ai.title && !a.ai.title.includes("#"), a.ai.title);
  assert.equal(doingLine(a.combat), "Working on #40: testing");
});

test("last messages: newest signed comment per member, with time and issue", () => {
  const a = of(mapActivity(real(), at("2026-12-16T12:16:00Z")));
  assert.equal(a.advocate.lastIssue, 45);
  assert.ok(a.advocate.lastSaid!.startsWith("thanks for reporting this"), a.advocate.lastSaid);
  assert.equal(a.advocate.lastAt, at("2026-12-16T12:13:33Z"));
  assert.equal(a.producer.lastIssue, 45);
  assert.ok(a.advocate.lastUrl!.includes("issuecomment"));
});

test("a meeting in progress: every attendee at the table, owners keep working", () => {
  const a = of(mapActivity(withMeeting("2026-12-16T12:30:00Z"), at("2026-12-16T12:40:00Z"))); // the 12:15 decision's 20 min are over
  for (const k of ["producer", "director", "techlead", "safety", "advocate", "qa"]) assert.equal(a[k].state, "meeting", k);
  assert.equal(a.ai.state, "working");
  assert.equal(a.combat.state, "testing");
});

test("a meeting ends with minutes on #44, or 30 min after its last update; a #44 comment alone is no meeting", () => {
  const state = (d: GhData, iso: string) => of(mapActivity(d, at(iso))).qa.state;
  assert.equal(state(real(), "2026-12-16T12:16:00Z"), "testing", "the 11:59 minutes on #44 don't start a meeting");
  assert.equal(state(withMeeting("2026-12-16T12:30:00Z"), "2026-12-16T12:59:00Z"), "meeting");
  assert.equal(state(withMeeting("2026-12-16T12:30:00Z"), "2026-12-16T13:01:00Z"), "testing", "30 min without an update");
  const d = withMeeting("2026-12-16T12:30:00Z");
  d.comments.unshift({ ...status(44, "# Story opening meeting, Wednesday 16 December 2026", "2026-12-16T12:45:00Z"), html_url: "x" });
  assert.equal(state(d, "2026-12-16T12:50:00Z"), "testing", "the minutes went up");
  const old = real();
  old.comments.unshift(status(43, "**Status: queued**", "2026-12-16T12:30:00Z"));
  assert.equal(state(old, "2026-12-16T12:40:00Z"), "testing", "only the first line counts");
});

test("owners: roster names anywhere in an Owner(s) line or a roadmap cell", () => {
  assert.deepEqual(ownersInComment("**Status: in progress**\n\nOwners: Hana Sato (Technical artist) and Lena Fischer (Performance engineer). Version 1 is live."), ["art", "perf"]);
  assert.deepEqual(ownersInComment("Owner: Hana Sato, Technical artist. Lena Fischer helps later."), ["art"], "only the Owner sentence");
  assert.deepEqual(parseRoadmap("| 1 | #47 apartment page | Hana Sato and Lena Fischer (screens) | In progress |")[0].owners, ["art", "perf"]);
});

test("several jobs: the one in progress first, then the newest status", () => {
  const d = real();
  d.issues.unshift({ number: 47, title: "[Owner request] The dev team's live apartment page (/dev)", labels: [{ name: "🔨 in progress" }], body: "", created_at: "2026-12-16T13:20:00Z", updated_at: "2026-12-16T13:20:00Z" });
  d.comments.unshift(status(47, "**Status: being built**", "2026-12-16T13:20:00Z", "Hana Sato, Technical artist"));
  const a = of(mapActivity(d, at("2026-12-16T13:25:00Z")));
  assert.deepEqual([a.art.state, a.art.issue, a.art.stage], ["working", 47, "in progress"], "Hana: #47 in progress beats #38 testing");
  assert.equal(doingLine(a.art), "Working on #47: in progress");
  assert.deepEqual([a.world.state, a.world.issue], ["testing", 38], "Tomás keeps #38");
  d.comments.unshift(status(32, "**Status: being fixed**", "2026-12-16T13:24:00Z", "Kai Morgan, Gameplay engineer (police and NPCs)"));
  assert.equal(of(mapActivity(d, at("2026-12-16T13:25:00Z"))).ai.issue, 32, "Kai: both in progress, #32's status is newer");
});

test("after the meeting Ruth tests the top testing report; the panel is free", () => {
  const a = of(mapActivity(real(), at("2026-12-16T13:00:00Z")));
  assert.deepEqual([a.qa.state, a.qa.issue], ["testing", 40]);
  for (const k of ["producer", "director", "techlead", "safety", "advocate"]) assert.equal(a[k].state, "free", k);
});

test("everyone free: nothing in progress or testing, no meeting, no decision", () => {
  const d = real();
  for (const i of d.issues) i.labels = i.labels.map((l) => (typeof l === "string" ? l : l.name)).map((n) => (/progress|testing/.test(n) ? "🕒 queued" : n));
  const list = mapActivity(d, at("2026-12-16T15:00:00Z"));
  assert.deepEqual(new Set(list.map((a) => a.state)), new Set(["free"]));
  assert.equal(list.length, 14);
});

test("labels left behind when work paused are not work: everyone is free 2 hours after the last activity", () => {
  const latest = Math.max(...ISSUES.map((i) => at(i.updated_at)));
  assert.deepEqual(new Set(mapActivity(real(), latest + 2 * 3600_000 + 60_000).map((a) => a.state)), new Set(["free"]));
  const d = real();
  const i30 = d.issues.find((i) => i.number === 30)!;
  i30.updated_at = new Date(latest + 2 * 3600_000).toISOString(); // a fresh status update on #30 brings its owner back
  const a = of(mapActivity(d, latest + 2 * 3600_000 + 60_000));
  assert.deepEqual([a.vehicles.state, a.vehicles.issue], ["working", 30]);
});

test("a new unlabelled report pulls the panel in and Maya to triage", () => {
  const d = real();
  d.issues.unshift({ number: 46, title: "[Bug] Sofa eats my phone", labels: [{ name: "bug" }], body: "", created_at: "2026-12-16T14:58:00Z", updated_at: "2026-12-16T14:58:00Z" });
  const a = of(mapActivity(d, at("2026-12-16T15:00:00Z")));
  for (const k of ["safety", "director", "techlead", "advocate"]) assert.deepEqual([a[k].state, a[k].issue], ["reviewing", 46], k);
  assert.deepEqual([a.producer.state, a.producer.issue, a.producer.stage, a.producer.title], ["working", 46, "triage", "Sofa eats my phone"]);
  assert.equal(states(mapActivity(real(), at("2026-12-16T15:00:00Z"))).producer, "free", "the pinned roadmap itself is not a new report");
});

test("pull requests and closed-looking labels never count as work", () => {
  const d = real();
  d.issues.push({ number: 99, title: "PR", labels: [{ name: "🔨 in progress" }], created_at: "2026-12-16T12:00:00Z", updated_at: "2026-12-16T12:00:00Z", pull_request: {} });
  assert.deepEqual(states(mapActivity(d, at("2026-12-16T13:00:00Z"))), states(mapActivity(real(), at("2026-12-16T13:00:00Z"))));
});
