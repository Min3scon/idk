// The story (ticket ST1, docs/spec/story.md): five chapters of missions for the whole crew. Pure data and rules; the
// host runs it in shared/room/story.ts, the client shows it in src/game/systems/story.ts. A mission is finished by
// `n` story events of kind `ev`; the room module turns what other modules send (a sale, a stolen car...), what it
// polls (the Rover parked in town, a home owned...) and story acts (talking to a story character) into those events.
// New mission type = a new StoryEv here + the one line in shared/room/story.ts that spots it.
import type { Look } from "./protocol";
import { HIGH_LIMIT, TABLES, VAULT } from "./layout";
import { PAD } from "./terrain";
import { CASINO_DOOR, PLACES, RV_SPOT } from "./town";
import { toWorld } from "./rv";
import { DOORS } from "./interiors/index";

export type StoryEv =
  | "brew" | "drink" | "camper" | "knuckles" | "rover_city"
  | "nana" | "sell" | "steal" | "rob" | "pinch" | "escape" | "pay_sal"
  | "own_home" | "lab_gear" | "mix" | "cauldron" | "hire"
  | "ko_coach" | "loot_stash" | "ko_chad" | "chad_talk"
  | "rope" | "sit_high" | "vault" | "cat";

export type CastId = "twinA" | "twinB" | "knuckles" | "coach" | "chad";
export interface P2 { x: number; z: number }
/** Where the GPS points: a fixed spot, or one the client works out (the Rover, the nearest shop / open order...). */
export type Target = P2 | "rover" | "shop" | "order" | "agency" | "home" | "brew";

/** One thing to do: a one-step mission, or one part of a crew mission. */
export interface Goal {
  title: string;
  /** The HUD hint and the key it names. */
  hint: string; key: string;
  ev: StoryEv;
  /** Events needed (default 1); `scale` = times (0.6 + 0.1 x crew), Schedule 1-style quotas for bigger crews. */
  n?: number; scale?: boolean;
  at?: Target;
  /** Who the part suits ("driver", "seller", "muscle"...): a label for the HUD and CO1's teamwork bonuses. Anyone
   *  can still do any part. */
  role?: string;
}
export interface Mission extends Omit<Goal, "ev"> {
  id: string;
  /** The reason, as a phone text and a subtitle when the mission starts. */
  from: string; text: string;
  /** A one-step mission: the event it waits for. */
  ev?: StoryEv;
  /** A crew mission (instead of ev): parts different players can do at the same time; it's done when every part is.
   *  Solo, one player does them in turn. */
  parts?: (Goal & { id: string })[];
  /** Story characters the host puts in the world while this mission runs. */
  cast?: { who: CastId; x: number; z: number; ry?: number }[];
  /** Said when it's done (who, line). */
  done?: [string, string];
}
/** What a mission waits for: its parts, or itself. */
export const goalsOf = (m: Mission): Goal[] => m.parts ?? [m as Goal];

export interface Chapter {
  title: string; where: string; recap: string;
  /** The scene that opens it (chapter 1: the intro film). It waits until most of the crew meets at `meet` or votes
   *  to watch: the story is the expected path, never forced on anyone mid-play. */
  scene?: SceneId; meet?: P2 & { name: string };
  missions: Mission[];
}

export type SceneId = "ch2" | "ch3" | "ch4" | "ch5" | "end";
/** Seconds; the host ends a scene this long after it starts (src/cutscene/scenes.ts builds them to fit). */
export const SCENE_LEN: Record<SceneId, number> = { ch2: 13, ch3: 12, ch4: 12, ch5: 13, end: 26 };

export const NANA = "Nana Dot", SAL = "Big Sal", CHAD = "Chad Momentum", VELOURS = "Monsieur Velours";
export const STORY_DEBT_FIRST = 250, STORY_SAL_OFFICE = 1000;
/** Where the casino's cat sleeps (src/world/props.ts catPos): the OWNER. */
export const CAT_STOOL: P2 = { x: -30.5, z: 4 };
/** Fortune Park, the middle of downtown (the Rover's city arrow points there too). */
export const FORTUNE_BAY: P2 = { x: 384, z: -384 };
/** Chapter 1's finale: the Rover parked anywhere in Fortune Park's block or on the roads round it (Dollar Ave, Big Wheel
 *  Hwy, High Roller Blvd). The park's centre is 128 m from every road, so a radius round it was unreachable (Q4 #7). */
export const FORTUNE_PARK = { minX: 256 - 14, maxX: 512 + 14, minZ: -512 - 14, maxZ: -256 + 14 };
export const atFortunePark = (x: number, z: number) => x >= FORTUNE_PARK.minX && x <= FORTUNE_PARK.maxX && z >= FORTUNE_PARK.minZ && z <= FORTUNE_PARK.maxZ;
/** Team Momentum's stash house: a suburb house with things to loot (not for sale). */
export const STASH_BUILDING = 662;

const place = (id: string, out = 3): P2 & { ry: number } => {
  const p = PLACES.find((q) => q.id === id) ?? PLACES[0];
  return { x: p.door.x + Math.sin(p.ry) * out, z: p.door.z + Math.cos(p.ry) * out, ry: p.ry }; // out of the door (ry = the way it faces)
};
const table = (id: string): P2 => { const t = TABLES.find((s) => s.id === id) ?? TABLES[0]; return { x: t.x, z: t.z }; };
const MOTEL = { x: PAD.x - 20, z: PAD.z + 100 - 9 }; // the Dusty Rest's doors face the car park (-z)
const camp = (lx: number, lz: number): P2 => toWorld(RV_SPOT, lx, lz);
const downtown = place("convenience-3", 4), docks = place("convenience-8", 6);
const stash = DOORS[STASH_BUILDING] ?? { x: 794, z: -274 };
const room = { x: (HIGH_LIMIT.minX + HIGH_LIMIT.maxX) / 2, z: (HIGH_LIMIT.minZ + HIGH_LIMIT.maxZ) / 2 };
const sal = PLACES.find((q) => q.kind === "sharkOffice")?.door ?? { x: 20, z: 40 };

export const CHAPTERS: Chapter[] = [
  {
    title: "Broke in the Dustbowl", where: "Dustbowl Desert",
    recap: "Big Sal dumped the crew in the desert owing $25,000. They brewed their first fizz in the Rover, sold it to the Gravel Twins and paid Knuckles.",
    missions: [
      { id: "brew", title: "Brew your first potion", key: "E", hint: "Inside the Rover, press E at the brew station", ev: "brew", at: "brew",
        from: NANA, text: "Saw what Sal did, dears. Nasty. Your number was on his IOU (I do The House's paperwork on Tuesdays). There's a brew station in that Rover. Brew something. Anything." },
      { id: "drink", title: "Taste-test your brew", key: "1-8", hint: "Hold a potion (number keys) and use it: left click", ev: "drink",
        from: NANA, text: "Never sell a fizz you haven't tried. Rule one. Rule two: don't try too many." },
      { id: "campers", title: "Sell potions to the Gravel Twins", key: "E", hint: "At the Dusty Rest Motel: hold a potion, talk to a twin (E)", ev: "camper", n: 3, scale: true, at: MOTEL,
        cast: [{ who: "twinA", x: MOTEL.x - 4, z: MOTEL.z - 1, ry: Math.PI }, { who: "twinB", x: MOTEL.x + 3, z: MOTEL.z - 1.5, ry: Math.PI }],
        from: NANA, text: "The Gravel Twins are camping at the Dusty Rest Motel. Sunburnt, bored, will drink anything. Hold a bottle and talk to them.",
        done: ["Twin Gravel", "Best. Holiday. EVER."] },
      { id: "knuckles", title: `Pay Knuckles Sal's first $${STORY_DEBT_FIRST}`, key: "E", hint: `Knuckles is at the camp. Talk to him (E) with $${STORY_DEBT_FIRST} cash on you`, ev: "knuckles", at: camp(-7, 6),
        cast: [{ who: "knuckles", ...camp(-7, 6), ry: -Math.PI / 2 }],
        from: SAL, text: `Knuckles is at your camp for my first little payment. $${STORY_DEBT_FIRST}. He hates waiting. He cries.`,
        done: [SAL, "Pleasure! Same time tomorrow. And the day after. Now get to the city and make Sal some real money."] },
      { id: "city", title: "Drive the Rover to Fortune Bay", key: "F", hint: "Press F at the Rover's driver door, follow the GPS, park by Fortune Park", ev: "rover_city", at: FORTUNE_BAY,
        from: SAL, text: "The city's that way. Park that rust bucket somewhere I can see it. Tick tock." },
    ],
  },
  {
    title: "Fortune Bay", where: "Fortune Bay", scene: "ch2", meet: { x: CASINO_DOOR.x, z: CASINO_DOOR.z + 4, name: "the front door of The House" },
    recap: "In Fortune Bay, Nana Dot from The House took the crew under her wing: customers, a stolen car, a robbed till, a picked pocket, the first chase, and Sal got paid.",
    missions: [
      { id: "nana", title: "Meet Nana Dot at blackjack table 2", key: "E", hint: "In The House: sit down at Nana Dot's blackjack table (E)", ev: "nana", at: table("bj-2"),
        from: NANA, text: "You made it! Come and see me at The House. Table two. I'm the one knitting.",
        done: [NANA, "Old Town is thirsty and I'm too old to carry crates. You brew, I'll make introductions. Mint?"] },
      { id: "work", title: "Get the business going", key: "", hint: "Split up: sellers sell, a driver finds faster wheels",
        parts: [
          { id: "sell", role: "seller", title: "Sell potions in the city", key: "E", hint: "Hold a potion, walk up to anyone and press E to offer it. Customers also text you (P)", ev: "sell", n: 3, scale: true, at: "order" },
          { id: "wheels", role: "driver", title: "Steal a faster car", key: "F", hint: "Walk up to any car and hold F", ev: "steal" },
        ],
        from: NANA, text: "I gave your number to some friends, and you can't do deliveries in a house on wheels. Some of you sell, one of you borrows a car. Permanently." },
      { id: "cash", title: "Quick cash", key: "", hint: "Split up: a robber hits a shop's till, a pickpocket works the street",
        parts: [
          { id: "rob", role: "robber", title: "Rob a shop", key: "E", hint: "Hold a weapon at a shop's till and press E (gun shop on the map: M)", ev: "rob", at: "shop" },
          { id: "pinch", role: "pickpocket", title: "Pick a stranger's pocket", key: "C", hint: "Hold C to sneak up behind a stranger, then press E", ev: "pinch" },
        ],
        from: SAL, text: "Interest went up. Don't ask why. Need quick cash? The corner shops keep it in the till, and the tourists keep it in their back pockets." },
      { id: "cops", title: "Lose the cops", key: "", hint: "Once you have a wanted star (a robbery will do it): break their line of sight, hide, wait for the stars to go", ev: "escape",
        from: NANA, text: "Every crew gets chased sooner or later, dears. When the police come, break their line of sight, hide, wait it out.",
        done: [NANA, "That's my crew. Nobody catches a Dot."] },
      { id: "office", title: `Pay Sal $${STORY_SAL_OFFICE.toLocaleString("en-US")} at his office`, key: "E", hint: "Sal's Friendly Loans, Old Town: press E at the door", ev: "pay_sal", n: STORY_SAL_OFFICE, at: sal,
        from: SAL, text: `Come and see me. Bring $${STORY_SAL_OFFICE.toLocaleString("en-US")}. I've missed your faces.` },
    ],
  },
  {
    title: "Moving Up", where: "Fortune Bay", scene: "ch3", meet: { ...sal, name: "Sal's Friendly Loans" },
    recap: "A home, a home lab, mixed brews and a Copper Cauldron: the crew moved up, and the Owner noticed.",
    missions: [
      { id: "home", title: "Buy a home", key: "E", hint: "Home Sweet Loan Realty, or any FOR SALE sign: press E", ev: "own_home", at: "agency",
        from: NANA, text: "A crew needs a front door. Penny Lane at Home Sweet Loan sells anything with walls. Cheap ones start around $2,500." },
      { id: "lab", title: "Set up a home lab", key: "E", hint: "In your home: open the furniture menu and place lab gear", ev: "lab_gear", at: "home",
        from: NANA, text: "Nosy neighbours can't smell a home lab. Put some gear in." },
      { id: "kit", title: "Kit out the lab", key: "", hint: "Split up: a brewer mixes, someone with cash buys the cauldron", at: "brew",
        parts: [
          { id: "mix", role: "brewer", title: "Brew a mixed potion (2+ mix-ins)", key: "E", hint: "At a brew station: add two or more mix-ins before you brew", ev: "mix", at: "brew" },
          { id: "cauldron", role: "buyer", title: "Install a Copper Cauldron", key: "E", hint: "At a brew station: buy the Copper Cauldron ($750)", ev: "cauldron", at: "brew" },
        ],
        from: NANA, text: "Now the good stuff: one mix-in is a drink, two is a personality. And bigger batches, dears: my old cauldron is for sale. Cash only, $750." },
      { id: "regulars", title: "Keep the regulars happy", key: "P", hint: "Customers text you (P). Sell to them, or to anyone on the street (E)", ev: "sell", n: 5, scale: true, at: "order",
        from: NANA, text: "Word's getting round. Don't keep them waiting." },
      { id: "dealer", title: "Hire your first dealer", key: "P", hint: "Phone (P) > Fizz Biz > Hire a dealer ($500)", ev: "hire",
        from: NANA, text: "You can't be on every corner, dears. Hire a dealer: they sell to your regulars while you sleep. I put a word in for you.",
        done: [NANA, "Now walk some bottles over to them, dears. No stock, no sales."] },
    ],
  },
  {
    title: "Mindset Fizz", where: "Downtown", scene: "ch4", meet: { x: downtown.x, z: downtown.z, name: "Milk & Regret, downtown" },
    recap: "Chad Momentum's Team Momentum tried to take the town. The crew knocked out his coaches, raided his stash and sat Chad down on the docks. He talked: the Owner backs everyone.",
    missions: [
      { id: "streets", title: "Take the streets back", key: "", hint: "Split up: muscle chases off the coaches, sellers win the customers back", at: downtown,
        parts: [
          { id: "coaches", role: "muscle", title: "Knock out Team Momentum's coaches", key: "LMB", hint: "Downtown, by Milk & Regret: punch (left click) the teal coaches", ev: "ko_coach", n: 3, at: downtown },
          { id: "winback", role: "seller", title: "Win your customers back", key: "E", hint: "Sell potions: anyone on the street (E), or answer texts (P)", ev: "sell", n: 4, scale: true, at: "order" },
        ],
        cast: [0, 1, 2].map((i) => ({ who: "coach" as const, x: downtown.x + (i - 1) * 2.4 * Math.cos(downtown.ry), z: downtown.z - (i - 1) * 2.4 * Math.sin(downtown.ry), ry: downtown.ry })),
        from: NANA, text: "Chad's coaches are pushing Mindset Fizz on our customers. Some of you have a firm word with them; the rest of you remind this town what real fizz tastes like." },
      { id: "stash", title: "Raid Team Momentum's stash house", key: "E", hint: "Get into the house in the suburbs and search anything (E)", ev: "loot_stash", at: { x: stash.x, z: stash.z },
        from: NANA, text: "Their stock sits in a house in the suburbs. It would be a shame if it went missing." },
      { id: "chad", title: "Showdown: knock out Chad Momentum", key: "LMB", hint: "At the docks by Pop Inn. Knockouts only", ev: "ko_chad", at: docks,
        cast: [{ who: "chad", x: docks.x, z: docks.z, ry: docks.ry }, ...[-1, 1].map((k) => ({ who: "coach" as const, x: docks.x + k * 2.2 * Math.cos(docks.ry) - 1.2 * Math.sin(docks.ry), z: docks.z - k * 2.2 * Math.sin(docks.ry) - 1.2 * Math.cos(docks.ry), ry: docks.ry }))],
        from: CHAD, text: "You want to talk business? Docks. Bring your A-game. I bring my A-game every day. It's called MINDSET." },
      { id: "talk", title: "Make Chad talk", key: "E", hint: "Talk to Chad (E) while he's down", ev: "chad_talk", at: docks,
        cast: [{ who: "chad", x: docks.x, z: docks.z, ry: docks.ry }],
        from: NANA, text: "Ask him who he works for. Nicely. Then less nicely.",
        done: [CHAD, "Fine! FINE! The Owner backs me. The Owner backs Sal. The Owner backs EVERYTHING. Ask for him in the high-limit room."] },
    ],
  },
  {
    title: "House Money", where: "The House", scene: "ch5", meet: { x: room.x, z: HIGH_LIMIT.maxZ + 3, name: "The velvet rope in The House" },
    recap: "The crew robbed the Owner's vault, shredded their IOU and met the Owner. The city is theirs.",
    missions: [
      { id: "scope", title: "Scope out the high-limit room", key: "", hint: "In The House: walk past the velvet rope (Nana's VIP pass gets you in)", ev: "rope", at: room,
        from: NANA, text: "Here's your VIP pass, dears. Look at everything. Touch nothing. Yet." },
      { id: "prep", title: "Heist prep", key: "", hint: "Split up: a driver steals the getaway car, a high roller keeps Velours busy",
        parts: [
          { id: "car", role: "driver", title: "Steal a getaway car", key: "F", hint: "Steal any car and keep it close", ev: "steal" },
          { id: "distract", role: "high roller", title: "Sit at Monsieur Velours' table", key: "E", hint: "High-limit room: sit at a high-limit table", ev: "sit_high", at: table("hl-bj") },
        ],
        from: NANA, text: "Two jobs, dears. One of you gets us something faster than a Rover. One of you sits with Velours: he can't resist a whale, and I need him busy while I open the vault's back door.",
        done: [VELOURS, "A thousand dollars? How adorable. Pocket lint. Please, sit."] },
      { id: "vault", title: "Crack the Owner's vault", key: "E", hint: "The vault door by the cage: hold E", ev: "vault", at: { x: VAULT.x, z: VAULT.z + 2 },
        from: NANA, text: "Vault's open a crack. Sal's ledger is in there with your IOU. Shred it. Take what you can carry.",
        done: [NANA, "IOU shredded! Debt? What debt? Now RUN, dears!"] },
      { id: "getaway", title: "Get away: lose the cops", key: "", hint: "Break their line of sight and hide until the stars go", ev: "escape",
        from: NANA, text: "Run like I'm watching. I am watching. I'm very proud." },
      { id: "owner", title: "Face the Owner", key: "E", hint: "In The House by the bar: talk to the cat on the velvet stool", ev: "cat", at: CAT_STOOL,
        from: SAL, text: "The Owner wants to see you. Bring nothing. Don't touch the tail." },
    ],
  },
];

/** The finale's scene waits where the story ends: by the Owner. */
export const END_MEET: P2 & { name: string } = { ...CAT_STOOL, name: "The Owner's stool" };

/** chapter 6 = the story is done: free play. */
export const FREE_PLAY = CHAPTERS.length + 1;

/** Count goals for a crew of `players` (docs/research/robbing-police-empire.md section 7). */
export function needFor(m: Goal, players: number): number {
  const n = m.n ?? 1;
  return m.scale ? Math.max(1, Math.round(n * (0.6 + 0.1 * Math.max(1, players)))) : n;
}

export const missionAt = (ch: number, m: number): Mission | null => CHAPTERS[ch - 1]?.missions[m] ?? null;

/** What a story job pays each player who took part, by chapter (Z21): a chapter's jobs together pay about an hour of
 *  potion selling at that stage (DECISIONS 0015 balance: ~$2k/h in the desert, ~$5-8k/h hands-on in town, ~$8k+ with
 *  dealers). Ch5's vault pays its cracker $5,000 on top. */
export const JOB_PAY = [400, 800, 1200, 2000, 2000];
/** CO1's crew bonus: a job done with crewmates pays everyone in it 10% more. */
export function jobPay(ch: number, players: number): number {
  return Math.round((JOB_PAY[ch - 1] ?? 0) * (players > 1 ? 1.1 : 1));
}

/** Biggest single bet at the tables and machines by chapter: the casino opens up with the story. */
export function maxBet(ch: number): number {
  return ch <= 1 ? 25 : ch === 2 ? 50 : ch === 3 ? 250 : ch === 4 ? 1000 : Infinity;
}
/** The velvet rope: shut before chapter 4, the old cash rule in chapter 4, Nana's VIP pass from chapter 5. */
export function ropeOpen(ch: number, cash: number, cashRule: number): boolean {
  return ch >= 5 || (ch === 4 && cash >= cashRule);
}

/** What a story character looks like and is called. */
export const CAST: Record<CastId, { name: string; look: Look }> = {
  twinA: { name: "Dusty Gravel", look: { color: "#ff9e80", hat: "cowboy", outfit: "tee", accessory: "none", body: "round", eyes: "sleepy", mouth: "grin", hair: "messy", top: "tank", bottom: "shorts", shoes: "flipflops", glasses: "shades", colors: { skin: "#ff9e80", top: "#ffd23f", bottom: "#3b7dd8", hair: "#f2d27a" } } },
  twinB: { name: "Rusty Gravel", look: { color: "#ff9e80", hat: "cowboy", outfit: "tee", accessory: "none", body: "round", eyes: "wide", mouth: "gap", hair: "messy", top: "tank", bottom: "shorts", shoes: "flipflops", glasses: "none", colors: { skin: "#ff9e80", top: "#ff6b8b", bottom: "#3b7dd8", hair: "#f2d27a" } } },
  knuckles: { name: "Knuckles", look: { color: "#8d5a3b", hat: "none", outfit: "suit", accessory: "none", body: "tall", eyes: "angry", mouth: "flat", hair: "bald", top: "suit", bottom: "suit", shoes: "dress", glasses: "shades", colors: { skin: "#8d5a3b", top: "#22202a", bottom: "#22202a", hair: "#1d1a22" } } },
  coach: { name: "Momentum Coach", look: { color: "#ffd8b8", hat: "visor", outfit: "tee", accessory: "none", body: "bean", eyes: "star", mouth: "grin", hair: "quiff", top: "shirt", bottom: "trackies", shoes: "sneakers", glasses: "none", colors: { skin: "#ffd8b8", top: "#2fa79b", bottom: "#3a3742", hair: "#c9762e" } } },
  chad: { name: CHAD, look: { color: "#f1b98a", hat: "none", outfit: "suit", accessory: "chain", body: "tall", eyes: "star", mouth: "grin", hair: "quiff", top: "suit", bottom: "suit", shoes: "dress", glasses: "shades", colors: { skin: "#f1b98a", top: "#2fa79b", bottom: "#f4f4f4", hair: "#f2d27a" } } },
};

/** What a story character says when you talk to them without what they want. */
export const CAST_IDLE: Record<CastId, string[]> = {
  twinA: ["Got any of that fizz? Hold a bottle up, friend.", "We came for a weekend. That was in March.", "Our tent blew away. We live in the car park now. It's fine."],
  twinB: ["Is it fizzy? I love fizzy.", "My brother's sunburn has a sunburn.", "Hold up a bottle so I can see it!"],
  knuckles: [`Sal said $${STORY_DEBT_FIRST}. Cash. Please. I'm sensitive.`, "I'll wait. I'm good at waiting. I'm not good at it.", "Don't make me tell Sal. He hugs people when he's cross."],
  coach: ["Are you living your BEST life? Mindset Fizz can help.", "It's not a potion. It's an OPPORTUNITY.", "Rise and grind! Grind and rise! Rinse and repeat!"],
  chad: ["Momentum never stops, baby!", "You're not losing. You're pre-winning.", "Coffee? I don't drink coffee. Coffee drinks ME."],
};
export const CAMPER_SALE = ["Ooh, it tickles!", "My ears are FIZZING!", "Tastes like a sunburn feels. Love it.", "Another! Wait, how much?", "I can see sounds!", "Ten out of ten. Would fizz again."];
