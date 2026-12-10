// Curfew (ticket H2): 22:00-05:00. A patrol cop walks towards each player outside (on foot, no stars); when they see
// you they stop you: questions, a pat-down, then a warning, a fine or a star (shared/curfew.ts). Running from a stop
// = stars. Indoors (any building, a crew home, the Rover) is safe. Any hour: a cop near someone clinking with lots of
// potions in public calls it in (light heat). The police stars, chases and arrests are WantedModule's.

import { ASK_MS, CALM_MS, LOTS, SEARCH_MS, SNIFF_R, STOP_RUN, STOP_SIGHT, curfew, verdict, type CurfewPhase } from "../curfew";
import { ITEMS, type ItemId } from "../items";
import { copLook, cuffSpot } from "../npc/cop";
import { npcName, steer, type Npc, type NpcWorld } from "../npc/sim";
import { onRoad, townBlocked } from "../town";
import { timeOfDay, type ClockModule } from "./clock";
import type { InteriorsModule } from "./interiors";
import type { InventoryModule } from "./inventory";
import type { Player, RoomApi, RoomModule } from "./module";
import type { NpcsModule } from "./npcs";
import { clearLine, type WantedModule } from "./wanted";

export type CurfewServerMsg = { t: "curfew"; ev: "stop" | "search" | "done" | "run" | "safe"; text: string };
type Stage = "spot" | "ask" | "search" | "done";
interface Stop { cop: string; stage: Stage; at: number; x: number; z: number }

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
  private tell(p: Player, ev: CurfewServerMsg["ev"], text: string) { this.api.send(p.id, { t: "curfew", ev, text }); }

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
      if (phase === "on" && out && !p.inCar && wanted.stars(p.id) === 0 && now >= (this.calm.get(p.id) ?? 0)) this.walk(p, now, dt);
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
    if (p.inCar || Math.hypot(p.x - s.x, p.z - s.z) > STOP_RUN) {
      this.say(n, "Oi! Running from a curfew check?!");
      this.tell(p, "run", "You ran from a curfew check: two stars!");
      wanted.alarm({ kind: "flee", x: p.x, z: p.z, by: p.id });
      return done();
    }
    const d = Math.hypot(p.x - n.x, p.z - n.z);
    n.ry = Math.atan2(p.x - n.x, p.z - n.z);
    if (s.stage === "spot") {
      // Walk up to stand in front of them (POL4: never into them), then the questions.
      cuffSpot(n.x, n.z, p.x, p.z, p.ry, 0, AT);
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
        this.say(n, potions ? "Fizzy potions? After curfew?! You're coming with me!" : "A weapon? After curfew?! You're coming with me!");
        text = `${n.name} found ${potions ? `${potions} fizzy potion${potions > 1 ? "s" : ""}` : "a weapon"} on you: a star!`;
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
    }
  }

  /** Lots of potions in public: a cop nearby hears the clinking and stops you for a pat-down (which finds them: a
   *  star), at most once a minute. Never an instant star: the stop warns you first (Q3 #16). */
  private sniff(p: Player, out: boolean, now: number) {
    const wanted = this.wanted()!;
    if (!out || now < (this.sniffed.get(p.id) ?? 0) || wanted.stars(p.id) > 0 || wanted.searchable(p.id) < LOTS) return;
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
