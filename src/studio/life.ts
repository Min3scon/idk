// Their lives between the real work (pure, no three.js; life.test.ts). The live data says who works (activity.ts);
// this invents the rest. Owners of active work are at their desk or the test wall almost all the time, with human
// moments that are still work: a coffee refill (30 s or less), a stretch, eating at the desk. Now and then one drifts
// off to the kitchen or a window; Maya walks over, names them and their real issue, and they head back. Owners are
// never on the sofa or watching TV. Free members choose for themselves: cook then eat, TV or a game on it, chat at the
// island, water the plants, read, look out of the window, the whiteboard; never everyone in one spot.
import type { Activity, State } from "./activity";
import { DESK_OF, SPOT, SPOTS, type Area } from "./room";
import { BY_KEY, TEAM, type Key } from "./team";
import { clip } from "./activity";

export type Doing =
  | "type" | "triage" | "test" | "meet" | "review" | "coffee" | "stretch" | "eatDesk" | "drift" | "back" | "scold"
  | "cook" | "eat" | "tv" | "game" | "chat" | "water" | "read" | "window" | "board" | "brew";
export interface Plan {
  /** A named spot (room.ts SPOTS), or a free point (Maya walking over to someone). */
  spot?: string; at?: { x: number; z: number; ry: number };
  doing: Doing; secs: number; label: string;
  /** Said as the plan starts. */
  say?: string;
}

const WORK = new Set<State>(["working", "testing", "reviewing", "meeting"]);
/** How free members like to spend time (relative); a little personality each. */
const LIKES: Record<Key, Partial<Record<Doing, number>>> = {
  producer: { board: 3, chat: 2, window: 1 }, director: { window: 3, tv: 2, read: 1 }, techlead: { board: 3, read: 2, cook: 1 },
  safety: { read: 3, water: 2, cook: 1 }, advocate: { chat: 3, tv: 2, game: 1 }, vehicles: { game: 3, cook: 2, tv: 1 },
  ai: { tv: 2, chat: 2, cook: 1 }, combat: { game: 3, window: 1 }, world: { cook: 3, board: 1 }, network: { game: 3, tv: 2 },
  art: { water: 3, window: 2, read: 1 }, perf: { water: 2, read: 2, cook: 2 }, qa: { chat: 2, tv: 2, cook: 1 }, release: { brew: 3, chat: 2, window: 1 },
};
const BASE: Partial<Record<Doing, number>> = { cook: 2, tv: 2, game: 1, chat: 2, water: 1.5, read: 1.5, window: 1.5, board: 1, brew: 1 };
/** At most this many in an area at once (spots reserved or being walked to). */
const CAP: Partial<Record<Area, number>> = { sofa: 3, lounge: 1, dine: 3, window: 2, board: 2, plant: 2 };
const LOUNGE = new Set<Area>(["sofa", "lounge"]);

const LABEL: Record<Doing, string> = {
  type: "at their desk", triage: "at their desk", test: "at the test wall", meet: "at the meeting table", review: "at the meeting table",
  coffee: "coffee refill", stretch: "stretching", eatDesk: "eating at their desk", drift: "wandered off", back: "heading back to their desk",
  scold: "telling someone off", cook: "cooking", eat: "eating", tv: "watching TV", game: "playing a game on the TV",
  chat: "chatting in the kitchen", water: "watering the plants", read: "reading", window: "looking out of the window",
  board: "at the whiteboard", brew: "making a coffee",
};

const GO: Partial<Record<Doing, string>> = {
  type: "heading to their desk", triage: "heading to their desk", test: "heading to the test wall", meet: "heading to the meeting room",
  review: "heading to the meeting room", cook: "going to cook", eat: "taking their food to sit down", tv: "going to watch TV",
  game: "going to play a game on the TV", chat: "going for a chat", read: "going to read", window: "going to the window",
  board: "going to the whiteboard", brew: "going to make a coffee",
};

export const between = (rand: () => number, a: number, b: number) => a + (b - a) * rand();

export class Life {
  readonly acts = new Map<Key, Activity>();
  private queue = new Map<Key, Plan[]>();
  readonly current = new Map<Key, Plan>();
  /** spot id -> who has it (standing there, sitting there, or on the way). */
  readonly holds = new Map<string, Key>();
  private nextBreak = new Map<Key, number>();
  private last = new Map<Key, Doing>();
  /** The owner who wandered off, and since when (s). */
  drifter: { key: Key; since: number; called: boolean } | null = null;
  private driftAt = -1e9;
  /** Who should drop what they're doing now (the scene stands them up and asks next()). */
  readonly interrupts = new Set<Key>();
  /** Lines to say: [who, text, after this many seconds]. */
  readonly sayings: [Key, string, number][] = [];

  constructor(private rand: () => number = Math.random) {
    for (const t of TEAM) { this.acts.set(t.key, { key: t.key, state: "free" }); this.interrupts.add(t.key); }
  }

  /** New live data. Anyone whose real job changed drops what they're doing (plate down, stove off) and goes. */
  setActivity(list: Activity[], now: number) {
    for (const a of list) {
      const old = this.acts.get(a.key);
      this.acts.set(a.key, a);
      if (!old || old.state !== a.state || old.issue !== a.issue) {
        this.queue.delete(a.key);
        this.interrupts.add(a.key);
        if (WORK.has(a.state)) this.nextBreak.set(a.key, now + between(this.rand, 60, 200));
        if (this.drifter?.key === a.key) this.drifter = null;
      }
    }
  }

  /** The spot a member works at: their desk (or the spare, or any idle desk), Ruth at the test wall. */
  private home(k: Key, a: Activity): string {
    if (a.state === "meeting" || a.state === "reviewing") return this.free("meet", k, a.state === "meeting" && k === "producer" ? ["meetE"] : []) ?? "window2";
    if (a.state === "testing") {
      const t = this.free("test", k, k === "qa" ? ["test0"] : []);
      if (t) return t;
    }
    const own = DESK_OF.indexOf(k);
    if (own >= 0) return `desk${own}`;
    const spare = DESK_OF.map((_, i) => `desk${i}`).find((id) => { const h = this.holds.get(id), w = DESK_OF[Number(id.slice(4))]; return (!h || h === k) && (w === "spare" || !WORK.has(this.acts.get(w as Key)!.state)); });
    return spare ?? "test3";
  }

  /** A free spot in an area (the preferred ids first), or undefined. Keeps the one you already hold. */
  private free(area: Area, k: Key, prefer: string[] = []): string | undefined {
    const mine = [...this.holds].find(([id, who]) => who === k && SPOT.get(id)?.area === area)?.[0];
    if (mine) return mine;
    const ids = [...prefer, ...SPOTS.filter((s) => s.area === area).map((s) => s.id)];
    return ids.find((id) => !this.holds.has(id));
  }
  private count(pred: (a: Area) => boolean, except: Key) {
    let n = 0;
    for (const [id, who] of this.holds) if (who !== except && pred(SPOT.get(id)!.area)) n++;
    return n;
  }
  private hold(k: Key, spot: string | undefined) {
    for (const [id, who] of [...this.holds]) if (who === k && id !== spot) this.holds.delete(id);
    if (spot) this.holds.set(spot, k);
  }
  private plan(doing: Doing, secs: number, spot?: string, label = LABEL[doing]): Plan { return { spot, doing, secs, label }; }

  /** What k does next (the scene calls this when the last plan is done, or after an interrupt). */
  next(k: Key, now: number): Plan {
    this.interrupts.delete(k);
    let p = this.queue.get(k)?.shift();
    if (p?.spot) { // a queued spot taken meanwhile (or the lounge filled up): another like it, the table, the island, else choose again
      const area = SPOT.get(p.spot)!.area, full = LOUNGE.has(area) && this.count((x) => LOUNGE.has(x), k) >= 3;
      const alt = !full && (this.holds.get(p.spot) ?? k) === k ? p.spot : (!full && this.free(area, k)) || (p.doing === "eat" ? this.free("dine", k) ?? this.free("chat", k) : undefined);
      p = alt ? { ...p, spot: alt } : undefined;
    }
    p ??= this.choose(k, now);
    this.current.set(k, p);
    this.last.set(k, p.doing);
    this.hold(k, p.spot);
    return p;
  }

  private choose(k: Key, now: number): Plan {
    const a = this.acts.get(k)!, r = this.rand;
    if (a.state === "meeting") return this.plan("meet", between(r, 20, 40), this.home(k, a));
    if (a.state === "reviewing") return this.plan("review", between(r, 20, 40), this.home(k, a));
    if (a.state === "working" || a.state === "testing") {
      const home = this.home(k, a), atWall = home.startsWith("test"), doing: Doing = a.stage === "triage" ? "triage" : atWall || a.state === "testing" ? "test" : "type";
      const work = () => this.plan(doing, between(r, 20, 40), home, doing === "test" && !atWall ? "testing at their desk" : LABEL[doing]);
      if (now < (this.nextBreak.get(k) ?? 0) || this.last.get(k) !== doing) return work();
      this.nextBreak.set(k, now + between(r, 120, 300));
      const x = r();
      // now and then one owner drifts off (one at a time, at most every 4 min); Maya will come and get them
      if (x < 0.12 && !this.drifter && now - this.driftAt > 240 && k !== "producer") {
        const spot = this.free(r() < 0.6 ? "chat" : "window", k);
        if (spot) {
          this.driftAt = now;
          this.drifter = { key: k, since: now, called: false };
          return this.plan("drift", between(r, 35, 50), spot, SPOT.get(spot)!.area === "chat" ? "wandered off to the kitchen" : "wandered off to the window");
        }
      }
      const coffee = !this.holds.has("coffee") && x < 0.5;
      this.queue.set(k, [work()]);
      if (coffee) return this.plan("coffee", 5, "coffee");
      return x < 0.75 || atWall ? this.plan("stretch", 5, home) : this.plan("eatDesk", between(r, 15, 25), home);
    }
    return this.life(k);
  }

  /** A free member picks something to do: liked things more, never the same twice running, never a full area. */
  private life(k: Key): Plan {
    const r = this.rand, last = this.last.get(k);
    const lounge = this.count((x) => LOUNGE.has(x), k);
    const options: [Doing, number, string][] = [];
    const add = (d: Doing, area: Area, prefer: string[] = []) => {
      if (d === last) return;
      const cap = CAP[area];
      if (cap !== undefined && this.count((x) => x === area, k) >= cap) return;
      if (LOUNGE.has(area) && lounge >= 3) return;
      if (d === "game" && [...this.current].some(([w, p]) => w !== k && p.doing === "game")) return;
      const spot = this.free(area, k, prefer);
      if (spot) options.push([d, (BASE[d] ?? 1) + (LIKES[k][d] ?? 0), spot]);
    };
    add("cook", "stove");
    add("tv", "sofa", ["sofa1", "sofa0", "sofa2"]);
    add("game", "sofa", ["sofa1"]);
    add("chat", "chat");
    add("water", "plant");
    add("read", r() < 0.5 ? "read" : "lounge");
    add("window", "window");
    add("board", "board");
    add("brew", "coffee");
    if (!options.length) { // everywhere popular is full: any open spot by a window, a plant or the whiteboard
      const s = SPOTS.find((s) => (s.area === "window" || s.area === "plant" || s.area === "board") && !this.holds.has(s.id))!;
      return this.plan(s.area === "plant" ? "water" : s.area === "board" ? "board" : "window", between(r, 30, 60), s.id);
    }
    let x = r() * options.reduce((s, o) => s + o[1], 0);
    const [d, , spot] = options.find((o) => (x -= o[1]) < 0) ?? options[options.length - 1];
    switch (d) {
      case "cook": { // stir and chop at the stove, then sit down to eat it: at the table, or on the sofa if there's room
        const eatAt = (lounge < 2 && r() < 0.4 && this.free("sofa", k)) || this.free("dine", k) || this.free("chat", k);
        this.queue.set(k, eatAt ? [this.plan("eat", between(r, 30, 50), eatAt)] : []);
        return this.plan("cook", between(r, 25, 40), spot);
      }
      case "water": {
        const more = SPOTS.filter((s) => s.area === "plant" && s.id !== spot && !this.holds.has(s.id)).sort(() => r() - 0.5).slice(0, Math.floor(r() * 2));
        this.queue.set(k, more.map((s) => this.plan("water", 7, s.id)));
        return this.plan("water", 7, spot);
      }
      case "brew": return this.plan("brew", 8, spot);
      case "tv": case "game": return this.plan(d, between(r, 60, 120), spot);
      default: return this.plan(d, between(r, 35, 80), spot);
    }
  }

  /** Each frame-ish: after 25 s of drifting, Maya (if she's free to) walks over. Returns her plan, or null. */
  watch(now: number, near: (k: Key) => { x: number; z: number; ry: number } | null): void {
    const d = this.drifter;
    if (!d || d.called || now - d.since < 25) return;
    const maya = this.acts.get("producer")!, at = near(d.key);
    if (WORK.has(maya.state) || !at) return; // busy herself: they come back on their own
    d.called = true;
    const a = this.acts.get(d.key)!, first = BY_KEY.get(d.key)!.first, t = clip(a.title ?? "", 28), lines = [
      `${first}, "${t}" won't fix itself!`, `${first}! #${a.issue} misses you.`, `Back to #${a.issue}, ${first}. Players are waiting!`,
    ];
    this.queue.set("producer", [{ at, doing: "scold", secs: 4, label: `getting ${first} back to work`, say: lines[Math.floor(this.rand() * lines.length)].slice(0, 60) }]);
    this.interrupts.add("producer");
  }

  /** The scene calls this when someone starts doing their plan at its spot. */
  arrived(k: Key, p: Plan) {
    if (p.say) this.sayings.push([k, p.say, 0]);
    if (p.doing === "scold" && this.drifter) {
      const d = this.drifter.key, a = this.acts.get(d)!;
      this.drifter = null;
      if (a.state !== "working" && a.state !== "testing") return;
      this.sayings.push([d, ["On it!", "Going, going!", "Just one more sip!"][Math.floor(this.rand() * 3)], 1.6]);
      this.queue.set(d, [this.plan("back", 0, this.home(d, a))]);
      this.interrupts.add(d);
    }
  }

  /** The side list's line: the real job first, then what you can see them doing (walking says where to). */
  line(k: Key, walking: boolean): string {
    const a = this.acts.get(k)!, p = this.current.get(k);
    const job = a.state === "free" ? "Free" : a.state === "meeting" ? `In a meeting: #${a.issue}` : a.state === "reviewing" ? `Reviewing #${a.issue}` : `Working on #${a.issue}: ${a.stage}`;
    const what = !p ? "" : walking ? GO[p.doing] ?? p.label : p.label;
    return a.state === "free" ? `Free: ${what || "taking it easy"}` : what && !/at their desk|at the test wall|at the meeting table/.test(what) ? `${job} (${what})` : job;
  }
}
