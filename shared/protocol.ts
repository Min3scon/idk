// Messages between browser and server. Shared by client (src/) and server (server/).
// Chips are play money: earned in game only, never bought, never cashed out.

import type { AccessoryId, HatId, OutfitId } from "./cosmetics";

export interface Look {
  /** Body colour, CSS hex like "#5ad1ff". */
  color: string;
  hat: HatId;
  outfit: OutfitId;
  accessory: AccessoryId;
}

export type Anim = "idle" | "walk" | "play" | "cheer" | "sad";

export interface PlayerPublic {
  id: string;
  name: string;
  look: Look;
  level: number;
  x: number;
  z: number;
  /** Facing angle in radians around Y. */
  ry: number;
  anim: Anim;
  /** Station id the player is using, if any. */
  at: string | null;
}

export type GameId = "slots" | "roulette" | "crash" | "highlow" | "dice";

export type Phase = "lobby" | "night" | "won" | "lost";

export interface Quest {
  id: string;
  text: string;
  goal: number;
  progress: number;
  /** Chips added to the shared pot on completion. */
  rewardChips: number;
  /** XP for the player's own level (cosmetic unlocks). */
  rewardXp: number;
  done: boolean;
  scope: "player" | "team";
}

export interface RoomState {
  code: string;
  phase: Phase;
  /** Shared team pot. Every bet comes out of it, every win goes back in. */
  pot: number;
  /** Pot needed by the end of the night. */
  quota: number;
  night: number;
  /** Server clock (ms) when the night ends; 0 outside a night. */
  nightEndsAt: number;
  /** Highest night this room has reached. */
  bestNight: number;
  hostId: string;
  players: PlayerPublic[];
  teamQuests: Quest[];
}

// ---- game parameters and results ----

export type RouletteBet = { kind: "red" } | { kind: "black" } | { kind: "even" } | { kind: "odd" } | { kind: "low" } | { kind: "high" } | { kind: "number"; n: number };

export type BetParams =
  | { game: "slots" }
  | { game: "roulette"; bet: RouletteBet }
  | { game: "crash" } // starts a round; cash out with crash_cashout
  | { game: "highlow"; guess: "higher" | "lower" }
  | { game: "dice"; /** Win if the 2d6 total is over this number (2..11). */ over: number };

export type ResultDetail =
  | { game: "slots"; reels: [number, number, number]; line: string }
  | { game: "roulette"; n: number; color: "red" | "black" | "green" }
  | { game: "crash"; crashAt: number; cashedAt: number | null }
  | { game: "highlow"; from: number; to: number }
  | { game: "dice"; dice: [number, number] };

// ---- client -> server ----

export type ClientMsg =
  | { t: "join"; room: string; name: string; look: Look; level: number }
  | { t: "move"; x: number; z: number; ry: number; anim: Anim }
  | { t: "profile"; name: string; look: Look; level: number }
  | { t: "sit"; station: string | null }
  | { t: "start" } // host starts the next night from lobby / won / lost
  | { t: "bet"; station: string; amount: number; params: BetParams }
  | { t: "cashout"; station: string } // crash only
  | { t: "emote"; emoji: string };

// ---- server -> client ----

export type ServerMsg =
  | { t: "welcome"; you: string; state: RoomState; quests: Quest[]; serverTime: number }
  | { t: "snap"; serverTime: number; players: { id: string; x: number; z: number; ry: number; anim: Anim; at: string | null }[] }
  | { t: "join"; player: PlayerPublic }
  | { t: "leave"; id: string }
  | { t: "profile"; id: string; name: string; look: Look; level: number }
  | { t: "state"; phase: Phase; pot: number; quota: number; night: number; nightEndsAt: number; bestNight: number; hostId: string }
  | { t: "pot"; pot: number; delta: number; by: string | null; reason: string }
  | { t: "result"; by: string; station: string; amount: number; payout: number; detail: ResultDetail }
  | { t: "crash_start"; by: string; station: string; startedAt: number; amount: number }
  | { t: "highlow_card"; station: string; card: number } // the card you'll guess against (sent to the player at the station)
  | { t: "quests"; quests: Quest[]; team: Quest[] }
  | { t: "quest_done"; by: string; quest: Quest }
  | { t: "feed"; text: string; kind: "win" | "big" | "loss" | "info" | "quest" }
  | { t: "emote"; id: string; emoji: string }
  | { t: "error"; msg: string };

/** Crash multiplier after `ms` milliseconds: 1.00x at start, grows exponentially. Same formula on both sides. */
export const crashMultiplier = (ms: number) => Math.floor(100 * Math.exp(0.00012 * ms)) / 100;

export const EMOTES = ["👋", "😂", "😱", "🔥", "💸", "🙏", "👑", "😭"] as const;
