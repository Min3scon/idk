// Interiors (client): a front door on every building near you with an "Enter <name>" prompt, the quick fade in and
// out, standing inside (the interior's walls and furniture become my solids), searching containers by holding E,
// and leaving by the door. The host (shared/room/interiors.ts) decides; this only asks and shows.

import { BoxGeometry, InstancedMesh, Matrix4, Quaternion, Vector3 } from "three";
import { LISTING_AT, homeLets } from "../../../shared/homes";
import { DOORS, ENTER_RANGE, SEARCH_MS, SEARCH_RANGE, interiorFor, slotOf, type Container, type Interior } from "../../../shared/interiors";
import { timeOfDay } from "../../../shared/room/clock";
import { offLand } from "../../../shared/town";
import { lootedSound, playSample, searchSound } from "../../audio/samples";
import { playSound } from "../../ui/sounds";
import { keyOf } from "../../ui/settings-logic";
import { toon } from "../../world/materials";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { isRobbing } from "./shops";
import { doAct } from "./acts";

const VERB: Record<Container["kind"], string> = { drawer: "Search the drawers", register: "Empty the till", safe: "Crack the safe", jewels: "Grab the jewels", locker: "Search the locker" };
const DOOR_VIEW = 70, MAX_DOORS = 96, CELL = 32;

let ctx: GameCtx;
let mine: (() => void) | null = null;
let searching: { c: Container; start: number; ms: number } | null = null;
let looted = new Set<string>();
let fade: HTMLDivElement, bar: HTMLDivElement;
let doorMesh: InstancedMesh;
let doorsAt = { x: Infinity, z: Infinity };
/** Homes (homes.ts) dress an owned interior with the crew's furniture before it's shown. */
export const interiorHooks = { decorate: (it: Interior) => it };
/** Main-thread ms of the last enter/exit (window.__ll.ctx reads it through stats). */
export const interiorStats = { lastSwapMs: 0, inside: -1 };

// doors bucketed in 32 m cells for the prompt and the door props
const grid = new Map<number, number[]>();
const cellKey = (x: number, z: number) => (Math.floor(x / CELL) + 512) * 4096 + Math.floor(z / CELL) + 512;
DOORS.forEach((d, i) => { if (d) { const k = cellKey(d.x, d.z); (grid.get(k) ?? grid.set(k, []).get(k)!).push(i); } });
function doorsNear(x: number, z: number, r: number, out: (i: number) => void) {
  for (let gx = Math.floor((x - r) / CELL); gx <= Math.floor((x + r) / CELL); gx++)
    for (let gz = Math.floor((z - r) / CELL); gz <= Math.floor((z + r) / CELL); gz++)
      for (const i of grid.get((gx + 512) * 4096 + gz + 512) ?? []) out(i);
}

/** No act: a plain label with no key, and E does nothing. */
function setLabel(label: string, act?: () => void) {
  const btn = ctx.promptBtn;
  if (btn.classList.contains("on") && !mine) return; // something nearer (a car, a table...) owns E
  const k = act ? keyOf(ctx.input.bindings, "interact") : "";
  if (btn.dataset.label !== label + k) { btn.dataset.label = label + k; btn.innerHTML = act ? `${label} <kbd>${k}</kbd>` : label; }
  btn.classList.add("on");
  mine = act ?? noop;
}
const noop = () => {};

/** Z23: the owner's lock refuses me at this door (the host still decides if I knock anyway). */
function lockedOut(building: number) {
  const l = LISTING_AT.get(building), o = l && ctx.net.state.homes?.owned[l.id];
  return !!o && !homeLets(o.lock, o.by === ctx.net.myId);
}

function blink(work: () => void) {
  fade.style.transition = "none";
  fade.style.opacity = "1";
  const t0 = performance.now();
  work();
  interiorStats.lastSwapMs = performance.now() - t0;
  requestAnimationFrame(() => { fade.style.transition = "opacity .28s ease-out"; fade.style.opacity = "0"; });
}

function night() {
  const c = ctx.net?.state.clock;
  return c ? timeOfDay(c, ctx.net.serverNow()).night >= 0.5 : false;
}

/** Door props: the nearest MAX_DOORS front doors within DOOR_VIEW, re-placed when you've moved 10 m. */
function placeDoors() {
  const { me } = ctx, m = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), p = new Vector3(), one = new Vector3(1, 1, 1);
  doorsAt = { x: me.x, z: me.z };
  let n = 0;
  doorsNear(me.x, me.z, DOOR_VIEW, (i) => {
    const d = DOORS[i]!;
    if (n >= MAX_DOORS) return;
    // the door sits on the facade, 1 m behind where you stand
    p.set(d.x - Math.sin(d.ry) * 0.94, 1.1, d.z - Math.cos(d.ry) * 0.94);
    doorMesh.setMatrixAt(n++, m.compose(p, q.setFromAxisAngle(up, d.ry), one));
  });
  doorMesh.count = n;
  doorMesh.instanceMatrix.needsUpdate = true;
}

let knocking = 0, wetSince = 0;
function enterDoor(i: number) {
  // Homes get a knock first (you're seen doing it), then in you go; everything else just opens.
  if (!/house|apartment|mansion|trailer/.test(interiorFor(i).kind)) return doAct("openDoor"), ctx.net.send({ t: "enter", building: i });
  if (performance.now() < knocking) return;
  knocking = performance.now() + 900;
  doAct("knock");
  setTimeout(() => ctx.net.send({ t: "enter", building: i }), 800);
}

function update(now: number) {
  const { me, input } = ctx;
  const it = ctx.world.interior.active;
  // Z19: my own screen has me off the land (at sea, or an interior's spot with no room around me): ask the host
  if (!me.realm && !ctx.myCarId() && !ctx.challenge && offLand(me.x, me.z)) {
    wetSince ||= now;
    if (now - wetSince > 3000) { wetSince = now; ctx.net.send({ t: "unstuck", auto: true }); }
  } else wetSince = 0;
  if (!it && Math.hypot(me.x - doorsAt.x, me.z - doorsAt.z) > 10) placeDoors();
  doorMesh.visible = !it;
  mine = null;
  if (ctx.myCarId() || ctx.challenge || ctx.panelTable || ctx.modalOpen || ctx.talking || ctx.closeBoard || ctx.knockedOut()) { searching = null; bar.style.display = "none"; return; }
  if (!it) {
    let best = -1, bd = ENTER_RANGE - 0.4;
    doorsNear(me.x, me.z, ENTER_RANGE, (i) => { const d = DOORS[i]!, dd = Math.hypot(d.x - me.x, d.z - me.z); if (dd < bd) { bd = dd; best = i; } });
    if (best >= 0) lockedOut(best) ? setLabel("Locked") : setLabel(`Enter ${interiorFor(best).name}`, () => enterDoor(best));
  } else if (searching) {
    const c = searching.c, k = (now - searching.start) / searching.ms;
    bar.firstElementChild!.setAttribute("style", `width:${Math.min(100, k * 100)}%`);
    if (!input.down("interact") || Math.hypot(me.x - c.x, me.z - c.z) > SEARCH_RANGE) { searching = null; bar.style.display = "none"; doAct("stop"); }
    else if (k >= 1) { ctx.net.send({ t: "search", container: c.id, done: true }); searching = null; bar.style.display = "none"; }
    return;
  } else {
    let box: Container | null = null, bd = SEARCH_RANGE - 0.2;
    for (const c of it.containers) { const d = Math.hypot(c.x - me.x, c.z - me.z); if (d < bd && !looted.has(c.id) && !(c.kind === "register" && isRobbing())) { bd = d; box = c; } }
    if (box) {
      const c = box;
      setLabel(`${VERB[c.kind]} (hold)`, () => {
        ctx.net.send({ t: "search", container: c.id });
        searchSound(c.kind);
        searching = { c, start: performance.now(), ms: SEARCH_MS[c.kind] };
        bar.style.display = "block";
      });
    } else if (Math.hypot(me.x - it.exit.x, me.z - it.exit.z) < 1.8) setLabel(`Leave ${it.name}`, () => { doAct("openDoor"); ctx.net.send({ t: "exit" }); }); // the door opens at once, like going in
  }
  const act = mine as (() => void) | null; // set by setLabel above
  if (act && input.pressed("interact")) act();
}

export const interiorsSystem: System = {
  name: "interiors",
  init(c) {
    ctx = c;
    fade = document.createElement("div");
    fade.style.cssText = "position:fixed;inset:0;z-index:25;pointer-events:none;opacity:0;background:radial-gradient(circle,#1b0f2e 0%,#000 70%)";
    bar = document.createElement("div");
    bar.style.cssText = "position:fixed;left:50%;bottom:120px;width:220px;height:12px;margin-left:-110px;z-index:26;display:none;border-radius:6px;background:#1b0f2ecc;border:2px solid #fff1d6;overflow:hidden";
    bar.innerHTML = `<div style="width:0%"></div>`;
    (bar.firstElementChild as HTMLElement).style.cssText = "height:100%;background:#f2c230";
    document.body.append(fade, bar);
    const g = new BoxGeometry(1.5, 2.2, 0.14);
    doorMesh = new InstancedMesh(g, toon(0x7a3e1d), MAX_DOORS);
    doorMesh.count = 0;
    doorMesh.frustumCulled = false;
    ctx.scene.add(doorMesh);
    ctx.promptBtn.addEventListener("click", () => mine?.());
  },
  update(_dt, now) {
    if (!ctx.net) return;
    update(performance.now());
    void now;
  },
  onMessage(m) {
    if (m.t === "welcome") {
      // Z19: a new host (or a reload the host hadn't noticed yet) may have me somewhere other than the room on my
      // screen: follow it, else I'm walled into a room nobody else has, or clamped from an interior slot out to sea.
      const p = m.state.players.find((q) => q.id === m.you), b = p ? slotOf(p.x, p.z) : -1;
      if (p && b !== interiorStats.inside) interiorsSystem.onMessage!(b >= 0 ? { t: "interior", ev: "enter", building: b, x: p.x, z: p.z, looted: [] } : { t: "interior", ev: "exit", building: interiorStats.inside, x: p.x, z: p.z, ry: p.ry });
      return;
    }
    if (m.t !== "interior") return;
    const { me, world } = ctx;
    switch (m.ev) {
      case "enter": {
        const it = interiorHooks.decorate(interiorFor(m.building));
        looted = new Set(m.looted);
        blink(() => {
          world.interior.show(it, night());
          me.realm = { bounds: it.bounds, solids: it.solids };
          me.x = m.x; me.z = m.z; me.vx = me.vz = 0; me.ry = Math.PI;
          ctx.cam.yaw = 0;
          ctx.cam.snap = true;
        });
        interiorStats.inside = m.building;
        if (!playSample("door_open")) playSound("whoosh");
        break;
      }
      case "exit":
        blink(() => {
          world.interior.hide();
          me.realm = null;
          me.x = m.x; me.z = m.z; me.vx = me.vz = 0; me.ry = m.ry;
          ctx.cam.yaw = m.ry + Math.PI;
          ctx.cam.snap = true;
          placeDoors();
        });
        interiorStats.inside = -1;
        playSample("door_close");
        searching = null;
        bar.style.display = "none";
        break;
      case "looted":
        looted.add(m.id);
        lootedSound(ctx.world.interior.active?.containers.find((c) => c.id === m.id)?.kind ?? "");
        if (m.by === ctx.net.myId) { playSound("coin"); ctx.toast(`+$${m.amount}`); }
        break;
      case "noise":
        if (Math.hypot(m.x - me.x, m.z - me.z) < 60) playSound("alarm");
        break;
      case "moved":
        blink(() => { me.x = m.x; me.z = m.z; me.vx = me.vz = 0; me.ry = m.ry; ctx.cam.yaw = m.ry + Math.PI; ctx.cam.snap = true; });
        wetSince = 0;
        break;
    }
  },
};
