// Interact: what's in reach (tables, job board, bank, showroom, cars, NPCs, gags), the prompt, and the panels they open.

import { CAR_ENTER_RANGE } from "../../../shared/cars";
import { BANK, CHALLENGE_NAMES, JOB_BOARD, TABLES, type TableSpot } from "../../../shared/layout";
import { DEALERSHIP, PLACES, isIndoors } from "../../../shared/town";
import { openHorsePanel } from "../../games/horse-panel";
import { openMachinePanel } from "../../games/machine-panel";
import { openPokerPanel } from "../../games/poker-panel";
import { openTablePanel } from "../../games/table-panel";
import { doAct } from "./acts";
import { openDealership } from "../../ui/dealership";
import { openJobBoard } from "../../ui/job-board";
import { playSound } from "../../ui/sounds";
import { keyOf } from "../../ui/settings-logic";
import { createCarMesh } from "../../vehicles/models";
import { RV_ID } from "../../../shared/rv";
import { roverAboard, roverAction, roverLeaveWheel, roverWheel, roverWheelLabel, useRoverDoor } from "./rover";

const RV_LABELS = { enter: "Go inside", exit: "Step outside", jump: "Jump out", drive: "Take the wheel", sit: "Sit up front", stand: "Stand up" } as const;
import type { GameCtx } from "../context";
import type { System } from "../system";
import { nearDealer, talkTo } from "./npc";
import { ambientCarLabel, stealAmbientCar } from "./carjack";
import { npcTalkLabel, talkNpc } from "./npcs";
import { atCounter } from "./shops";
import type { World } from "./world";
import { nearPickup } from "./pickups";
import { crewDown, meDown } from "./combat";
import { inv } from "../../hud/inventory";
import { phone } from "../../hud/phone";
import { ITEMS } from "../../../shared/items";
import { GIVE_RANGE } from "../../../shared/room/economy";
import { potionLabel, usePotions } from "./potions";
import { esc } from "../../format";

let ctx: GameCtx;
let nearBoard = false;
let nearBank = false;
let inShowroom = false;
let nearCar: { id: string; d: number } | null = null;
let nearExtra: World["extras"]["interactables"][number] | null = null;
let nearTownGag: World["townLife"]["interactables"][number] | null = null;
let dealershipUi: ReturnType<typeof openDealership> | null = null;
let pick: ReturnType<typeof nearPickup> = null;
/** Another system's E action that beats getting into a nearby car (homes: the garage). Set each frame. */
export const interactHooks: { first: { label: string; use(): void } | null } = { first: null };
/** A crewmate in reach to hand the item in my hand to. */
let giveTo: { id: string; name: string } | null = null;
/** I'm looking at that crewmate: giving beats the car behind them (Q6 R9: E put you in their driver's seat). */
let giveFirst = false;
/** Cash machines you walk up to (not the bank branches' doors: E there enters the bank). */
const ATM_SPOTS = PLACES.filter((p) => p.kind === "atm").map((p) => p.door);
const ATM_REACH = 1.6;

const TABLE_NAMES: Record<string, string> = {
  blackjack: "Blackjack",
  roulette: "Roulette",
  poker: "Poker",
  horses: "Horse Racing",
  slots: "Slots",
  coinflip: "Coin Flip",
  wheel: "Prize Wheel",
  highlow: "High or Low",
  dice: "Dice",
  plinko: "Plonko",
  crash: "Rocket Cashout",
  cups: "Shell Shuffle",
};

/** Table kinds that have a working panel in this build. */
const PLAYABLE = new Set<string>(["blackjack", "roulette", "machine", "horses", "poker"]);

function findNear() {
  const { me, net, promptBtn, panelTable, challenge, closeBoard, talking } = ctx;
  const { casino, vehicles, extras, townLife } = ctx.world;
  let best: TableSpot | null = null;
  let bestD = Infinity;
  for (const t of TABLES) {
    if (!PLAYABLE.has(t.kind)) continue; // panels for newer games plug in here when they land
    const d = Math.hypot(t.x - me.x, t.z - me.z);
    if (d <= t.reach && d < bestD) {
      best = t;
      bestD = d;
    }
  }
  const nearTable = (ctx.nearTable = best);
  nearBoard = Math.hypot(JOB_BOARD.x - me.x, JOB_BOARD.z - me.z) <= JOB_BOARD.r + 1.4;
  nearBank = Math.hypot(BANK.x - me.x, BANK.z - me.z) <= BANK.reach - 0.2;
  const atAtm = !nearBank && ATM_SPOTS.some((a) => Math.abs(a.x - me.x) < ATM_REACH && Math.abs(a.z - me.z) < ATM_REACH && Math.hypot(a.x - me.x, a.z - me.z) <= ATM_REACH);
  nearBank ||= atAtm;
  casino.highlight(panelTable ? null : nearTable?.id ?? null);

  let label = "";
  if (!panelTable && !challenge && nearTable) {
    const t = net.state.tables.find((x) => x.id === nearTable.id);
    // an NPC gambler's seat counts as free: they get up for a player (CAS2)
    const full = t ? (t.seats as unknown[]).every((s) => { const id = typeof s === "object" && s ? (s as { playerId: string | null }).playerId : (s as string | null); return !!id && !t.npcs?.[id]; }) : false;
    const name = TABLE_NAMES[nearTable.game ?? nearTable.kind] ?? "Table";
    label = full ? `Watch ${name}` : `Sit at ${name}`;
  }
  if (!label && !panelTable && !challenge && nearBoard && !closeBoard) label = "Pick a job";
  if (!label && !panelTable && !challenge && nearBank && !closeBoard) label = atAtm ? "Use the ATM" : "Crew bank";
  const S = DEALERSHIP.showroom;
  inShowroom = me.x > S.minX && me.x < S.maxX && me.z > S.minZ && me.z < S.maxZ;
  if (!label && !panelTable && !challenge && inShowroom && !closeBoard) label = "Browse cars";
  const aboard = roverAboard(); // inside the Rover: only its own spots (door, wheel, seat, brew station) and crewmates
  nearCar = !challenge && !panelTable && !aboard ? vehicles.nearestCar(me.x, me.z) : null;
  if (nearCar && nearCar.d > CAR_ENTER_RANGE) nearCar = null;
  const rv = roverAction();
  if (!label && rv && (aboard || rv !== "drive") && !closeBoard) label = RV_LABELS[rv];
  if (!label && !panelTable && !challenge && !closeBoard) label = potionLabel();
  pick = !challenge && !panelTable && !closeBoard && !aboard ? nearPickup() : null;
  if (!label && pick) label = pick.label;
  if (!label && interactHooks.first && !aboard && !panelTable && !challenge && !closeBoard) label = interactHooks.first.label;
  let fKey = aboard && rv === "drive" && label === RV_LABELS.drive; // the wheel is F only: E there drove off with the crew (Q4 R18)
  const hands = inv.state.slots[inv.state.selected];
  let mate: typeof giveTo = null;
  if (hands && !panelTable && !challenge && !talking) {
    let bd = GIVE_RANGE - 0.3;
    for (const p of net.state.players) {
      const at = p.id !== net.myId && p.connected && !crewDown(p.id) ? ctx.avatarOf(p.id)?.root.position : undefined;
      const d = at ? Math.hypot(at.x - me.x, at.z - me.z) : Infinity;
      if (d < bd) { bd = d; mate = p; }
    }
  }
  const mp = mate && ctx.avatarOf(mate.id)?.root.position;
  giveFirst = !label && !closeBoard && !!mp && (mp.x - me.x) * Math.sin(me.ry) + (mp.z - me.z) * Math.cos(me.ry) > 0.5 * Math.hypot(mp.x - me.x, mp.z - me.z);
  const giveLabel = mate ? `Give ${giveOne() ? "one " : ""}${ITEMS[hands!.id].name} to ${mate.name}` : ""; // same words for 1 or 10 (Q4 R21)
  if (giveFirst) label = giveLabel;
  if (!label && nearCar && !closeBoard) {
    fKey = true; // F is the car key everywhere (E works too), so every car prompt shows F
    const st = vehicles.state(nearCar.id);
    label = vehicles.lying(nearCar.id) ? "Flip it back" : st && !st.driver ? "Drive" : "Hop in"; // Z24: on its side or roof
  }
  if (!label && !nearCar && !aboard && !panelTable && !challenge && !closeBoard) fKey = !!(label = ambientCarLabel());
  if (!label && !aboard && !panelTable && !challenge && ctx.nearTalker && !talking) label = `Talk to ${ctx.nearTalker.name}`;
  if (!label && !aboard && !panelTable && !challenge && !talking && !atCounter()) label = npcTalkLabel();
  nearExtra = aboard ? null : extras.interactables.find((it) => Math.hypot(it.x - me.x, it.z - me.z) <= it.r) ?? null;
  if (!label && !panelTable && !challenge && nearExtra && !talking) label = nearExtra.label;
  nearTownGag = isIndoors(me.x, me.z) || aboard ? null : townLife.interactables.find((it) => Math.hypot(it.x - me.x, it.z - me.z) <= it.r) ?? null;
  if (!label && !panelTable && !challenge && nearTownGag && !talking) label = nearTownGag.label;
  giveTo = giveFirst || !label ? mate : null;
  if (!label && giveTo) label = giveLabel;
  const inCar = !!ctx.myCarId();
  const rvWheel = ctx.myCarId() === RV_ID;
  if (inCar) label = rvWheel ? roverWheelLabel() : "Get out"; // any seat, driver or passenger: F (or E) always gets you out (the Rover's wheel: into its cabin; E shown, F works too)
  const myCar = ctx.myCarId(), flip = !!myCar && vehicles.lying(myCar) && vehicles.state(myCar)?.driver === net.myId; // Z24: Space pushes it back over
  if (talking || ctx.modalOpen || closeBoard) label = "";
  if (inCar !== carWas) { carWas = inCar; carWait = 0; } // the host's answer is in: the new prompt shows at once
  if (performance.now() < carWait) label = "";
  if (label) {
    // At the Rover's side door, say that F takes the wheel from here too (first-timers never found the driver's door).
    const drive = label === "Go inside" && nearCar?.id === RV_ID;
    // the keys as bound (Settings > Controls), not hard-coded letters: a rebound E or F is the one shown (Z16)
    const b = ctx.input.bindings, key = keyOf(b, rvWheel ? "interact" : inCar || fKey ? "enterVehicle" : "interact"), carKey = keyOf(b, "enterVehicle");
    if (promptBtn.dataset.label !== label + key + drive + carKey + flip) {
      promptBtn.dataset.label = label + key + drive + carKey + flip;
      const chat = nearTable && nearDealer() ? ` <span class="pr-alt">Chat: press <kbd>T</kbd></span>` : drive ? ` <span class="pr-alt">Drive: press <kbd>${carKey}</kbd></span>` : flip ? ` <span class="pr-alt">Flip it back: press <kbd>${keyOf(b, "handbrake")}</kbd></span>` : "";
      promptBtn.innerHTML = `${esc(label)} <kbd>${key}</kbd>${chat}`;
    }
    promptBtn.classList.add("on");
  } else promptBtn.classList.remove("on");
}

/** A car enter/exit is sent and the host's answer is not back yet: the prompt hides at once and stays hidden until the
 *  seat changes (or CAR_WAIT_MS, if the host said no), so a press shows on the very next frame, not a round trip
 *  later with a stale "Drive F" still up (Z16). */
let carWait = 0, carWas = false;
const CAR_WAIT_MS = 800;
function carMsg(m: Parameters<GameCtx["net"]["send"]>[0]) {
  ctx.net.send(m);
  carWait = performance.now() + CAR_WAIT_MS;
  ctx.promptBtn.classList.remove("on");
}

/** E hands a crewmate one of what you hold (press again for more); ammo goes as the whole stack. */
const giveOne = () => { const s = inv.state.slots[inv.state.selected]; return !!s && ITEMS[s.id].kind !== "ammo"; };
const give = (to: string) => ctx.net.send({ t: "inv_give", to, slot: inv.state.selected, ...(giveOne() ? { n: 1 } : {}) });

function interact() {
  const { net, nearTable, panelTable, modalOpen, challenge } = ctx;
  if (ctx.myCarId()) return void (roverLeaveWheel() || carMsg({ t: "car_exit" }));
  if (ctx.talking || ctx.closeBoard) return;
  if (!panelTable && !challenge && useRoverDoor()) return;
  if (!panelTable && !challenge && !modalOpen && !nearTable && !nearBoard && !nearBank && !inShowroom && usePotions()) return; // the prompt's order: a table seat wins (Q4 #4)
  if (roverAboard()) return void (giveTo && !panelTable && !modalOpen && give(giveTo.id));
  if (giveFirst && giveTo && !panelTable && !modalOpen && !challenge) return give(giveTo.id); // the prompt said Give (before the car)
  if (!nearTable && !nearBoard && !nearBank && inShowroom && !panelTable && !modalOpen && !challenge) return openShowroom();
  if (!nearTable && !nearBoard && !nearBank && !inShowroom && pick && !panelTable && !modalOpen && !challenge) return net.send({ t: "pickup", id: pick.id });
  if (!nearTable && !nearBoard && !nearBank && !inShowroom && !pick && interactHooks.first && !panelTable && !modalOpen && !challenge) return interactHooks.first.use();
  if (!nearTable && !nearBoard && !nearBank && !nearExtra && nearTownGag && !nearCar && !panelTable && !modalOpen && !challenge) {
    playSound("click");
    return ctx.toast(nearTownGag.onUse());
  }
  if (!nearTable && !nearBoard && !nearBank && nearCar && !panelTable && !modalOpen && !challenge) return carMsg(ctx.world.vehicles.lying(nearCar.id) ? { t: "car_right", car: nearCar.id } : { t: "car_enter", car: nearCar.id });
  if (!nearTable && !nearBoard && !nearBank && !panelTable && !modalOpen && !challenge && stealAmbientCar()) return;
  if (!nearTable && nearBoard && !panelTable && !modalOpen && !challenge) return openBoard();
  if (!nearTable && nearBank && !panelTable && !modalOpen && !challenge) return openBank();
  if (!nearTable && ctx.nearTalker && !panelTable && !modalOpen && !challenge) return talkTo(ctx.nearTalker);
  if (!nearTable && !panelTable && !modalOpen && !challenge && !atCounter() && talkNpc()) return;
  if (!nearTable && !nearBoard && !nearBank && nearExtra && !panelTable && !modalOpen && !challenge) return net.send({ t: "interact", id: nearExtra.id });
  if (!nearTable && !nearBoard && !nearBank && !nearExtra && !nearTownGag && !nearCar && !ctx.nearTalker && giveTo && !panelTable && !modalOpen && !challenge) return give(giveTo.id);
  if (panelTable || modalOpen || challenge || !nearTable || net.state.phase === "gameover") return;
  const id = nearTable.id;
  net.send({ t: "sit", table: id }); // server says "Table full: you can watch" if there's no seat
  openPanel(id);
}

/** GTA-style car key: get out of my car, or into the one beside me. */
function enterVehicle() {
  if (ctx.myCarId()) return void (roverLeaveWheel() || carMsg({ t: "car_exit" }));
  if (ctx.panelTable || ctx.modalOpen || ctx.challenge || ctx.talking || ctx.closeBoard || ctx.knockedOut()) return;
  if (roverAboard()) return void roverWheel();
  if (nearCar) carMsg(ctx.world.vehicles.lying(nearCar.id) ? { t: "car_right", car: nearCar.id } : { t: "car_enter", car: nearCar.id });
  else stealAmbientCar();
}

function openPanel(id: string) {
  const { uiRoot, net } = ctx;
  ctx.panelTable = id;
  ctx.input.reset();
  playSound("click");
  const kind = TABLES.find((t) => t.id === id)?.kind;
  const open = kind === "machine" ? openMachinePanel : kind === "horses" ? openHorsePanel : kind === "poker" ? openPokerPanel : openTablePanel;
  const close = open(uiRoot, id, net);
  const finish = () => {
    if (!ctx.panelTable) return;
    ctx.panelTable = null;
    ctx.panelClose = null;
    if (ctx.mySeat()) net.send({ t: "stand" });
    observer.disconnect();
  };
  ctx.panelClose = () => {
    close();
    finish();
  };
  // The panel's own close button removes it from the page: notice and clean up.
  const observer = new MutationObserver(() => {
    if (!uiRoot.querySelector(".tp-panel, .mp-panel, .hp-panel, .pk-panel")) finish();
  });
  observer.observe(uiRoot, { childList: true, subtree: true });
}

function openShowroom() {
  const { net, input, world } = ctx;
  if (net.state.phase !== "playing") return ctx.toast("The dealership opens when the run starts.");
  input.reset();
  input.releaseMouse();
  playSound("click");
  dealershipUi = openDealership(ctx.uiRoot, net, () => {
    dealershipUi = null;
    ctx.closeBoard = null;
  }, {
    onPreview: (model, color) => {
      world.dealership.showcase.clear();
      world.dealership.showcase.add(createCarMesh(model, color, ctx.quality).root);
    },
    onSay: (text) => world.dealership.say(text),
  });
  ctx.closeBoard = () => dealershipUi?.close();
}

/** ATMs and the Piggy Bank booth open the phone's crew bank (withdrawals work there). */
function openBank() {
  if (ctx.net.state.phase !== "playing") return ctx.toast("The bank opens when the run starts.");
  ctx.input.reset();
  doAct("atm");
  phone.open("bank");
}

function openBoard() {
  const { net } = ctx;
  if (ctx.closeBoard || ctx.challenge || ctx.panelTable || ctx.modalOpen) return;
  if (net.state.phase !== "playing") return ctx.toast("Jobs open once the round starts.");
  ctx.input.reset();
  ctx.input.releaseMouse();
  playSound("click");
  const done = () => {
    ctx.closeBoard?.();
    ctx.closeBoard = null;
  };
  ctx.closeBoard = openJobBoard(ctx.uiRoot, net, {
    onPick: (kind) => {
      done();
      const info = net.challenges.find((c) => c.kind === kind);
      if (info && info.readyAt > net.serverNow()) {
        ctx.toast(`${CHALLENGE_NAMES[kind]} is recharging: ${Math.ceil((info.readyAt - net.serverNow()) / 1000)} s`);
        return;
      }
      net.send({ t: "challenge_start", kind });
    },
    onClose: done,
  });
}

export const interactSystem: System = {
  name: "interact",
  init(c) {
    ctx = c;
    ctx.promptBtn.addEventListener("click", interact);
  },
  update() {
    if (!ctx.net) return;
    // Downed or knocked out on foot: no prompts and no E / F (GitHub #29: a downed player got in a car and drove off).
    const out = ctx.mode === "onFoot" && (ctx.knockedOut() || meDown());
    if (ctx.mode === "challenge" || out) ctx.promptBtn.classList.remove("on");
    else findNear();
    if (!out && ctx.input.pressed("interact")) interact();
    if (!out && ctx.input.pressed("enterVehicle")) enterVehicle();
    dealershipUi?.update();
  },
  onMessage(m) {
    switch (m.t) {
      case "car":
        dealershipUi?.update();
        break;
      case "interact": {
        const it = ctx.world.extras.interactables.find((x) => x.id === m.id);
        if (!it) break;
        const line = it.onUse();
        const who = m.by === ctx.net.myId ? null : ctx.net.state.players.find((p) => p.id === m.by)?.name ?? "Someone";
        if (!who) ctx.toast(line);
        else if (Math.hypot(it.x - ctx.me.x, it.z - ctx.me.z) < 12) ctx.toast(`${who}: ${it.label.toLowerCase()}. ${line}`);
        break;
      }
      case "state":
        if (m.state.phase !== "playing" && ctx.panelClose) ctx.panelClose();
        break;
    }
  },
};
