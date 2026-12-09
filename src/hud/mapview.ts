// World <-> map pixels. A view is centred on (cx, cz), `scale` px per metre, turned so the camera's forward is up
// (camera yaw convention: forward = (-sin yaw, -cos yaw); yaw 0 looks north, -Z). Same maths as canvas rotate(yaw).

export interface MapView { cx: number; cz: number; scale: number; yaw: number }

/** World point -> px offset from the view centre (y down). */
export function project(v: MapView, x: number, z: number): [number, number] {
  const dx = x - v.cx, dz = z - v.cz, c = Math.cos(v.yaw), s = Math.sin(v.yaw);
  return [(dx * c - dz * s) * v.scale, (dx * s + dz * c) * v.scale];
}

export function unproject(v: MapView, sx: number, sy: number): [number, number] {
  const c = Math.cos(v.yaw), s = Math.sin(v.yaw), x = sx / v.scale, y = sy / v.scale;
  return [v.cx + x * c + y * s, v.cz - x * s + y * c];
}
