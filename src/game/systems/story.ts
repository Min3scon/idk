// The story on the client (ticket ST1; host side shared/room/story.ts, data shared/story.ts): the goal panel
// (CHAPTER n and the mission), the GPS pin on the mission, the reason as a phone text and a subtitle, a ding when a
// mission is done, the story's scenes between chapters (cutscene.ts) with the crew skip vote, the chapter card,
// the recap card for anyone who joins a story already going, and E at story spots (the vault, the Owner, Sal's office).
import { SHARK_OFFICE, DEBT_RANGE } from "../../../shared/room/economy";
import { CAT_STOOL, CHAPTERS, FREE_PLAY, missionAt, NANA, SAL, CHAD, VELOURS, type Mission, type P2 } from "../../../shared/story";
import { VAULT } from "../../../shared/layout";
import { RV_ID } from "../../../shared/rv";
import { PLACES } from "../../../shared/town";
import { AGENCY_BUILDING, LISTING_BY } from "../../../shared/homes";
import { DOORS } from "../../../shared/interiors/index";
import { feed, getWaypoint, setGoal, setWaypoint, subtitle } from "../../hud/hud";
import { phone, type ThreadKind } from "../../hud/phone";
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
let pin: P2 | null = null;
let pinAt = 0;
let cutAt = -1, inScene = false;
/** Cards and texts held back while a film or a scene plays. */
const queue: (() => void)[] = [];
let card: HTMLElement | null = null, cardUntil = 0;
/** The last line's subtitle stays up until then: the next queued text waits for it. */
let holdUntil = 0;

const KIND: Record<string, ThreadKind> = { [SAL]: "shark", [NANA]: "crew", [CHAD]: "other", [VELOURS]: "other" };
const money = (n: number) => `$${n.toLocaleString("en-US")}`;
const near = (o: P2, r: number) => Math.hypot(o.x - ctx.me.x, o.z - ctx.me.z) <= r;

function text(who: string, line: string) {
  phone.messages.push({ from: who, text: line, kind: KIND[who] ?? "other" });
  const ms = Math.min(9000, 2500 + line.length * 45);
  subtitle(who, line, ms);
  holdUntil = performance.now() + Math.min(6000, ms);
}

function showCard(small: string, big: string, body = "", ms = 5200) {
  if (!card) { card = document.createElement("div"); card.className = "hm-story-card"; ctx.uiRoot.append(card); }
  card.innerHTML = "";
  const add = (tag: string, t: string) => { const e = document.createElement(tag); e.textContent = t; card!.append(e); };
  add("small", small); add("h2", big); if (body) add("p", body);
  card.classList.add("on");
  cardUntil = performance.now() + ms;
  playSound("bigwin");
}

/** Where the GPS should point for this mission right now (null = nowhere in particular). */
function target(ms: Mission): P2 | null {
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

/** Pin the mission (unless you've set a waypoint of your own). */
function repin(ms: Mission | null) {
  const mine = getWaypoint();
  if (mine && mine !== pin) return;
  const next = ms ? target(ms) : null;
  if (next === pin || (next && pin && next.x === pin.x && next.z === pin.z)) return;
  pin = next;
  if (pin || mine) setWaypoint(pin);
}

function goal(ch: number, m: number, count: number, need: number) {
  const ms = missionAt(ch, m), c = CHAPTERS[ch - 1];
  if (!ms || !c) return setGoal(null);
  const prog = need > 1 ? (ms.ev === "pay_sal" ? ` (${money(count)} / ${money(need)})` : ` (${count}/${need})`) : "";
  setGoal({ n: m + 1, of: c.missions.length, head: `CHAPTER ${ch} · ${m + 1}/${c.missions.length}`, text: ms.title + prog, key: ms.key, hint: ms.hint }, false);
}

/** The state changed: update the panel; a new mission gets its ding, card and reason. */
function onStory() {
  const st = ctx.net.state.story;
  if (!st || ctx.net.state.phase !== "playing") return;
  const key = `${st.ch}.${st.m}`, full = `${key}.${st.count}`;
  if (full === shown) return;
  const first = shown === undefined, moved = key !== shownKey;
  shown = full;
  goal(st.ch, st.m, st.count, st.need);
  if (!moved) return void playSound("coin");
  const was = shownKey.split(".").map(Number);
  shownKey = key;
  const ms = missionAt(st.ch, st.m), c = CHAPTERS[st.ch - 1];
  if (!first) {
    const prev = missionAt(was[0], was[1]);
    if (prev) { feed(`Mission complete: ${prev.title}`, "money"); playSound("bigwin"); }
  }
  pin = null;
  repin(ms);
  if (first && late) {
    if (st.ch === 1 && st.m === 0) queue.push(() => text(SAL, "New face. Your crew owes me money and now so do you. Tick tock."));
    else queue.push(() => showCard("Previously on House Money", st.ch >= FREE_PLAY ? "Free play" : `Chapter ${st.ch}: ${c!.title}`,
      [...CHAPTERS.slice(0, st.ch - 1).map((x) => x.recap), ...(ms ? [`Now: ${ms.title}.`] : [])].join(" "), 9000));
  } else if (st.m === 0 && c && (first || was[0] !== st.ch)) queue.push(() => showCard(`Chapter ${st.ch}`, c.title, c.where));
  if (ms && !(first && late)) queue.push(() => text(ms.from, ms.text));
}

/** The host started or ended a scene. */
function onCut() {
  const cut = ctx.net.state.story?.cut;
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

/** E at a story spot: offered through interact.ts's hook when nothing else (homes' garage) wants it. */
function spots() {
  if (interactHooks.first || ctx.modalOpen || ctx.myCarId()) return;
  const net = ctx.net, st = net.state.story, ev = st ? missionAt(st.ch, st.m)?.ev : undefined;
  if (ev === "vault" && near({ x: VAULT.x, z: VAULT.z + 1 }, 3)) interactHooks.first = { label: "Crack the Owner's vault", use: () => net.send({ t: "story_act", id: "vault" }) };
  else if (ev === "cat" && near(CAT_STOOL, 3)) interactHooks.first = { label: "Face the Owner", use: () => net.send({ t: "story_act", id: "cat" }) };
  else if (net.state.debt > 0 && near(SHARK_OFFICE, DEBT_RANGE - 0.5)) {
    const cash = net.state.players.find((p) => p.id === net.myId)?.cash ?? 0, pay = Math.min(cash, net.state.debt, 1000);
    if (pay > 0) interactHooks.first = { label: `Pay Sal ${money(pay)}`, use: () => net.send({ t: "pay_debt", amount: pay }) };
  }
}

export const storySystem: System = {
  name: "story",
  init(c) { ctx = c; },
  onMessage(m) {
    if (m.t === "welcome") { shown = undefined; shownKey = ""; late = m.state.phase === "playing"; cutAt = m.state.story?.cut?.at ?? -1; queue.length = 0; onStory(); }
    else if (m.t === "state") { onStory(); onCut(); }
    else if (m.t === "story") text(m.who, m.text);
  },
  update(_dt, now) {
    if (!ctx.net || ctx.net.state.phase !== "playing") return;
    if (shown === undefined) onStory();
    if (card && cardUntil && now > cardUntil) { card.classList.remove("on"); cardUntil = 0; }
    if (queue.length && !filmOn() && !ctx.modalOpen && performance.now() > holdUntil) queue.shift()!();
    if (now - pinAt > 1000) { pinAt = now; const st = ctx.net.state.story; repin(st ? missionAt(st.ch, st.m) : null); }
    spots();
  },
};

/** Debug (__ll): jump the story (host only, the host checks). */
export const storyJump = (ch: number, m = 0) => ctx.net.send({ t: "story_jump", ch, m });
