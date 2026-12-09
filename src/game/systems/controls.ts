// Controls: who gets the keyboard and mouse this frame, mouse/touch look, and the camera-relative move vector.

import type { GameCtx } from "../context";
import type { System } from "../system";

const LOOK_SPEED = 0.0042;
let ctx: GameCtx;
let smx = 0, smy = 0;
const cross = document.createElement("div");

export const controlsSystem: System = {
  name: "controls",
  init(c) {
    ctx = c;
    document.body.append(cross);
    ctx.bus.on("settings", () => { ctx.input.bindings = ctx.settings.bindings; });
  },
  update(dt) {
    if (!ctx.net) return;
    const { input, cam, settings } = ctx;
    input.enabled = !ctx.panelTable && !ctx.modalOpen && !ctx.talking && !ctx.closeBoard;
    if (!input.enabled) input.releaseMouse();
    const lookScale = settings.lookSensitivity * (settings.invertY ? -1 : 1);
    let [dx, dy] = input.look();
    if (settings.mouseSmooth) {
      // Exponential smoothing over ~60 ms; the remainder carries to the next frame.
      const a = 1 - Math.exp(-dt / 0.06);
      smx += dx; smy += dy;
      dx = smx * a; dy = smy * a;
      smx -= dx; smy -= dy;
    }
    // Aiming slows the look down; the weapon wheel takes the mouse instead.
    const k = ctx.combat.wheel ? 0 : ctx.combat.aim ? settings.aimSensitivity : 1;
    ctx.combat.wheelX += dx;
    ctx.combat.wheelY += dy;
    // The combat HUD draws its own crosshair while aiming.
    cross.className = "ll-cross " + (settings.crosshair === "none" || !input.enabled || ctx.combat.aim ? "" : settings.crosshair);
    cam.yaw -= dx * LOOK_SPEED * Math.abs(lookScale) * k;
    cam.pitch = Math.min(1.1, Math.max(ctx.combat.aim ? -0.45 : 0.05, cam.pitch + dy * LOOK_SPEED * lookScale * k));
    input.idleLook += dt;
    // Movement is relative to where the camera looks: W = away from the camera.
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    ctx.moveInput.x = input.x * cy + input.y * sy;
    ctx.moveInput.y = -input.x * sy + input.y * cy;
  },
};
