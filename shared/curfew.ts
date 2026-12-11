// Curfew (ticket H2, Schedule 1's): 22:00-05:00 game time, a warning from 21:30. Police patrols stop anyone they see
// outside: questions, a pat-down, then a warning (the first time), a fine, or a star for potions or a weapon.
// Running from a stop is worse. Pure rules; the host module is shared/room/curfew.ts.

export const CURFEW_FROM = 22, CURFEW_TO = 5, CURFEW_WARN = 21.5;
export type CurfewPhase = "off" | "soon" | "on";
/** hour = fractional game hour (0..24). */
export function curfew(hour: number): CurfewPhase {
  if (hour >= CURFEW_FROM || hour < CURFEW_TO) return "on";
  return hour >= CURFEW_WARN ? "soon" : "off";
}

/** A patrol spots you within STOP_SIGHT m (line of sight); moving STOP_RUN m from where you were stopped is running. */
export const STOP_SIGHT = 18, STOP_RUN = 8, ASK_MS = 3000, SEARCH_MS = 3000, FINE = 50;
/** No new stop for this long after one. */
export const CALM_MS = 60_000;
/** Let out of the precinct (or the hospital) at night: no curfew stop for this long, time to get home (Q5 #8). */
export const RELEASE_MS = 180_000;
/** This many potion bottles clink: a cop within SNIFF_R notices, day or night (light heat). */
export const LOTS = 10, SNIFF_R = 8;

/** Potions found at a curfew stop: the cop gives you DEAL_MS to choose (Q4 #8: it was an instant star and an arrest). */
export const DEAL_MS = 6000;
/** Stopped, then off in a car: a few seconds to pull over before it counts as running (Q4 #8). */
export const PULL_MS = 4000;

/** What a curfew pat-down ends in. Potions: a deal, not a star: stay put and pay the fine (they keep the bottles), slip
 *  them the bribe (E) and keep them, or run (stars). A weapon is still a star. */
export function verdict(potions: number, armed: boolean, warned: boolean): { stars: number; fine: number; bribe: number } {
  if (armed) return { stars: 1, fine: 0, bribe: 0 };
  const n = Math.min(potions, 10);
  if (n > 0) return { stars: 0, fine: FINE + 20 * n, bribe: FINE + 40 * n };
  return { stars: 0, fine: warned ? FINE : 0, bribe: 0 };
}
