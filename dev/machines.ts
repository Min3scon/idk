// Dev page: fake in-memory Net running the real machine logic. ?game=slots&seed=7&watch=1
import { TABLES } from "../shared/layout";
import type { ClientMsg, PlayerPublic, RoomState, ServerMsg } from "../shared/protocol";
import { createMachine } from "../shared/tables/machines";
import type { TableLogic } from "../shared/tables/types";
import type { MsgOf, Net } from "../src/net/types";
import { openMachinePanel } from "../src/games/machine-panel";

const params = new URLSearchParams(location.search);
const now = () => Date.now();
const look = { color: "#5ad1ff", hat: "none", outfit: "none", accessory: "none" } as unknown as PlayerPublic["look"];
const mkPlayer = (id: string, name: string): PlayerPublic => ({ id, name, look, level: 1, x: 0, z: 0, ry: 0, anim: "idle", seat: null, connected: true });
const state: RoomState = {
  code: "DEV1", phase: "playing", money: 5000, target: 10000, round: 1, roundEndsAt: 0, brokeMode: false,
  stats: { won: 0, lost: 0, peak: 5000, challenges: 0 }, bestRound: 0, endReason: "", hostId: "me",
  players: [mkPlayer("me", "You"), mkPlayer("bot1", "Lucky Lou")], tables: [],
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
for (const spot of TABLES.filter((t) => t.kind === "machine")) {
  const logic = createMachine(spot, {
    now, rng: () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32),
    money: () => state.money,
    take: (p, a, reason) => { if (a > state.money) return false; state.money -= a; emit({ t: "wallet", money: state.money, delta: -a, by: p, reason }); return true; },
    give: (p, a, reason) => { state.money += a; emit({ t: "wallet", money: state.money, delta: a, by: p, reason }); },
    broadcast: (t) => emit({ t: "table", table: structuredClone(t) }),
    feed: (text, kind) => console.log("[feed]", kind, text),
    nameOf: (id) => state.players.find((p) => p.id === id)?.name ?? id,
    canBet: () => state.phase === "playing",
  });
  logics.set(spot.id, logic);
  state.tables.push(structuredClone(logic.state));
}
function handle(pid: string, msg: ClientMsg) {
  if (msg.t !== "play") return;
  const err = logics.get(msg.table)?.handle(pid, msg) ?? "no table";
  if (err && pid === "me") emit({ t: "error", msg: err });
}
const net: Net = {
  myId: "me", state, challenges: [], status: "online", serverNow: now,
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

const root = document.getElementById("root")!;
let close: (() => void) | null = null;
let botTimer = 0;
function open(game: string, watch: boolean) {
  close?.();
  clearInterval(botTimer);
  const spot = TABLES.find((t) => t.kind === "machine" && t.game === game)!;
  const l = logics.get(spot.id)!;
  l.leave("me"); l.leave("bot1");
  l.sit(watch ? "bot1" : "me");
  if (watch) botTimer = window.setInterval(() => handle("bot1", { t: "play", table: spot.id, amount: 50, choice: { coinflip: "tails", highlow: l.state.kind === "machine" && l.state.card > 7 ? "lower" : "higher", dice: 6, crash: 2, cups: 1 }[game as "dice"] }), 900);
  close = openMachinePanel(root, spot.id, net);
}
const bar = document.getElementById("bar")!;
const btn = (label: string, f: () => void) => { const b = document.createElement("button"); b.textContent = label; b.id = "dev-" + label.replace(/\W+/g, "-").toLowerCase(); b.onclick = f; bar.appendChild(b); };
for (const g of ["slots", "coinflip", "wheel", "highlow", "dice", "plinko", "crash", "cups"]) btn(g, () => open(g, false));
btn("watch bot", () => open(params.get("game") ?? "slots", true));
btn("toggle phase", () => { state.phase = state.phase === "playing" ? "lobby" : "playing"; emit({ t: "state", state: { ...state } }); });
open(params.get("game") ?? "slots", params.get("watch") === "1");
