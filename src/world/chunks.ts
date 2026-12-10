// Chunk grid for streaming the town: 128 m squares, keyed by one number. Pure, no three.
export const CHUNK = 128;
/** Built chunks are kept until they are this much further than the draw distance (no build/free flicker at the edge). */
export const CHUNK_MARGIN = 64;

const OFF = 1024, SPAN = 2048; // +-1024 chunks = +-131 km
export const chunkKey = (cx: number, cz: number) => (cx + OFF) * SPAN + (cz + OFF);
export const chunkX = (key: number) => Math.floor(key / SPAN) - OFF;
export const chunkZ = (key: number) => (key % SPAN) - OFF;
export const chunkOf = (v: number) => Math.floor(v / CHUNK);

/** Distance from (x, z) to the chunk's square (0 inside). */
export function chunkDist(key: number, x: number, z: number): number {
  const x0 = chunkX(key) * CHUNK, z0 = chunkZ(key) * CHUNK;
  const dx = Math.max(x0 - x, 0, x - x0 - CHUNK), dz = Math.max(z0 - z, 0, z - z0 - CHUNK);
  return Math.hypot(dx, dz);
}

/** Fills `out` (reused, no allocation) with every chunk whose square is within `dist` of (x, z), nearest first. */
export function wantedChunks(x: number, z: number, dist: number, out: number[]): number[] {
  out.length = 0;
  const gx0 = chunkOf(x - dist), gx1 = chunkOf(x + dist), gz0 = chunkOf(z - dist), gz1 = chunkOf(z + dist);
  for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
    const k = chunkKey(gx, gz), d = chunkDist(k, x, z);
    if (d > dist) continue;
    // insertion sort by distance: a few dozen keys, no comparator closure
    let i = out.length;
    out.push(k);
    while (i > 0 && chunkDist(out[i - 1], x, z) > d) { out[i] = out[i - 1]; i--; }
    out[i] = k;
  }
  return out;
}
