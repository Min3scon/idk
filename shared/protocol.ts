import type { CasinoEvent } from "./events";
import type { CarModel } from "./cars";
// Messages between browser and server. Shared by client (src/) and server (server/).
// Money is fictional play money only: no real-money deposits or withdrawals, ever.

import type { AccessoryId, HatId, OutfitId } from "./cosmetics";
import type { BodyId, BottomId, EyesId, GlassesId, HairId, LookColors, MouthId, ShoesId, TopId } from "./look";
import type { TablesClientMsg, TablesServerMsg } from "./room/tables";
import type { EconomyClientMsg, EconomyServerMsg } from "./room/economy";
import type { Clock } from "./room/clock";
import type { RoomSettings, SettingsClientMsg } from "./room/settings";
import type { ChallengesClientMsg, ChallengesServerMsg } from "./room/challenges";
import type { CarsClientMsg, CarsServerMsg } from "./room/cars";
import type { Flip } from "./crash";
import type { ScuffleClientMsg, ScuffleServerMsg } from "./room/scuffle";
import type { SocialClientMsg, SocialServerMsg } from "./room/social";
import type { CombatClientMsg, CombatPublic, CombatServerMsg } from "./room/combat";

import type { NpcSnap, NpcsClientMsg, NpcsServerMsg } from "./room/npcs";
import type { LifeClientMsg } from "./room/life";
import type { TrafficClientMsg, TrafficInfo, TrafficServerMsg } from "./room/traffic";
import type { LobbyClientMsg, LobbyServerMsg } from "./room/lobby";
import type { InteriorsClientMsg, InteriorsServerMsg } from "./room/interiors";
import type { ShopsClientMsg, ShopsServerMsg } from "./room/shops";
import type { InventoryClientMsg, InventoryServerMsg, ItemId } from "./items";
import type { WantedClientMsg, WantedServerMsg } from "./room/wanted";
import type { PotionsClientMsg, PotionsPublic, PotionsServerMsg } from "./room/potions";
import type { StoryClientMsg, StoryPublic, StoryServerMsg } from "./room/story";
import type { HouseClientMsg, HouseServerMsg, HouseState } from "./room/house";
import type { HomesClientMsg, HomesServerMsg, HomesState } from "./room/homes";
import type { CurfewClientMsg, CurfewServerMsg } from "./room/curfew";
import type { RobbingClientMsg, RobbingServerMsg } from "./room/robbing";
import type { CrewClientMsg, CrewServerMsg } from "./room/crew";

export interface Look {
  /** Body colour, CSS hex like "#5ad1ff". */
  color: string;
  hat: HatId;
  outfit: OutfitId;
  accessory: AccessoryId;
  /** Character creator slots (shared/look.ts); missing ones are mapped from the old fields above. */
  body?: BodyId;
  eyes?: EyesId;
  mouth?: MouthId;
  hair?: HairId;
  top?: TopId;
  bottom?: BottomId;
  shoes?: ShoesId;
  glasses?: GlassesId;
  colors?: LookColors;
}

export const ANIMS = [
  "idle", "walk", "sit", "cheer", "sad",
  "run", "drive", "aimPistol", "aimRifle", "aimMelee", "handsUp", "downed", "dead",
  // NPC lives (N2): on the phone / filming, kneeling in prayer, chatting with gestures, lying asleep (hospital beds)
  "phone", "pray", "chat", "sleep",
  // ROB1: tiptoeing up behind someone (hold C)
  "sneak",
] as const;
export type Anim = (typeof ANIMS)[number];

export const BODY_EMOTES = [
  { id: "wave", name: "Wave", loop: false, icon: "wave" },
  { id: "laugh", name: "Laugh", loop: true, icon: "laugh" },
  { id: "facepalm", name: "Facepalm", loop: false, icon: "facepalm" },
  { id: "clap", name: "Clap", loop: true, icon: "clap" },
  { id: "cheer", name: "Cheer", loop: false, icon: "cheer" },
  { id: "cry", name: "Cry", loop: true, icon: "cry" },
  { id: "shrug", name: "Shrug", loop: false, icon: "shrug" },
  { id: "point", name: "Point", loop: false, icon: "point" },
  { id: "thumbsUp", name: "Thumbs Up", loop: false, icon: "thumb" },
  { id: "salute", name: "Salute", loop: false, icon: "salute" },
  { id: "flex", name: "Flex", loop: false, icon: "flex" },
  { id: "dance1", name: "Noodle Arms", loop: true, icon: "noodle" },
  { id: "dance2", name: "Hip Wiggle", loop: true, icon: "wiggle" },
  { id: "dance3", name: "Spin Hop", loop: true, icon: "spin" },
  { id: "dance4", name: "Disco Stomp", loop: true, icon: "disco" },
  { id: "chickenDance", name: "Chicken Flap", loop: true, icon: "chicken" },
  { id: "theWorm", name: "The Worm", loop: true, icon: "worm" },
  { id: "sitDown", name: "Sit Down", loop: true, icon: "sit" },
  { id: "layDown", name: "Lay Down", loop: true, icon: "lay" },
  { id: "makeItRain", name: "Make It Rain", loop: true, icon: "cash" },
  { id: "pushups", name: "Push-ups", loop: true, icon: "pushup" },
  { id: "airGuitar", name: "Air Guitar", loop: true, icon: "guitar" },
  { id: "beg", name: "Beg", loop: true, icon: "beg" },
  { id: "angry", name: "Angry", loop: true, icon: "angry" },
  { id: "bow", name: "Bow", loop: false, icon: "bow" },
  { id: "yawn", name: "Yawn", loop: false, icon: "yawn" },
] as const;
export type EmoteId = (typeof BODY_EMOTES)[number]["id"];

export interface CarState {
  id: string;
  model: CarModel;
  color: string;
  x: number;
  z: number;
  ry: number;
  /** Player driving it, or null when parked. */
  driver: string | null;
  /** Other players riding along (passenger seats). */
  passengers: string[];
  /** crew = bought (never despawns), world = stolen from traffic or the kerb, police. Missing = crew. */
  owner?: CarOwner;
  /** An emergency car's siren and light bar, switched by its player driver (H). Cops at the wheel always run them. */
  siren?: boolean;
  /** Health (CAR_HP is full). Missing = full. 0 = on fire, about to blow. */
  hp?: number;
  /** Already exploded: can't be driven, despawns soon. */
  wreck?: boolean;
  locked?: boolean;
  /** A window was smashed to get in. */
  smashed?: boolean;
  /** Car alarm wailing until this server time (ms); 0 or missing = quiet. */
  alarm?: number;
  /** Z24: crash dents 0..1 per side [nose, tail, +X flank, -X flank] (crash.ts). Missing = no dents. */
  dents?: number[];
  /** Z24: rolling over, or lying on its side or roof (crash.ts flipPose draws it the same on every screen). */
  flip?: Flip;
}

export type CarOwner = "crew" | "world" | "police";

export interface PlayerPublic {
  id: string;
  name: string;
  look: Look;
  level: number;
  x: number;
  z: number;
  ry: number;
  anim: Anim;
  /** Table id + seat the player sits at, or null. */
  seat: { table: string; seat: number } | null;
  connected: boolean;
  /** Server time until which this player is knocked out (0 = awake). */
  koUntil: number;
  /** Id of the player carrying this one over their head, or null. */
  carriedBy: string | null;
  /** Car this player is in (driving or riding), or null. */
  inCar: string | null;
  /** Money on you (at risk when wasted or busted). The crew's bank is one account: RoomState.crewBank. */
  cash: number;
}

// ---- cards: 0..51, rank = c % 13 (0 = A, 9 = 10, 10 = J, 11 = Q, 12 = K), suit = Math.floor(c / 13) (♠ ♥ ♦ ♣). -1 = face down ----

export type BjSeatStatus = "empty" | "waiting" | "bet" | "playing" | "stood" | "bust" | "blackjack" | "done";

export interface BjSeat {
  playerId: string | null;
  bet: number;
  cards: number[];
  status: BjSeatStatus;
  doubled: boolean;
  /** Amount returned to the wallet after the round (0 = lost). Set in phase "payout". */
  payout: number | null;
}

export interface BlackjackTable {
  kind: "blackjack";
  id: string;
  /** betting: seated players place bets until deadline (or everyone bet). playing: seats act in turn. dealer: dealer draws. payout: results shown. */
  phase: "betting" | "playing" | "dealer" | "payout";
  seats: BjSeat[];
  dealer: number[];
  /** Seat index whose turn it is, or -1. */
  turn: number;
  /** Server time (ms) when the current phase / turn times out. */
  deadline: number;
}

export type RouletteBet = { kind: "red" } | { kind: "black" } | { kind: "even" } | { kind: "odd" } | { kind: "low" } | { kind: "high" } | { kind: "number"; n: number };

export interface RouletteTable {
  kind: "roulette";
  id: string;
  /** betting: everyone (seated) places bets until deadline. spinning: wheel spins (~5 s). result: winners shown. */
  phase: "betting" | "spinning" | "result";
  seats: (string | null)[];
  bets: { playerId: string; bet: RouletteBet; amount: number }[];
  result: number | null;
  /** Payouts of the last spin per player id. */
  payouts: Record<string, number>;
  deadline: number;
}

export type MachineGame = "slots" | "coinflip" | "wheel" | "highlow" | "dice" | "plinko" | "crash" | "cups" | "pusher" | "scratch";

/** Result of one play on a quick machine game. */
export type MachineDetail =
  | { game: "slots"; reels: [number, number, number] } // symbol indices 0..6: 🍒 🍋 🔔 🍀 ⭐ 💎 7
  | { game: "coinflip"; side: "heads" | "tails"; pick: "heads" | "tails" }
  | { game: "wheel"; segment: number; multiplier: number } // index into WHEEL_SEGMENTS
  | { game: "highlow"; from: number; to: number; guess: "higher" | "lower" } // cards 1..13
  | { game: "dice"; dice: [number, number]; over: number }
  /** path: one bounce per peg row, 0 = left, 1 = right; slot = number of rights (index into PLINKO_SLOTS). */
  | { game: "plinko"; path: number[]; slot: number; multiplier: number }
  /** crash: where the rocket blew up (>= 1, 2 decimals); target: the player's cash-out multiplier. */
  | { game: "crash"; crash: number; target: number }
  /** Cups by position 0..2 (left..right). start: ball position before the shuffle; swaps: indices into CUPS_SWAPS (cosmetic). */
  | { game: "cups"; start: number; swaps: number[]; ball: number; pick: number }
  /** Coin pusher (The House): prize = index into PUSHER_PRIZES; lane 0..4 where the coin dropped (cosmetic). */
  | { game: "pusher"; prize: number; lane: number }
  /** Scratch card at the bar: 9 indices into SCRATCH_SYMBOLS; win = the tripled symbol or -1. */
  | { game: "scratch"; cells: number[]; win: number };

/** Quick games one player plays at a time (others can watch). Seats: 1 (slots, coinflip, highlow, dice) or 4 (wheel: everyone bets on the same spin? no: each seat plays in turn). */
export interface MachineTable {
  kind: "machine";
  id: string;
  game: MachineGame;
  seats: (string | null)[];
  /** Last result, shown to everyone; `at` is server ms when the animation starts. */
  last: { playerId: string; amount: number; payout: number; detail: MachineDetail; at: number } | null;
  /** High-low: the current face-up card (1..13). */
  card: number;
  /** Server ms until which the machine is busy animating (bets are refused until then). */
  busyUntil: number;
}

/** Prize wheel: 12 equal segments, payout multipliers (0 = lose). Picked uniformly: RTP = 11.4 / 12 = 95%. */
export const WHEEL_SEGMENTS = [0, 1.5, 0, 2, 0, 1.5, 0, 1.5, 0.4, 1, 0, 3.5] as const;
/** Plonko: 8 peg rows, 9 slots, multiplier per slot (binomial odds: RTP 96.25%). */
export const PLINKO_ROWS = 8;
export const PLINKO_SLOTS = [8, 2.5, 1.3, 0.8, 0.4, 0.8, 1.3, 2.5, 8] as const;
/** Rocket Cashout: allowed cash-out range (2 decimals). */
export const CRASH_MIN = 1.2;
export const CRASH_MAX = 10;
/** Shell Shuffle: cup position pairs a shuffle step swaps. */
export const CUPS_SWAPS = [[0, 1], [1, 2], [0, 2]] as const;
export const SLOT_SYMBOLS = ["🍒", "🍋", "🔔", "🍀", "⭐", "💎", "7"] as const;

/** Virtual horse racing: everyone bets on the same race shown on a big track. */
export interface HorseTable {
  kind: "horses";
  id: string;
  /** betting (20 s) → racing (~14 s, animate from race.startAt) → result (5 s). */
  phase: "betting" | "racing" | "result";
  deadline: number;
  seats: (string | null)[];
  /** 6 horses for this race: silly names, odds as decimal payout multiplier (e.g. 2.5 = stake × 2.5 back). */
  horses: { name: string; color: string; odds: number }[];
  bets: { playerId: string; horse: number; amount: number }[];
  /** Set when racing starts: finishing order (horse indices) and a seed so every client animates the same race. */
  race: { order: number[]; seed: number; startAt: number; durationMs: number } | null;
  payouts: Record<string, number>;
}

/** Casino Hold'em: players vs the dealer with community cards (co-op: you all beat the house together). */
export interface PokerSeat {
  playerId: string | null;
  ante: number;
  /** Call bet (2 × ante) or 0. */
  call: number;
  cards: number[]; // 2 hole cards; other players' cards are -1 until showdown
  status: "empty" | "waiting" | "ante" | "deciding" | "called" | "folded" | "done";
  /** Total returned at showdown, null before. */
  payout: number | null;
  /** Hand name at showdown, e.g. "Two Pair". */
  hand: string | null;
}
export interface PokerTable {
  kind: "poker";
  id: string;
  /** ante (15 s) → deciding (20 s, everyone calls or folds at once) → showdown (5 s). */
  phase: "ante" | "deciding" | "showdown";
  deadline: number;
  seats: PokerSeat[];
  /** 5 community cards; hidden (-1) until revealed: 3 flop shown in deciding, all 5 at showdown. */
  board: number[];
  dealer: number[];
  dealerHand: string | null;
  /** Dealer qualifies with a pair of 4s or better; if not, antes pay 1:1 and calls push. */
  dealerQualifies: boolean | null;
}

/** npcs (CAS2): the NPC gamblers sitting at the table, id -> name (shared/tables/gamblers.ts). */
export type Table = (BlackjackTable | RouletteTable | MachineTable | HorseTable | PokerTable) & { npcs?: Record<string, string> };

// ---- challenges: played in the arena, simulated in the player's browser, reward paid by the server ----

export type ChallengeKind = "vault" | "lasers" | "courier" | "counter";

export interface ChallengeInfo {
  kind: ChallengeKind;
  name: string;
  /** Reward for a perfect run; actual reward scales with score 0..1. Emergency challenges pay triple. */
  maxReward: number;
  /** Server time when this player may start a challenge again. */
  readyAt: number;
}

/** lobby: waiting in the RV; playing: the host started. "gameover" never happens any more (legacy). */
export type RunPhase = "lobby" | "playing" | "gameover";

export interface RoomState {
  code: string;
  phase: RunPhase;
  /** The crew's loan-shark debt (cash is per player: PlayerPublic.cash). */
  debt: number;
  /** The crew bank's balance: one account anyone can use (log: shared/room/economy.ts bankLog). */
  crewBank: number;
  /** 0..3: missed shark collections (goons act on it). */
  sharkHeat: number;
  /** World clock: shared/room/clock.ts timeOfDay(clock, serverNow). */
  clock: Clock;
  /** Host's room settings. */
  settings: RoomSettings;
  /** Legacy until the HUD is rewired: money / target / roundEndsAt / savings 0, round 1 while playing. */
  money: number;
  target: number;
  round: number;
  roundEndsAt: number;
  /** Team-owned cars (bought at the dealership with the shared wallet). */
  cars: CarState[];
  savings: number;
  /** The random casino event happening now, if any. */
  event: CasinoEvent | null;
  /** True when money is dangerously low (< 25% of target): emergency challenges pay triple. */
  brokeMode: boolean;
  /** Run stats for the HUD and the game-over screen. */
  stats: { won: number; lost: number; peak: number; challenges: number };
  bestRound: number;
  /** Why the last run ended (shown on the game-over screen). */
  endReason: "" | "bankrupt" | "missed_target";
  hostId: string;
  /** Lobby: ids of crew members who pressed Ready (the host starts once everyone else is). */
  ready?: string[];
  players: PlayerPublic[];
  tables: Table[];
  /** Room modules' saveRun() data by module name, kept by every browser for P2P host migration. */
  saved?: Record<string, unknown>;
  /** The potion hustle (shared/room/potions.ts): open orders, the recipe book, cauldron level, customer count. */
  potions?: PotionsPublic;
  combat?: CombatPublic;
  /** The House: shared jackpot, Rocket Rover, the big wheel, heaters (shared/room/house.ts). */
  house?: HouseState;
  /** Owned homes and the sleep vote (shared/room/homes.ts). */
  homes?: HomesState;
  /** Story chapter 1-5 (6 = done, free play): other systems gate on it (shared/story.ts). */
  chapter?: number;
  /** The crew's place in the story (shared/room/story.ts). */
  story?: StoryPublic;
}

// ---- client -> server ----

export type ClientMsg =
  | { t: "join"; room: string; name: string; look: Look; level: number; /** Reconnect key kept in sessionStorage. */ key: string; /** Stable per-browser key (localStorage) for saved money; defaults to key. */ pkey?: string }
  | { t: "move"; x: number; z: number; ry: number; anim: Anim }
  | { t: "profile"; name: string; look: Look; level: number }
  // Feature messages live beside their room module (shared/room/*.ts): one line each.
  | TablesClientMsg
  | HouseClientMsg
  | EconomyClientMsg
  | SettingsClientMsg
  | ChallengesClientMsg
  | CarsClientMsg
  | TrafficClientMsg
  | ScuffleClientMsg
  | SocialClientMsg
  | CombatClientMsg
  | NpcsClientMsg
  | LifeClientMsg
  | StoryClientMsg
  | LobbyClientMsg
  | InteriorsClientMsg
  | ShopsClientMsg
  | InventoryClientMsg
  | WantedClientMsg
  | HomesClientMsg
  | PotionsClientMsg
  | RobbingClientMsg
  | CurfewClientMsg
  | CrewClientMsg;

// ---- server -> client ----

export type ServerMsg =
  | { t: "welcome"; you: string; state: RoomState; challenges: ChallengeInfo[]; serverTime: number }
  /** Per player: only players / cars near you (interest radius), positions to 0.01 m, angles to 0.01 rad. */
  | { t: "snap"; serverTime: number; /** rv: 1 = x, z, ry are car-local in the Lucky Rover (walking inside it, RV3). */ players: { id: string; x: number; z: number; ry: number; anim: Anim; rv?: 1 }[]; cars?: { id: string; x: number; z: number; ry: number; speed: number; /** room time the car was there */ at?: number }[]; /** Dropped cash (amount) and items (item, n) near you. */ pickups?: { id: string; x: number; z: number; amount: number; item?: ItemId; n?: number }[]; npcs?: NpcSnap[]; /** Host traffic near you: [id, x, z, ry, v, flags] per car (shared/room/traffic.ts); tinfo = model + colour the first time. */ traffic?: number[]; /** Room time of the traffic step those positions come from. */ ttime?: number; tinfo?: TrafficInfo[]; /** Police helicopter near you (4+ stars). */ heli?: { x: number; z: number }[] }
  | { t: "join"; player: PlayerPublic }
  | { t: "leave"; id: string }
  | { t: "player"; player: PlayerPublic } // profile/seat/connection changed
  | { t: "state"; state: Omit<RoomState, "players" | "tables"> } // run/wallet/round fields changed
  | { t: "feed"; text: string; kind: "win" | "big" | "loss" | "info" | "danger" }
  | { t: "error"; msg: string }
  | TablesServerMsg
  | HouseServerMsg
  | EconomyServerMsg
  | ChallengesServerMsg
  | CarsServerMsg
  | ScuffleServerMsg
  | SocialServerMsg
  | CombatServerMsg
  | NpcsServerMsg
  | TrafficServerMsg
  | InteriorsServerMsg
  | ShopsServerMsg
  | InventoryServerMsg
  | WantedServerMsg
  | HomesServerMsg
  | PotionsServerMsg
  | CurfewServerMsg
  | StoryServerMsg
  | RobbingServerMsg
  | CrewServerMsg
  | LobbyServerMsg;

// ---- punching ----
export const PUNCH_RANGE = 1.9;
export const PUNCH_COOLDOWN_MS = 650;
/** Hits to knock someone out; resets after PUNCH_REGEN_MS without being hit. */
export const PUNCH_HP = 3;
export const PUNCH_REGEN_MS = 5000;
export const KO_MS = 6000;
/** After waking up you can't be punched for a moment (no knock-out loops). */
export const KO_IMMUNE_MS = 5000;

// ---- picking people up ----
export const GRAB_RANGE = 1.7;
/** You get put down automatically after this long. */
export const CARRY_MAX_MS = 10000;
/** Wriggles needed to break free (each counts once per STRUGGLE_GAP_MS). */
export const STRUGGLES_TO_ESCAPE = 8;
export const STRUGGLE_GAP_MS = 120;
export const THROW_DIST = 4;
/** After being put down you can't be grabbed again for a moment. */
export const GRAB_IMMUNE_MS = 4000;

export const EMOTES = ["👋", "😂", "😱", "🔥", "💸", "🙏", "👑", "😭"] as const;

export const cardRank = (c: number) => "A23456789TJQK"[c % 13].replace("T", "10");
export const cardSuit = (c: number) => "♠♥♦♣"[Math.floor(c / 13)];
export const isRed = (c: number) => Math.floor(c / 13) === 1 || Math.floor(c / 13) === 2;
/** Best blackjack total of a hand (aces count 11 when that doesn't bust). Ignores face-down cards. */
export function handValue(cards: number[]): number {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    if (c < 0) continue;
    const r = c % 13;
    if (r === 0) aces++;
    total += r === 0 ? 11 : r >= 9 ? 10 : r + 1;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return total;
}
export const RED_NUMBERS = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
