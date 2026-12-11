// Crewmates on one spot (the Rover's door, a doorway, the precinct steps) ease apart instead of merging into one body
// (Q4 #9). Each client nudges only itself, so two players on the same point walk off in opposite directions.

/** Closer than this (m, centre to centre) and you're nudged apart, at up to PUSH_SPEED m/s. */
export const CREW_GAP = 0.8, PUSH_SPEED = 1.2;

/** How far to nudge me (at mx, mz) away from a crewmate at ox, oz this frame; meFirst breaks a tie on the same point. */
export function crewPush(mx: number, mz: number, ox: number, oz: number, meFirst: boolean, dt: number, out: { x: number; z: number }) {
  const dx = mx - ox, dz = mz - oz, d = Math.hypot(dx, dz);
  out.x = 0; out.z = 0;
  if (d >= CREW_GAP) return out;
  const k = Math.min(PUSH_SPEED * dt, CREW_GAP - d);
  if (d > 1e-3) { out.x = (dx / d) * k; out.z = (dz / d) * k; } else out.x = meFirst ? -k : k;
  return out;
}
