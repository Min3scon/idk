// Challenges (jobs): start a run in the arena, drive it every frame, send the score and put me back.

import { ARENA, CHALLENGE_NAMES } from "../../../shared/layout";
import type { ChallengeKind } from "../../../shared/protocol";
import { startChallenge } from "../../challenges/index";
import { announce, playSound } from "../../ui/sounds";
import type { GameCtx } from "../context";
import type { System } from "../system";

let ctx: GameCtx;
let challengeCtx: { player: { x: number; z: number; ry: number; speed: number } } | null = null;
let jobEmergency = false; // whether my current job started in broke mode

function beginChallenge(kind: ChallengeKind, token: string, seed: number, emergency: boolean) {
  const { me, input, cam, challengeHud } = ctx;
  const returnTo = { x: me.x, z: me.z + 2.2 };
  input.reset();
  challengeHud.innerHTML = "";
  challengeHud.classList.add("on");
  const cc = {
    scene: ctx.scene,
    player: { x: ARENA.spawn.x, z: ARENA.spawn.z, ry: Math.PI / 2, speed: 0 },
    input: ctx.moveInput,
    seed,
    emergency,
    hud: challengeHud,
    onFlop: () => {
      ctx.myAvatar.flop();
      playSound("flop");
    },
  };
  const run = startChallenge(kind, cc);
  cam.yaw = cc.player.ry + Math.PI; // start behind the runner
  cam.snap = true;
  ctx.challenge = { kind, token, run, returnTo };
  challengeCtx = cc;
  announce(emergency ? "Emergency challenge! Don't mess this up!" : CHALLENGE_NAMES[kind]);
}

function endChallenge(send: boolean) {
  if (!ctx.challenge) return;
  const { kind, token, run, returnTo } = ctx.challenge;
  if (send) ctx.net.send({ t: "challenge_end", kind, token, score: run.score });
  run.dispose();
  ctx.challenge = null;
  ctx.hud?.setActiveObjective(null);
  challengeCtx = null;
  ctx.challengeHud.classList.remove("on");
  ctx.challengeHud.innerHTML = "";
  ctx.me.x = returnTo.x;
  ctx.me.z = returnTo.z;
  ctx.me.vx = ctx.me.vz = 0;
}

export const challengesSystem: System = {
  name: "challenges",
  init(c) {
    ctx = c;
  },
  update(dt) {
    const challenge = ctx.challenge;
    if (ctx.mode !== "challenge" || !challenge || !challengeCtx) return;
    challenge.run.update(dt);
    ctx.hud?.setActiveObjective(challenge.run.objective, challenge.kind);
    const p = challengeCtx.player;
    const me = ctx.me;
    me.x = p.x;
    me.z = p.z;
    me.ry = p.ry;
    me.speed = p.speed;
    if (challenge.run.done) endChallenge(true);
  },
  onMessage(m) {
    switch (m.t) {
      case "challenge_go":
        jobEmergency = m.emergency;
        beginChallenge(m.kind, m.token, m.seed, m.emergency);
        break;
      case "challenge_result":
        if (m.reward > 0) ctx.avatarOf(m.by)?.emote("💰");
        if (m.by === ctx.net.myId) ctx.achieve({ type: "job_done", kind: m.kind, reward: m.reward, emergency: jobEmergency, score: m.score });
        break;
      case "state":
        if (m.state.phase !== "playing") endChallenge(false);
        break;
    }
  },
};
