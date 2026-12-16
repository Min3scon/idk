// The Studio (dev/index.html): the House Money dev team, live from GitHub, in a penthouse from the game.
// ?mock=five|meeting|free plays saved data at a fixed time (for checks); ?hour=22 sets the clock; ?debug=1 adds window.__studio.
import "./studio.css";
import { DefaultLoadingManager, Vector3 } from "three";
import { clip, mapActivity, parseRoadmap, ROADMAP, type Activity, type GhData, type GhIssue, type GhComment, type Row } from "./activity";
import { startFeed } from "./data";
import { Life } from "./life";
import { createOrbit } from "./orbit";
import { createPeople, type Person } from "./people";
import { DESK_OF, free } from "./room";
import { ATLAS, drawBoard, drawMeeting, drawMonitor, drawTV, drawTestWall } from "./screens";
import type { Key } from "./team";
import { createUI } from "./ui";
import { createWorld, localHour } from "./world";
import { gate } from "../access/gate";

// The game module checks too, so loading this file directly does not skip the network block.
if (!(await gate())) throw new Error("restricted network");

// The game's models load from "./models/..." (base "./"); this page lives one folder down.
DefaultLoadingManager.setURLModifier((u) => (u.startsWith("./models/") ? new URL(u, new URL("../", location.href)).href : u));

const q = new URLSearchParams(location.search);
const MOCK = q.get("mock"), HOUR = q.get("hour") === null ? null : Number(q.get("hour"));
const MOCK_AT: Record<string, string> = { five: "2026-12-16T12:16:00Z", meeting: "2026-12-16T12:40:00Z", free: "2026-12-16T15:00:00Z" };
let offset = 0, t = 0;
const clock = () => Date.now() + offset;

const canvas = document.createElement("canvas");
canvas.id = "view";
const loading = document.createElement("div");
loading.className = "st-loading"; loading.textContent = "Loading the apartment...";
document.body.append(canvas, loading);

const life = new Life();
let selected: Key | null = null;
let ready = false;
const ui = createUI(document.body, (k) => select(k), () => { if (ready) resize(); });
let data: GhData | null = null, rows: Row[] = [], acts: Activity[] = [];
const seen = new Map<Key, number>();
let firstData = true;

const world = await createWorld(canvas);
const { renderer, scene, camera } = world;
const people = createPeople(scene, life);
loading.remove();

const focusPt = new Vector3();
const orbit = createOrbit(camera, canvas, (x, y) => {
  const p = people.pick(x, y, innerWidth, innerHeight, camera);
  select(p ? p.key : null);
});
function select(k: Key | null) {
  selected = k;
  people.setHot(k);
  ui.select(k);
  orbit.focus(k ? focusPt : null);
}

// ---- live data → who's doing what
function remap() {
  if (!data) return;
  acts = mapActivity(data, clock());
  life.setActivity(acts, t);
  ui.setActs(life.acts);
  // a new real comment: a speech bubble for a few seconds (on load, only ones from the last 15 minutes), staggered
  let delay = 0.5;
  for (const a of acts) {
    if (!a.lastAt || !a.lastSaid) continue;
    const before = seen.get(a.key);
    seen.set(a.key, a.lastAt);
    if (before === a.lastAt || (firstData && clock() - a.lastAt > 15 * 60_000)) continue;
    life.sayings.push([a.key, clip(a.lastSaid, 60), delay]);
    delay += 2.5;
  }
  firstData = false;
}
function onData(d: GhData) {
  data = d;
  const body = d.issues.find((i) => i.number === ROADMAP)?.body ?? d.roadmap ?? "";
  rows = parseRoadmap(body);
  drawBoard(world.board, rows);
  remap();
}
if (MOCK && MOCK_AT[MOCK]) {
  offset = Date.parse(MOCK_AT[MOCK]) - Date.now();
  const [issues, comments] = await Promise.all([import("./fixtures/issues.json"), import("./fixtures/comments.json")]);
  const d: GhData = structuredClone({ issues: issues.default as GhIssue[], comments: comments.default as GhComment[] });
  if (MOCK !== "free") { // Maya's "team meeting in progress" status on #43, ten minutes before the mock time
    const when = new Date(Date.parse(MOCK_AT[MOCK]) - 10 * 60_000).toISOString();
    d.comments.unshift({ issue_url: "https://api.github.com/repos/Min3scon/idk/issues/43", created_at: when, updated_at: when,
      body: "**Status: team meeting in progress**\n\n*— Maya Okafor, Producer · House Money dev team ([AI agents](https://github.com/Min3scon/idk#meet-the-dev-team))*" });
  }
  if (MOCK === "free") for (const i of d.issues) i.labels = i.labels.map((l) => (typeof l === "string" ? l : l.name)).map((n) => (/progress|testing/.test(n) ? "queued" : n));
  onData(d);
} else startFeed(onData, (s) => ui.paused(s.paused, s.at));
setInterval(remap, 30_000); // time moves on: meetings end, reviews close

// ---- screens: redraw only when what they show changes (the TV and test wall animate a few times a second)
let monitorSig = "", meetSig = "", tvAt = 0, wallAt = 0, monAt = 0;
const deskAct = (i: number): Activity | undefined => {
  const pick = (k: Key | "spare" | undefined) => { const a = k && k !== "spare" ? life.acts.get(k) : undefined; return a && (a.state === "working" || a.state === "testing") ? a : undefined; };
  return pick(life.holds.get(`desk${i}`)) ?? pick(DESK_OF[i]);
};
function screens(now: number) {
  if (now - monAt > (world.soft ? 3 : 1)) {
    monAt = now;
    let sig = "";
    for (let i = 0; i < DESK_OF.length; i++) { const a = deskAct(i); sig += a ? `${a.issue}${a.stage};` : "-;"; }
    if (sig !== monitorSig || /\d/.test(sig)) { // working desks scroll their code
      monitorSig = sig;
      for (let i = 0; i < DESK_OF.length; i++) drawMonitor(world.monitors, i, deskAct(i), Math.floor(now));
      for (let i = DESK_OF.length; i < ATLAS.cols * ATLAS.rows; i++) drawMonitor(world.monitors, i, undefined, 0);
      world.monitors.tex.needsUpdate = true;
    }
  }
  if (now - tvAt > (world.soft ? 0.5 : 0.15)) { tvAt = now; drawTV(world.tv, now, people.gaming()); }
  const test = life.acts.get("qa")?.state === "testing" ? life.acts.get("qa") : acts.find((a) => a.state === "testing");
  if (now - wallAt > (test ? 0.4 : 5)) { wallAt = now; drawTestWall(world.testWall, test, now); }
  const meeting = acts.some((a) => a.state === "meeting"), review = acts.find((a) => a.state === "reviewing");
  const sig = meeting ? "m" + rows.length : review ? `r${review.issue}` : "i";
  if (sig !== meetSig) { meetSig = sig; drawMeeting(world.meeting, meeting ? "meeting" : review ? "review" : "idle", review?.issue, review?.title ?? "", rows); }
  world.pan.visible = people.cooking();
}

// ---- Maya: where to stand when she comes over (a free spot about a metre from them, facing them)
const near = (k: Key) => {
  const p = people.byKey.get(k);
  if (!p) return null;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, x = p.x + Math.sin(a) * 1.0, z = p.z + Math.cos(a) * 1.0;
    if (free(x, z)) return { x, z, ry: Math.atan2(p.x - x, p.z - z) };
  }
  return null;
};

// ---- loop
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  // centre the room in the part of the screen the side list leaves clear
  const cover = ui.coverRight();
  camera.setViewOffset(innerWidth, innerHeight, cover / 2, 0, innerWidth, innerHeight);
  orbit.fit((innerWidth - cover) / innerHeight);
}
addEventListener("resize", resize);
ready = true;
resize();

let last = performance.now(), lineAt = 0;
const hour = () => HOUR ?? localHour();
const walking = (p: Person) => p.phase === "walk";
const lineOf = (k: Key) => life.line(k, walking(people.byKey.get(k)!));
function frame(ms: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (ms - last) / 1000);
  last = ms;
  if (document.hidden) return;
  t += dt;
  life.watch(t, near);
  for (let i = life.sayings.length - 1; i >= 0; i--) {
    const s = life.sayings[i];
    s[2] -= dt;
    if (s[2] <= 0) { people.say(s[0], s[1]); life.sayings.splice(i, 1); }
  }
  if (data || t > 6) people.update(dt, t); // first plans wait for the data (or 6 s), so nobody starts by walking across the room
  if (selected) { const p = people.byKey.get(selected)!; focusPt.set(p.x, p.y + (p.seated ? 0.7 : 1.0), p.z); }
  orbit.update(dt);
  world.cutaway(camera.position.x, camera.position.z);
  world.daylight(hour(), t);
  screens(t);
  if (t - lineAt > 0.5) { lineAt = t; ui.lines(lineOf); }
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

if (q.has("debug")) (window as unknown as { __studio: unknown }).__studio = { renderer, life, people, world, select, acts: () => acts };
