// Tanks: the driver aims the turret with the mouse (the chase camera swings round to look down the barrel, camera.ts)
// and fires the main gun with the attack button or the on-screen FIRE button. The host (shared/room/combat.ts) flies
// the shell and blows it up; every screen turns the turret, kicks the barrel back and shows the flash and the shell.

import { TANK_GUN } from "../../../shared/room/combat";
import type { ServerMsg } from "../../../shared/protocol";
import { playSample } from "../../audio/samples";
import { boomSound } from "../../combat/sfx";
import { combatFx } from "./combat";
import type { GameCtx } from "../context";
import type { System } from "../system";

let ctx: GameCtx;
/** Where my turret should point (world yaw), and the camera yaw I last set (mouse look moves it in between). */
let aim: number | null = null, lastCam: number | null = null;
let sentYaw = NaN, sentAt = 0, readyAt = 0, fireQueued = false, told = false;
let btn: HTMLButtonElement, fill: HTMLDivElement;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The tank I'm driving, if any. */
function myTank(): string | null {
  const id = ctx.net ? ctx.myCarId() : null, st = id ? ctx.world.vehicles.state(id) : undefined;
  return st && st.model === "tank" && st.driver === ctx.net.myId && !st.wreck ? id : null;
}

/** Camera hook while I drive a tank: mouse look since the last frame turns the aim; returns the aim relative to the hull
 *  (the chase camera orbits to it). The caller sets cam.yaw to ry + result + PI. */
export function tankAim(camYaw: number, ry: number): number {
  if (aim === null) { aim = ry; lastCam = null; }
  if (lastCam !== null) aim = wrap(aim + wrap(camYaw - lastCam));
  const rel = wrap(aim - ry);
  lastCam = ry + rel + Math.PI;
  return rel;
}

function onTank(m: Extract<ServerMsg, { t: "tank" }>) {
  const v = ctx.world.vehicles, mine = m.car === myTank();
  v.tank(m.car, mine && aim !== null ? aim : m.yaw, !!m.fire);
  if (!m.fire) return;
  const t = v.turret(m.car);
  if (!t) return;
  const fx = combatFx(), d = Math.hypot(t.x - ctx.me.x, t.z - ctx.me.z);
  fx.muzzle(t.x, t.y, t.z, true);
  fx.puff(t.x, t.y, t.z, "flash", 2);
  fx.puff(t.x, t.y - 0.4, t.z, "smoke", 8);
  fx.tracer(t.x, t.y, t.z, m.fire.x, 0.7, m.fire.z, 0xffb03a, 5);
  if (!playSample("gun_big", { dist: d, vol: 1.6, rate: 0.55 })) boomSound(d);
  if (mine) { ctx.juice.shake(0.55, 0.3); ctx.juice.punch(5, 0.25); }
  else if (d < 25) ctx.juice.shake(0.35 * (1 - d / 25), 0.3);
}

export const tankSystem: System = {
  name: "tank",
  init(c) {
    ctx = c;
    btn = document.createElement("button");
    btn.style.cssText = "position:fixed;right:22px;bottom:120px;z-index:26;display:none;width:96px;height:96px;border-radius:50%;border:4px solid #1b0f2e;background:#ff6b3d;color:#1b0f2e;font:900 20px 'Bowlby One',Impact,system-ui;box-shadow:4px 4px 0 #1b0f2e;cursor:pointer;overflow:hidden;padding:0;touch-action:none";
    btn.innerHTML = `<div style="position:absolute;inset:0;background:#1b0f2e55;transform-origin:bottom;transform:scaleY(0)"></div><span style="position:relative">FIRE</span>`;
    fill = btn.firstElementChild as HTMLDivElement;
    btn.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); fireQueued = true; });
    document.body.append(btn);
  },
  update() {
    const id = myTank();
    if (!id) { aim = null; lastCam = null; btn.style.display = "none"; fireQueued = false; return; }
    const now = performance.now(), v = ctx.world.vehicles;
    if (!told) { told = true; ctx.toast("TANK! Move the mouse to aim the turret, click (or FIRE) to shoot"); }
    btn.style.display = "block";
    fill.style.transform = `scaleY(${Math.max(0, Math.min(1, (readyAt - now) / TANK_GUN.reloadMs))})`;
    if (aim !== null) {
      v.tank(id, aim);
      if (now - sentAt > 150 && !(Math.abs(wrap(aim - sentYaw)) < 0.03)) { sentAt = now; sentYaw = aim; ctx.net.send({ t: "tank_aim", yaw: aim }); }
    }
    const pull = fireQueued || (ctx.input.enabled && ctx.input.pressed("attack"));
    fireQueued = false;
    if (!pull || now < readyAt) return;
    const t = v.turret(id);
    if (!t) return;
    readyAt = now + TANK_GUN.reloadMs;
    ctx.net.send({ t: "tank_fire", yaw: t.yaw });
  },
  onMessage(m) {
    if (m.t === "tank") onTank(m);
  },
};
