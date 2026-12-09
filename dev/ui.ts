// Dev page for the UI with a fake in-memory Net. Open /dev/ui.html (?s=lobby|hud|broke|gameover).
import type { ChallengeInfo, ClientMsg, PlayerPublic, RoomState, ServerMsg } from "../shared/protocol";
import type { MsgOf, Net } from "../src/net/types";
import { createHud } from "../src/ui/hud";
import { createScreens } from "../src/ui/screens";

type Cb = (m: never) => void;
const subs = new Map<string, Set<Cb>>();
const statusSubs = new Set<(s: "online" | "reconnecting") => void>();
const names = ["Mia", "Bo", "Zed", "Kiki", "Rafa", "Lu", "Ox", "Pip"];
const colors = ["#5ad1ff", "#ff6b8b", "#7dff8a", "#ffc83d", "#b48cff", "#ff9a3d", "#f4f4f4", "#2fd6b5"];
const mkPlayer = (i: number): PlayerPublic => ({
  id: "p" + i, name: names[i % 8], look: { color: colors[i % 8], hat: "none", outfit: "none", accessory: "none" } as unknown as PlayerPublic["look"],
  level: 1, x: 0, z: 0, ry: 0, anim: "idle", seat: i === 1 ? { table: "bj1", seat: 0 } : null, connected: i !== 2,
});
const state: RoomState = {
  code: "QX7K", phase: "lobby", money: 1250, target: 2000, round: 1, roundEndsAt: 0, brokeMode: false,
  stats: { won: 0, lost: 0, peak: 1250, challenges: 0 }, bestRound: 3, endReason: "", hostId: "p0",
  players: [0, 1, 2].map(mkPlayer), tables: [],
};
let challenges: ChallengeInfo[] = [
  { kind: "chicken", name: "Outrun the Angry Chicken", maxReward: 400, readyAt: 0 },
  { kind: "meatball", name: "Escape the Giant Meatball", maxReward: 500, readyAt: Date.now() + 42000 },
  { kind: "ducks", name: "Duck Room Cash Grab", maxReward: 300, readyAt: 0 },
];
let status: "online" | "reconnecting" = "online";
function emit(m: ServerMsg) {
  for (const cb of subs.get(m.t) ?? []) (cb as (m: ServerMsg) => void)(m);
}
const net: Net = {
  myId: "p0",
  get state() { return state; },
  get challenges() { return challenges; },
  serverNow: () => Date.now(),
  get status() { return status; },
  send(msg: ClientMsg) {
    console.log("send", msg);
    if (msg.t === "chat") emit({ t: "chat", id: "p0", name: "You", text: msg.text });
    if (msg.t === "start") startRun();
  },
  on<T extends ServerMsg["t"]>(t: T, cb: (m: MsgOf<T>) => void) {
    if (!subs.has(t)) subs.set(t, new Set());
    subs.get(t)!.add(cb as Cb);
    return () => subs.get(t)!.delete(cb as Cb);
  },
  onStatus(cb) { statusSubs.add(cb); return () => statusSubs.delete(cb); },
};
const pushState = () => { const { players: _p, tables: _t, ...rest } = state; emit({ t: "state", state: rest }); };
function wallet(delta: number, by: string | null, reason: string) {
  state.money = Math.max(0, state.money + delta);
  state.stats.peak = Math.max(state.stats.peak, state.money);
  if (delta > 0) state.stats.won += delta; else state.stats.lost -= delta;
  emit({ t: "wallet", money: state.money, delta, by, reason });
}
function startRun() {
  Object.assign(state, { phase: "playing", round: 1, money: 1250, target: 2000, roundEndsAt: Date.now() + 180000, endReason: "", brokeMode: false });
  pushState();
}

const root = document.body;
const hud = createHud(root, net, { onEmote: (e) => console.log("emote", e), onCustomize: () => console.log("customize"), onInvite: () => console.log("invite") });
createScreens(root, net, { onStart: () => net.send({ t: "start" }) });
void hud;

const dev = document.getElementById("dev")!;
const B = (label: string, fn: () => void) => { const b = document.createElement("button"); b.textContent = label; b.onclick = fn; dev.append(b); };
B("start", startRun);
B("+300", () => wallet(300, "p1", "Blackjack"));
B("+1500", () => wallet(1500, "p0", "Roulette"));
B("-100", () => wallet(-100, "p2", "Roulette"));
B("broke", () => { state.brokeMode = !state.brokeMode; if (state.brokeMode) state.money = 180; pushState(); emit({ t: "feed", text: "🚨 BROKE MODE! Emergency challenges pay ×3", kind: "danger" }); });
B("next round", () => { state.round++; state.target = Math.round(state.target * 1.6); state.roundEndsAt = Date.now() + 180000; pushState(); });
B("25s left", () => { state.roundEndsAt = Date.now() + 25000; pushState(); });
B("gameover", () => { state.phase = "gameover"; state.endReason = Math.random() < 0.5 ? "bankrupt" : "missed_target"; state.roundEndsAt = 0; pushState(); });
B("lobby", () => { state.phase = "lobby"; pushState(); });
B("chat", () => emit({ t: "chat", id: "p1", name: "Bo", text: ["all in on red!!", "who took the chicken", "lol", "we are so broke"][Math.floor(Math.random() * 4)] }));
B("feed", () => emit({ t: "feed", text: "Bo hit BLACKJACK! +$450", kind: "big" }));
B("chal", () => emit({ t: "challenge_result", by: "p1", kind: "ducks", score: 0.8, reward: 240 }));
B("+player", () => { const p = mkPlayer(state.players.length); state.players.push(p); emit({ t: "join", player: p }); });
B("not host", () => { state.hostId = state.hostId === "p0" ? "p1" : "p0"; pushState(); });
B("reconnect", () => { status = status === "online" ? "reconnecting" : "online"; for (const c of statusSubs) c(status); });

const s = new URLSearchParams(location.search).get("s");
if (s && s !== "lobby") {
  startRun();
  wallet(300, "p1", "Blackjack");
  emit({ t: "feed", text: "Mia won $300 at Blackjack", kind: "win" });
  emit({ t: "challenge_result", by: "p1", kind: "chicken", score: 0.9, reward: 360 });
  emit({ t: "chat", id: "p1", name: "Bo", text: "all in on red!!" });
  emit({ t: "chat", id: "p2", name: "Zed", text: "noooo" });
  if (s === "broke") { state.brokeMode = true; state.money = 180; state.roundEndsAt = Date.now() + 22000; pushState(); }
  if (s === "gameover") { state.phase = "gameover"; state.endReason = "bankrupt"; state.round = 4; state.stats = { won: 5200, lost: 6450, peak: 4100, challenges: 7 }; pushState(); }
  challenges = [...challenges];
}
