// NPC lives (ticket N2, research in docs/research/gta6-npcs.md). Pure rules, no DOM / three: who a person is
// (job, temperament, armed, cash) from a seed and their district, what they wear for the job, what they do by the
// room clock, how they react to what they see (GTA-style: gunfire scatters, fights get filmed, crashes draw a
// crowd), how a carjacked driver or a blocked driver reacts, what they say, and who is inside a building.
// Never unprovoked: nothing here makes anyone attack a player who hasn't hurt, robbed or carjacked them.

import type { Anim, Look } from "../protocol";
import type { District } from "../town";
import type { Interior } from "../interiors";
import type { CrimeKind } from "../room/npcs";

export const JOBS = ["office", "tourist", "surfer", "dock", "retiree", "local", "student", "police", "doctor", "nurse", "chef", "mechanic", "priest", "security", "clerk"] as const;
export type Job = (typeof JOBS)[number];
export const TEMPERS = ["chill", "nervous", "grumpy", "brave", "chatty", "shady"] as const;
export type Temper = (typeof TEMPERS)[number];
export interface Person { job: Job; temper: Temper; armed: boolean; cash: number }
export type Plan = "work" | "commute" | "lunch" | "leisure" | "home";

const STREET_JOBS: Partial<Record<District, Job[]>> = {
  downtown: ["office", "office", "office", "clerk", "security", "local", "tourist", "chef", "student"],
  strip: ["tourist", "tourist", "tourist", "local", "security", "chef", "clerk", "office"],
  casino: ["tourist", "tourist", "local", "security"],
  beach: ["surfer", "surfer", "tourist", "tourist", "local", "student", "retiree"],
  oldtown: ["local", "retiree", "clerk", "chef", "priest", "student", "tourist", "office"],
  suburb: ["retiree", "local", "student", "office", "mechanic", "local"],
  hills: ["retiree", "office", "local", "student"],
  industrial: ["dock", "dock", "mechanic", "mechanic", "security", "local"],
  outskirts: ["local", "local", "mechanic", "dock", "retiree"],
};
const ROUGH = new Set<District>(["industrial", "outskirts"]);

/** mulberry32 from a seed: the same person on every host (neighbouring seeds give unrelated people). */
export function seeded(seed: number) {
  let a = Math.floor(seed) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T>(a: readonly T[], r: number) => a[Math.min(a.length - 1, Math.floor(r * a.length))];

/** Who someone is, from their seed and where they live. About 5% carry a weapon (more at the docks / outskirts and
 *  among the shady, brave and grumpy). */
export function personFor(seed: number, district: District): Person {
  const rng = seeded(seed * 7 + 3);
  const job = pick(STREET_JOBS[district] ?? STREET_JOBS.downtown!, rng());
  const temper = pick(TEMPERS, rng());
  const odds = 0.035 * (ROUGH.has(district) ? 2.5 : 1) * (temper === "shady" || temper === "brave" || temper === "grumpy" ? 1.6 : 0.6);
  return { job, temper, armed: rng() < odds, cash: Math.round(5 + rng() * rng() * 180) };
}

// Uniforms: [top, bottom, topColor, bottomColor, hat?, shoes?, glasses?]
type Uni = [Look["top"], Look["bottom"], string, string, Look["hat"]?, Look["shoes"]?, Look["glasses"]?];
const UNIFORM: Partial<Record<Job, Uni>> = {
  police: ["shirt", "suit", "#26346b", "#26346b", "cap", "boots"],
  doctor: ["shirt", "suit", "#f4f4f4", "#4a6a9a", "none", "dress"],
  nurse: ["tee", "trackies", "#8fe0c0", "#8fe0c0", "none", "sneakers"],
  chef: ["shirt", "trackies", "#f4f4f4", "#3a3742", "none", "boots"],
  mechanic: ["shirt", "jeans", "#4a6a9a", "#4a6a9a", "cap", "boots"],
  office: ["suit", "suit", "#3a3742", "#3a3742", "none", "dress"],
  priest: ["suit", "suit", "#1d1a22", "#1d1a22", "none", "dress"],
  security: ["shirt", "suit", "#3a3742", "#3a3742", "cap", "boots", "shades"],
  clerk: ["tee", "jeans", "#d7263d", "#4a6a9a"],
  dock: ["puffer", "jeans", "#e0772b", "#4a6a9a", "beanie", "boots"],
  tourist: ["shirt", "shorts", "#ff6b8b", "#f4f4f4", "cap", "flipflops", "shades"],
  surfer: ["tank", "shorts", "#2fa79b", "#ffd23f", "none", "flipflops"],
  student: ["hoodie", "jeans", "#6b3fa0", "#4a6a9a", "none", "sneakers"],
};

/** A look dressed for the job (locals and retirees keep their own clothes). */
export function dress(look: Look, job: Job): Look {
  const u = UNIFORM[job];
  if (!u) return job === "retiree" ? { ...look, hair: look.hair === "afro" || look.hair === "mohawk" ? "bald" : look.hair, colors: look.colors ? { ...look.colors, hair: "#e8e2d0" } : look.colors } : look;
  const [top, bottom, tc, bc, hat, shoes, glasses] = u;
  return { ...look, top, bottom, ...(hat ? { hat } : {}), ...(shoes ? { shoes } : {}), ...(glasses ? { glasses } : {}), colors: { skin: look.colors?.skin ?? look.color, top: tc, bottom: bc, ...(look.colors?.hair ? { hair: look.colors.hair } : {}) } };
}

const WORKERS = new Set<Job>(["office", "clerk", "chef", "mechanic", "dock", "security", "priest", "police", "doctor", "nurse"]);
const SHIFTS = new Set<Job>(["doctor", "nurse", "police", "security"]);

/** What someone is up to at this hour of the room clock. */
export function planAt(job: Job, hour: number): Plan {
  if (WORKERS.has(job)) {
    if (SHIFTS.has(job) && (hour >= 22 || hour < 6)) return "work"; // night shift
    if ((hour >= 9 && hour < 12) || (hour >= 13 && hour < 17)) return "work";
    if (hour === 12) return "lunch";
    if ((hour >= 7 && hour < 9) || (hour >= 17 && hour < 19)) return "commute";
    return hour >= 19 && hour < 23 ? "leisure" : "home";
  }
  if (hour >= 9 && hour < 21) return "leisure";
  return (hour >= 7 && hour < 9) || (hour >= 21 && hour < 23) ? "commute" : "home";
}

/** How many people are out on the street at this hour (0..1). */
export const crowdAt = (hour: number) => (hour >= 8 && hour < 20 ? 1 : hour >= 6 && hour < 23 ? 0.6 : 0.25);

export interface Act { act: "phone" | "selfie" | "wait" | "window" | "sit"; anim: Anim; ms: number }
type Menu = [Act["act"], number][];
const OPEN = new Set<District>(["beach", "hills"]);

/** A walker reached the end of a stretch: something to do for a while, or null to keep walking. */
export function nextAct(p: Person, plan: Plan, district: District, rng: () => number): Act | null {
  const keep = plan === "commute" ? 0.85 : plan === "work" ? 0.5 : 0.35;
  if (rng() > 1 - keep) return null;
  const menu: Menu = plan === "work" || plan === "commute" ? [["phone", 0.6], ["wait", 0.4]]
    : OPEN.has(district) || p.job === "surfer" ? [["phone", 0.25], ["selfie", 0.2], ["wait", 0.15], ["sit", 0.4]]
    : plan === "lunch" ? [["sit", 0.4], ["phone", 0.3], ["wait", 0.3]]
    : [["window", 0.35], ["phone", 0.35], ["selfie", 0.1], ["wait", 0.2]];
  let r = rng(), act: Act["act"] = menu[menu.length - 1][0];
  for (const [a, w] of menu) { if (r < w) { act = a; break; } r -= w; }
  const anim: Anim = act === "phone" || act === "selfie" ? "phone" : act === "sit" ? "sit" : "idle";
  const [lo, hi] = act === "sit" ? [15_000, 40_000] : act === "phone" ? [6_000, 16_000] : [3_000, 8_000];
  return { act, anim, ms: lo + rng() * (hi - lo) };
}

export type Reaction = "flee" | "cower" | "film" | "gawk" | "ignore";

/** A bystander dist metres from a crime. Witnesses never attack: only the victim can be provoked (provoked()). */
export function witness(p: Person, kind: CrimeKind, dist: number, rng: () => number): Reaction {
  const r = rng(), nosy = p.temper === "chatty" || p.temper === "shady";
  switch (kind) {
    case "shoot": case "bullet": case "explosion":
      if (dist < 6 && (p.temper === "nervous" || r < 0.5)) return "cower";
      return dist > 20 && nosy && r < 0.3 ? "film" : "flee";
    case "punch": case "rob": case "pickpocket":
      if (p.temper === "nervous") return dist < 4 ? "cower" : "flee";
      return r < (nosy ? 0.6 : 0.4) ? "film" : r < 0.65 ? "gawk" : "flee";
    case "car": return r < 0.45 ? "gawk" : r < 0.75 ? "film" : "flee"; // someone got run over: a crowd gathers
    case "car_theft": case "carjack": case "car_alarm":
      if (p.temper === "nervous") return "flee";
      return r < 0.4 ? "film" : r < 0.65 ? "gawk" : r < 0.85 ? "flee" : "ignore";
    default: return r < 0.5 ? "ignore" : "flee";
  }
}

/** A driver pulled out of their car. call = stands there on the phone to the police, yelling. */
export function jacked(p: Person, rng: () => number): "chase" | "fight" | "cower" | "call" {
  const r = rng();
  switch (p.temper) {
    case "brave": case "shady": return p.armed ? "fight" : "chase";
    case "grumpy": return p.armed && r < 0.5 ? "fight" : r < 0.6 ? "chase" : "call";
    case "nervous": return "cower";
    case "chatty": return r < 0.6 ? "call" : "chase";
    default: return r < 0.25 ? "chase" : "call";
  }
}

/** Hurt or robbed for the count-th time by the same player. draw = pull their weapon (armed only). */
export function provoked(p: Person, kind: CrimeKind, count: number, rng: () => number): "flee" | "cower" | "fight" | "draw" {
  if (p.armed && (count >= 2 || kind === "bullet" || kind === "rob" || kind === "explosion")) return "draw";
  if (p.temper === "nervous") return "cower";
  if (p.temper === "brave" || (p.temper === "grumpy" && count >= 2) || (p.temper === "shady" && rng() < 0.5)) return "fight";
  return "flee";
}

export const HONK_S = 1.2, AROUND_S = 3.5, ANGRY_AROUND_S = 5;
/** A driver stuck behind someone standing in the road for stuckS seconds. Nobody drives through a person (Z15). */
export function blockedDriver(t: Temper, stuckS: number): "wait" | "honk" | "around" {
  if (stuckS < HONK_S) return "wait";
  return stuckS < (t === "grumpy" || t === "shady" ? ANGRY_AROUND_S : AROUND_S) ? "honk" : "around";
}

// Talk lines (what people say when you talk to them) live in ./talk.ts; shouts stay here.
export type Memory = "hurt" | "jacked" | "robbed" | "talked" | null;

/** What they shout when something happens to them or in front of them. */
export const SHOUT = {
  film: ["Oh this is going online.", "Ten thousand likes, easy.", "Are you getting this?!", "Hashtag crime!"],
  gawk: ["Oh my days!", "Is he okay?!", "Someone call an ambulance!", "Did you see that?!"],
  call: ["Hello, police? Someone just took my car!", "Yes, a car thief! They went that way!", "Police! I want to report a THIEF!"],
  chase: ["Come back here with my car!", "Oi! That's MINE!", "Get out of my car!"],
  draw: ["Big mistake, pal.", "That's it. You asked for it.", "Okay. Now I'm angry."],
  honk: ["Move!", "Get out of the road!", "Some of us have places to be!", "Are you lost?!"],
  push: ["I warned you!", "MOVE IT!", "Outta my way!"],
  around: ["Unbelievable.", "Idiot in the road...", "Tsk."],
  abandon: ["Nope! Nope nope nope!", "Keep the car!", "I'm out!"],
  yelp: ["Hey!", "Watch it!", "Excuse YOU.", "Rude!", "Eek!"],
  shoveBack: ["Oh, you wanna go?", "Don't push me!", "Back off, pal!", "Two can play that game!"],
} as const;

/** Shoved in the street: nervous people run, brave and grumpy ones shove back, shady ones might; the rest just yelp. */
export function shovedBy(p: Person, rng: () => number): "yelp" | "flee" | "shove" {
  if (p.temper === "nervous") return "flee";
  if (p.temper === "brave" || p.temper === "grumpy" || (p.temper === "shady" && rng() < 0.5)) return "shove";
  return rng() < 0.6 ? "yelp" : "flee";
}

/** One person placed inside a building, doing what the building is for. y = seat / bed height. */
export interface Occupant { job: Job; x: number; z: number; ry: number; y: number; anim: Anim }

/** Who's inside a building: patients in hospital beds with doctors and nurses, people praying in the chapel with the
 *  priest at the front, office workers at desks, shoppers, drinkers and diners. Furniture tells us where. */
export function interiorCrowd(it: Interior, night: boolean, rng: () => number): Occupant[] {
  const out: Occupant[] = [];
  const at = (job: Job, x: number, z: number, ry: number, anim: Anim, y = 0) => out.push({ job, x, z, ry, y, anim });
  const front = (f: Interior["furniture"][number], d: number) => ({ x: f.x + Math.sin(f.ry) * (f.d / 2 + d), z: f.z + Math.cos(f.ry) * (f.d / 2 + d) });
  const lively = rng() * 0.3 + (night ? 0.3 : 0.6);
  // booth benches and dinette chairs sit 0.7 m either side of the table along its depth; face the table
  const seat = (job: Job, f: Interior["furniture"][number]) => { const k = rng() < 0.5 ? 1 : -1; at(job, f.x + Math.sin(f.ry) * 0.7 * k, f.z + Math.cos(f.ry) * 0.7 * k, k > 0 ? f.ry + Math.PI : f.ry, "sit", 0.45); };
  for (const f of it.furniture) {
    switch (it.kind) {
      case "hospital":
        if (f.kind === "hbed" && rng() < 0.75) at(rng() < 0.15 ? "retiree" : "local", f.x - Math.sin(f.ry) * 0.75, f.z - Math.cos(f.ry) * 0.75, f.ry, "sleep", f.h);
        break;
      case "chapel":
        if (f.kind === "bench" && !night) for (let k = 0; k < 2; k++) if (rng() < 0.6) at(rng() < 0.3 ? "retiree" : "local", f.x + (k - 0.5) * 1.2, f.z + 0.55, Math.PI, "pray");
        if (f.kind === "longtable") { const p = front(f, -0.9); at("priest", p.x, p.z, f.ry, "idle"); }
        break;
      case "office":
        if ((f.kind === "desk" || f.kind === "bigdesk") && !night && rng() < 0.65) { const p = front(f, 0.45); at("office", p.x, p.z, f.ry + Math.PI, rng() < 0.4 ? "phone" : "idle"); }
        break;
      case "shop":
        if ((f.kind === "gondola" || f.kind === "rack" || f.kind === "display") && !night && rng() < 0.35) { const p = front(f, 0.6); at(rng() < 0.3 ? "tourist" : "local", p.x, p.z, f.ry + Math.PI, rng() < 0.3 ? "phone" : "idle"); }
        break;
      case "bar":
        if (f.kind === "counter") for (let k = -1; k <= 1; k++) if (rng() < lively) { const p = front(f, 0.6); at("local", p.x + Math.cos(f.ry) * k * 1.1, p.z - Math.sin(f.ry) * k * 1.1, f.ry + Math.PI, rng() < 0.5 ? "chat" : "cheer"); }
        if (f.kind === "booth" && rng() < lively) seat(rng() < 0.5 ? "local" : "dock", f);
        break;
      case "diner":
        if ((f.kind === "booth" || f.kind === "dinette") && !night && rng() < 0.6) seat(rng() < 0.4 ? "tourist" : "local", f);
        break;
    }
  }
  if (it.kind === "hospital") { // staff walk the wards in uniform, day and night
    it.rooms.forEach((r, i) => { if (i < 5) at(i % 2 === 0 ? "nurse" : "doctor", (r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2, rng() * 6.28, i % 2 === 0 ? "idle" : "phone"); });
    if (!out.some((o) => o.job === "doctor")) { const r = it.rooms[0]; at("doctor", r.minX + 1.5, r.minZ + 1.5, 0, "idle"); }
  }
  return out;
}
