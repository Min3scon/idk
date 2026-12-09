// Dev page: fake Net running the real horse logic, plus the 3D track with OrbitControls.
import { AmbientLight, Color, DirectionalLight, Mesh, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TABLES } from "../shared/layout";
import type { ClientMsg, HorseTable, PlayerPublic, RoomState, ServerMsg } from "../shared/protocol";
import { createHorses } from "../shared/tables/horses";
import type { MsgOf, Net } from "../src/net/types";
import { openHorsePanel } from "../src/games/horse-panel";
import { createHorseTrack } from "../src/world/horses3d";
import { toon } from "../src/world/materials";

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
const spot = TABLES.find((t) => t.kind === "horses")!;
const logic = createHorses(spot, {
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
  const err = msg.t === "horse_bet" ? logic.handle(pid, msg) : null;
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
const table = () => state.tables.find((t) => t.id === spot.id) as HorseTable;
setInterval(() => {
  const p = performance.now();
  clock += (p - last) * speed;
  last = p;
  const t = table();
  for (const bot of ["bot1", "bot2"]) if (t.seats.includes(bot) && t.phase === "betting" && Math.random() < 0.01) handle(bot, { t: "horse_bet", table: spot.id, horse: Math.floor(Math.random() * 6), amount: 50 });
  logic.tick();
}, 50);

// --- 3D ---
const renderer = new WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.setSize(innerWidth, innerHeight);
document.body.prepend(renderer.domElement);
const scene = new Scene();
scene.background = new Color(0x1a0b2a);
scene.add(new AmbientLight(0xffffff, 1.2));
const sun = new DirectionalLight(0xffffff, 2);
sun.position.set(5, 10, 6);
scene.add(sun);
const floor = new Mesh(new PlaneGeometry(36, 28), toon(0x3a1b55));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);
const camera = new PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 200);
camera.position.set(-8.5, 7.5, -4.5);
// shift the image up so the track shows above the bottom-docked panel
const offset = () => camera.setViewOffset(innerWidth, innerHeight, 0, innerHeight * 0.22, innerWidth, innerHeight);
offset();
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(-15.8, 1, -8.5);
controls.update();
const track = createHorseTrack(scene, (params.get("q") as "low" | "high") ?? "high");
addEventListener("resize", () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; offset(); camera.updateProjectionMatrix(); });
let prev = performance.now();
renderer.setAnimationLoop(() => {
  const p = performance.now();
  const dt = Math.min(0.1, (p - prev) / 1000);
  prev = p;
  track.apply(table());
  track.update(p / 1000, dt, now());
  renderer.render(scene, camera);
});

// --- panel + buttons ---
const root = document.getElementById("root")!;
let close: (() => void) | null = null;
const open = () => { close?.(); close = openHorsePanel(root, spot.id, net); };
const bar = document.getElementById("bar")!;
const btn = (label: string, f: () => void) => { const b = document.createElement("button"); b.textContent = label; b.id = "dev-" + label.replace(/\W+/g, "-").toLowerCase(); b.onclick = f; bar.appendChild(b); };
btn("Open", open);
btn("Sit", () => { logic.sit("me"); open(); });
btn("Bots", () => { logic.sit("bot1"); logic.sit("bot2"); });
btn("Skip 5s", () => { clock += 5000; });
btn("Lobby/Playing", () => { state.phase = state.phase === "playing" ? "lobby" : "playing"; emit({ t: "state", state }); });
(window as unknown as Record<string, unknown>).dev = { logic, state, net, skip: (ms: number) => (clock += ms), info: () => renderer.info.render };
open();
