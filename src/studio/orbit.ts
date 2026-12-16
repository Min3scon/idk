// Orbit camera: drag to turn, wheel or pinch to zoom, tap to pick. It never clips a wall: inside the walls it stays
// above heads and furniture; it only goes out over the roof terrace when it's higher than the walls, and then the
// near wall is cut away (world.cutaway), the way the game shows its interiors.
import { Vector3, type PerspectiveCamera } from "three";
import { B, H } from "./room";

const MIN_Y = 2.35, MAX_Y = 22, PAD = 0.35, HOME_DIST = 17.6;

export interface Orbit {
  /** Look at a point (a person) or back at the room. */
  focus(p: { x: number; y: number; z: number } | null): void;
  update(dt: number): void;
}

export function createOrbit(camera: PerspectiveCamera, el: HTMLElement, onTap: (x: number, y: number) => void): Orbit {
  let yaw = 0, pitch = 0.98, dist = HOME_DIST, wantDist = HOME_DIST;
  const home = new Vector3(0, 0, 0.5), target = home.clone(), want = home.clone(), dir = new Vector3();
  let follow: { x: number; y: number; z: number } | null = null;
  const pts = new Map<number, { x: number; y: number }>();
  let down: { x: number; y: number; t: number } | null = null, pinch0 = 0, dist0 = 0;

  el.addEventListener("pointerdown", (e) => {
    el.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    down = pts.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); dist0 = wantDist; }
  });
  el.addEventListener("pointermove", (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    if (pts.size === 1) {
      yaw -= (e.clientX - p.x) * 0.006;
      pitch = Math.min(1.4, Math.max(0.12, pitch + (e.clientY - p.y) * 0.005));
    }
    p.x = e.clientX; p.y = e.clientY;
    if (pts.size === 2 && pinch0 > 0) { const [a, b] = [...pts.values()]; wantDist = clampDist(dist0 * pinch0 / Math.max(20, Math.hypot(a.x - b.x, a.y - b.y))); }
  });
  const up = (e: PointerEvent) => {
    if (down && pts.size === 1 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6 && performance.now() - down.t < 500) onTap(e.clientX, e.clientY);
    pts.delete(e.pointerId);
    down = null;
    if (pts.size < 2) pinch0 = 0;
  };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", (e) => { pts.delete(e.pointerId); down = null; pinch0 = 0; });
  el.addEventListener("wheel", (e) => { e.preventDefault(); wantDist = clampDist(wantDist * Math.exp(e.deltaY * 0.0012)); }, { passive: false });

  /** How far along the view line from the target the camera can go and stay inside a box. */
  const reach = (x0: number, x1: number, z0: number, z1: number) => Math.min(
    dir.x > 1e-4 ? (x1 - target.x) / dir.x : dir.x < -1e-4 ? (x0 - target.x) / dir.x : Infinity,
    dir.z > 1e-4 ? (z1 - target.z) / dir.z : dir.z < -1e-4 ? (z0 - target.z) / dir.z : Infinity);
  return {
    focus(p) {
      follow = p;
      if (p) wantDist = Math.min(wantDist, 6.5); else { want.copy(home); wantDist = HOME_DIST; }
    },
    update(dt) {
      if (follow) want.set(follow.x, follow.y, follow.z);
      const k = 1 - Math.exp(-dt * 5);
      target.lerp(want, k);
      dist += (wantDist - dist) * k;
      dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      // The camera may sit out over the terrace only when it's above the walls (the near wall is cut away, like the
      // game's own interiors); lower down it pulls in along its line to stay inside them. Never into a wall.
      const d = Math.min(dist, (MAX_Y - target.y) / Math.max(dir.y, 1e-4)), out = Math.min(d, reach(B.minX - 6, B.maxX + 6, B.minZ - 6, B.maxZ + 6));
      camera.position.copy(target).addScaledVector(dir, Math.max(0.5, target.y + dir.y * out >= H + 0.8 ? out : Math.min(d, reach(B.minX + PAD, B.maxX - PAD, B.minZ + PAD, B.maxZ - PAD))));
      camera.position.y = Math.max(MIN_Y, camera.position.y);
      camera.lookAt(target);
    },
  };
}
const clampDist = (d: number) => Math.min(26, Math.max(3, d));
