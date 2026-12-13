// The story on the client (ticket ST1; host side shared/room/story.ts, data shared/story.ts): the goal panel
// (CHAPTER n and the mission, a crew mission's parts), the GPS pin on the mission, the reason as a phone text and a
// subtitle, a ding when a mission is done (naming who did it), the story's scenes between chapters (cutscene.ts) with
// the crew skip vote, the chapter card, the recap card for anyone who joins a story already going, E at story spots
// (the vault, the Owner, Sal's office) and the phone's Story app. Z21: each mission is a GTA Online style job: the Story
// app shows its card (goal, pay, solo or with crew) and starts, joins or quits it; crewmates get an invite toast. The
// goal panel, the pin, the reason text and the chapter's scene are only for the job crew: free roamers just get a small
// "new job" toast.
import { SHARK_OFFICE, DEBT_RANGE } from "../../../shared/room/economy";
import { CAT_STOOL, CHAPTERS, FREE_PLAY, goalsOf, jobPay, missionAt, NANA, SAL, CHAD, VELOURS, type Goal, type P2 } from "../../../shared/story";
import type { StoryPublic } from "../../../shared/room/story";
import { VAULT } from "../../../shared/layout";
import { RV_ID } from "../../../shared/rv";
import { PLACES } from "../../../shared/town";
import { AGENCY_BUILDING, LISTING_BY } from "../../../shared/homes";
import { DOORS } from "../../../shared/interiors/index";
import { feed, getWaypoint, setGoal, setWaypoint, subtitle } from "../../hud/hud";
import { phone, storyHooks, type ThreadKind } from "../../hud/phone";
import { playSound } from "../../ui/sounds";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { filmOn, playScene, stopScene } from "./cutscene";
import { interactHooks } from "./interact";
import "../../cutscene/film.css";

let ctx: GameCtx;
/** "ch.m.count" on the goal panel; undefined until the first state after a welcome. */
let shown: string | undefined;
let shownKey = "";
/** Joined a story that was already going (no intro film): the recap card instead of chapter 1's. */
let late = false;
/** The connection whose welcome we last took in (a second welcome on it is a host move, not a join). */
let welcomedOn: unknown = null;
/** A late joiner's recap card is on its way: it carries CO1's catch-up lines (crew.ts fills `lines`), one card not two (Z10). */
let lateCard = false;
export const lateRecapCard = () => lateCard;
export const recapHooks = { lines: (): string[] => [] };
let pin: P2 | null = null;
let pinAt = 0;
let cutAt = -1, inScene = false;
/** The job (ch.m) whose reason text I've had; a crewmate's job I was invited to and haven't joined. */
let briefed = "", invited = false;
/** Cards and texts held back while a film or a scene plays. */
const queue: (() => void)[] = [];
let card: HTMLElement | null = null, cardUntil = 0;
/** The last line's subtitle stays up until then: the next queued text waits for it. */
let holdUntil = 0;
const TRACK_KEY = "hm-story-track";
/** Off = no goal panel and no pin (phone > Story turns it back on). */
let tracked = localStorage.getItem(TRACK_KEY) !== "0";

const KIND: Record<string, ThreadKind> = { [SAL]: "shark", [NANA]: "crew", [CHAD]: "other", [VELOURS]: "other" };
const money = (n: number) => `$${n.toLocaleString("en-US")}`;
const near = (o: P2, r: number) => Math.hypot(o.x - ctx.me.x, o.z - ctx.me.z) <= r;

function text(who: string, line: string) {
  phone.messages.push({ from: who, text: line, kind: KIND[who] ?? "other" });
  const ms = Math.min(9000, 2500 + line.length * 45);
  subtitle(who, line, ms);
  holdUntil = performance.now() + Math.min(6000, ms);
}

function showCard(small: string, big: string, body = "", ms = 5200, more: string[] = []) {
  if (!card) { card = document.createElement("div"); card.className = "hm-story-card"; ctx.uiRoot.append(card); }
  card.innerHTML = "";
  const add = (tag: string, t: string) => { const e = document.createElement(tag); e.textContent = t; card!.append(e); };
  add("small", small); add("h2", big); if (body) add("p", body);
  if (more.length) add("p", more.join(" · "));
  card.classList.add("on");
  cardUntil = performance.now() + ms;
  playSound("bigwin");
}

/** Where the GPS should point for this goal right now (null = nowhere in particular). */
function target(ms: Pick<Goal, "at">): P2 | null {
  const at = ms.at, me = ctx.me;
  if (!at) return null;
  if (typeof at === "object") return at;
  const st = ctx.net.state;
  const nearest = (list: P2[]) => { let b: P2 | null = null, bd = Infinity; for (const p of list) { const d = Math.hypot(p.x - me.x, p.z - me.z); if (d < bd) { bd = d; b = p; } } return b; };
  const homes = Object.keys(st.homes?.owned ?? {}).map((id) => LISTING_BY.get(id)?.door).filter((d) => !!d) as P2[];
  const rover = () => { const rv = ctx.world.vehicles.carObject(RV_ID); return rv ? { x: rv.position.x, z: rv.position.z } : null; };
  switch (at) {
    case "rover": return rover();
    case "brew": return nearest(homes) ?? rover();
    case "home": return nearest(homes) ?? DOORS[AGENCY_BUILDING] ?? null;
    case "agency": return DOORS[AGENCY_BUILDING] ?? null;
    case "shop": return nearest(PLACES.filter((p) => p.kind === "convenience").map((p) => p.door));
    case "order": return nearest(st.potions?.orders ?? []);
  }
  return null;
}

/** I'm in the job that's running. */
const inJob = (st: StoryPublic | undefined) => !!st?.job?.crew.includes(ctx.net.myId);
const nameOf = (id: string) => ctx.net.state.players.find((p) => p.id === id)?.name ?? "A crewmate";
const payText = (ch: number) => `${money(jobPay(ch, 1))} each (${money(jobPay(ch, 2))} with crew)`;

/** Where the story points now: the first unfinished goal of my job (nothing when I'm not in one). */
function storyTarget(st: StoryPublic | undefined): P2 | null {
  if (!st || !tracked || !inJob(st) || st.cut) return null;
  const ms = missionAt(st.ch, st.m);
  if (!ms) return null;
  const k = goalsOf(ms).findIndex((_, i) => (st.count[i] ?? 0) < (st.need[i] ?? 1));
  return target(ms.parts?.[k] ?? ms) ?? target(ms);
}

/** Pin the story (unless you've set a waypoint of your own). */
function repin(st: StoryPublic | undefined) {
  const mine = getWaypoint();
  if (mine && mine !== pin) return;
  const next = storyTarget(st);
  if (next === pin || (next && pin && next.x === pin.x && next.z === pin.z)) return;
  pin = next;
  if (pin || mine) setWaypoint(pin);
}

/** "(2/3)", "($400 / $1,000)", or nothing for a one-off. */
const prog = (g: Goal, count: number, need: number) => (need > 1 ? (g.ev === "pay_sal" ? ` (${money(count)} / ${money(need)})` : ` (${count}/${need})`) : "");

/** The goal panel, for the job crew only: a crew mission's parts with their roles, or the one-step mission. */
function goal(st: StoryPublic) {
  const ms = missionAt(st.ch, st.m), c = CHAPTERS[st.ch - 1];
  if (!tracked || !inJob(st) || st.cut || !ms || !c) return setGoal(null);
  const head = `CHAPTER ${st.ch} · ${st.m + 1}/${c.missions.length}`;
  if (!ms.parts) return setGoal({ n: st.m + 1, of: c.missions.length, head, text: ms.title + prog(ms as Goal, st.count[0] ?? 0, st.need[0] ?? 1), key: ms.key, hint: ms.hint }, false);
  const parts = ms.parts.map((p, i) => { const done = (st.count[i] ?? 0) >= (st.need[i] ?? 1); return `${done ? "✓" : "•"} ${p.role ? p.role[0].toUpperCase() + p.role.slice(1) + ": " : ""}${p.title}${done ? "" : prog(p, st.count[i] ?? 0, st.need[i] ?? 1)}`; });
  setGoal({ n: st.m + 1, of: c.missions.length, head: head + " · CREW JOB", text: ms.title, key: ms.key, hint: parts.join("\n") }, false);
}

function setTracked(on: boolean) {
  tracked = on;
  localStorage.setItem(TRACK_KEY, on ? "1" : "0");
  const st = ctx.net?.state.story;
  if (st) goal(st);
  if (!on && pin && getWaypoint() === pin) setWaypoint(null);
  pin = null;
  repin(st);
}

/** The state changed: update the panel; a new job gets a small toast; joining one brings its card and reason. */
function onStory() {
  const st = ctx.net.state.story;
  if (!st || ctx.net.state.phase !== "playing") return;
  const mine = inJob(st), key = `${st.ch}.${st.m}.${st.pending ?? ""}`, full = `${key}.${st.count.join(",")}.${mine}.${!!st.cut}`;
  if (!st.job || mine) invited = false;
  if (full === shown) return;
  const first = shown === undefined, moved = key !== shownKey;
  const ticked = !first && !moved && mine && shown!.split(".")[3] !== st.count.join(",");
  shown = full;
  goal(st);
  pin = null;
  repin(st);
  if (ticked) playSound("coin");
  const ms = missionAt(st.ch, st.m), c = CHAPTERS[st.ch - 1];
  if (moved) {
    shownKey = key;
    if (first && late) {
      lateCard = true;
      queue.push(() => showCard("Previously on House Money", st.ch >= FREE_PLAY ? "Free play" : `Chapter ${st.ch}: ${c!.title}`,
        [...CHAPTERS.slice(0, st.ch - 1).map((x) => x.recap), ...(ms ? [`Next job: ${ms.title} (phone > Story).`] : [])].join(" "), 9000, recapHooks.lines()));
    } else if (ms || st.pending) {
      const what = ms ? `${ms.title} · ${payText(st.ch)}` : "The finale scene is ready";
      queue.push(() => ctx.toast(`${first ? "Job available" : "New job"}: ${what}. Phone (P) > Story to start it.`));
    }
  }
  // In the job and past its scene: the chapter card (first job of a chapter) and the reason, once per job.
  if (mine && !st.cut && ms && briefed !== key) {
    briefed = key;
    if (st.m === 0 && c && !first) queue.push(() => showCard(`Chapter ${st.ch}`, c.title, `${c.where} · starring ${crewNames()}`));
    queue.push(() => text(ms.from, ms.text));
  }
}

/** The host started or ended a scene. */
function onCut() {
  const st = ctx.net.state.story, cut = inJob(st) ? st!.cut : null; // the job crew watches; free roamers never see it
  if (cut && cut.at !== cutAt && !filmOn()) {
    cutAt = cut.at;
    inScene = true;
    ctx.modalOpen = true;
    ctx.input.reset();
    playScene(cut.id, Math.max(0, (ctx.net.serverNow() - cut.at) / 1000), {
      votes: () => { const c = ctx.net.state.story?.cut; return c ? [c.votes, c.need] : [0, 1]; },
      vote: () => ctx.net.send({ t: "story_skip", on: true }),
    }, () => { inScene = false; ctx.modalOpen = false; });
  } else if (!cut && inScene) stopScene();
}

const crewNames = () => {
  const job = ctx.net.state.story?.job;
  const n = ctx.net.state.players.filter((p) => p.connected && (!job || job.crew.includes(p.id))).map((p) => p.name);
  return n.length > 1 ? `${n.slice(0, -1).join(", ")} & ${n[n.length - 1]}` : n[0] ?? "you";
};

/** E at a story spot: offered through interact.ts's hook when nothing else (homes' garage) wants it. */
function spots() {
  if (interactHooks.first || ctx.modalOpen || ctx.myCarId()) return;
  const net = ctx.net, st = net.state.story, ms = st && inJob(st) && !st.cut ? missionAt(st.ch, st.m) : null;
  const wants = (ev: Goal["ev"]) => !!ms && goalsOf(ms).some((g, i) => g.ev === ev && (st!.count[i] ?? 0) < (st!.need[i] ?? 1));
  if (wants("vault") && near({ x: VAULT.x, z: VAULT.z + 1 }, 3)) interactHooks.first = { label: "Crack the Owner's vault", use: () => net.send({ t: "story_act", id: "vault" }) };
  else if (wants("cat") && near(CAT_STOOL, 3)) interactHooks.first = { label: "Face the Owner", use: () => net.send({ t: "story_act", id: "cat" }) };
  else if (net.state.debt > 0 && near(SHARK_OFFICE, DEBT_RANGE - 0.5)) {
    const cash = net.state.players.find((p) => p.id === net.myId)?.cash ?? 0, pay = Math.min(cash, net.state.debt, 1000);
    if (pay > 0) interactHooks.first = { label: `Pay Sal ${money(pay)}`, use: () => net.send({ t: "pay_debt", amount: pay }) };
  }
}

export const storySystem: System = {
  name: "story",
  init(c) {
    ctx = c;
    // phone > Story
    Object.assign(storyHooks, {
      tracked: () => tracked,
      setTracked,
      invited: () => invited,
      act: (what: "start" | "join" | "quit") => ctx.net.send({ t: `story_${what}` }),
      info: () => {
        const st = ctx.net?.state.story;
        if (!st) return null;
        const ms = missionAt(st.ch, st.m), c = CHAPTERS[st.ch - 1], mine = inJob(st);
        const lines = ms ? goalsOf(ms).map((g, i) => `${(st.count[i] ?? 0) >= (st.need[i] ?? 1) ? "✓" : "•"} ${g.role ? g.role + ": " : ""}${g.title}${prog(g, st.count[i] ?? 0, st.need[i] ?? 1)}`)
          : st.pending ? ["The story is done. Watch the finale scene with whoever wants to."] : ["The story is done. The city is yours."];
        if (ms) lines.push(`Pays ${payText(st.ch)} · solo or with crew`);
        if (st.pending && ms) lines.push("Starts with the chapter's scene (skippable)");
        const act = !ms && !st.pending ? null : mine ? "quit" : st.job ? "join" : "start";
        const label = act === "quit" ? "Quit job" : act === "join" ? `Join ${nameOf(st.job!.leader)}'s job` : ms ? "Start job" : "Watch the finale";
        return { title: c ? `Chapter ${st.ch}: ${c.title}` : "Free play", mission: ms?.title ?? (st.pending ? "The finale" : ""), lines, act, label, mine };
      },
      gps: () => { const p = storyTarget(ctx.net?.state.story); if (p) setWaypoint(p); },
    });
  },
  onMessage(m) {
    if (m.t === "welcome") {
      // A second welcome on the same connection is a host move or reconnect: the crew was here all along, so no
      // newcomer cards or lines (Z15); only this page's first welcome (a new joiner or a reload) is "late".
      if (welcomedOn !== ctx.net) { welcomedOn = ctx.net; shown = undefined; shownKey = ""; late = m.state.phase === "playing"; lateCard = false; queue.length = 0; }
      cutAt = m.state.story?.cut?.at ?? -1;
      onStory();
    }
    else if (m.t === "state") { onStory(); onCut(); }
    else if (m.t === "story" && m.ev === "done") {
      feed(`Job complete: ${m.title}${m.who.length ? ` (${m.who.join(", ")})` : ""}${m.pay ? `, ${money(m.pay)} each` : ""}`, "money");
      if (inJob(ctx.net.state.story)) playSound("bigwin");
    } else if (m.t === "story" && m.ev === "invite") {
      invited = true;
      ctx.toast(`${m.by} started a job: ${m.title}. Join: phone (P) > Story. Or ignore it.`);
    } else if (m.t === "story") text(m.who, m.text);
  },
  update(_dt, now) {
    if (!ctx.net || ctx.net.state.phase !== "playing") return;
    if (shown === undefined) onStory();
    if (card && cardUntil && now > cardUntil) { card.classList.remove("on"); cardUntil = 0; }
    if (queue.length && !filmOn() && !ctx.modalOpen && performance.now() > holdUntil) queue.shift()!();
    if (now - pinAt > 1000) { pinAt = now; repin(ctx.net.state.story); }
    spots();
  },
};

/** Debug (__ll): jump the story (host only, the host checks). */
export const storyJump = (ch: number, m = 0) => ctx.net.send({ t: "story_jump", ch, m });
