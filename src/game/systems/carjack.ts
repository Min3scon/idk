// Steal any car (ADR 0001): walk up to an ambient traffic or parked car and press F (or E). A car with a driver
// is carjacked: the host makes it a networked world car, pulls the driver out as a networked NPC (everyone sees
// the door fly open and them tumble) and seats you. A locked parked car needs the key held for 2 s to smash a
// window (the host rolls for the alarm). The ambient car is held still until the host answers.
import { CAR_ENTER_RANGE } from "../../../shared/cars";
import { HATS, OUTFITS } from "../../../shared/cosmetics";
import { playSample } from "../../audio/samples";
import { isIndoors } from "../../../shared/town";
import type { Look } from "../../../shared/protocol";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { doAct } from "./acts";

/** Set by the inventory when a crowbar is in hand: parked cars get pried instead of elbowed. */
export const smashTool = { crowbar: false };

const SMASH_S = 2;
let ctx: GameCtx;
let target = -1, smashing = -1, smashT = 0, pending = -1, pendingT = 0, hotwire = false;

const traffic = () => ctx.world.townLife.traffic;

/** Prompt text for the ambient car in reach, or "". */
export function ambientCarLabel(): string {
  if (target < 0) return "";
  const c = traffic().car(target);
  if (smashing === target) return `Smashing the window ${Math.round((smashT / SMASH_S) * 100)}%`;
  return !c.parked ? "Carjack!" : c.locked ? "Smash the window (hold)" : "Steal car";
}

/** The car key was pressed: steal the ambient car in reach. true = there was one. */
export function stealAmbientCar(): boolean {
  if (target < 0 || pending >= 0 || ctx.myCarId() || ctx.knockedOut()) return false;
  const c = traffic().car(target);
  face(c.x, c.z);
  if (c.parked && c.locked) { smashing = target; smashT = 0; doAct(smashTool.crowbar ? "pry" : "smash"); return true; }
  if (c.parked) hotwire = true; else doAct("carjack");
  promote(target, false);
  return true;
}

function face(x: number, z: number) {
  ctx.me.ry = Math.atan2(x - ctx.me.x, z - ctx.me.z);
  ctx.myAvatar.root.rotation.y = ctx.me.ry;
}

function promote(i: number, locked: boolean) {
  const t = traffic(), c = t.car(i);
  t.hold(i);
  pending = i; pendingT = 2.5;
  const look: Look = { color: "#" + (((i * 2654435761) >>> 8) & 0xffffff).toString(16).padStart(6, "0"), hat: HATS[i % HATS.length].id, outfit: OUTFITS[(i >> 1) % OUTFITS.length].id, accessory: "none" } as Look;
  ctx.net.send({
    t: "car_promote", local: i, model: c.model, color: c.color, x: Math.round(c.x * 100) / 100, z: Math.round(c.z * 100) / 100,
    ry: Math.atan2(c.fx, c.fz), speed: c.v, occupied: !c.parked, ...(c.parked ? {} : { driverLook: look }), locked,
    ...(c.tid >= 0 ? { tid: c.tid } : {}), // host traffic: the host knows the car and its driver
  });
}

export const carjackSystem: System = {
  name: "carjack",
  init(c) {
    ctx = c;
    // Traffic lights run on the room clock, so every friend sees the same reds.
    traffic().clock = () => (ctx.net ? ctx.net.serverNow() : performance.now()) / 1000;
  },
  update(dt) {
    const me = ctx.me;
    target = !ctx.net || ctx.myCarId() || ctx.challenge || ctx.panelTable || isIndoors(me.x, me.z) ? -1 : traffic().nearest(me.x, me.z, CAR_ENTER_RANGE);
    if (pending >= 0 && (pendingT -= dt) <= 0) { traffic().unhold(pending); pending = -1; hotwire = false; } // refused (the host said why)
    if (hotwire && ctx.myCarId() && !ctx.myAvatar.actKind()) { hotwire = false; doAct("hotwire"); } // parked: under the dash once seated
    if (smashing < 0) return;
    const held = ctx.input.down("enterVehicle") || ctx.input.down("interact");
    if (smashing !== target || !held || ctx.knockedOut()) { smashing = -1; doAct("stop"); return; }
    smashT += dt; // the smash / pry anim is timed to SMASH_S: glass bursts on the second elbow
    if (smashT >= SMASH_S) { const i = smashing; smashing = -1; hotwire = true; promote(i, true); }
  },
  onMessage(m) {
    if (m.t === "car_promoted") {
      traffic().release(m.local);
      if (pending === m.local) playSample("car_door");
      if (pending === m.local) pending = -1;
    }
  },
};
