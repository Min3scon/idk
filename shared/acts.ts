// Action animations (AN1): one tiny `act` event per action start, relayed to everyone so every client plays the
// same anim on that avatar. Host-driven actions (safe cracking, looting, hand-overs, busts) are already broadcast by
// their own host messages; clients derive those anims locally, so only player-started actions go through `act`.

export const ACTS = [
  // cars
  "enterCar", "exitCar", "smash", "pry", "carjack", "hotwire",
  // robbery
  "register", "safeCrack", "safeOpen", "rummage", "jewelSmash", "atm", "clerkFill",
  // people
  "shove", "tackle", "busted", "cpr", "pickup", "drop", "give", "take", "eat", "drink", "phone", "brew", "knock", "openDoor", "vault",
  /** ends whatever act is playing (a released hold, a cancelled search) */
  "stop",
] as const;
export type ActKind = (typeof ACTS)[number];
const KINDS = new Set<string>(ACTS);
export const isAct = (k: unknown): k is ActKind => typeof k === "string" && KINDS.has(k);
/** Acts closer together than this from one player are dropped (anims are 0.4 s+). */
export const ACT_GAP_MS = 120;

export type ActClientMsg = { t: "act"; kind: ActKind; /** a player / NPC / container id the act is aimed at */ target?: string };
export type ActServerMsg = { t: "act"; id: string; kind: ActKind; target?: string };
