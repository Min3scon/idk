// Dev page: a fake in-memory Net running the real table logic, so the panel can be clicked through.
import { TABLES } from "../shared/layout";
import type { ClientMsg, PlayerPublic, RoomState, ServerMsg } from "../shared/protocol";
import { createBlackjack } from "../shared/tables/blackjack";
import { createRoulette } from "../shared/tables/roulette";
import type { TableLogic } from "../shared/tables/types";
import type { MsgOf, Net } from "../src/net/types";
import { openTablePanel } from "../src/games/table-panel";

const params = new URLSearchParams(location.search);
const speed = Number(params.get("speed") ?? 1);
let clock = Date.now();
let last = performance.now();
const now = () => clock;

const look = { color: "#5ad1ff", hat: "none", outfit: "none", accessory: "none" } as unknown as PlayerPublic["look"];
const mkPlayer = (id: string, name: string): PlayerPublic => ({ id, name, look, level: 1, x: 0, z: 0, ry: 0, anim: "idle", seat: null, connected: true });

const state: RoomState = {
  code: "DEV1", phase: "playing", money: 5000, target: 10000, round: 1, roundEndsAt: 0, brokeMode: false,
  stats: { won: 0, lost: 0, peak: 5000, challenges: 0 }, bestRound: 0, endReason: "", hostId: "me",
  players: [mkPlayer("me", "You"), mkPlayer("bot1", "Lucky Lou"), mkPlayer("bot2", "Dicey Dee")], tables: [],
};

const subs = new Map<string, Set<(m: ServerMsg) => void>>();
function emit(msg: ServerMsg) {
  if (msg.t === "table") {
    const i = state.tables.findIndex((t) => t.id === msg.table.id);
    if (i >= 0) state.tables[i] = msg.table; else state.tables.push(msg.table);
  } else if (msg.t === "wallet") state.money = msg.money;
  subs.get(msg.t)?.forEach((cb) => cb(msg));
}

let seed = Number(params.get("seed") ?? 7);
const logics = new Map<string, TableLogic>();
for (const spot of TABLES) {
  if (spot.kind !== "blackjack" && spot.kind !== "roulette") continue; // machines have their own panel
  const logic = (spot.kind === "blackjack" ? createBlackjack : createRoulette)(spot, {
    now,
    rng: () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32),
    money: () => state.money,
    take: (_p, a, reason) => { if (a > state.money) return false; state.money -= a; emit({ t: "wallet", money: state.money, delta: -a, by: _p, reason }); return true; },
    give: (p, a, reason) => { state.money += a; emit({ t: "wallet", money: state.money, delta: a, by: p, reason }); },
    broadcast: (t) => emit({ t: "table", table: structuredClone(t) }),
    feed: (text, kind) => { console.log("[feed]", kind, text); },
    nameOf: (id) => state.players.find((p) => p.id === id)?.name ?? id,
    canBet: () => state.phase === "playing",
  });
  logics.set(spot.id, logic);
  state.tables.push(structuredClone(logic.state));
}

function handle(pid: string, msg: ClientMsg) {
  let err: string | null = null;
  if (msg.t === "stand") { for (const l of logics.values()) l.leave(pid); }
  else if (msg.t === "bj_bet" || msg.t === "bj_action" || msg.t === "rl_bet") { const l = logics.get(msg.table); err = l ? l.handle(pid, msg) : "no table"; }
  if (err && pid === "me") emit({ t: "error", msg: err });
}

const net: Net = {
  myId: "me", state, challenges: [], status: "online",
  serverNow: now,
  send: (m) => handle("me", m),
  on<T extends ServerMsg["t"]>(type: T, cb: (msg: MsgOf<T>) => void) {
    const set = subs.get(type) ?? new Set();
    subs.set(type, set);
    const f = cb as (m: ServerMsg) => void;
    set.add(f);
    return () => set.delete(f);
  },
  onStatus: () => () => {},
};

// Bots: bet and play simple strategy.
function bots() {
  for (const [id, l] of logics) {
    const t = l.state;
    for (const bot of ["bot1", "bot2"]) {
      if (t.kind === "blackjack") {
        const i = t.seats.findIndex((s) => s.playerId === bot);
        if (i < 0) continue;
        if (t.phase === "betting" && t.seats[i].status === "waiting" && t.deadline > 0 && Math.random() < 0.05) handle(bot, { t: "bj_bet", table: id, amount: 50 });
        if (t.phase === "playing" && t.turn === i && Math.random() < 0.05) {
          const v = t.seats[i].cards.reduce((a, c) => a + Math.min(10, (c % 13) + 1), 0);
          handle(bot, { t: "bj_action", table: id, action: v < 16 ? "hit" : "stand" });
        }
      } else if (t.kind === "roulette" && t.seats.includes(bot) && t.phase === "betting" && !t.bets.some((b) => b.playerId === bot) && Math.random() < 0.02) {
        handle(bot, { t: "rl_bet", table: id, bet: bot === "bot1" ? { kind: "red" } : { kind: "number", n: 17 }, amount: 100 });
      }
    }
  }
}

setInterval(() => {
  const p = performance.now();
  clock += (p - last) * speed;
  last = p;
  bots();
  for (const l of logics.values()) l.tick();
}, 50);

const root = document.getElementById("root")!;
let close: (() => void) | null = null;
function open(id: string) { close?.(); close = openTablePanel(root, id, net); }
function sit(id: string, who: string) { for (const l of logics.values()) l.leave(who); logics.get(id)!.sit(who); }

const bar = document.getElementById("bar")!;
const btn = (label: string, f: () => void) => { const b = document.createElement("button"); b.textContent = label; b.id = "dev-" + label.replace(/\W+/g, "-").toLowerCase(); b.onclick = f; bar.appendChild(b); };
btn("Open BJ", () => open("bj-1"));
btn("Sit BJ", () => { sit("bj-1", "me"); open("bj-1"); });
btn("Bots BJ", () => { sit("bj-1", "bot1"); sit("bj-1", "bot2"); });
btn("Open RL", () => open("roulette-1"));
btn("Sit RL", () => { sit("roulette-1", "me"); open("roulette-1"); });
btn("Bots RL", () => { sit("roulette-1", "bot1"); sit("roulette-1", "bot2"); });
btn("Skip 5s", () => { clock += 5000; });

(window as unknown as Record<string, unknown>).dev = { logics, state, net, skip: (ms: number) => (clock += ms) };
open(params.get("table") ?? "bj-1");
