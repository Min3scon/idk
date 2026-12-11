// The economy, Schedule 1 co-op style: every player has their own cash (on you) and can give it to friends; the
// crew shares ONE bank account (anyone deposits or withdraws, every move logged and announced, ECO2) and ONE
// loan-shark debt. Also the phase (lobby -> playing: no rounds, targets or game over) and casino events.
// take/give (RoomApi) are the cash mutators for other modules; otherwise only players' own messages and host
// rules move money.

import type { ClientMsg, RoomState } from "../protocol";
import { BANK } from "../layout";
import { PLACES, districtOf, isIndoors } from "../town";
import { isEventActive, nextEventDelayMs, pickEvent, walletEffect, type CasinoEvent } from "../events";
import { num, pub, quant, strip, type Player, type RoomApi, type RoomModule, type SnapshotBuilder } from "./module";
import { timeOfDay, type ClockModule } from "./clock";
import type { SettingsModule, SharkMode } from "./settings";
import type { WantedModule } from "./wanted";

export type EconomyClientMsg =
  | { t: "start" } // host: lobby -> playing
  /** Hand cash to a player within GIVE_RANGE. */
  | { t: "give_cash"; to: string; amount: number }
  /** The crew bank: deposit cash anywhere (phone; not while wanted unless at an ATM), withdraw within ATM_RANGE of
   *  a cash machine. "atm" is the same message. */
  | { t: "bank" | "atm"; action: "deposit" | "withdraw"; amount: number }
  /** Pay Sal: from the crew bank (a wire, from anywhere) or from your cash (within DEBT_RANGE of his office). */
  | { t: "pay_debt"; amount: number; from?: "bank" | "cash" }
  /** Grab dropped cash (snapshot pickups) within PICKUP_RANGE. */
  | { t: "pickup"; id: string };

export type EconomyServerMsg =
  /** Your cash changed (to you only). */
  | { t: "wallet"; money: number; delta: number; by: string | null; reason: string }
  /** A casino event started (or ended: null). */
  | { t: "event"; event: CasinoEvent | null }
  /** Cash changed hands (play the hand-over). */
  | { t: "hand_over"; from: string; to: string; amount: number }
  /** The crew's debt hit 0 (once per save). The game goes on. */
  | { t: "debt_cleared" };

export const START_CASH = 300;
export const START_DEBT = 25_000;
export const GIVE_RANGE = 3;
export const ATM_RANGE = 3;
// ATMs: every atm/bank place in the city plus the casino bank booth; distance is to the door (where you stand).
export const ATMS: { x: number; z: number }[] = [BANK, ...PLACES.filter((p) => p.kind === "atm" || p.kind === "bank").map((p) => p.door)];
const shark = PLACES.find((p) => p.kind === "sharkOffice");
export const SHARK_OFFICE = shark ? shark.door : { x: 20, z: 40 };
export const DEBT_RANGE = 4;
/** Starting debt multiplier per settings.shark ("off": no debt, no collections). */
export const SHARK_SCALE: Record<SharkMode, number> = { off: 0, chill: 0.5, normal: 1, brutal: 2 };
export const COLLECT_HOUR = 6;
export const COLLECT_MIN = 400;
export const COLLECT_RATE = 0.04;
export const LATE_FEE = 0.2;
export const MAX_HEAT = 3;
/** wasted(): share of cash dropped as a pickup; busted(): share of cash lost. */
export const WASTED_DROP = 0.1;
export const BUSTED_LOSS = 0.3;
/** The arrest fine: 10% of the cash on you per star, at most BUSTED_LOSS (Q4 #8: a 1-star curfew bust took 30%). */
export const bustFine = (cash: number, stars: number) => Math.floor(cash * Math.min(BUSTED_LOSS, 0.1 * Math.max(1, stars)));
/** Sal's collection never takes a player's last $100 (Q4 #8: busted, then collected down to $10). */
export const COLLECT_KEEP = 100;
export const PICKUP_MS = 60_000;
export const PICKUP_RANGE = 2.5;
const PICKUP_VIEW = 120;
/** The crew bank keeps this many moves. */
export const BANK_LOG = 30;

/** One crew bank move: who, how much (always > 0), in game day + minute of the day. sal = paid Sal from the bank,
 *  shark = his 06:00 collection. */
export interface BankMove { who: string; n: number; k: "in" | "out" | "sal" | "shark"; day: number; min: number }

const usd = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
/** "Lucas took $500 from the crew bank": the crew's announcement and the bank panel's log line. */
export function moveText(m: BankMove): string {
  const a = usd(m.n);
  return m.k === "in" ? `${m.who} put ${a} in the crew bank` : m.k === "out" ? `${m.who} took ${a} from the crew bank`
    : m.k === "sal" ? `${m.who} paid Sal ${a} from the crew bank` : `Sal collected ${a} from the crew bank`;
}

/** The crew bank's log, newest last. shortcut: read from the economy's save (state.saved, which every state message
 *  already carries) rather than sending the same 30 moves twice per state; give it its own state field if saved goes. */
export function bankLog(st: { saved?: Record<string, unknown> }): BankMove[] {
  const log = (st.saved?.economy as { log?: unknown } | undefined)?.log;
  return Array.isArray(log) ? (log as BankMove[]) : [];
}

// shortcut: a 53-bit non-crypto hash (cyrb53); good against casual copying of state.saved, not a determined attacker.
/** Saved money is keyed by a hash of the player key: state.saved reaches every browser, raw keys must not. */
export function keyHash(s: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** Whole dollars >= 1, or 0 for anything else. */
const whole = (v: unknown) => (num(v) && v >= 1 ? Math.floor(v) : 0);

export class EconomyModule implements RoomModule {
  name = "economy";
  private api!: RoomApi;
  phase: RoomState["phase"] = "lobby";
  debt = START_DEBT;
  /** 0..3: missed collections; the goons act on it. Decays by 1 per successful collection. */
  sharkHeat = 0;
  /** debt_cleared was sent. */
  cleared = false;
  /** In-game day of the last 06:00 already handled. */
  collectedDay = 0;
  event: CasinoEvent | null = null;
  nextEventAt = 0;
  private lastEventKind: CasinoEvent["kind"] | undefined;
  /** The crew bank: one account for everyone. */
  crewBank = 0;
  /** Its last BANK_LOG moves, newest last. */
  log: BankMove[] = [];
  /** Cash by keyHash(pkey) of players not in the room (from a save, or removed). */
  private ledger = new Map<string, number>();
  /** Names by keyHash(pkey) of everyone who played this run (the save slot lists the crew). */
  private names = new Map<string, string>();
  /** Player ids by keyHash(pkey): a host migration's new Room gives everyone their old id back (Q4 #5). */
  private ids = new Map<string, string>();
  private pickups = new Map<string, { id: string; x: number; z: number; amount: number; until: number }>();
  private nextPickup = 1;

  init(api: RoomApi) {
    this.api = api;
  }

  /** A saved wallet exists for this keyHash (Room.join: a second tab's own key). */
  hasSaved(k: string) { return this.ledger.has(k); }
  /** The id this keyHash had in the run (Room.join reuses it when free), and whether an id belongs to someone. */
  savedId(k: string) { return this.ids.get(k); }
  idTaken(id: string) { for (const v of this.ids.values()) if (v === id) return true; return false; }

  onJoin(p: Player) {
    const k = p.pkey ? keyHash(p.pkey) : "";
    const saved = this.ledger.get(k);
    this.ledger.delete(k);
    p.cash = saved ?? START_CASH;
    if (k) this.ids.set(k, p.id);
  }

  onLeave(p: Player) {
    if (!p.pkey) return;
    this.ledger.set(keyHash(p.pkey), p.cash);
    this.names.set(keyHash(p.pkey), p.name);
  }

  saveRun() {
    const money: Record<string, number> = Object.fromEntries(this.ledger);
    const crew: Record<string, string> = Object.fromEntries(this.names);
    for (const q of this.api.players()) if (q.pkey) [money[keyHash(q.pkey)], crew[keyHash(q.pkey)]] = [q.cash, q.name];
    return { phase: this.phase, debt: this.debt, sharkHeat: this.sharkHeat, cleared: this.cleared, collectedDay: this.collectedDay, money, crew, bank: this.crewBank, log: this.log, ids: Object.fromEntries(this.ids) };
  }

  /** Untrusted (a browser's storage or another peer): validate everything. Call before anyone joins. */
  restoreRun(data: unknown) {
    if (!data || typeof data !== "object") return;
    const d = data as Record<string, unknown>;
    const n = (v: unknown, max: number) => (num(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0);
    if (d.phase === "lobby" || d.phase === "playing") this.phase = d.phase;
    if (num(d.debt)) this.debt = n(d.debt, 1e12);
    this.sharkHeat = n(d.sharkHeat, MAX_HEAT);
    this.cleared = d.cleared === true;
    this.collectedDay = n(d.collectedDay, 1e9);
    // Saves from before the crew bank (no "bank") kept [cash, bank] per player: their banks merge into the crew bank.
    const old = !num(d.bank);
    let merged = 0;
    if (d.money && typeof d.money === "object") {
      for (const [k, v] of Object.entries(d.money).slice(0, 256)) {
        if (Array.isArray(v)) { this.ledger.set(k.slice(0, 64), n(v[0], 1e12)); if (old) merged += n(v[1], 1e12); }
        else if (num(v)) this.ledger.set(k.slice(0, 64), n(v, 1e12));
      }
    }
    if (d.crew && typeof d.crew === "object") {
      for (const [k, v] of Object.entries(d.crew).slice(0, 256)) { const s = strip(v, 16); if (s) this.names.set(k.slice(0, 64), s); }
    }
    if (d.ids && typeof d.ids === "object") {
      for (const [k, v] of Object.entries(d.ids).slice(0, 256)) if (typeof v === "string" && /^p\d{1,6}$/.test(v)) this.ids.set(k.slice(0, 64), v);
    }
    this.crewBank = old ? Math.min(1e12, merged) : n(d.bank, 1e12);
    const kinds = ["in", "out", "sal", "shark"];
    this.log = Array.isArray(d.log) ? (d.log as unknown[]).slice(-BANK_LOG).flatMap((e) => {
      const m = e as Record<string, unknown> | null, who = strip(m?.who, 16);
      return m && who && kinds.includes(m.k as string) && num(m.n) && m.n >= 1 ? [{ who, n: n(m.n, 1e12), k: m.k as BankMove["k"], day: n(m.day, 1e9), min: n(m.min, 1439) }] : [];
    }) : [];
    if (old && merged) this.log = [{ who: "Old accounts", n: merged, k: "in", day: 1, min: 0 }];
    this.event = null;
    this.nextEventAt = this.api.now() + nextEventDelayMs(() => this.api.rng(), 1);
  }

  snapshot(me: Player, out: SnapshotBuilder) {
    const near = [...this.pickups.values()].filter((m) => Math.hypot(m.x - me.x, m.z - me.z) <= PICKUP_VIEW);
    for (const m of near) (out.pickups ??= []).push({ id: m.id, x: quant(m.x), z: quant(m.z), amount: m.amount });
  }

  // ---- hooks other modules call ----

  /** Killed: drop 10% of cash where they fell; anyone can grab it (pickup) for 60 s. */
  wasted(pid: string, why = "") {
    const p = this.api.player(pid);
    const n = p ? Math.floor(p.cash * WASTED_DROP) : 0;
    if (!p || !n) return;
    p.cash -= n;
    const id = "m" + this.nextPickup++;
    this.pickups.set(id, { id, x: p.x, z: p.z, amount: n, until: this.api.now() + PICKUP_MS });
    this.changed(p, -n, why ? `Wasted by ${why}: dropped where you fell` : "wasted");
  }

  /** Cash on the ground at (x, z) that anyone can grab for PICKUP_MS (ROB1: a mugged wallet, spilled pockets). */
  dropCash(x: number, z: number, amount: number) {
    if (amount <= 0) return;
    const id = "m" + this.nextPickup++;
    this.pickups.set(id, { id, x, z, amount: Math.floor(amount), until: this.api.now() + PICKUP_MS });
  }

  /** Arrested with `stars`: the fine from the cash on you (the bank is safe); returns it. */
  busted(pid: string, stars: number): number {
    const p = this.api.player(pid);
    const n = p ? bustFine(p.cash, stars) : 0;
    if (!p || !n) return 0;
    p.cash -= n;
    this.changed(p, -n, "busted");
    return n;
  }

  private pickup(p: Player, id: unknown) {
    const m = typeof id === "string" ? this.pickups.get(id) : undefined;
    if (!m) return;
    if (Math.hypot(p.x - m.x, p.z - m.z) > PICKUP_RANGE) return this.api.error(p.id, "Walk closer to grab it");
    this.pickups.delete(m.id);
    this.give(p.id, m.amount, "picked up cash");
  }

  state(full = false): Partial<RoomState> {
    return {
      phase: this.phase, debt: this.debt, sharkHeat: this.sharkHeat, event: this.event, crewBank: this.crewBank,
      // Legacy fields the HUD reads until it is rewired: harmless values.
      // money = MY cash: the welcome fills it in, wallet messages keep it; a broadcast must not reset it to 0
      ...(full ? { money: 0 } : {}), target: 0, round: this.phase === "playing" ? 1 : 0, roundEndsAt: 0, savings: 0, brokeMode: false,
      stats: { won: 0, lost: 0, peak: 0, challenges: 0 }, bestRound: 0, endReason: "",
    };
  }

  handle(p: Player, msg: ClientMsg): boolean {
    switch (msg.t) {
      case "start":
        if (p.id !== this.api.hostId()) this.api.error(p.id, "Only the host can start");
        else if (this.phase === "lobby") this.start();
        return true;
      case "give_cash": this.giveCash(p, msg.to, msg.amount); return true;
      case "atm":
      case "bank": this.bank(p, msg.action, msg.amount); return true;
      case "pay_debt": this.payDebt(p, msg.amount, msg.from); return true;
      case "pickup": this.pickup(p, msg.id); return true;
    }
    return false;
  }

  // ---- cash (other modules: RoomApi take/give) ----

  take(pid: string, amount: number, reason: string): boolean {
    const p = this.api.player(pid);
    const n = whole(amount);
    if (!p || !n || n > p.cash) return false;
    p.cash -= n;
    this.changed(p, -n, reason);
    return true;
  }

  give(pid: string | null, amount: number, reason: string): void {
    const p = pid ? this.api.player(pid) : undefined;
    const n = whole(amount);
    if (!p || !n) return;
    p.cash += n;
    this.changed(p, n, reason);
  }

  /** Tell everyone; the state carries the saved money (state.saved) that host migration needs. */
  private changed(p: Player, delta = 0, reason = "") {
    if (delta) this.api.send(p.id, { t: "wallet", money: p.cash, delta, by: p.id, reason });
    this.api.send(null, { t: "player", player: pub(p) });
    this.api.sendState();
  }

  private giveCash(p: Player, toId: unknown, amount: unknown) {
    const to = typeof toId === "string" ? this.api.player(toId) : undefined;
    const n = whole(amount);
    if (!to || to === p || !to.connected || !n) return;
    if (Math.hypot(to.x - p.x, to.z - p.z) > GIVE_RANGE) return this.api.error(p.id, "Walk closer to them");
    if (n > p.cash) return this.api.error(p.id, "Not enough cash");
    p.cash -= n;
    to.cash += n;
    this.api.send(null, { t: "hand_over", from: p.id, to: to.id, amount: n });
    this.changed(p, -n, `gave ${to.name}`);
    this.changed(to, n, `from ${p.name}`);
  }

  // ---- the crew bank ----

  /** Log a crew bank move and tell the crew ("Lucas took $500 from the crew bank"). */
  private moved(who: string, k: BankMove["k"], n: number, announce = true) {
    const t = timeOfDay(this.api.mod<ClockModule>("clock").clock, this.api.now());
    const m: BankMove = { who, n, k, day: t.day, min: t.hour * 60 + t.minute };
    this.log.push(m);
    if (this.log.length > BANK_LOG) this.log.splice(0, this.log.length - BANK_LOG);
    if (announce) this.api.send(null, { t: "feed", text: moveText(m), kind: k === "shark" ? "danger" : "win" });
  }

  private bank(p: Player, action: unknown, amount: unknown) {
    const n = whole(amount);
    if (!n || (action !== "deposit" && action !== "withdraw")) return;
    const atAtm = ATMS.some((a) => Math.hypot(p.x - a.x, p.z - a.z) <= ATM_RANGE);
    if (action === "withdraw") {
      if (!atAtm) return this.api.error(p.id, "Withdraw at an ATM");
      if (n > this.crewBank) return this.api.error(p.id, "Not enough in the crew bank");
      this.crewBank -= n;
      p.cash += n;
      this.moved(p.name, "out", n);
      return this.changed(p, n, "crew bank withdrawal");
    }
    // Banking by phone is how you keep cash safe from a bust: not while the police are on you (GTA's rule).
    if (!atAtm && (this.api.mod<WantedModule>("wanted")?.stars?.(p.id) ?? 0) > 0) return this.api.error(p.id, "Lose the cops before you bank by phone");
    if (n > p.cash) return this.api.error(p.id, "Not enough cash");
    p.cash -= n;
    this.crewBank += n;
    this.moved(p.name, "in", n);
    this.changed(p, -n, "crew bank deposit");
  }

  // ---- the shark ----

  private payDebt(p: Player, amount: unknown, from: unknown) {
    const bank = from === "bank";
    if (!bank && Math.hypot(p.x - SHARK_OFFICE.x, p.z - SHARK_OFFICE.z) > DEBT_RANGE) return this.api.error(p.id, "Walk into the shark's office");
    const n = Math.min(whole(amount), this.debt);
    if (!n) return;
    if (n > (bank ? this.crewBank : p.cash)) return this.api.error(p.id, bank ? "Not enough in the crew bank" : "Not enough cash");
    this.debt -= n;
    if (bank) {
      this.crewBank -= n;
      this.moved(p.name, "sal", n);
    } else {
      p.cash -= n;
      this.changed(p, -n, "paid the shark");
    }
    this.afterDebt();
  }

  private afterDebt() {
    if (this.debt <= 0 && !this.cleared) {
      this.cleared = true;
      this.api.send(null, { t: "debt_cleared" });
      this.api.send(null, { t: "feed", text: "DEBT CLEARED! The shark tips his hat. The city is yours.", kind: "big" });
    }
    this.api.sendState();
  }

  /** The last 06:00 that has passed, as an in-game day number. */
  private collectDay(now: number) {
    const t = timeOfDay(this.api.mod<ClockModule>("clock").clock, now);
    return t.hour >= COLLECT_HOUR ? t.day : t.day - 1;
  }

  /** Morning collection: max($400, 4%) from the crew bank, then cash split evenly; a shortfall costs a fee and heat. */
  private collect(now: number) {
    const day = this.collectDay(now);
    if (day <= this.collectedDay) return;
    this.collectedDay = day;
    if (this.debt <= 0 || this.api.mod<SettingsModule>("settings").settings.shark === "off") return;
    const due = Math.min(this.debt, Math.max(COLLECT_MIN, Math.ceil(this.debt * COLLECT_RATE)));
    const crew = [...this.api.players()], had = crew.map((q) => q.cash);
    const fromBank = Math.min(due, this.crewBank);
    let left = due - fromBank;
    this.crewBank -= fromBank;
    if (fromBank) this.moved("Sal", "shark", fromBank, false); // the summary line below says it
    const spare = (q: Player) => q.cash - COLLECT_KEEP;
    let payers = crew.filter((q) => spare(q) > 0);
    while (left > 0 && payers.length) {
      const share = Math.ceil(left / payers.length);
      for (const q of payers) {
        const n = Math.min(share, spare(q), left);
        q.cash -= n;
        left -= n;
      }
      payers = payers.filter((q) => spare(q) > 0);
    }
    const fee = Math.ceil(left * LATE_FEE);
    this.debt += fee - (due - left);
    this.sharkHeat = left > 0 ? Math.min(MAX_HEAT, this.sharkHeat + 1) : Math.max(0, this.sharkHeat - 1);
    // Nobody's cash goes silently (Q3): each payer gets a wallet line, the crew one line saying who paid what and why.
    const parts = fromBank ? [`${usd(fromBank)} from the crew bank`] : [];
    crew.forEach((q, i) => {
      const n = had[i] - q.cash;
      if (!n) return;
      parts.push(`${usd(n)} from ${q.name}`);
      this.api.send(q.id, { t: "wallet", money: q.cash, delta: -n, by: q.id, reason: "Sal's 06:00 collection" });
    });
    for (const q of crew) this.api.send(null, { t: "player", player: pub(q) });
    const paid = parts.length ? ` (${parts.join(", ")})` : "";
    this.api.send(null, left > 0
      ? { t: "feed", text: `Sal's 06:00 collection: he came for ${usd(due)} and got ${usd(due - left)}${paid}. +${usd(fee)} late fee. He's sending people.`, kind: "danger" }
      : { t: "feed", text: `Sal's 06:00 collection: ${usd(due)}${paid}. Keep the crew bank topped up so he leaves your pockets alone.`, kind: "info" });
    this.afterDebt();
  }

  // ---- phase ----

  private start() {
    this.phase = "playing";
    this.api.mod<ClockModule>("clock").startRun(); // dawn, like the film's last shot
    this.debt = Math.round(START_DEBT * SHARK_SCALE[this.api.mod<SettingsModule>("settings").settings.shark]);
    this.collectedDay = this.collectDay(this.api.now());
    this.nextEventAt = this.api.now() + nextEventDelayMs(() => this.api.rng(), 1);
    this.api.send(null, { t: "feed", text: "Out of the RV. The shark wants his money.", kind: "info" });
    this.api.sendState();
  }

  tick(now: number) {
    for (const m of this.pickups.values()) if (now >= m.until) this.pickups.delete(m.id);
    if (this.phase !== "playing") return;
    this.tickEvents(now);
    this.collect(now);
  }

  // ---- casino events ----

  private tickEvents(now: number) {
    if (this.event && !isEventActive(this.event, now)) {
      this.event = null;
      this.api.send(null, { t: "event", event: null });
      this.api.sendState();
    }
    if (this.event || now < this.nextEventAt) return;
    const rng = () => this.api.rng();
    const crew = [...this.api.players()].filter((q) => q.connected);
    if (!crew.some((q) => districtOf(q.x, q.z) !== "desert")) return; // casino news waits till someone's in town (Q4 #14)
    const avgCash = crew.reduce((s, q) => s + q.cash, 0) / Math.max(1, crew.length);
    const ev = pickEvent(rng, now, { round: 1, money: avgCash, target: this.debt, brokeMode: false, last: this.lastEventKind });
    this.lastEventKind = ev.kind;
    this.event = ev;
    this.nextEventAt = ev.endsAt + nextEventDelayMs(rng, 1);
    this.api.send(null, { t: "event", event: ev });
    this.api.send(null, { t: "feed", text: `${ev.name}: ${ev.blurb}`, kind: "info" });
    // Wallet events (Tax Man, Lucky Penny, Slot Jam) hit the cash of players inside The House only: no free money
    // popping up while you drive across town (a few per in-game day at most, for whoever is at the casino).
    for (const q of crew) {
      if (q.realm || !isIndoors(q.x, q.z)) continue;
      const d = walletEffect(ev, q.cash);
      if (d > 0) this.give(q.id, d, ev.name);
      else if (d < 0) this.take(q.id, -d, ev.name);
    }
    this.api.sendState();
  }
}
