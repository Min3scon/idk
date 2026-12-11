// The House on the host (ticket 19): the room-wide games (Rocket Rover, Wheel of Fortune Bay), the progressive
// slots jackpot (saved), heaters, the velvet rope gate, the pit boss, and the people who work and gamble there.
// Rules live in shared/house.ts. Play money only.

import type { Anim, ClientMsg } from "../protocol";
import { FLOOR, STAGE, TABLES, type TableSpot } from "../layout";
import { CASINO_DOOR, CASINO_EXIT } from "../town";
import { ANIM_MS } from "../tables/machines";
import { ropeOpen } from "../story";
import type { StoryModule } from "./story";
import { HIGH_LIMIT_CASH, jackpotRestore, jackpotSpin, JACKPOT_SEED, PIT_BAN_MS, pitBanned, pitStrike, RocketRound, WheelEvent, WOFB_COLOURS, WOFB_SEGMENTS, type PitRecord, type RrPublic, type WofbPublic } from "../house";
import type { Job } from "../npc/life";
import type { Crime, NpcsModule } from "./npcs";
import type { LifeModule } from "./life";
import type { TablesModule } from "./tables";
import type { EconomyModule } from "./economy";
import { quant, type Player, type RoomApi, type RoomModule } from "./module";

export type HouseClientMsg =
  | { t: "rr_bet"; amount: number }
  | { t: "rr_cash" }
  | { t: "wofb_bet"; colour: number; amount: number };

export interface HouseState {
  /** Progressive jackpot on the slots (dollars, may carry cents). */
  pot: number;
  rr: RrPublic;
  wofb: WofbPublic;
  /** Player id -> wins in a row (HEATER+ = on a heater). */
  heat: Record<string, number>;
}
export type HouseEvent =
  | { k: "jackpot"; id: string; name: string; amount: number }
  | { k: "rr_cash"; id: string; name: string; m: number; amount: number }
  | { k: "wofb_win"; id: string; name: string; amount: number }
  | { k: "pit"; id: string; ev: "warn" | "eject"; x: number; z: number; text: string }
  | { k: "heater"; id: string; name: string; n: number };
export type HouseServerMsg = { t: "house"; house: HouseState; ev?: HouseEvent };

const MSGS = new Set<string>(["rr_bet", "rr_cash", "wofb_bet"]);
export const HEATER = 3;
export const inHouse = (x: number, z: number) => x > FLOOR.minX && x < FLOOR.maxX && z > FLOOR.minZ && z < FLOOR.maxZ;

const CHEER = ["WOOO!", "LET'S GOOO!", "Teach me your ways!", "This table's HOT!", "Somebody get them a drink!"];
const GROAN = ["Ohhh...", "Brutal.", "The house always wins, huh.", "I felt that one.", "Noooo!"];
const MUTTER = ["Come on, come on...", "Daddy needs a new Rover.", "Red. It's always red.", "One more spin. Then home.", "I can feel it tonight.", "My wife thinks I'm at church."];
const SONGS = ["♪ Mm-hmm, the house always wiiins ♪", "♪ Doo-bee-doo, I lost it all with youuu ♪", "♪ La la la... Fortune Baaay ♪", "♪ Hmm-hmm, put it all on red, baby ♪", "♪ Shoo-bop, my Rover's in hock ♪"];

interface Person { key: string; job: Job; name?: string; x: number; z: number; ry: number; role: "gambler" | "staff" | "singer" | "doorman" | "boss"; brave?: boolean; id: string | null; downAt: number }

/** Where the staff and the bar regulars stand. The old rail birds by the tables are now gamblers at the tables,
 *  watchers and waiters walking the floor (CAS2: shared/room/gamblers.ts, run by the tables module). */
function cast(): Person[] {
  const out: Person[] = [];
  const add = (key: string, job: Job, x: number, z: number, ry: number, role: Person["role"], name?: string, brave?: boolean) => out.push({ key, job, name, x, z, ry, role, brave, id: null, downAt: 0 });
  add("bar1", "local", 18.8, 17.3, 0, "gambler");
  add("bar2", "tourist", 27.2, 17.3, 0, "gambler");
  add("boss", "security", 0, -5, 0, "boss", "Pit Boss Sal", true);
  add("sec1", "security", -4.6, 20.6, Math.PI, "staff", "Security", true);
  add("sec2", "security", 2.3, -19.4, 0, "staff", "Security", true);
  add("bartender", "clerk", 23, 20.3, Math.PI, "staff", "Bartender Pat");
  add("cashier", "clerk", -27.5, 19.6, Math.PI, "staff", "Cashier Mo");
  add("singer", "tourist", STAGE.x + 0.3, STAGE.z, -Math.PI / 2, "singer", "Velma Vegas");
  add("doorman", "security", 4.4, CASINO_DOOR.z + 1.4, 0, "doorman", "Doorman Reg", true);
  return out;
}

export class HouseModule implements RoomModule {
  name = "house";
  private api!: RoomApi;
  pot = JACKPOT_SEED;
  rr!: RocketRound;
  wofb!: WheelEvent;
  private heat = new Map<string, number>();
  /** Player id -> their last stake still waiting on a result (spot, amount). */
  private pending = new Map<string, { spot: string; amount: number }>();
  private pit = new Map<string, PitRecord>();
  private lastStrike = new Map<string, number>();
  private seenPunch = new Map<string, number>();
  private greeted = new Map<string, number>();
  private jackpots: { at: number; pid: string; spot: string; win: number }[] = [];
  private people = cast();
  private cheerUntil = new Map<string, number>();
  private dirty = false;
  private lastSlow = 0;
  private lastPeople = 0;
  private lastChatter = 0;
  private lastSong = 0;
  private hooked = false;
  /** Someone is inside The House / near its door (refreshed every 500 ms). */
  private inside = false;
  private near = false;
  private nearAt = -Infinity;

  init(api: RoomApi) {
    this.api = api;
    this.rr = new RocketRound(api.now());
    this.wofb = new WheelEvent(api.now());
  }

  pub(): HouseState {
    const heat: Record<string, number> = {};
    for (const [id, n] of this.heat) if (n > 0) heat[id] = n;
    return { pot: Math.floor(this.pot), rr: this.rr.pub(), wofb: this.wofb.pub(), heat };
  }
  state(full: boolean) { return full ? { house: this.pub() } : {}; }
  private send(ev?: HouseEvent) { this.dirty = false; this.api.send(null, ev ? { t: "house", house: this.pub(), ev } : { t: "house", house: this.pub() }); }
  /** Ambient casino news (a race, the rocket, the big wheel) for the players on the floor only: everyone else in town
   *  had it scroll their own news away every 20-30 s (Z18). */
  floorFeed(text: string, kind: "win" | "big" | "loss" | "info" | "danger") {
    for (const p of this.api.players()) if (p.connected && !p.realm && inHouse(p.x, p.z)) this.api.send(p.id, { t: "feed", text, kind });
  }

  saveRun() { return { pot: this.pot }; }
  restoreRun(data: unknown) { this.pot = jackpotRestore(data); }

  // ---------------------------------------------------------------- hooks from the tables module
  /** The velvet rope: high-limit seats need HIGH_LIMIT_CASH on you in chapter 4; from chapter 5 the crew's in (shared/story.ts). */
  canSit(p: Player, spot: TableSpot): string | null {
    const ch = this.api.mod<StoryModule>("story")?.ch ?? 4;
    if (spot.zone === "high" && !ropeOpen(ch, p.cash, HIGH_LIMIT_CASH)) return `High-limit room: $${HIGH_LIMIT_CASH.toLocaleString("en-US")} cash on you to sit`;
    return null;
  }

  /** A stake was taken at a table: streaks, the progressive jackpot on slots. */
  stake(pid: string, spot: TableSpot | string, amount: number) {
    const id = typeof spot === "string" ? spot : spot.id;
    const prev = this.pending.get(pid);
    if (prev) { // the last bet never paid: that's a loss
      this.setHeat(pid, 0);
      if (prev.amount >= 500) this.react(prev.spot, false);
    }
    this.pending.set(pid, { spot: id, amount });
    if (typeof spot !== "string" && spot.game === "slots") {
      const r = jackpotSpin(this.pot, amount, this.api.rng());
      this.pot = r.pot;
      this.dirty = true;
      if (r.win > 0) this.jackpots.push({ at: this.api.now() + ANIM_MS.slots + 200, pid, spot: id, win: r.win });
    }
  }

  /** Winnings paid (not refunds). */
  paid(pid: string, spot: TableSpot | string, amount: number) {
    const id = typeof spot === "string" ? spot : spot.id;
    const prev = this.pending.get(pid);
    if (!prev || amount <= 0) return;
    this.pending.delete(pid);
    if (amount > prev.amount) this.setHeat(pid, (this.heat.get(pid) ?? 0) + 1);
    if (amount >= 1000 || amount >= prev.amount * 5) { this.react(id, true); this.api.mod<TablesModule>("tables")?.gamblers.cheer(id, pid); }
  }

  private setHeat(pid: string, n: number) {
    const was = this.heat.get(pid) ?? 0;
    if (was === n) return;
    this.heat.set(pid, n);
    if (n >= HEATER && (n === HEATER || n === 5 || n === 8 || n % 10 === 0)) {
      const name = this.api.player(pid)?.name ?? "Someone";
      this.api.send(null, { t: "feed", text: `${name} is ON A HEATER: ${n} wins in a row!`, kind: "big" });
      this.send({ k: "heater", id: pid, name, n });
      const at = this.api.player(pid)?.seat?.table; // a hot table: the floor comes to watch
      if (at) this.api.mod<TablesModule>("tables")?.gamblers.cheer(at, pid);
    } else if (n >= HEATER || was >= HEATER) this.send();
  }

  // ---------------------------------------------------------------- messages
  handle(p: Player, msg: ClientMsg): boolean {
    if (!MSGS.has(msg.t)) return false;
    const err = (m: string) => { this.api.error(p.id, m); return true; };
    if (!inHouse(p.x, p.z) || p.realm || p.inCar) return err("Walk into The House to play");
    const playing = this.api.mod<EconomyModule>("economy")?.phase === "playing";
    const now = this.api.now();
    if (msg.t === "rr_bet") {
      if (!playing) return err("Start the run first");
      const e = this.rr.canBet(p.id, msg.amount);
      if (e) return err(e);
      if (!this.api.take(p.id, msg.amount, "Rocket Rover bet")) return err("Not enough cash");
      this.rr.place(p.id, p.name, msg.amount);
      this.stake(p.id, "rocket", msg.amount);
      this.send();
    } else if (msg.t === "rr_cash") {
      const pay = this.rr.cash(p.id, now);
      if (pay <= 0) return err("Too late, it popped!");
      const m = this.rr.bets.find((b) => b.id === p.id)!.cashed;
      this.api.give(p.id, pay, `Rocket Rover x${m.toFixed(2)}`);
      this.paid(p.id, "rocket", pay);
      if (m >= 5) this.api.send(null, { t: "feed", text: `${p.name} bailed off the rocket at x${m.toFixed(2)} for $${pay.toLocaleString("en-US")}!`, kind: "big" });
      this.send({ k: "rr_cash", id: p.id, name: p.name, m, amount: pay });
    } else if (msg.t === "wofb_bet") {
      if (!playing) return err("Start the run first");
      const e = this.wofb.canBet(p.id, msg.colour, msg.amount);
      if (e) return err(e);
      if (!this.api.take(p.id, msg.amount, "Wheel of Fortune Bay bet")) return err("Not enough cash");
      this.wofb.place(p.id, p.name, msg.colour, msg.amount);
      this.stake(p.id, "wofb", msg.amount);
      this.send();
    }
    return true;
  }

  onLeave(p: Player) { this.pending.delete(p.id); this.heat.delete(p.id); }

  // ---------------------------------------------------------------- tick
  tick(now: number) {
    const rng = () => this.api.rng();
    if (!this.inside) { // nobody in The House: hold the rocket on the pad and skip the wheel (costs nothing, draws no rng)
      if (this.rr.phase === "betting") this.rr.at = now;
      if (this.wofb.phase === "idle" && now >= this.wofb.next) this.wofb.next = now + 60_000;
    }
    const r = this.rr.tick(now, rng);
    if (r === "pop") {
      const lost = this.rr.bets.filter((b) => !b.cashed);
      if (lost.length) this.react("rocket", false);
      if (this.rr.pub().crash >= 10) this.floorFeed(`Rocket Rover flew to x${this.rr.pub().crash.toFixed(2)}!`, "big");
    }
    if (r) this.send();
    const w = this.wofb.tick(now, rng);
    if (w === "open") this.api.send(null, { t: "feed", text: "WHEEL OF FORTUNE BAY is open in The House: bets close in 25 s!", kind: "big" });
    if (w === "land") {
      const c = WOFB_SEGMENTS[this.wofb.seg];
      this.floorFeed(`The big wheel landed on ${WOFB_COLOURS[c].toUpperCase()}!`, c === 3 ? "big" : "info");
      const wins = this.wofb.payouts();
      for (const x of wins) {
        this.api.give(x.id, x.win, `Wheel of Fortune Bay (${WOFB_COLOURS[c]})`);
        this.paid(x.id, "wofb", x.win);
        this.send({ k: "wofb_win", id: x.id, name: x.name, amount: x.win });
      }
      this.react("wofb", wins.length > 0);
    }
    if (w) this.send();
    for (let i = this.jackpots.length - 1; i >= 0; i--) {
      const j = this.jackpots[i];
      if (now < j.at) continue;
      this.jackpots.splice(i, 1);
      const p = this.api.player(j.pid), name = p?.name ?? "Someone";
      this.api.give(j.pid, j.win, "PROGRESSIVE JACKPOT");
      this.api.send(null, { t: "feed", text: `JACKPOT! ${name} hit the progressive for $${j.win.toLocaleString("en-US")}!`, kind: "big" });
      this.react(j.spot, true);
      this.api.mod<TablesModule>("tables")?.gamblers.cheer(j.spot, j.pid);
      this.send({ k: "jackpot", id: j.pid, name, amount: j.win });
    }
    if (now - this.lastSlow < 500) return;
    this.lastSlow = now;
    if (this.dirty) this.send();
    this.floor(now);
    if (now - this.lastPeople > 5000) { this.lastPeople = now; this.keepPeople(now); }
    this.chatter(now);
  }

  /** Fights, bans, the doorman's hello. */
  private floor(now: number) {
    const npcs = this.api.mod<NpcsModule>("npcs");
    if (npcs && !this.hooked) { // chain after every other module's init (wanted, police) so their hooks keep working
      this.hooked = true;
      const prev = npcs.hooks.onCrime;
      npcs.hooks.onCrime = (c: Crime) => { prev(c); this.crime(c); };
    }
    const door = this.people.find((x) => x.key === "doorman");
    this.inside = false;
    this.near = false;
    for (const p of this.api.players()) {
      if (!p.connected) continue;
      if (inHouse(p.x, p.z)) this.inside = true;
      if (this.inside || (!p.realm && Math.hypot(p.x - CASINO_DOOR.x, p.z - CASINO_DOOR.z) < 30)) this.near = true;
      const seen = this.seenPunch.get(p.id);
      this.seenPunch.set(p.id, p.lastPunchAt);
      if (seen !== undefined && p.lastPunchAt > seen && inHouse(p.x, p.z)) this.strike(p, now);
      const rec = this.pit.get(p.id);
      if (rec && pitBanned(rec, now) && inHouse(p.x, p.z)) this.eject(p, now, `Still banned for ${Math.ceil((rec.banUntil - now) / 1000)} s. The pit boss remembers faces.`);
      if (door?.id && Math.hypot(p.x - door.x, p.z - door.z) < 3.5 && now - (this.greeted.get(p.id) ?? -Infinity) > 60_000) {
        this.greeted.set(p.id, now);
        npcs?.say(door.id, `Welcome to The House, ${p.name}!`);
      }
    }
  }

  private crime(c: Crime) {
    const p = this.api.player(c.by);
    if (p && inHouse(c.x, c.z)) this.strike(p, this.api.now());
  }

  private strike(p: Player, now: number) {
    if (now - (this.lastStrike.get(p.id) ?? -Infinity) < 3000) return; // one scuffle = one strike
    this.lastStrike.set(p.id, now);
    const rec = this.pit.get(p.id) ?? { strikes: [], banUntil: 0 };
    this.pit.set(p.id, rec);
    const boss = this.people.find((x) => x.key === "boss")?.id;
    if (pitStrike(rec, now) === "warn") {
      if (boss) this.api.mod<NpcsModule>("npcs")?.say(boss, `Hey ${p.name}! No fighting in The House. Last warning.`);
      this.send({ k: "pit", id: p.id, ev: "warn", x: 0, z: 0, text: "Pit boss: no fighting in The House. One more and security walks you out." });
    } else this.eject(p, now, `Security walked you out. Banned for ${PIT_BAN_MS / 1000} s.`);
  }

  private eject(p: Player, now: number, text: string) {
    this.api.mod<TablesModule>("tables")?.standUp(p);
    p.x = CASINO_EXIT.x + (this.api.rng() - 0.5) * 4;
    p.z = CASINO_EXIT.z;
    p.lastMoveAt = now;
    this.api.send(null, { t: "feed", text: `Security threw ${p.name} out of The House!`, kind: "danger" });
    this.send({ k: "pit", id: p.id, ev: "eject", x: quant(p.x), z: quant(p.z), text });
  }

  // ---------------------------------------------------------------- the people
  private keepPeople(now: number) {
    const npcs = this.api.mod<NpcsModule>("npcs"), life = this.api.mod<LifeModule>("life");
    if (!npcs || !life) return;
    if (this.near) this.nearAt = now;
    const near = now - this.nearAt < 30_000; // the cast clocks off half a minute after the last player leaves
    for (const s of this.people) {
      if (!near && s.id) { npcs.remove(s.id); s.id = null; continue; }
      const n = s.id ? npcs.get(s.id) : undefined;
      if (n && n.mood !== "dead") continue;
      if (n && s.downAt === 0) s.downAt = now;
      if (n && now - s.downAt < 30_000) continue; // a body stays a while; then a replacement clocks in
      if (s.id) { npcs.remove(s.id); s.id = null; }
      if (!near) continue;
      const m = life.person(s.x, s.z, s.ry, { job: s.job, ambient: false, seed: 1900 + this.people.indexOf(s) });
      if (!m) continue;
      s.id = m.id; s.downAt = 0;
      if (s.name) m.name = s.name;
      if (s.brave) m.brave = true;
      this.idle(m, s);
    }
  }

  private idle(n: { mood: string; anim: Anim; until: number; ry: number }, s: Person) {
    n.mood = "busy"; n.until = Infinity; n.ry = s.ry;
    n.anim = s.role === "singer" ? "chat" : "idle";
  }

  /** Gamblers near a table cheer a big win or groan at a big loss. */
  private react(spotId: string, win: boolean) {
    const npcs = this.api.mod<NpcsModule>("npcs");
    if (!npcs) return;
    const spot = spotId === "rocket" || spotId === "wofb" ? { x: 0, z: 4 } : TABLES.find((t) => t.id === spotId);
    if (!spot) return;
    const now = this.api.now(), rng = () => this.api.rng();
    let spoke = false;
    for (const s of this.people) {
      if (s.role !== "gambler" || !s.id) continue;
      const n = npcs.get(s.id);
      if (!n || n.mood !== "busy" || Math.hypot(s.x - spot.x, s.z - spot.z) > (spotId === "rocket" || spotId === "wofb" ? 40 : 12)) continue;
      n.anim = win ? "cheer" : "sad";
      this.cheerUntil.set(s.id, now + 2500);
      if (!spoke && rng() < 0.7) { spoke = true; npcs.say(s.id, (win ? CHEER : GROAN)[Math.floor(rng() * 5)]); }
    }
  }

  /** Mumbling gamblers, the lounge singer, cheers wearing off. */
  private chatter(now: number) {
    const npcs = this.api.mod<NpcsModule>("npcs");
    if (!npcs) return;
    for (const [id, until] of this.cheerUntil) {
      if (now < until) continue;
      this.cheerUntil.delete(id);
      const n = npcs.get(id);
      if (n && n.mood === "busy") n.anim = "idle";
    }
    const rng = () => this.api.rng();
    const singer = this.people.find((s) => s.role === "singer")?.id;
    if (singer && now - this.lastSong > 7000) { this.lastSong = now; npcs.say(singer, SONGS[Math.floor(rng() * SONGS.length)]); }
    if (now - this.lastChatter > 5000) {
      this.lastChatter = now;
      const g = this.people.filter((s) => s.role === "gambler" && s.id);
      const s = g.length ? g[Math.floor(rng() * g.length)] : null;
      if (s?.id && npcs.get(s.id)?.mood === "busy") npcs.say(s.id, MUTTER[Math.floor(rng() * MUTTER.length)]);
    }
  }
}
