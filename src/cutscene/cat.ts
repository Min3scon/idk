// Mr. Whiskers, the OWNER (ticket ST1): the ginger cat in a tiny tuxedo from The House's bar stool (src/world/props.ts),
// built the same way but loose, so the story's scenes can sit him on Sal's sofa and swish his tail. ~10 small meshes.
import { BoxGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, SphereGeometry, type BufferGeometry, type Material } from "three";
import { toon } from "../world/materials";

export function createCat() {
  const root = new Group(), owned: { dispose(): void }[] = [];
  const mats = new Map<number, Material>();
  const mat = (c: number) => { let m = mats.get(c); if (!m) { m = toon(c); mats.set(c, m); owned.push(m); } return m; };
  const part = (geo: BufferGeometry, c: number, x: number, y: number, z: number, sx: number, sy = sx, sz = sx, rz = 0, parent: Group = root) => {
    owned.push(geo);
    const m = new Mesh(geo, mat(c));
    m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.z = rz; m.castShadow = true;
    parent.add(m);
    return m;
  };
  const S = () => new SphereGeometry(1, 12, 8), box = () => new BoxGeometry(1, 1, 1);
  const body = new Group();
  root.add(body);
  part(S(), 0x1a1a1a, 0, 0.2, 0, 0.36, 0.22, 0.26, 0, body); // tux
  part(S(), 0xffffff, 0, 0.2, 0.18, 0.14, 0.15, 0.1, 0, body); // shirt front
  part(box(), 0xd7263d, 0, 0.33, 0.25, 0.14, 0.06, 0.04, 0, body); // bow tie
  const head = new Group();
  head.position.set(0.32, 0.28, 0.06);
  body.add(head);
  part(S(), 0xff9a3c, 0, 0, 0, 0.2, 0.2, 0.2, 0, head);
  part(new ConeGeometry(1, 1, 4), 0xff9a3c, -0.06, 0.2, -0.02, 0.07, 0.14, 0.07, 0.3, head);
  part(new ConeGeometry(1, 1, 4), 0xff9a3c, 0.1, 0.18, 0.02, 0.07, 0.14, 0.07, -0.3, head);
  part(box(), 0x15121a, -0.02, 0.02, 0.18, 0.07, 0.015, 0.02, 0.1, head); // sleepy eyes
  part(box(), 0x15121a, 0.1, 0.02, 0.14, 0.07, 0.015, 0.02, -0.1, head);
  const tail = new Group();
  tail.position.set(-0.3, 0.12, 0.1);
  body.add(tail);
  part(new CylinderGeometry(1, 1, 1, 6), 0xff9a3c, -0.2, 0.06, 0, 0.05, 0.45, 0.05, 1.2, tail);
  return {
    root,
    /** Breathes, swishes the tail (faster when cross) and turns his head towards the camera's side a little. */
    update(t: number, cross = 0) {
      body.scale.set(1, 1 + Math.sin(t * 1.5) * 0.05, 1 + Math.sin(t * 1.5) * 0.025);
      tail.rotation.y = Math.sin(t * (1.2 + cross * 4)) * (0.35 + cross * 0.4);
      head.rotation.y = Math.sin(t * 0.4) * 0.15;
    },
    dispose() { root.removeFromParent(); for (const o of owned) o.dispose(); },
  };
}
export type Cat = ReturnType<typeof createCat>;
