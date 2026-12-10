// Starter goals on the client (ticket Z6): the goal panel under the stars, a GPS pin on the goal (the route, the
// minimap and the waypoint arrow all follow it), a ding when one is ticked off. Host side: shared/room/objectives.ts.
// Also Sal's text for a friend who joins a run already going (they never saw the film).
import { SHARK_OFFICE } from "../../../shared/room/economy";
import { GOALS, currentGoal, type GoalId } from "../../../shared/room/objectives";
import { RV_ID } from "../../../shared/rv";
import { PLACES } from "../../../shared/town";
import { getWaypoint, setGoal, setWaypoint, subtitle } from "../../hud/hud";
import { phone } from "../../hud/phone";
import { playSound } from "../../ui/sounds";
import type { GameCtx } from "../context";
import type { System } from "../system";

/** Fortune Park, the middle of downtown (the Rover system's arrow points there too). */
export const FORTUNE_BAY = { x: 384, z: -384 };

const COPY: Record<GoalId, { text: string; key: string; hint: string }> = {
  drive: { text: "Drive the Rover to Fortune Bay", key: "F", hint: "Press F at the Rover's driver door, then follow the arrow" },
  steal: { text: "Steal a car", key: "F", hint: "Walk up to any car in town and hold F" },
  rob: { text: "Rob a shop", key: "E", hint: "Buy a weapon at the gun shop (M: map). Hold it at a shop's till, press E" },
  brew: { text: "Brew a potion", key: "E", hint: "Press E at the brew station inside the Rover" },
  sell: { text: "Sell a potion", key: "P", hint: "Buyers text your phone (press P). Meet them, press E to sell" },
  sal: { text: "Pay Sal back", key: "E", hint: "The crew owes $25,000. Phone (P) > Crew bank > Pay Sal" },
};

let ctx: GameCtx;
let shown: GoalId | null | undefined;
let pin: { x: number; z: number } | null = null;
let doneBits = 0;

function target(g: GoalId): { x: number; z: number } | null {
  const { me } = ctx;
  if (g === "drive") return FORTUNE_BAY;
  if (g === "sal") return SHARK_OFFICE;
  if (g === "brew") { const rv = ctx.world.vehicles.carObject(RV_ID); return rv ? { x: rv.position.x, z: rv.position.z } : null; }
  if (g === "rob") {
    let best: { x: number; z: number } | null = null, bd = Infinity;
    for (const p of PLACES) if (p.kind === "convenience") { const d = Math.hypot(p.door.x - me.x, p.door.z - me.z); if (d < bd) { bd = d; best = p.door; } }
    return best;
  }
  return null;
}

function show(done: number) {
  const g = currentGoal(done);
  if (g === shown) return;
  const first = shown === undefined;
  shown = g;
  setGoal(g ? { n: GOALS.indexOf(g) + 1, of: GOALS.length, ...COPY[g] } : null, !first);
  if (!first) playSound(g ? "coin" : "bigwin");
  // pin the new goal unless you've set a waypoint of your own
  const mine = getWaypoint();
  if (mine && mine !== pin) return;
  pin = g ? target(g) : null;
  if (pin || mine) setWaypoint(pin);
}

export const objectivesSystem: System = {
  name: "objectives",
  init(c) { ctx = c; },
  onMessage(m) {
    if (m.t === "objective") show((doneBits = m.done));
    else if (m.t === "welcome") {
      shown = undefined;
      doneBits = 0;
      if (m.state.phase === "playing" && m.you !== m.state.hostId) {
        // Joined a run that's already going: no film, so Sal says hello himself (not to a crewmate back for more).
        setTimeout(() => {
          if (doneBits) return;
          const text = "New face. Your crew owes me $25,000 and now so do you. Bring it to my office. Tick tock.";
          phone.messages.push({ from: "Sal", text, kind: "shark" });
          subtitle("Big Sal", text, 7000);
        }, 2500);
      }
    }
  },
};
