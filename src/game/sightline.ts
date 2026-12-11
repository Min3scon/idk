/** How close a standing body comes to the camera's line to you (Q7 #7: stepping out of the Rover with 8, the screen was
 *  all heads). The body is a vertical segment at (x, z) from feet `fy` to `fy + h`; the line runs from the lens L to your
 *  chest T. Returns the 3D gap in metres, or Infinity for a body past you (from the lens), which can't hide you. */
export function sightGap(lx: number, ly: number, lz: number, tx: number, ty: number, tz: number, x: number, fy: number, z: number, h = 1.9): number {
  const dx = tx - lx, dz = tz - lz, len2 = dx * dx + dz * dz;
  let t = len2 > 1e-6 ? ((x - lx) * dx + (z - lz) * dz) / len2 : 0;
  if (t > 1.05) return Infinity;
  t = Math.max(0, Math.min(1, t));
  const hy = ly + (ty - ly) * t;
  const dy = hy > fy + h ? hy - fy - h : hy < fy ? fy - hy : 0;
  return Math.hypot(lx + dx * t - x, lz + dz * t - z, dy);
}
