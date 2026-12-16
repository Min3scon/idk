// The team in 3D: one game avatar each (src/avatar, looks from team.ts), a name tag, and a walker that carries out
// life.ts plans: walk a furniture-free path (room.ts), hop into a seat from beside it, then type, test, cook, eat,
// watch TV... with the game's own anims and acts. No allocations per frame.
import { CanvasTexture, LinearFilter, SRGBColorSpace, Sprite, SpriteMaterial, Vector3, type Camera, type Scene } from "three";
import { createAvatar, type Avatar } from "../avatar/avatar";
import type { Anim, EmoteId } from "../../shared/protocol";
import type { BodyId } from "../../shared/look";
import { Life, type Doing, type Plan } from "./life";
import { SPOT, findPath, type Spot } from "./room";
import { TEAM, type Key } from "./team";

const WALK = 1.45, HURRY = 1.9, HOP = 0.5, TURN = 9;
/** Root height below a seat's top for a seated body (hips rest on the cushion, feet clear of the floor). */
const SIT_DROP: Record<BodyId, number> = { bean: 0.2, tall: 0.26, round: 0.18 };
const SEATED_ANIM: Partial<Record<Doing, Anim>> = { type: "drive", triage: "drive", game: "drive" };
type Phase = "walk" | "hopIn" | "do" | "hopOut";

export interface Person {
  key: Key; av: Avatar; tag: Sprite; tagDraw: (hot: boolean) => void; body: BodyId;
  x: number; z: number; ry: number; y: number;
  plan: Plan | null; spot: Spot | null; tx: number; tz: number; tr: number;
  phase: Phase; path: number[]; pi: number; t: number; doT: number; beat: number; seated: boolean;
  /** After hopping out: the plan to start. */
  after: Plan | null;
  look: Anim; hot: boolean;
}

export interface People {
  list: Person[];
  byKey: Map<Key, Person>;
  update(dt: number, now: number): void;
  /** The person under a screen point (px), or null. */
  pick(px: number, py: number, w: number, h: number, camera: Camera): Person | null;
  setHot(k: Key | null): void;
  /** Someone is at the stove cooking / playing the TV game right now. */
  cooking(): boolean;
  gaming(): boolean;
  say(k: Key, text: string): void;
}

function nameTag(name: string): { sprite: Sprite; draw: (hot: boolean) => void } {
  const c = document.createElement("canvas"), g = c.getContext("2d")!;
  c.width = 256; c.height = 64;
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace; tex.minFilter = LinearFilter; tex.generateMipmaps = false;
  const sprite = new Sprite(new SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true }));
  sprite.renderOrder = 998;
  const draw = (hot: boolean) => {
    g.clearRect(0, 0, 256, 64);
    g.font = '900 30px "Nunito", system-ui, sans-serif';
    const w = Math.min(244, g.measureText(name).width + 34);
    g.fillStyle = hot ? "#f2b632" : "rgba(27,15,46,0.82)"; g.strokeStyle = "#1b0f2e"; g.lineWidth = 4;
    g.beginPath(); g.roundRect((256 - w) / 2, 10, w, 44, 22); g.fill(); g.stroke();
    g.fillStyle = hot ? "#1b0f2e" : "#fff1d6"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(name, 128, 33);
    tex.needsUpdate = true;
  };
  draw(false);
  sprite.scale.set(1.12, 0.28, 1);
  return { sprite, draw };
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const _v = new Vector3();

export function createPeople(scene: Scene, life: Life, rand: () => number = Math.random): People {
  const list: Person[] = TEAM.map((m, i) => {
    const av = createAvatar(m.look, "low"), { sprite, draw } = nameTag(m.first);
    sprite.position.y = 1.85;
    av.root.add(sprite);
    scene.add(av.root);
    // start spread along the windows and the middle of the room (the first plans walk them where they belong)
    const x = -6 + (i % 7) * 2, z = i < 7 ? -5.2 : 0.2;
    return {
      key: m.key, av, tag: sprite, tagDraw: draw, body: m.look.body ?? "bean", x, z, ry: Math.PI, y: 0,
      plan: null, spot: null, tx: x, tz: z, tr: 0, phase: "do" as Phase, path: [], pi: 0, t: 0, doT: 1e9, beat: 1e9, seated: false, after: null,
      look: "idle" as Anim, hot: false,
    };
  });
  const byKey = new Map(list.map((p) => [p.key, p]));

  const setAnim = (p: Person, a: Anim) => { if (p.look !== a) { p.look = a; p.av.setAnim(a); } };
  const quiet = (p: Person) => { p.av.playAct("stop"); p.av.stopEmote(); };

  function start(p: Person, plan: Plan) {
    p.plan = plan;
    p.spot = plan.spot ? SPOT.get(plan.spot) ?? null : null;
    const ax = p.spot ? p.spot.ax : plan.at!.x, az = p.spot ? p.spot.az : plan.at!.z;
    p.tx = ax; p.tz = az; p.tr = p.spot ? p.spot.ry : plan.at!.ry;
    p.path = findPath(p.x, p.z, ax, az);
    p.pi = 0; p.t = 0;
    p.phase = "walk";
    setAnim(p, "walk");
  }

  function arrive(p: Person, now: number) {
    p.t = 0;
    if (p.spot?.seat !== undefined) { p.phase = "hopIn"; setAnim(p, SEATED_ANIM[p.plan!.doing] ?? "sit"); return; }
    begin(p);
  }

  /** At the spot: start doing the plan (its anim, first gesture, words). */
  function begin(p: Person) {
    const d = p.plan!.doing;
    p.phase = "do"; p.doT = p.plan!.secs; p.beat = 0.3 + rand() * 0.8;
    if (p.seated) setAnim(p, SEATED_ANIM[d] ?? "sit");
    else setAnim(p, d === "chat" || d === "board" || (d === "meet" && !p.spot?.seat) ? "chat" : d === "window" && rand() < 0.4 ? "phone" : "idle");
    if (d === "review" || d === "read" || d === "test") p.av.playAct("phone");
    if (d === "stretch") p.av.playEmote("yawn");
    life.arrived(p.key, p.plan!);
  }

  /** Every few seconds while doing: the small gestures that make it look like the thing. */
  function gesture(p: Person) {
    const d = p.plan!.doing, r = rand();
    let next = 3 + r * 2;
    switch (d) {
      case "eat": case "eatDesk": p.av.playAct("eat"); next = 3.2 + r * 1.5; break;
      case "coffee": case "brew": case "drift": p.av.playAct("drink"); next = 3.5; break;
      case "cook": p.av.playAct(r < 0.3 ? "rummage" : "brew"); next = 2.6; break;
      case "water": p.av.playAct("drop"); next = 2.4; break;
      case "test": if (r < 0.35) p.av.playEmote((["thumbsUp", "point", "facepalm"] as EmoteId[])[Math.floor(r * 8.5) % 3]); else p.av.playAct("phone"); next = 4 + r * 3; break;
      case "board": if (r < 0.4) p.av.playEmote("point"); next = 4 + r * 2; break;
      case "scold": p.av.playEmote("point"); next = 99; break;
      case "meet": case "tv": case "game": case "review": { // look at whoever is talking / the TV
        const other = list[Math.floor(r * list.length)];
        if (d === "tv" || d === "game") p.av.glance(-7.5, -6, 3);
        else if (other !== p && other.plan?.doing === d) p.av.glance(other.x, other.z, 2.5);
        next = 2.5 + r * 2;
        break;
      }
    }
    p.beat = next;
  }

  function face(p: Person, want: number, dt: number) {
    const d = wrap(want - p.ry);
    p.ry += Math.sign(d) * Math.min(Math.abs(d), TURN * dt);
  }

  function step(p: Person, dt: number, now: number) {
    if (life.interrupts.has(p.key) && p.phase !== "hopOut") { // real work (or Maya) calls: drop it and go
      quiet(p);
      const plan = life.next(p.key, now);
      if (!p.plan && plan.spot) { // the very first plan: just be there already (the page fills instantly)
        const s = SPOT.get(plan.spot)!;
        p.plan = plan; p.spot = s; p.tr = p.ry = s.ry;
        p.seated = s.seat !== undefined;
        p.x = p.seated ? s.x : s.ax; p.z = p.seated ? s.z : s.az; p.y = p.seated ? s.seat! - SIT_DROP[p.body] : 0;
        begin(p);
      } else if (p.seated && plan.spot !== p.spot?.id) { p.after = plan; p.phase = "hopOut"; p.t = 0; setAnim(p, "idle"); }
      else if (p.seated) { p.plan = plan; begin(p); }
      else start(p, plan);
    }
    p.t += dt;
    let speed = 0;
    switch (p.phase) {
      case "walk": {
        const v = p.plan?.doing === "scold" || p.plan?.doing === "back" ? HURRY : WALK;
        let left = v * dt;
        while (left > 0 && p.pi < p.path.length) {
          const wx = p.path[p.pi], wz = p.path[p.pi + 1], dx = wx - p.x, dz = wz - p.z, dist = Math.hypot(dx, dz);
          if (dist <= left) { p.x = wx; p.z = wz; left -= dist; p.pi += 2; continue; }
          p.x += (dx / dist) * left; p.z += (dz / dist) * left; left = 0;
          face(p, Math.atan2(dx, dz), dt);
        }
        speed = v;
        if (p.pi >= p.path.length) { face(p, p.tr, dt); speed = 0; if (Math.abs(wrap(p.tr - p.ry)) < 0.6 || p.t > 3) arrive(p, now); }
        break;
      }
      case "hopIn": case "hopOut": {
        const s = p.spot!, u = Math.min(1, p.t / HOP), e = u * u * (3 - 2 * u), inn = p.phase === "hopIn";
        const top = s.seat! - SIT_DROP[p.body], from = inn ? 0 : top, to = inn ? top : 0;
        p.x = inn ? s.ax + (s.x - s.ax) * e : s.x + (s.ax - s.x) * e;
        p.z = inn ? s.az + (s.z - s.az) * e : s.z + (s.az - s.z) * e;
        p.y = from + (to - from) * e + Math.sin(Math.PI * u) * 0.22;
        face(p, s.ry, dt * 1.5);
        if (u >= 1) {
          p.seated = inn;
          if (inn) { p.ry = s.ry; begin(p); }
          else { p.y = 0; const a = p.after ?? life.next(p.key, now); p.after = null; start(p, a); }
        }
        break;
      }
      case "do": {
        if (p.plan?.doing === "chat") { // face whoever else is chatting
          let best: Person | null = null, bd = 9;
          for (const o of list) if (o !== p && (o.plan?.doing === "chat" || o.plan?.doing === "drift" || o.plan?.doing === "brew") && o.phase === "do") { const d = Math.hypot(o.x - p.x, o.z - p.z); if (d < bd) { bd = d; best = o; } }
          face(p, best ? Math.atan2(best.x - p.x, best.z - p.z) : p.tr, dt);
        } else if (p.plan?.doing === "scold") {
          const d = life.drifter ? byKey.get(life.drifter.key) : null;
          face(p, d ? Math.atan2(d.x - p.x, d.z - p.z) : p.tr, dt);
        } else face(p, p.tr, dt);
        p.beat -= dt;
        if (p.beat <= 0) gesture(p);
        p.doT -= dt;
        if (p.doT <= 0) {
          const plan = life.next(p.key, now);
          if (plan.spot && plan.spot === p.spot?.id) { p.plan = plan; begin(p); } // same place, carry on
          else {
            quiet(p);
            if (p.seated) { p.after = plan; p.phase = "hopOut"; p.t = 0; setAnim(p, "idle"); }
            else start(p, plan);
          }
        }
        break;
      }
    }
    const root = p.av.root;
    root.position.set(p.x, p.y, p.z);
    root.rotation.y = p.ry;
    p.av.update(dt, speed);
  }

  const people: People = {
    list, byKey,
    update(dt, now) { for (const p of list) step(p, dt, now); },
    pick(px, py, w, h, camera) {
      let best: Person | null = null, bd = 48 * 48;
      for (const p of list) {
        _v.set(p.x, p.y + (p.seated ? 0.9 : 1.15), p.z).project(camera);
        if (_v.z > 1) continue;
        const sx = (_v.x * 0.5 + 0.5) * w, sy = (-_v.y * 0.5 + 0.5) * h, d = (sx - px) ** 2 + (sy - py) ** 2;
        if (d < bd) { bd = d; best = p; }
      }
      return best;
    },
    setHot(k) { for (const p of list) { const hot = p.key === k; if (hot !== p.hot) { p.hot = hot; p.tagDraw(hot); } } },
    cooking: () => list.some((p) => p.plan?.doing === "cook" && p.phase === "do"),
    gaming: () => list.some((p) => p.plan?.doing === "game" && p.phase === "do"),
    say(k, text) { byKey.get(k)?.av.say(text); },
  };
  return people;
}
