// Curfew (ticket H2): 22:00-05:00. A patrol cop walks towards each player outside (on foot, no stars); when they see
// you they stop you: questions, a pat-down, then a warning, a fine or a star (shared/curfew.ts). Running from a stop
// = stars. Indoors (any building, a crew home, the Rover) is safe. Any hour: a cop near someone clinking with lots of
// potions in public calls it in (light heat). The police stars, chases and arrests are WantedModule's.

import { ASK_MS, CALM_MS, DEAL_MS, LOTS, PULL_MS, RELEASE_MS, SEARCH_MS, SNIFF_R, STOP_RUN, STOP_SIGHT, curfew, verdict, type CurfewPhase } from "../curfew";
import type { ClientMsg } from "../protocol";
import { ITEMS, type ItemId } from "../items";
import { copLook, cuffSpot } from "../npc/cop";
import { npcName, steer, type Npc, type NpcWorld } from "../npc/sim";
import { onRoad, townBlocked } from "../town";
import { timeOfDay, type ClockModule } from "./clock";
import type { InteriorsModule } from "./interiors";
import type { InventoryModule } from "./inventory";
import { inVehicle, type Player, type RoomApi, type RoomModule } from "./module";
import type { NpcsModule } from "./npcs";
import type { CarsModule } from "./cars";
import { clearLine, type WantedModule } from "./wanted";

export type CurfewServerMsg = { t: "curfew"; ev: "stop" | "search" | "deal" | "done" | "run" | "safe"; text: string; bribe?: number; cop?: string };
export type CurfewClientMsg = { t: "curfew_bribe" };
type Stage = "spot" | "ask" | "search" | "deal" | "done";
interface Stop { cop: string; stage: Stage; at: number; x: number; z: number; fine?: number; bribe?: number; pull?: number; lx?: number; lz?: number }

const WEAPONS = (Object.keys(ITEMS) as ItemId[]).filter((k) => ITEMS[k].kind === "weapon");
const up = (n: Npc) => n.mood !== "ko" && n.mood !== "dead";
const pick = (a: string[], r: number) => a[Math.floor(r * a.length) % a.length];
const SPOT = ["Evening! It's past curfew. Stay right there!", "Hold it! Curfew's on, young 'un.", "Oi! Bedtime was ages ago. Don't move!"];
const ASK = ["Out late, are we? Where are you off to?", "Do your parents know you're out?", "Funny time for a stroll. Got a reason?"];
const PATROL_R = 26;
const AT = { x: 0, z: 0 };

export class CurfewModule implements RoomModule {
  name = "curfew";
  private api!: RoomApi;
  private world!: NpcWorld;
  /** player id -> the patrol cop walking towards them */
  private patrol = new Map<string, string>();
  private stops = new Map<string, Stop>();
  private calm = new Map<string, number>();
  /** Players (by pkey) who've had their one warning. */
  private warned = new Set<string>();
  private sniffed = new Map<string, number>();
  private last = 0;
  private was: CurfewPhase | "" = "";

  init(api: RoomApi) {
    this.api = api;
    this.world = { blocked: townBlocked, road: onRoad, pos: () => undefined, rng: () => api.rng() };
  }

  /** The cop stopping pid (any stage, the pull-over grace too): a car hitting him there is no crime (Q7 #6). */
  stopping(pid: string, npcId: string): boolean {
    const s = this.stops.get(pid);
    return !!s && s.cop === npcId && s.stage !== "done";
  }

  /** For dialogue (N3) and the HUD: is it curfew, and how far along pid's stop is (null = not stopped). */
  status(pid: string): { curfew: CurfewPhase; stop: Stage | null } {
    return { curfew: this.phase(this.api.now()), stop: this.stops.get(pid)?.stage ?? null };
  }

  private phase(now: number): CurfewPhase {
    const clock = this.api.mod<ClockModule>("clock");
    if (!clock) return "off";
    const t = timeOfDay(clock.clock, now);
    return curfew(t.hour + t.minute / 60);
  }
  private npcs() { return this.api.mod<NpcsModule>("npcs"); }
  private wanted() { return this.api.mod<WantedModule>("wanted"); }
  private outside(p: Player) { return !p.realm && !p.aboard && !p.challenge && (this.api.mod<InteriorsModule>("interiors")?.buildingOf(p.id) ?? -1) < 0; }
  private say(n: Npc, text: string) { this.npcs()?.say(n.id, text); }
  private tell(p: Player, ev: CurfewServerMsg["ev"], text: string, more: { bribe?: number; cop?: string } = {}) { this.api.send(p.id, { t: "curfew", ev, text, ...more }); }

  /** E during a potion deal: slip the cop the bribe, keep the bottles. */
  handle(p: Player, msg: ClientMsg): boolean {
    if (msg.t !== "curfew_bribe") return false;
    const s = this.stops.get(p.id), n = s && this.npcs()?.get(s.cop);
    if (!s || !n || s.stage !== "deal" || !s.bribe) return true;
    if (!this.api.take(p.id, s.bribe, "curfew bribe")) return this.api.error(p.id, `You haven't got $${s.bribe} on you`), true;
    this.say(n, "I didn't see a thing. Off you go.");
    this.tell(p, "done", `You slipped ${n.name} $${s.bribe}. He saw nothing, you keep the potions.`);
    s.stage = "done"; s.at = this.api.now(); this.calm.set(p.id, s.at + CALM_MS);
    return true;
  }

  /** Just let out (busted, or patched up at the hospital): no stop for RELEASE_MS, and any stop or patrol stands down. */
  released(pid: string) {
    this.calm.set(pid, this.api.now() + RELEASE_MS);
    const s = this.stops.get(pid);
    if (s) this.drop(s.cop);
    this.stops.delete(pid);
    this.drop(this.patrol.get(pid));
    this.patrol.delete(pid);
  }

  onLeave(p: Player) {
    this.drop(this.patrol.get(p.id));
    this.patrol.delete(p.id);
    const s = this.stops.get(p.id);
    if (s) this.drop(s.cop);
    this.stops.delete(p.id);
  }
  private drop(id: string | undefined) { if (id) this.npcs()?.remove(id); }

  tick(now: number) {
    if (now - this.last < 200) return;
    const dt = this.last ? Math.min(0.5, (now - this.last) / 1000) : 0.2;
    this.last = now;
    const phase = this.phase(now), npcs = this.npcs(), wanted = this.wanted();
    if (!npcs || !wanted?.stars) return; // some test rooms stub the police
    if (phase !== this.was) {
      if (this.was) this.api.send(null, { t: "feed", kind: phase === "off" ? "info" : "danger", text: phase === "soon" ? "Curfew at 22:00! Get indoors or the police will want a word." : phase === "on" ? "Curfew! Patrols stop anyone outside till 05:00. Indoors is safe." : "Curfew's over. Morning, everyone!" });
      this.was = phase;
    }
    for (const p of this.api.players()) {
      if (!p.connected) continue;
      const out = this.outside(p), s = this.stops.get(p.id);
      if (s) { this.stop(p, s, out, now, dt); continue; }
      this.sniff(p, out, now);
      if (phase === "on" && out && !inVehicle(p) && wanted.stars(p.id) === 0 && now >= (this.calm.get(p.id) ?? 0)) this.walk(p, now, dt);
      else this.standDown(p.id);
    }
  }

  /** The patrol: spawned out of reach with a view of you, walks over, and stops you once you're in sight. */
  private walk(p: Player, now: number, dt: number) {
    const npcs = this.npcs()!;
    let n = npcs.get(this.patrol.get(p.id) ?? "");
    if (n && (!up(n) || Math.hypot(n.x - p.x, n.z - p.z) > 90)) { this.drop(n.id); n = undefined; }
    if (!n) {
      const spot = this.spawnSpot(p);
      if (!spot) return;
      const r = () => this.api.rng();
      n = npcs.spawn("cop", spot.x, spot.z, { look: copLook("police", r), name: `Officer ${npcName(r).split(" ")[1]}` }) ?? undefined;
      if (!n) return;
      this.patrol.set(p.id, n.id);
    }
    n.mood = "idle"; n.until = Infinity;
    const d = Math.hypot(p.x - n.x, p.z - n.z);
    if (d <= STOP_SIGHT && clearLine(n.x, n.z, p.x, p.z)) {
      this.patrol.delete(p.id);
      this.stops.set(p.id, { cop: n.id, stage: "spot", at: now, x: p.x, z: p.z });
      this.say(n, pick(SPOT, this.api.rng()));
      this.tell(p, "stop", `${n.name} stops you: it's past curfew. Stay put, running makes it worse!`);
      return;
    }
    n.anim = "walk";
    steer(n, this.world, (p.x - n.x) / d, (p.z - n.z) / d, 2.2, dt, false);
  }
  private spawnSpot(p: Player) {
    let open: { x: number; z: number } | null = null;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, x = p.x + Math.sin(a) * PATROL_R, z = p.z + Math.cos(a) * PATROL_R;
      if (townBlocked(x, z, 0.5)) continue;
      if (clearLine(x, z, p.x, p.z)) return { x, z };
      open ??= { x, z };
    }
    return open;
  }
  /** No patrol needed (daytime, indoors, driving, wanted): it goes once nobody's looking. */
  private standDown(pid: string) {
    const n = this.npcs()!.get(this.patrol.get(pid) ?? "");
    if (!n) { this.patrol.delete(pid); return; }
    n.anim = "idle";
    if (![...this.api.players()].some((q) => q.connected && this.outside(q) && Math.hypot(q.x - n.x, q.z - n.z) < 30)) { this.drop(n.id); this.patrol.delete(pid); }
  }

  private stop(p: Player, s: Stop, out: boolean, now: number, dt: number) {
    const npcs = this.npcs()!, wanted = this.wanted()!, n = npcs.get(s.cop);
    if (!n || !up(n)) { this.stops.delete(p.id); this.calm.set(p.id, now + CALM_MS); return; } // the cop's down: that's combat's business
    n.mood = "idle"; n.until = Infinity;
    if (s.stage === "done") { // off on the beat, gone after a bit
      const d = Math.hypot(n.x - p.x, n.z - p.z) || 1;
      n.anim = "walk";
      steer(n, this.world, (n.x - p.x) / d, (n.z - p.z) / d, 2, dt, false);
      if (now - s.at > 8000) { this.drop(n.id); this.stops.delete(p.id); }
      return;
    }
    const done = () => { s.stage = "done"; s.at = now; this.calm.set(p.id, now + CALM_MS); };
    if (!out) { // ducked indoors: safe
      this.say(n, "Hmph. Indoors is fine. Stay there!");
      this.tell(p, "safe", "Indoors: the patrol leaves you be.");
      return done();
    }
    const moved = Math.hypot(p.x - (s.lx ?? p.x), p.z - (s.lz ?? p.z));
    s.lx = p.x; s.lz = p.z;
    if (s.pull && s.pull > 0 && now - s.pull < PULL_MS) { // waved down: stopping in time is pulling over
      if (moved > 0.4) return;
      Object.assign(s, { x: p.x, z: p.z, pull: -1, stage: "spot", at: now });
      this.tell(p, "stop", `You pulled over. ${n.name} is coming over: stay put.`);
    }
    if (Math.hypot(p.x - s.x, p.z - s.z) > STOP_RUN) {
      if (inVehicle(p) && !s.pull) { // driving off: one chance to pull over, like a real traffic stop
        s.pull = now;
        this.say(n, "Pull over! PULL OVER!");
        return this.tell(p, "stop", `${n.name} waves you down: stop the car within ${PULL_MS / 1000} s, or it's a chase!`);
      }
      this.say(n, "Oi! Running from a curfew check?!");
      this.tell(p, "run", "You ran from a curfew check: two stars!");
      wanted.alarm({ kind: "flee", x: p.x, z: p.z, by: p.id });
      return done();
    }
    const d = Math.hypot(p.x - n.x, p.z - n.z);
    n.ry = Math.atan2(p.x - n.x, p.z - n.z);
    if (s.stage === "spot") {
      // Walk up to stand in front of them (POL4: never into them), then the questions. A car: beside its cab, a step
      // back, on the cop's side (Q7 #6: in front of the bonnet, driving off ran him over).
      const car = p.inCar ? this.api.mod<CarsModule>("cars")?.get(p.inCar) : undefined;
      if (car) {
        const fx = Math.sin(car.ry), fz = Math.cos(car.ry), side = (n.x - p.x) * fz - (n.z - p.z) * fx >= 0 ? 1 : -1;
        AT.x = p.x + fz * side * 2.4 - fx * 0.8; AT.z = p.z - fx * side * 2.4 - fz * 0.8;
      } else cuffSpot(n.x, n.z, p.x, p.z, p.ry, 0, AT);
      const g = Math.hypot(AT.x - n.x, AT.z - n.z);
      if (g > 0.4 && d > 1.2) { n.anim = d > 4 ? "run" : "walk"; steer(n, this.world, (AT.x - n.x) / g, (AT.z - n.z) / g, Math.min(d > 4 ? 4 : 2, g / dt), dt, false); return; }
      n.anim = "idle";
      s.stage = "ask"; s.at = now;
      this.say(n, pick(ASK, this.api.rng()));
    } else if (s.stage === "ask" && now - s.at >= ASK_MS) {
      s.stage = "search"; s.at = now;
      this.say(n, "Arms out. Quick pat-down...");
      this.tell(p, "search", `${n.name} pats you down...`);
    } else if (s.stage === "search" && now - s.at >= SEARCH_MS) {
      const inv = this.api.mod<InventoryModule>("inventory"), potions = wanted.searchable(p.id);
      const armed = !!inv && WEAPONS.some((w) => inv.has(p.id, w)), key = p.pkey || p.id;
      const v = verdict(potions, armed, this.warned.has(key));
      let text: string;
      if (v.stars) {
        wanted.alarm({ kind: "curfew", x: p.x, z: p.z, by: p.id });
        this.say(n, "A weapon? After curfew?! You're coming with me!");
        text = `${n.name} found a weapon on you: a star!`;
      } else if (v.bribe) { // potions: a choice, not an arrest
        Object.assign(s, { stage: "deal", at: now, fine: v.fine, bribe: v.bribe });
        this.say(n, "Fizzy potions? After curfew? That's a fine... unless you've got something for me.");
        return this.tell(p, "deal", `${n.name} found ${potions} fizzy potion${potions > 1 ? "s" : ""}. Stay put: a $${v.fine} fine and he keeps them. Press E: slip him $${v.bribe} and keep them. Or run for it!`, { bribe: v.bribe, cop: n.name });
      } else if (v.fine) {
        const a = Math.min(p.cash, v.fine);
        if (a > 0) this.api.take(p.id, a, "curfew fine");
        this.say(n, "Out after curfew again? That's a fine.");
        text = a > 0 ? `Clean pockets, but it's your second time out after curfew: a $${a} fine.` : "Clean pockets, but it's your second time out after curfew. You can't pay a fine, so off home with you.";
      } else {
        this.warned.add(key);
        this.say(n, "Clean pockets. Off home with you! Next time it's a fine.");
        text = "Clean pockets: let off with a warning. Next time it's a fine.";
      }
      this.tell(p, "done", text);
      done();
    } else if (s.stage === "deal" && now - s.at >= DEAL_MS) { // stayed put: the fine, and the bottles go
      const inv = this.api.mod<InventoryModule>("inventory"), k = inv?.count(p.id, "potion") ?? 0, a = Math.min(p.cash, s.fine ?? 0);
      if (k) inv!.remove(p.id, "potion", k);
      if (a > 0) this.api.take(p.id, a, "curfew fine");
      this.say(n, "These are confiscated. Home. Now.");
      this.tell(p, "done", `${n.name} kept your potions${a > 0 ? ` and fined you $${a}` : ""}. Off home with you.`);
      done();
    }
  }

  /** Lots of potions in public: a cop nearby hears the clinking and stops you for a pat-down (which finds them: a
   *  star), at most once a minute. Never an instant star: the stop warns you first (Q3 #16). */
  private sniff(p: Player, out: boolean, now: number) {
    const wanted = this.wanted()!;
    if (!out || inVehicle(p) || now < (this.sniffed.get(p.id) ?? 0) || wanted.stars(p.id) > 0 || wanted.searchable(p.id) < LOTS) return;
    for (const n of this.npcs()!.all()) {
      if (n.kind !== "cop" || !up(n) || n.anim === "drive" || Math.hypot(n.x - p.x, n.z - p.z) > SNIFF_R || !clearLine(n.x, n.z, p.x, p.z)) continue;
      this.sniffed.set(p.id, now + CALM_MS);
      n.mood = "idle"; n.until = Infinity;
      this.stops.set(p.id, { cop: n.id, stage: "spot", at: now, x: p.x, z: p.z });
      this.say(n, "What's all that clinking? Stay right there!");
      this.tell(p, "stop", `${n.name} heard your potions clinking and stops you. Stay put, running makes it worse!`);
      return;
    }
  }
}
