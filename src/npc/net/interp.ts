// A networked NPC's recent snapshot positions, drawn a little in the past between two samples (like
// remote players). Flat Float64Array, newest last, no allocations: [t, x, z, ry] x N, then the count.

const N = 8, COUNT = N * 4;

export const createTrack = () => new Float64Array(COUNT + 1);

export function pushSample(tr: Float64Array, t: number, x: number, z: number, ry: number) {
  let n = tr[COUNT];
  if (n === N) { tr.copyWithin(0, 4, COUNT); n--; }
  const o = n * 4;
  tr[o] = t; tr[o + 1] = x; tr[o + 2] = z; tr[o + 3] = ry;
  tr[COUNT] = n + 1;
}

export function sampleAt(tr: Float64Array, time: number, out: { x: number; z: number; ry: number }) {
  const n = tr[COUNT];
  if (!n) return out;
  const o = (n - 1) * 4;
  out.x = tr[o + 1]; out.z = tr[o + 2]; out.ry = tr[o + 3];
  for (let i = n - 1; i > 0; i--) {
    const a = (i - 1) * 4, b = i * 4;
    if (tr[a] <= time && time <= tr[b]) {
      const k = (time - tr[a]) / Math.max(1, tr[b] - tr[a]), dr = tr[b + 3] - tr[a + 3];
      out.x = tr[a + 1] + (tr[b + 1] - tr[a + 1]) * k;
      out.z = tr[a + 2] + (tr[b + 2] - tr[a + 2]) * k;
      out.ry = tr[a + 3] + Math.atan2(Math.sin(dr), Math.cos(dr)) * k;
      break;
    }
  }
  return out;
}
