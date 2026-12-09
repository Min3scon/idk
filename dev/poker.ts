// Dev page: fake in-memory Net running the real poker logic, one "Bot" seat, the panel and the 3D table.
import { AmbientLight, Color, DirectionalLight, Mesh, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TABLES } from "../shared/layout";
import type { ClientMsg, PlayerPublic, PokerTable, RoomState, ServerMsg } from "../shared/protocol";
import { createPoker } from "../shared/tables/poker";
import type { MsgOf, Net } from "../src/net/types";
import { openPokerPanel } from "../src/games/poker-panel";
import { createPokerTable3D } from "../src/world/poker3d";
import { toon } from "../src/world/materials";

const params = new URLSearchParams(location.search);
let clock = Date.now();
let last = performance.now();
const now = () => clock;

const look = { color: "#5ad1ff", hat: "none", outfit: "none", accessory: "none" } as unknown as PlayerPublic["look"];
const mkPlayer = (id: string, name: string): PlayerPublic => ({ id, name, look, level: 1, x: 0, z: 0, ry: 0, anim: "idle", seat: null, connected: true });
const state: RoomState = {
  code: "DEV1", phase: "playing", money: 5000, target: 10000, round: 1, roundEndsAt: 0, brokeMode: false,
  stats: { won: 0, lost: 0, peak: 5000, challenges: 0 }, bestRound: 0, endReason: "", hostId: "me",
  players: [mkPlayer("me", "You"), mkPlayer("bot", "Bot")], tables: [],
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
const spot = TABLES.find((t) => t.id === "poker-1")!;
const logic = createPoker(spot, {
  now,
  rng: () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32),
  money: () => state.money,
  take: (p, a, reason) => { if (a > state.money) return false; state.money -= a; emit({ t: "wallet", money: state.money, delta: -a, by: p, reason }); return true; },
  give: (p, a, reason) => { state.money += a; emit({ t: "wallet", money: state.money, delta: a, by: p, reason }); },
  broadcast: (t) => emit({ t: "table", table: structuredClone(t) }),
  feed: (text, kind) => console.log("[feed]", kind, text),
  nameOf: (id) => state.players.find((p) => p.id === id)?.name ?? id,
  canBet: () => state.phase === "playing",
});
state.tables.push(structuredClone(logic.state));

function handle(pid: string, msg: ClientMsg) {
  let err: string | null = null;
  if (msg.t === "pk_ante" || msg.t === "pk_action") err = logic.handle(pid, msg);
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

logic.sit("me");
logic.sit("bot");

function bot() {
  const t = logic.state as PokerTable;
  const s = t.seats.find((x) => x.playerId === "bot");
  if (!s) return;
  if (t.phase === "ante" && s.status === "waiting" && t.deadline > 0 && Math.random() < 0.05) handle("bot", { t: "pk_ante", table: spot.id, amount: 50 });
  if (t.phase === "deciding" && s.status === "deciding" && Math.random() < 0.03) handle("bot", { t: "pk_action", table: spot.id, action: Math.random() < 0.7 ? "call" : "fold" });
}

// 3D scene.
const canvas = document.getElementById("c") as HTMLCanvasElement;
const renderer = new WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
const scene = new Scene();
scene.background = new Color(0x2a1240);
scene.add(new AmbientLight(0xffffff, 1.4));
const sun = new DirectionalLight(0xffffff, 2);
sun.position.set(4, 10, 6);
scene.add(sun);
const floor = new Mesh(new PlaneGeometry(30, 30), toon(0x5b2a86));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);
const camera = new PerspectiveCamera(50, 1, 0.1, 100);
camera.position.set(0, 6.5, spot.z + 4.5);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 1, spot.z);
controls.update();
const table3d = createPokerTable3D(scene, (params.get("q") as "low" | "high") ?? "high");
table3d.apply(logic.state as PokerTable);
net.on("table", (m) => { if (m.table.kind === "poker") table3d.apply(m.table); });

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

let t0 = performance.now();
function frame() {
  const p = performance.now();
  const dt = Math.min(0.1, (p - t0) / 1000);
  t0 = p;
  table3d.update(p / 1000, dt);
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
frame();

setInterval(() => {
  const p = performance.now();
  clock += p - last;
  last = p;
  bot();
  logic.tick();
}, 50);

const root = document.getElementById("root")!;
let close: (() => void) | null = null;
const open = () => { close?.(); close = openPokerPanel(root, spot.id, net); };
const bar = document.getElementById("bar")!;
const btn = (label: string, f: () => void) => { const b = document.createElement("button"); b.textContent = label; b.id = "dev-" + label.replace(/\W+/g, "-").toLowerCase(); b.onclick = f; bar.appendChild(b); };
btn("Open panel", open);
btn("Skip 5s", () => { clock += 5000; });
btn("Toggle playing", () => { state.phase = state.phase === "playing" ? "lobby" : "playing"; });
btn("Stand", () => logic.leave("me"));
btn("Sit", () => logic.sit("me"));

(window as unknown as Record<string, unknown>).dev = { logic, state, net, renderer, skip: (ms: number) => (clock += ms) };
open();
