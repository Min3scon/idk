// Wanted stars on the HUD, BUSTED / ESCAPED, the police radio subtitles, the siren you hear from the moment the police
// are sent, and the police helicopter (Blender prop/heli) with its searchlight (host rules: shared/room/wanted.ts).
// Also the wardrobe: changeClothes(look) swaps what I wear without saving my profile (debug __ll.strip / __ll.outfit
// now; the houses ticket's wardrobes later). The police notice if they watch you do it.
import { AdditiveBlending, BoxGeometry, CircleGeometry, ConeGeometry, Group, Mesh, MeshBasicMaterial, type Object3D } from "three";
import type { Look } from "../../../shared/protocol";
import { WANTED_CAPS } from "../../../shared/room/wanted";
import { instance, load } from "../../assets/models";
import { confetti } from "../../ui/fx";
import { playSound } from "../../ui/sounds";
import { setStars } from "../../ui/stars";
import { startSiren } from "../../vehicles/sound";
import type { GameCtx } from "../context";
import type { System } from "../system";

let ctx: GameCtx;
let heli: Group | null = null;
let rotor: Object3D | null = null, tailRotor: Object3D | null = null;
const heliAt = { x: 0, z: 0, at: -Infinity };
const HELI_Y = 26;
let myStars = 0, siren: ReturnType<typeof startSiren> = null;
/** My stars right now (0 = not wanted). */
export const wantedStars = () => myStars;
/** Police cars I know about (from car messages), for the siren's distance. */
const police = new Map<string, { x: number; z: number }>();
let radioEl: HTMLDivElement | null = null, subEl: HTMLElement | null = null, radioT = 0, radioOver = 0, t = 0;
const RADIO_BOTTOM = "calc(var(--prompt-y, 108px) + 100px)";

function makeHeli(): Group {
  const g = new Group();
  const stand = new Mesh(new BoxGeometry(2.4, 1.6, 4.2), new MeshBasicMaterial({ color: 0x26346b })); // until the model loads
  g.add(stand);
  void load("prop/heli").then(() => {
    const m = instance("prop/heli");
    g.remove(stand);
    g.add(m);
    rotor = m.getObjectByName("rotor") ?? null;
    tailRotor = m.getObjectByName("tail_rotor") ?? null;
  }).catch(() => {});
  // Searchlight: an open additive cone to the ground on high, just the lit spot on low (no big overdraw).
  const lit = new MeshBasicMaterial({ color: 0xfff1b0, transparent: true, opacity: ctx.quality === "low" ? 0.3 : 0.16, blending: AdditiveBlending, depthWrite: false });
  const beam = ctx.quality === "low" ? new Mesh(new CircleGeometry(6, 16), lit) : new Mesh(new ConeGeometry(7, HELI_Y, 20, 1, true), lit);
  if (ctx.quality === "low") { beam.rotation.x = -Math.PI / 2; beam.position.y = -HELI_Y + 0.2; } else beam.position.y = -HELI_Y / 2;
  g.add(beam);
  g.position.set(heliAt.x, HELI_Y, heliAt.z);
  ctx.scene.add(g);
  return g;
}

/** A police radio line for about 4.5 s, above the key prompt and the subtitle line (it sat on top of "F Get out"). */
function radio(text: string) {
  if (!radioEl) {
    radioEl = document.createElement("div");
    radioEl.style.cssText = "position:fixed;left:50%;bottom:" + RADIO_BOTTOM + ";transform:translateX(-50%);z-index:31;pointer-events:none;max-width:70vw;padding:6px 14px;border-radius:10px;background:#1b0f2e;border:2px solid #3f7bff;color:#9fe8ff;font:700 15px system-ui,sans-serif;text-align:center;transition:opacity .4s,visibility .4s";
    document.body.append(radioEl);
  }
  radioEl.textContent = `POLICE RADIO: ${text}`;
  radioEl.style.opacity = "1";
  radioEl.style.visibility = "visible";
  radioT = 4.5;
}

/** Wear `look` now (everyone sees it); my saved profile keeps my usual clothes. */
export function changeClothes(look: Look) {
  ctx.myAvatar.setLook(look);
  ctx.net?.send({ t: "profile", name: ctx.profile.name, look, level: ctx.profile.level });
}

/** window.__ll helpers (?debug=1). */
export const wantedDebug = {
  stars(n: number) { ctx.net?.send({ t: "debug_stars", n }); },
  /** Down to boxers and a vest. */
  strip() { changeClothes({ ...ctx.profile.look, hat: "none", glasses: "none", top: "none", bottom: "none", shoes: "none" }); },
  /** Put on these clothes; no argument = back into my own. */
  outfit(look?: Partial<Look>) { changeClothes({ ...ctx.profile.look, ...look }); },
};

export const wantedSystem: System = {
  name: "wanted",
  init(c) { ctx = c; WANTED_CAPS.low = c.quality === "low"; }, // a low-preset host sends fewer cop cars
  update(dt, now) {
    t += dt;
    // faded out AND hidden: a see-through line stayed in the page text for 15 minutes (Q4 R27)
    if (radioEl && radioT > 0 && (radioT -= dt) <= 0) { radioEl.style.opacity = "0"; radioEl.style.visibility = "hidden"; }
    else if (radioEl && radioT > 0) { // a two-line story subtitle reached up under the radio line: sit on top of it (Z18)
      subEl ??= document.querySelector<HTMLElement>(".hm-sub");
      const top = Math.round(subEl?.classList.contains("on") ? subEl.getBoundingClientRect().top : innerHeight);
      if (top !== radioOver) {
        radioOver = top;
        radioEl.style.bottom = top > innerHeight / 2 ? `max(${RADIO_BOTTOM}, ${innerHeight - top + 8}px)` : RADIO_BOTTOM;
      }
    }
    // The siren from the moment the police are sent: faint far off, loud as the nearest cruiser closes in.
    if (myStars > 0) {
      siren ??= startSiren("police");
      let d = Infinity;
      for (const p of police.values()) d = Math.min(d, Math.hypot(p.x - ctx.me.x, p.z - ctx.me.z));
      siren?.setVolume(Math.max(0.3, 1 - d / 150) * 0.9);
    } else if (siren) { siren.stop(); siren = null; }
    if (!heli) return;
    if (now - heliAt.at > 1500) { heli.visible = false; return; }
    heli.visible = true;
    const k = Math.min(1, dt * 3), vx = (heliAt.x - heli.position.x) * k, vz = (heliAt.z - heli.position.z) * k;
    heli.position.x += vx; heli.position.z += vz;
    heli.position.y = HELI_Y + Math.sin(t * 1.7) * 0.4; // goofy bob
    if (Math.abs(vx) + Math.abs(vz) > 0.01) heli.rotation.y += ((Math.atan2(vx, vz) - heli.rotation.y + Math.PI * 3) % (Math.PI * 2) - Math.PI) * k;
    heli.rotation.x = Math.min(0.25, Math.hypot(vx, vz) / Math.max(dt, 1e-3) * 0.012); // nose down when it hurries
    if (rotor) rotor.rotation.y += dt * 30;
    if (tailRotor) tailRotor.rotation.x += dt * 40;
  },
  onMessage(m) {
    if (m.t === "snap") {
      if (m.heli?.length) { heliAt.x = m.heli[0].x; heliAt.z = m.heli[0].z; heliAt.at = performance.now(); heli ??= makeHeli(); }
      for (const c of m.cars ?? []) { const p = police.get(c.id); if (p) { p.x = c.x; p.z = c.z; } }
    } else if (m.t === "car") {
      if (m.car.owner === "police" && !m.gone) police.set(m.car.id, { x: m.car.x, z: m.car.z });
      else police.delete(m.car.id);
    } else if (m.t === "wanted" && m.id === ctx.net.myId) { myStars = m.stars; setStars(m.stars, m.searching, m.ms, m.hide, m.cuff, m.door); }
    else if (m.t === "welcome") { myStars = 0; setStars(0, false); police.clear(); }
    else if (m.t === "radio" && m.id === ctx.net.myId) radio(m.text);
    else if (m.t === "escaped" && m.id === ctx.net.myId) { confetti(document.body, 60); playSound("bigwin"); } // the card is the combat HUD's
    else if (m.t === "busted") ctx.avatarOf(m.id)?.getUp();
    if (m.t === "busted" && m.id === ctx.net.myId) {
      Object.assign(ctx.me, { x: m.x, z: m.z, vx: 0, vz: 0, ry: m.ry ?? ctx.me.ry });
      if (m.ry !== undefined) ctx.cam.yaw = m.ry; // facing the street, the camera out front: the station behind you, no door in the lens
      ctx.cam.snap = true;
      // the BUSTED! card is the combat HUD's (combat.ts), like CASHED OUT
    }
  },
};
