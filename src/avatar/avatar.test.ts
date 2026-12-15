import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3, type Object3D } from "three";
import { ANIMS, BODY_EMOTES, type Anim } from "../../shared/protocol";
import { EMOTE_DEFS } from "./poses";

// createAvatar draws speech/emote bubbles on canvases; node has no DOM, so give it inert ones.
const ctx = new Proxy({}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => {}), set: () => true });
(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
const { createAvatar } = await import("./avatar");

test("emote list: unique ids and icon keys, every id has keyframes", () => {
  assert.ok(BODY_EMOTES.length >= 24, `only ${BODY_EMOTES.length} emotes`);
  assert.equal(new Set(BODY_EMOTES.map((e) => e.id)).size, BODY_EMOTES.length, "duplicate emote id");
  assert.equal(new Set(BODY_EMOTES.map((e) => e.icon)).size, BODY_EMOTES.length, "duplicate icon key");
  for (const e of BODY_EMOTES) {
    assert.ok(e.name.length > 0, e.id);
    const def = EMOTE_DEFS[e.id];
    assert.ok(def && def.keys.length >= 2, `${e.id} has no keyframes`);
    assert.ok(def.keys.every(([t], i) => i === 0 || t > def.keys[i - 1][0]), `${e.id} key times not increasing`);
  }
});

function assertFinite(o: Object3D, label: string) {
  o.traverse((n) => {
    const v = [...n.position.toArray(), ...n.quaternion.toArray(), ...n.scale.toArray()];
    assert.ok(v.every(Number.isFinite), `${label}: ${n.name || n.type} not finite`);
    assert.ok(Math.abs(n.position.y) < 20, `${label}: ${n.name || n.type} flew off (${n.position.y})`);
  });
}

function run(a: ReturnType<typeof createAvatar>, secs: number, speed: number, label: string) {
  for (let i = 0; i < secs * 60; i++) a.update(i % 7 === 0 ? 0.1 : 1 / 60, speed);
  assertFinite(a.root, label);
}

test("pose blending stays finite through every anim, emote and one-shot", () => {
  const a = createAvatar({ color: "#5ad1ff", hat: "cap", outfit: "hoodie", accessory: "shades" }, "low");
  for (const an of ANIMS) {
    a.setAnim(an as Anim);
    a.setAim(an.startsWith("aim") ? 0.6 : 0);
    run(a, 0.3, an === "run" ? 6 : an === "walk" ? 3 : 0, an);
  }
  a.setAnim("idle");
  for (const e of BODY_EMOTES) {
    a.playEmote(e.id);
    run(a, 0.4, 0, e.id);
  }
  a.stopEmote();
  a.setHeld("rifle");
  a.setAnim("aimRifle");
  for (const k of ["pistol", "smg", "rifle", "shotgun", "launcher"] as const) { a.fire(k); run(a, 0.1, 0, k); }
  a.swing(); a.flinch(1.2); run(a, 0.3, 0, "swing+flinch");
  a.throwThing(); a.reload(); run(a, 1, 0, "throw+reload");
  a.ragdoll({ x: 4, y: 6, z: -3 });
  run(a, 4, 0, "ragdoll");
  a.getUp();
  run(a, 2, 0, "getUp");
  // back to a standing, upright avatar at its root
  const f = a.root.children[0];
  assert.ok(Math.abs(f.position.x) + Math.abs(f.position.y) + Math.abs(f.position.z) < 1e-3, "flopper not reset");
  assert.ok(Math.abs(f.quaternion.w) > 0.999, "still tilted after getUp");
  // Z23: a timed tumble (jumping out of the Rover) gets up by itself, no getUp() call
  a.ragdoll({ x: 3, y: 2.6, z: 1 }, 1.3);
  run(a, 0.5, 0, "timed ragdoll"); // run() averages ~1.7x game time: ~0.85 s in, still down
  assert.ok(Math.abs(f.quaternion.w) < 0.99, "timed ragdoll never fell");
  run(a, 2, 0, "timed getUp");
  assert.ok(Math.abs(f.quaternion.w) > 0.999, "timed ragdoll still lying");
});

test("walking cancels an emote", () => {
  const a = createAvatar({ color: "#ff4f6d", hat: "none", outfit: "tee", accessory: "none" }, "low");
  a.playEmote("dance1");
  run(a, 0.5, 0, "dance");
  assert.equal(a.emoteId(), "dance1");
  run(a, 0.1, 3, "walk");
  assert.equal(a.emoteId(), null);
});

test("#30: a ragdoll's middle slides no further than its reach along the push, even while its root turns and moves", () => {
  const a = createAvatar({ color: "#ff4f6d", hat: "none", outfit: "tee", accessory: "none" }, "low");
  const f = a.root.children[0], p = new Vector3();
  const middle = () => { a.root.updateMatrixWorld(true); return f.localToWorld(p.set(0, 0.75, 0)); }; // the body's centre of mass, world
  a.ragdoll({ x: 6, y: 5, z: 0 });
  run(a, 3, 0, "free slide");
  assert.ok(middle().x > 2, `free: slides metres (${middle().x})`);
  a.getUp(); run(a, 2, 0, "up");
  a.ragdoll({ x: 6, y: 5, z: 0 }, 0, 0.8);
  let most = 0, side = 0;
  for (let i = 0; i < 180; i++) {
    if (i === 3) { a.root.rotation.y = 2.5; a.root.position.x = 0.3; } // the root turns away and is shoved along the push too
    run(a, 1 / 60, 0, "walled");
    most = Math.max(most, middle().x);
    side = Math.max(side, Math.abs(middle().z));
  }
  assert.ok(most <= 0.8 + 1e-6, `walled: stopped at 0.8 m (${most})`);
  assert.ok(side < 0.05, `the root's turn doesn't swing the body round (${side})`);
  a.root.position.x = 2; // lying (downed), crawling on into the wall
  run(a, 0.2, 0, "crawl");
  assert.ok(middle().x <= 0.8 + 1e-6, `crawling doesn't drag the body through (${middle().x})`);
  a.getUp();
  for (let i = 0; i < 60; i++) { run(a, 1 / 60, 0, "getting up"); side = Math.max(side, Math.abs(middle().z)); }
  assert.ok(side < 0.05, `gets up straight back to the root, no swing round it (${side})`);
});
