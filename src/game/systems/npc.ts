// NPC talk: casino workers and dealers mutter as you pass; walk up and talk (interact), or chat with a table's dealer.

import { TABLES } from "../../../shared/layout";
import { dealerFor } from "../../npc/dealers";
import { TREES, ambientLine, openDialogue, type DialogueCtx } from "../../npc/dialogue";
import { playSound } from "../../ui/sounds";
import type { GameCtx, Talker } from "../context";
import type { System } from "../system";

let ctx: GameCtx;
/** Built once at init: NPC positions are read live through getters, dealers stand still. */
let talkers: Talker[] = [];
const lastAmbient = new Map<string, number>();
/** Tables with a dealer standing behind them in the 3D casino (others have attendants without a body). */
const DEALER_TABLES = new Set(["blackjack", "roulette", "poker", "horses"]);

function buildTalkers(): Talker[] {
  const list: Talker[] = ctx.world.props.npcs.map((n) => ({
    id: n.id,
    name: n.name,
    role: n.role,
    get x() { return n.x; },
    get z() { return n.z; },
    say: (t: string) => n.say(t),
    face: (x: number, z: number) => n.face(x, z),
  }));
  for (const t of TABLES) {
    if (!DEALER_TABLES.has(t.kind)) continue;
    const dn = dealerFor(t.id, t.game ?? "");
    if (!dn) continue;
    list.push({ id: `dealer:${t.id}`, name: dn.name, role: dn.role, x: t.x, z: t.z - t.r - 0.45, say: (text) => dealerSpeak(t.id, text) });
  }
  return list;
}

export function dialogueCtx(): DialogueCtx {
  const st = ctx.net.state;
  return {
    money: st.money,
    target: st.target,
    round: st.round,
    brokeMode: st.brokeMode,
    timeLeftS: Math.max(0, (st.roundEndsAt - ctx.net.serverNow()) / 1000),
    playerName: ctx.profile.name,
  };
}

/** Dealers with a body speak in a 3D bubble; machine attendants talk through a toast when you're playing there. */
export function dealerSpeak(tableId: string, text: string) {
  const kind = TABLES.find((t) => t.id === tableId)?.kind;
  if (kind === "blackjack" || kind === "roulette") ctx.world.casino.dealerSay(tableId, text);
  else if (ctx.mySeat()?.table === tableId || ctx.panelTable === tableId) {
    const who = dealerFor(tableId, TABLES.find((t) => t.id === tableId)?.game ?? "");
    ctx.toast(who ? `${who.name}: “${text}”` : text);
  }
}

function updateTalkers(dt: number, now: number) {
  const { me, talking } = ctx;
  ctx.nearTalker = null;
  let best = 2.4;
  for (const tk of talkers) {
    const d = Math.hypot(tk.x - me.x, tk.z - me.z);
    // Dealers are reached across their table, so give them a longer reach.
    const reach = tk.id.startsWith("dealer:") ? 0 : best;
    if (d < reach) {
      best = d;
      ctx.nearTalker = tk;
    }
    if (d < 4.2 && now - (lastAmbient.get(tk.id) ?? -1e9) > 20_000 && !talking && ctx.net.state.phase === "playing") {
      lastAmbient.set(tk.id, now + Math.random() * 6000);
      const line = ambientLine(tk.id, dialogueCtx());
      if (line) tk.say(line);
    }
  }
  if (talking) {
    talking.faceTimer -= dt;
    if (talking.faceTimer <= 0) {
      talking.faceTimer = 2;
      talking.talker.face?.(me.x, me.z);
    }
  }
}

export function talkTo(tk: Talker) {
  const tree = TREES[tk.id];
  if (!tree || ctx.talking || ctx.panelTable || ctx.modalOpen || ctx.challenge) return;
  ctx.input.reset();
  tk.face?.(ctx.me.x, ctx.me.z);
  ctx.me.face(tk.x, tk.z);
  playSound("click");
  ctx.talking = {
    talker: tk,
    faceTimer: 2,
    close: openDialogue(ctx.uiRoot, {
      npcName: tk.name,
      role: tk.role,
      tree,
      ctx: dialogueCtx(),
      onSay: (text) => tk.say(text),
      onClose: () => {
        ctx.talking = null;
      },
    }),
  };
}

/** The dealer of the table you're standing at, for a chat. */
export function nearDealer(): Talker | null {
  const table = ctx.nearTable;
  if (!table) return null;
  return talkers.find((t) => t.id === `dealer:${table.id}`) ?? null;
}

export const npcSystem: System = {
  name: "npc",
  init(c) {
    ctx = c;
    talkers = buildTalkers();
  },
  update(dt, now) {
    if (!ctx.net) return;
    if (ctx.mode === "onFoot") updateTalkers(dt, now);
    if (ctx.input.pressed("chat") && !ctx.talking && !ctx.panelTable) {
      const d = nearDealer();
      if (d) talkTo(d);
    }
  },
};
