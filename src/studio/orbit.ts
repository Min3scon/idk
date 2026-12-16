// Orbit camera: drag to turn, wheel or pinch to zoom, tap to pick. It never leaves the room: the camera is kept inside
// the apartment's walls (the view pulls in along its own line when a wall is behind it) and above head and furniture
// height, so it can't clip a wall, the glass or a cupboard.
import { Vector3, type PerspectiveCamera } from "three";
import { B } from "./room";

const MIN_Y = 2.35, MAX_Y = 18, PAD = 0.35;

export interface Orbit {
  /** Look at a point (a person) or back at the room. */
  focus(p: { x: number; y: number; z: number } | null): void;
  update(dt: number): void;
}

export function createOrbit(camera: PerspectiveCamera, el: HTMLElement, onTap: (x: number, y: number) => void): Orbit {
  let yaw = 0.3, pitch = 1.05, dist = 20, wantDist = 20;
  const home = new Vector3(2.4, 0, -0.6), target = home.clone(), want = home.clone(), dir = new Vector3();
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

  return {
    focus(p) {
      follow = p;
      if (p) wantDist = Math.min(wantDist, 6.5); else { want.copy(home); wantDist = Math.max(wantDist, 20); }
    },
    update(dt) {
      if (follow) want.set(follow.x, follow.y, follow.z);
      const k = 1 - Math.exp(-dt * 5);
      target.lerp(want, k);
      dist += (wantDist - dist) * k;
      dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      // pull in along the view line to stay inside the walls, then lift above the furniture
      let d = dist;
      if (dir.x > 1e-4) d = Math.min(d, (B.maxX - PAD - target.x) / dir.x); else if (dir.x < -1e-4) d = Math.min(d, (B.minX + PAD - target.x) / dir.x);
      if (dir.z > 1e-4) d = Math.min(d, (B.maxZ - PAD - target.z) / dir.z); else if (dir.z < -1e-4) d = Math.min(d, (B.minZ + PAD - target.z) / dir.z);
      d = Math.min(d, (MAX_Y - target.y) / Math.max(dir.y, 1e-4));
      camera.position.copy(target).addScaledVector(dir, Math.max(0.5, d));
      camera.position.x = Math.min(B.maxX - PAD, Math.max(B.minX + PAD, camera.position.x));
      camera.position.z = Math.min(B.maxZ - PAD, Math.max(B.minZ + PAD, camera.position.z));
      camera.position.y = Math.max(MIN_Y, camera.position.y);
      camera.lookAt(target);
    },
  };
}
const clampDist = (d: number) => Math.min(26, Math.max(3, d));
