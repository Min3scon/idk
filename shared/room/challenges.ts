// Challenges (jobs): played in the arena, simulated in the player's browser, reward paid by the room.

import type { ChallengeInfo, ChallengeKind, ClientMsg } from "../protocol";
import { ARENA, CHALLENGE_NAMES, FLOOR, SPAWN } from "../layout";
import { challengeRewardMultiplier, isEventActive } from "../events";
import { clamp, num, type Player, type RoomApi, type RoomModule } from "./module";
import type { RunModule } from "./run";

export type ChallengesClientMsg =
  | { t: "challenge_start"; kind: ChallengeKind }
  | { t: "challenge_end"; kind: ChallengeKind; token: string; /** 0..1 */ score: number };

export type ChallengesServerMsg =
  | { t: "challenges"; challenges: ChallengeInfo[] } // your challenge list / cooldowns
  | { t: "challenge_go"; kind: ChallengeKind; token: string; seed: number; emergency: boolean }
  | { t: "challenge_result"; by: string; kind: ChallengeKind; score: number; reward: number };

export const CHALLENGE_COOLDOWN_MS = 40_000;
/** Anti-cheat: rewarded challenges per player per round. */
export const MAX_CHALLENGES_PER_ROUND = 3;
export const CHALLENGE_MIN_MS = 8_000;
export const CHALLENGE_MAX_MS = 120_000;
/**
 * Per-job rules. base: reward for a perfect run. cooldownMs: per-player wait after a run.
 * minPath: anti-cheat, units the server must see the player travel in the arena for a perfect
 * score (score is capped at travelled / minPath). 0 = not a movement job (Count the Shoe), so its
 * reward is kept low and it needs a longer minimum duration (minMs) instead.
 */
export const CHALLENGE_RULES: Record<ChallengeKind, { base: number; cooldownMs: number; minPath: number; minMs: number }> = {
  vault: { base: 450, cooldownMs: 45_000, minPath: 40, minMs: CHALLENGE_MIN_MS },
  lasers: { base: 400, cooldownMs: 40_000, minPath: 24, minMs: CHALLENGE_MIN_MS },
  courier: { base: 400, cooldownMs: 40_000, minPath: 45, minMs: CHALLENGE_MIN_MS },
  counter: { base: 250, cooldownMs: 50_000, minPath: 0, minMs: 20_000 },
};
export const CHALLENGE_BASE: Record<ChallengeKind, number> = {
  vault: CHALLENGE_RULES.vault.base,
  lasers: CHALLENGE_RULES.lasers.base,
  courier: CHALLENGE_RULES.courier.base,
  counter: CHALLENGE_RULES.counter.base,
};
const KINDS: ChallengeKind[] = ["vault", "lasers", "courier", "counter"];

export class ChallengesModule implements RoomModule {
  name = "challenges";
  private api!: RoomApi;

  init(api: RoomApi) {
    this.api = api;
  }

  onJoin(p: Player) {
    const now = this.api.now();
    p.readyAt = { vault: now, lasers: now, courier: now, counter: now };
    p.challenge = null;
    p.roundChallenges = 0;
  }

  onLeave(p: Player) {
    p.challenge = null;
  }

  welcome(p: Player) {
    return { challenges: this.list(p) };
  }

  private list(p: Player): ChallengeInfo[] {
    const run = this.api.mod<RunModule>("run");
    const mult = (1 + 0.5 * Math.max(0, run.round - 1)) * (run.brokeMode ? 3 : 1);
    return KINDS.map((kind) => ({ kind, name: CHALLENGE_NAMES[kind], maxReward: Math.round(CHALLENGE_BASE[kind] * mult), readyAt: p.readyAt[kind] }));
  }

  handle(p: Player, msg: ClientMsg): boolean {
    if (msg.t !== "challenge_start" && msg.t !== "challenge_end") return false;
    this.on(p, msg);
    return true;
  }

  private on(p: Player, msg: ChallengesClientMsg) {
    const run = this.api.mod<RunModule>("run");
    const now = this.api.now();
    const playerId = p.id;
    const err = (m: string) => this.api.error(playerId, m);
    switch (msg.t) {
      case "challenge_start": {
        if (!KINDS.includes(msg.kind)) return;
        if (run.phase !== "playing") return err("Start the run first");
        if (p.seat) return err("Stand up first");
        if (p.challenge) return err("Already in a challenge");
        if (p.carrying || p.carriedBy) return err("Hands full");
        if (now < p.readyAt[msg.kind]) return err(`Cooling down: ${Math.ceil((p.readyAt[msg.kind] - now) / 1000)} s`);
        const token = Math.floor(this.api.rng() * 2 ** 32).toString(36) + Math.floor(this.api.rng() * 2 ** 32).toString(36);
        if (p.roundChallenges >= MAX_CHALLENGES_PER_ROUND) return err(`You've done ${MAX_CHALLENGES_PER_ROUND} challenges this round. Win some money at the tables!`);
        p.challenge = { kind: msg.kind, token, startedAt: now, maxX: ARENA.spawn.x, travelled: 0 };
        p.x = ARENA.spawn.x;
        p.z = ARENA.spawn.z;
        p.lastMoveAt = now;
        this.api.send(playerId, { t: "challenge_go", kind: msg.kind, token, seed: Math.floor(this.api.rng() * 2 ** 31), emergency: run.brokeMode });
        return;
      }
      case "challenge_end": {
        // NOTE: challenge gameplay is simulated in the player's browser, so the server cannot verify
        // the score. It only checks the token, kind and plausible timing (8–120 s), clamps the score,
        // and enforces a per-player cooldown. Good enough for a co-op game with friends.
        const c = p.challenge;
        if (!c || c.token !== msg.token || c.kind !== msg.kind || !num(msg.score)) return err("Invalid challenge");
        const dt = now - c.startedAt;
        p.challenge = null;
        // Back to the casino floor in front of the portals.
        p.x = clamp(p.x, FLOOR.minX, FLOOR.maxX) === p.x ? p.x : SPAWN.x;
        p.z = clamp(p.z, FLOOR.minZ, FLOOR.maxZ) === p.z ? p.z : SPAWN.z;
        p.lastMoveAt = now;
        const rules = CHALLENGE_RULES[c.kind];
        if (dt < rules.minMs || dt > CHALLENGE_MAX_MS) return err("Challenge timing invalid");
        if (run.phase !== "playing") return;
        // Anti-cheat: the score is simulated in the browser, so cap it by what the server actually saw.
        // Movement jobs: capped by distance travelled vs. the job's minimum path. Laser Grid also needs
        // forward progress to the safe (x 66+). Count the Shoe can't be observed: low base + min duration.
        let cap = 1;
        if (rules.minPath > 0) cap = clamp(c.travelled / rules.minPath, 0, 1);
        if (c.kind === "lasers") cap = Math.min(cap, clamp((c.maxX - ARENA.spawn.x) / (66 - ARENA.spawn.x), 0, 1));
        const score = Math.min(clamp(msg.score, 0, 1), cap);
        p.roundChallenges++;
        const emergency = run.brokeMode;
        const reward = Math.round(score * CHALLENGE_BASE[c.kind] * (1 + 0.5 * (run.round - 1)) * (emergency ? 3 : 1) * challengeRewardMultiplier(run.event && isEventActive(run.event, now) ? run.event : null));
        p.readyAt[c.kind] = now + rules.cooldownMs;
        run.stats.challenges++;
        if (reward > 0) this.api.give(playerId, reward, `${CHALLENGE_NAMES[c.kind]}${emergency ? " (emergency x3)" : ""}`);
        else this.api.sendState();
        this.api.send(null, { t: "challenge_result", by: playerId, kind: c.kind, score, reward });
        this.api.send(playerId, { t: "challenges", challenges: this.list(p) });
        return;
      }
    }
  }
}
