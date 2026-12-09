// Wanted stars on the HUD, BUSTED, and the police helicopter with its spotlight (host rules: shared/room/wanted.ts).
// Also the wardrobe: changeClothes(look) swaps what I wear without saving my profile (debug __ll.strip / __ll.outfit
// now; the houses ticket's wardrobes later). The police notice if they watch you do it.
import { AdditiveBlending, BoxGeometry, ConeGeometry, Group, Mesh, MeshBasicMaterial } from "three";
import type { Look } from "../../../shared/protocol";
import { setStars } from "../../ui/stars";
import type { GameCtx } from "../context";
import type { System } from "../system";

let ctx: GameCtx;
let heli: Group | null = null;
let rotor: Mesh | null = null;
const heliAt = { x: 0, z: 0, at: -Infinity };
const HELI_Y = 26;

function makeHeli(): Group {
  const g = new Group(), paint = new MeshBasicMaterial({ color: 0x26346b });
  const body = new Mesh(new BoxGeometry(2.4, 1.6, 4.2), paint);
  const tail = new Mesh(new BoxGeometry(0.4, 0.4, 3.6), paint);
  tail.position.set(0, 0.3, -3.8);
  rotor = new Mesh(new BoxGeometry(9, 0.1, 0.4), new MeshBasicMaterial({ color: 0x1d1a22 }));
  rotor.position.y = 1.05;
  // Spotlight: an open additive cone from the heli to the ground (apex up top).
  const beam = new Mesh(new ConeGeometry(7, HELI_Y, 24, 1, true), new MeshBasicMaterial({ color: 0xfff1b0, transparent: true, opacity: 0.16, blending: AdditiveBlending, depthWrite: false }));
  beam.position.y = -HELI_Y / 2;
  g.add(body, tail, rotor, beam);
  g.position.set(heliAt.x, HELI_Y, heliAt.z);
  ctx.scene.add(g);
  return g;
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
  init(c) { ctx = c; },
  update(dt, now) {
    if (!heli) return;
    if (now - heliAt.at > 1500) { heli.visible = false; return; }
    heli.visible = true;
    const k = Math.min(1, dt * 3);
    heli.position.x += (heliAt.x - heli.position.x) * k;
    heli.position.z += (heliAt.z - heli.position.z) * k;
    if (rotor) rotor.rotation.y += dt * 30;
  },
  onMessage(m) {
    if (m.t === "snap" && m.heli?.length) {
      heliAt.x = m.heli[0].x; heliAt.z = m.heli[0].z; heliAt.at = performance.now();
      heli ??= makeHeli();
    } else if (m.t === "wanted" && m.id === ctx.net.myId) setStars(m.stars, m.searching);
    else if (m.t === "welcome") setStars(0, false);
    else if (m.t === "busted") ctx.avatarOf(m.id)?.getUp();
    if (m.t === "busted" && m.id === ctx.net.myId) {
      Object.assign(ctx.me, { x: m.x, z: m.z, vx: 0, vz: 0 });
      ctx.cam.snap = true;
      ctx.toast("BUSTED! They took a cut of your cash and let you go on the station steps.");
    }
  },
};
