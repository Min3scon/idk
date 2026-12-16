// Combat: punching (fists), picking people up and throwing them (grab), KO, wriggling free; and weapons:
// the gun in hand (the selected hotbar slot, src/hud/inventory.ts), over-the-shoulder aim (hold right mouse), firing (left mouse), reload (R),
// health / armour, downed + revive (hold E by a downed crewmate), wasted. The shooter resolves hits with
// raycasts and the host validates (shared/room/combat.ts). Hits are cartoon puffs, never blood.

import { GRAB_RANGE, PUNCH_COOLDOWN_MS, PUNCH_RANGE, type ServerMsg } from "../../../shared/protocol";
import {
  CAR_R, HEAD_Y, MAX_HP, PLAYER_H, PLAYER_R, REVIVE_MS, REVIVE_RANGE, WEAPON,
  newGun, rayCircle, rayWall, segBlocked, settle, startReload, tryFire, wallSafePush, type Gun, type WeaponId,
} from "../../../shared/combat/weapons";
import { COMBAT_DEBUG, type HitPart } from "../../../shared/room/combat";
import type { ActProp } from "../../avatar/actions";
import type { Action } from "../../input";
import { npcLine, type NpcGag } from "../../npc/reactions";
import { playSound } from "../../ui/sounds";
import { aimElevation, kick, muzzleDepth } from "../../combat/aim";
import { createCombatFx, type CombatFx } from "../../combat/fx";
import { createCombatHud, type CombatHud } from "../../combat/hud";
import { boomSound, emptySound, gunSound, hitSound, reloadSound } from "../../combat/sfx";
import { npcOnRay, npcTarget, punchNpc } from "./npcs";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { doAct } from "./acts";
import { inv } from "../../hud/inventory";
import { ITEMS, type ItemId, type ItemKind } from "../../../shared/items";

let ctx: GameCtx;
let lastPunch = 0;
let lastStruggle = 0;
let koOverlay: HTMLDivElement;
/** My knock-out came from a police taser (the punch was by an NPC: wanted.ts), so the overlay says so. */
let tased = false;
const npcKo = new Map<string, number>(); // npc id -> server time it wakes
/** Holding any of these while carried wriggles you free. */
const STRUGGLE: Action[] = ["jump", "moveForward", "moveBack", "moveLeft", "moveRight"];
const isNpc = (id: string) => id.startsWith("npc:");
const npcOf = (target: string) => ctx.world.props.npcs.find((n) => `npc:${n.id}` === target);

// ---- weapons state (mine as the host last told me, predicted between messages)
let fx: CombatFx;
let hud: CombatHud;
const guns = new Map<WeaponId, Gun>([["fists", newGun("fists")]]);
let held: WeaponId = "fists";
let hp = MAX_HP;
let armour = 0;
let myDownedUntil = 0;
/** Other players who are down, until (server time). */
const downed = new Map<string, number>();
/** A crewmate is down (interact.ts: no give prompt over the revive). */
export const crewDown = (id: string) => downed.has(id);
/** I'm downed (shot, blasted, run over) and waiting for a revive. */
export const meDown = () => myDownedUntil > 0;
let reviving: string | null = null;
let reviveStart = 0;
let lastDownText = "";
let lastAutoReload = 0;
const KICK: Partial<Record<WeaponId, number>> = { pistol: 0.035, smg: 0.014, rifle: 0.02, shotgun: 0.09, launcher: 0.12 };
const SHAKE: Partial<Record<WeaponId, number>> = { pistol: 0.06, smg: 0.04, rifle: 0.06, shotgun: 0.22, launcher: 0.3 };
const TRACER: Partial<Record<WeaponId, [number, number]>> = { pistol: [0xfff1a8, 1], smg: [0x3ff3ff, 0.8], rifle: [0xffe14a, 1.1], shotgun: [0xffa53f, 0.7], launcher: [0xff3fa4, 3] };
/** The non-weapon item in my hand, as the host last said (held). */
let myItem: ItemId | null = null;
const ITEM_PROP: Partial<Record<ItemKind, ActProp>> = { potion: "potion", food: "burger", valuable: "cashBag", ingredient: "cashBag" };
/** What a hand shows: the weapon, else the item in it (potion bottle, burger, loot bag, phone...). */
const heldItem = (w: WeaponId, item?: ItemId | null): ActProp | null =>
  w !== "fists" ? w : !item ? null : item === "phone" || item === "crowbar" ? item : item === "soda" || item === "grog" ? "drink" : item === "duffel" ? "cashBag" : ITEM_PROP[ITEMS[item].kind] ?? null;

/** Raycast result (reused: no per-shot allocation). */
const hit = { t: 0, kind: "none" as "none" | "world" | "player" | "car" | "npc", id: "", part: "body" as HitPart };

/** First thing along a ray: town colliders, the ground, other players (beans), cars. */
function cast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, range: number) {
  let best = rayWall(ox, oz, dx, dz, range);
  hit.kind = best < range ? "world" : "none";
  if (dy < -1e-4 && oy / -dy < best) { best = oy / -dy; hit.kind = "world"; }
  for (const [id, r] of ctx.remotes) {
    if (downed.has(id)) continue;
    const p = r.avatar.root.position;
    const t = rayCircle(ox, oz, dx, dz, p.x, p.z, PLAYER_R);
    if (t < 0 || t >= best) continue;
    const y = oy + dy * t - p.y;
    if (y < 0 || y > PLAYER_H) continue;
    best = t; hit.kind = "player"; hit.id = id; hit.part = y >= HEAD_Y ? "head" : "body";
  }
  const mine = ctx.myCarId();
  for (const c of ctx.net.state.cars ?? []) {
    const o = c.id !== mine ? ctx.world.vehicles.carObject(c.id) : undefined;
    if (!o) continue;
    const t = rayCircle(ox, oz, dx, dz, o.position.x, o.position.z, CAR_R * 0.8);
    if (t < 0 || t >= best || oy + dy * t > 1.8) continue;
    best = t; hit.kind = "car"; hit.id = c.id;
  }
  const n = npcOnRay(ox, oz, dx, dz, best); // networked NPCs (ambient peds just scatter at the panic)
  if (n && oy + dy * n.t <= PLAYER_H) { best = n.t; hit.kind = "npc"; hit.id = n.id; hit.part = oy + dy * n.t >= HEAD_Y ? "head" : "body"; }
  hit.t = best;
  return hit;
}

/** Nearest live player in front of me within range (melee, hip-fire aim assist). cone = min cos of the angle. */
function targetAhead(fx: number, fz: number, range: number, cone: number) {
  const me = ctx.me;
  let best: { id: string; d: number; dx: number; dz: number } | null = null;
  for (const [id, r] of ctx.remotes) {
    if (downed.has(id)) continue;
    const dx = r.avatar.root.position.x - me.x, dz = r.avatar.root.position.z - me.z, d = Math.hypot(dx, dz);
    if (d > range || d < 0.01 || (dx * fx + dz * fz) / d < cone) continue;
    if (!best || d < best.d) best = { id, d, dx, dz };
  }
  return best;
}

function reload() {
  const g = guns.get(held)!;
  if (!startReload(g, WEAPON[held], ctx.net.serverNow())) return;
  ctx.myAvatar.reload();
  reloadSound();
  ctx.net.send({ t: "reload" });
}

function swing(w: WeaponId) {
  const me = ctx.me;
  ctx.myAvatar.swing();
  playSound("whoosh");
  const fx = Math.sin(me.ry), fz = Math.cos(me.ry);
  const best = targetAhead(fx, fz, WEAPON[w].range + 0.3, 0.2);
  let dx = fx, dz = fz;
  if (best) { me.ry = Math.atan2(best.dx, best.dz); dx = best.dx / best.d; dz = best.dz / best.d; }
  ctx.net.send({ t: "shoot", weapon: w, ox: me.x, oy: 1.2, oz: me.z, dx, dy: 0, dz, ...(best ? { hit: { kind: "player" as const, id: best.id, part: "body" as const } } : {}) });
}

const dir = { x: 0, y: 0, z: 0 };

function fire(aiming: boolean) {
  const { me, net, camera } = ctx;
  const w = WEAPON[held], g = guns.get(held)!;
  const r = tryFire(g, w, net.serverNow());
  if (r === "empty") {
    emptySound();
    if (performance.now() - lastAutoReload > 600) { lastAutoReload = performance.now(); reload(); }
    return;
  }
  if (r !== "ok") return;
  if (w.melee) return swing(held);
  const yaw = ctx.cam.yaw;
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  let hx = -Math.sin(yaw), hz = -Math.cos(yaw);
  const ox = me.x + rx * 0.28 + hx * 0.45, oy = 1.38, oz = me.z + rz * 0.28 + hz * 0.45;
  if (aiming) {
    // Shoot where the crosshair is: cast the camera ray from level with the muzzle, then aim the muzzle at that point.
    // People count from a body's width further back (someone at arm's length must not contain the start: rays starting
    // inside miss); a wall, prop or car in that strip is beside my shoulder, so cast again from the muzzle past it.
    const c = camera.position, e = aimElevation(ctx.cam.pitch);
    const cx = -Math.sin(yaw) * Math.cos(e), cy = Math.sin(e), cz = -Math.cos(yaw) * Math.cos(e);
    let s = Math.max(0, muzzleDepth(c.x, c.y, c.z, cx, cy, cz, ox, oy, oz) - PLAYER_R);
    let h = cast(c.x + cx * s, c.y + cy * s, c.z + cz * s, cx, cy, cz, w.range + 4);
    if (h.t < PLAYER_R && h.kind !== "player" && h.kind !== "npc") { s += PLAYER_R; h = cast(c.x + cx * s, c.y + cy * s, c.z + cz * s, cx, cy, cz, w.range + 4); }
    // On a person, aim at their middle, not the edge the ray grazes: up close the muzzle's line would only skim it.
    const T = s + h.t + (h.kind === "player" || h.kind === "npc" ? PLAYER_R : 0), px = c.x + cx * T - ox, py = c.y + cy * T - oy, pz = c.z + cz * T - oz, L = Math.hypot(px, py, pz) || 1;
    dir.x = px / L; dir.y = py / L; dir.z = pz / L;
  } else {
    // Hip fire: straight ahead at chest height, nudged onto anyone close to the line.
    const t = targetAhead(hx, hz, w.range, 0.97);
    if (t && !segBlocked(me.x, me.z, me.x + t.dx, me.z + t.dz)) { hx = t.dx / t.d; hz = t.dz / t.d; }
    dir.x = hx; dir.y = 0; dir.z = hz;
  }
  me.ry = Math.atan2(dir.x, dir.z);
  ctx.myAvatar.root.rotation.y = me.ry;
  const spread = w.spread * (aiming ? 1 : 2);
  let target: string | null = null, kind: "player" | "car" | "npc" = "player", part: HitPart = "body", n = 0;
  let sx = dir.x, sy = dir.y, sz = dir.z;
  for (let i = 0; i < w.pellets; i++) {
    let dx = dir.x + (Math.random() - 0.5) * 2 * spread, dy = dir.y + (Math.random() - 0.5) * 2 * spread, dz = dir.z + (Math.random() - 0.5) * 2 * spread;
    const L = Math.hypot(dx, dy, dz);
    dx /= L; dy /= L; dz /= L;
    const h = cast(ox, oy, oz, dx, dy, dz, w.range);
    const ex = ox + dx * h.t, ey = oy + dy * h.t, ez = oz + dz * h.t;
    const [color, width] = TRACER[held] ?? [0xffffff, 1];
    fx.tracer(ox, oy, oz, ex, ey, ez, color, width);
    if (h.kind === "world") fx.puff(ex, ey, ez, "dust", 3);
    if (h.kind === "player" || h.kind === "car" || h.kind === "npc") {
      if (!target || target === h.id) { target = h.id; kind = h.kind; n++; if (h.part === "head") part = "head"; sx = dx; sy = dy; sz = dz; }
    }
  }
  fx.muzzle(ox, oy, oz, held === "shotgun" || held === "launcher");
  ctx.myAvatar.fire(held as "pistol");
  gunSound(held, 0);
  kick(KICK[held] ?? 0.02);
  ctx.juice.shake(SHAKE[held] ?? 0.05, 0.12);
  net.send({ t: "shoot", weapon: held, ox, oy, oz, dx: sx, dy: sy, dz: sz, ...(target ? { hit: { kind, id: target, part, n } } : {}) });
}

const distToMe = (x: number, z: number) => Math.hypot(x - ctx.me.x, z - ctx.me.z);

function onShot(m: Extract<ServerMsg, { t: "shot" }>) {
  if (m.by === ctx.net.myId) return; // drawn when I fired
  const w = WEAPON[m.weapon];
  const a = ctx.avatarOf(m.by);
  if (w.melee) {
    a?.swing();
    if (distToMe(m.ox, m.oz) < 14) playSound("whoosh");
    return;
  }
  a?.fire(m.weapon as "pistol");
  const [color, width] = TRACER[m.weapon] ?? [0xffffff, 1];
  fx.muzzle(m.ox, m.oy, m.oz, m.weapon === "shotgun" || m.weapon === "launcher");
  fx.tracer(m.ox, m.oy, m.oz, m.ex, m.ey, m.ez, color, width);
  if (!m.hit && m.weapon !== "launcher") fx.puff(m.ex, m.ey, m.ez, "dust", 3);
  gunSound(m.weapon, distToMe(m.ox, m.oz));
}

function onHurt(m: Extract<ServerMsg, { t: "hurt" }>) {
  const { net, me } = ctx;
  const mine = m.by === net.myId;
  if (m.kind === "car") {
    const o = ctx.world.vehicles.carObject(m.id);
    if (o) fx.puff(o.position.x, 1, o.position.z, m.hp > 60 ? "spark" : "smoke", m.hp > 60 ? 6 : 3, m.dx, m.dz);
    if (mine && m.id !== ctx.myCarId()) hud.hit(false, false);
    return;
  }
  const a = ctx.avatarOf(m.id);
  if (a) {
    const p = a.root.position, y = p.y + (m.part === "head" ? 1.5 : 1.05);
    fx.puff(p.x, y, p.z, "stars", m.weapon === "fists" ? 4 : 6, m.dx, m.dz);
    fx.puff(p.x, y, p.z, "dust", 3, m.dx, m.dz);
    // The odd tooth or coin flies out. Never blood.
    const roll = Math.random();
    if (roll < 0.12) fx.puff(p.x, y, p.z, "tooth", 1, m.dx, m.dz);
    else if (roll < 0.27) fx.puff(p.x, y, p.z, "coin", 2, m.dx, m.dz);
    if (m.blast) {
      const imp = { x: m.dx * 6, y: 6, z: m.dz * 6 };
      a.ragdoll(imp, 0, wallSafePush(p.x, p.z, imp));
      // Not downed: get back up. (Nothing else calls getUp, and a body left lying drifts metres off its root:
      // the "invisible / floating next to my car" bug after an explosion.)
      if (!m.downedUntil) setTimeout(() => { if (m.id === ctx.net.myId ? !myDownedUntil : !downed.has(m.id)) ctx.avatarOf(m.id)?.getUp(); }, 1500);
    }
    else a.flinch(Math.atan2(-m.dx, -m.dz) - a.root.rotation.y);
    if (m.weapon !== "fists" && WEAPON[m.weapon].melee && distToMe(p.x, p.z) < 14) playSound("punch");
  }
  if (m.id === net.myId) {
    hp = m.hp;
    armour = m.armour;
    hud.ouch();
    ctx.juice.shake(m.blast ? 0.6 : 0.2, 0.25);
    if (m.blast) { me.vx += m.dx * 8; me.vz += m.dz * 8; }
    if (m.downedUntil) {
      myDownedUntil = m.downedUntil;
      if (reviving) { net.send({ t: "revive" }); reviving = null; doAct("stop"); }
      if (ctx.panelClose) ctx.panelClose();
      if (ctx.talking) ctx.talking.close();
    }
  } else if (m.downedUntil) downed.set(m.id, m.downedUntil);
  if (mine && m.id !== net.myId) {
    const down = m.downedUntil > 0;
    hud.hit(m.part === "head", down);
    hitSound(m.part === "head", down);
    ctx.juice.hitStop(down ? 110 : m.part === "head" ? 70 : 45);
  }
}

function onBoom(m: Extract<ServerMsg, { t: "boom" }>) {
  fx.boom(m.x, m.y, m.z, m.r);
  const d = distToMe(m.x, m.z);
  boomSound(d);
  if (d < 20) ctx.juice.shake(0.7 * (1 - d / 20), 0.5);
}

function upAgain(id: string, x?: number, z?: number) {
  const { net, me } = ctx;
  const a = ctx.avatarOf(id);
  a?.getUp();
  if (id === net.myId) {
    myDownedUntil = 0;
    if (x !== undefined && z !== undefined) { me.x = x; me.z = z; me.vx = me.vz = 0; ctx.cam.snap = true; }
    return;
  }
  downed.delete(id);
  const r = ctx.remotes.get(id);
  if (r && x !== undefined && z !== undefined) { r.buf = [[net.serverNow(), x, z, 0]]; r.avatar.root.position.set(x, 0, z); }
}

function onArsenal(m: Extract<ServerMsg, { t: "arsenal" }>) {
  for (const id of guns.keys()) if (id !== "fists" && !m.guns.some((g) => g.id === id)) guns.delete(id);
  for (const s of m.guns) {
    const g = guns.get(s.id) ?? newGun(s.id);
    // Keep my fire-rate clock (prediction); take the host's ammo and reload.
    g.mag = s.mag; g.ammo = s.ammo; g.reloadUntil = s.reloadUntil;
    guns.set(s.id, g);
  }
  hp = m.hp;
  armour = m.armour;
  if (m.held !== held) { held = m.held; ctx.myAvatar.setHeld(heldItem(held, myItem)); }
}

function onWelcome(m: Extract<ServerMsg, { t: "welcome" }>) {
  guns.clear();
  guns.set("fists", newGun("fists"));
  held = "fists";
  myItem = null;
  ctx.myAvatar.setHeld(null);
  downed.clear();
  myDownedUntil = 0;
  // A (new) host's word on my knockout: a wake that got lost in a host move must not leave me frozen (Q4 #1).
  ctx.myKoUntil = m.state.players.find((p) => p.id === m.you)?.koUntil ?? 0;
  ctx.myAvatar.setKO(ctx.myKoUntil > 0);
  if (!ctx.myKoUntil) koOverlay.style.display = "none";
  const c = m.state.combat;
  if (c) {
    for (const [id, w] of Object.entries(c.held)) ctx.avatarOf(id)?.setHeld(heldItem(w));
    for (const [id, it] of Object.entries(c.items ?? {})) if (id !== m.you) ctx.avatarOf(id)?.setHeld(heldItem("fists", it));
    for (const [id, until] of Object.entries(c.downed)) if (id === m.you) myDownedUntil = until; else downed.set(id, until);
  }
  // Re-selecting my slot makes the host answer with my inventory and arsenal (a reconnect keeps everything).
  ctx.net.send({ t: "inv_select", slot: inv.state.selected });
}

function updateRevive(free: boolean) {
  const { me, input, net } = ctx;
  const now = net.serverNow();
  let near: string | null = null, nd = REVIVE_RANGE;
  for (const [id, until] of downed) {
    if (until <= now) { downed.delete(id); continue; }
    const p = ctx.avatarOf(id)?.root.position;
    const d = p ? Math.hypot(p.x - me.x, p.z - me.z) : Infinity;
    if (free && d < nd) { near = id; nd = d; }
  }
  const holding = !!near && input.down("interact");
  if (holding && reviving !== near) { reviving = near; reviveStart = performance.now(); net.send({ t: "revive", target: near! }); doAct("cpr", near!); }
  if (!holding && reviving) { net.send({ t: "revive" }); reviving = null; doAct("stop"); }
  const name = near ? net.state.players.find((p) => p.id === near)?.name ?? "them" : "";
  hud.prompt(near ? (reviving ? `Reviving ${name}` : `Hold to revive ${name}`) : null, reviving ? Math.min(1, (performance.now() - reviveStart) / REVIVE_MS) : 0);
}

function updateWeapons(dt: number) {
  const { input, me, net } = ctx;
  fx.update(dt);
  const down = myDownedUntil > 0;
  const onFoot = ctx.mode === "onFoot";
  const free = onFoot && !down && !ctx.knockedOut() && !ctx.carriedBy() && !ctx.panelTable && !ctx.modalOpen && !ctx.talking && !ctx.closeBoard && !ctx.challenge;
  const w = WEAPON[held];
  // Either mouse button with food or a potion in hand uses it (eat, drink) instead of punching or raising fists.
  const hands = held === "fists" ? inv.state.slots[inv.state.selected] : null;
  const usable = !!hands && (ITEMS[hands.id].kind === "food" || ITEMS[hands.id].kind === "potion");
  if (free && usable && (input.pressed("attack") || input.pressed("aim"))) net.send({ t: "inv_use", slot: inv.state.selected });
  const aiming = free && !usable && input.down("aim");
  ctx.combat.aim = aiming;
  ctx.combat.anim = down && onFoot ? "downed" : aiming ? (w.melee ? "aimMelee" : held === "pistol" ? "aimPistol" : "aimRifle") : null;
  ctx.combat.speed = down ? 0.22 : aiming ? 0.6 : 1;
  if (aiming) {
    me.ry = ctx.cam.yaw + Math.PI;
    ctx.myAvatar.root.rotation.y = me.ry;
    ctx.myAvatar.setAim(aimElevation(ctx.cam.pitch));
  }
  hud.crosshair(aiming && !w.melee, w.spread);
  if (free) {
    if (held === "fists") { if (!usable && input.pressed("attack")) throwPunch(); }
    else if (w.auto ? input.down("attack") : input.pressed("attack")) fire(aiming);
    if (input.pressed("reload")) reload();
  }
  updateRevive(free);
  const g = guns.get(held)!;
  settle(g, w, net.serverNow());
  hud.status(held, g.mag, g.ammo, !!g.reloadUntil, Math.ceil(hp), Math.ceil(armour));
  const left = down ? Math.max(0, Math.ceil((myDownedUntil - net.serverNow()) / 1000)) : 0;
  const text = down ? String(left) : "";
  if (text !== lastDownText) { lastDownText = text; hud.downed(down ? left : null, ctx.net.state.players.filter((p) => p.connected).length <= 1); }
}

// ---------------------------------------------------------------- fists, grabbing, KO (unchanged)

/** Whether someone is carrying this NPC. */
export function npcHeld(id: string): boolean {
  const key = `npc:${id}`;
  for (const v of ctx.carries.values()) if (v === key) return true;
  return false;
}

function npcSay(target: string, gag: NpcGag) {
  const n = npcOf(target);
  const line = n && npcLine(n.id, gag);
  if (n && line) n.say(line);
}

/** Closest NPC in reach that isn't being held (and optionally isn't knocked out). */
function nearNpc(range: number, awakeOnly: boolean) {
  const me = ctx.me;
  let best: { id: string; d: number; dx: number; dz: number } | null = null;
  for (const n of ctx.world.props.npcs) {
    if (npcHeld(n.id) || (awakeOnly && (npcKo.get(n.id) ?? 0) > ctx.net.serverNow())) continue;
    const dx = n.x - me.x, dz = n.z - me.z, d = Math.hypot(dx, dz);
    if (d <= range && (!best || d < best.d)) best = { id: `npc:${n.id}`, d, dx, dz };
  }
  return best;
}

function throwPunch() {
  const { net, me } = ctx;
  if (!net || ctx.knockedOut() || ctx.challenge || ctx.mySeat() || ctx.panelTable || ctx.modalOpen || ctx.talking || ctx.closeBoard) return;
  const now = performance.now();
  if (now - lastPunch < PUNCH_COOLDOWN_MS) return;
  lastPunch = now;
  // Pick the closest awake player in front of you (generous cone), and turn to face them.
  const fx = Math.sin(me.ry), fz = Math.cos(me.ry);
  let best: { id: string; d: number; dx: number; dz: number } | null = null;
  for (const [id, r] of ctx.remotes) {
    if (r.koUntil > 0) continue;
    const dx = r.avatar.root.position.x - me.x, dz = r.avatar.root.position.z - me.z;
    const d = Math.hypot(dx, dz);
    if (d > PUNCH_RANGE + 0.2 || d < 0.01) continue;
    if ((dx * fx + dz * fz) / d < 0.2 && d > 0.9) continue;
    if (!best || d < best.d) best = { id, d, dx, dz };
  }
  const npc = nearNpc(PUNCH_RANGE + 0.3, true);
  if (npc && (!best || npc.d < best.d)) best = npc;
  const town = npcTarget(me.x, me.z, fx, fz, PUNCH_RANGE + 0.3); // networked NPCs and ambient pedestrians
  if (town && (!best || town.d < best.d)) {
    ctx.myAvatar.punch();
    me.ry = Math.atan2(town.dx, town.dz);
    return punchNpc(town);
  }
  ctx.myAvatar.punch();
  if (!best) return playSound("whoosh");
  me.ry = Math.atan2(best.dx, best.dz);
  net.send({ t: "punch", target: best.id });
}

function grabOrThrow() {
  const { net, me } = ctx;
  if (!net || ctx.knockedOut() || ctx.challenge || ctx.mySeat() || ctx.panelTable || ctx.modalOpen || ctx.talking || ctx.closeBoard || ctx.carriedBy()) return;
  if (ctx.carries.has(net.myId)) {
    net.send({ t: "grab" }); // throw
    return;
  }
  let best: { id: string; d: number; dx: number; dz: number } | null = null;
  for (const [id, r] of ctx.remotes) {
    if (ctx.carriedBy(id) || ctx.carries.has(id)) continue;
    const dx = r.avatar.root.position.x - me.x, dz = r.avatar.root.position.z - me.z;
    const d = Math.hypot(dx, dz);
    if (d <= GRAB_RANGE + 0.2 && (!best || d < best.d)) best = { id, d, dx, dz };
  }
  const npc = nearNpc(GRAB_RANGE + 0.3, false);
  if (npc && (!best || npc.d < best.d)) best = npc;
  if (!best) return ctx.toast("Nobody close enough to pick up.");
  me.ry = Math.atan2(best.dx, best.dz);
  net.send({ t: "grab", target: best.id });
}

function struggle() {
  const now = performance.now();
  if (now - lastStruggle < 130) return;
  lastStruggle = now;
  ctx.net.send({ t: "struggle" });
  ctx.myAvatar.hit();
}

function onGrab(m: Extract<ServerMsg, { t: "grab" }>) {
  const { net, carries } = ctx;
  carries.set(m.by, m.target);
  ctx.avatarOf(m.by)?.setCarrying?.(true);
  playSound("whoosh");
  if (isNpc(m.target)) {
    ctx.world.props.physics.setHeld(m.target.slice(4), true);
    npcKo.delete(m.target.slice(4));
    npcSay(m.target, "grab");
    if (m.by === net.myId) ctx.toast("Press G to throw them.");
    return;
  }
  ctx.avatarOf(m.target)?.setCarried?.(true);
  if (m.target === net.myId) {
    if (ctx.panelClose) ctx.panelClose();
    if (ctx.talking) ctx.talking.close();
    ctx.toast("You've been picked up! Mash SPACE or WASD to wriggle free.");
  } else if (m.by === net.myId) ctx.toast("Press G to throw them.");
}

function onRelease(m: Extract<ServerMsg, { t: "release" }>) {
  const { net, me, carries } = ctx;
  for (const [c, v] of carries) if (v === m.target) { carries.delete(c); ctx.avatarOf(c)?.setCarrying?.(false); }
  if (isNpc(m.target)) {
    ctx.world.props.physics.drop(m.target.slice(4), m.x, m.z, m.thrown);
    if (m.thrown) playSound("flop");
    npcSay(m.target, m.thrown ? "thrown" : "dropped");
    return;
  }
  const a = ctx.avatarOf(m.target);
  a?.setCarried?.(false);
  if (m.thrown) { a?.flop(); playSound("flop"); }
  if (m.target === net.myId) {
    me.x = m.x;
    me.z = m.z;
    me.vx = me.vz = 0;
  } else {
    const r = ctx.remotes.get(m.target);
    if (r) {
      r.buf = [[net.serverNow(), m.x, m.z, r.buf[r.buf.length - 1]?.[3] ?? 0]];
      r.avatar.root.position.set(m.x, 0, m.z);
    }
  }
}

/** Stick carried players over their carrier's head (runs after everyone is positioned). */
function placeCarried() {
  for (const [c, v] of ctx.carries) {
    const ca = ctx.avatarOf(c);
    if (ca && isNpc(v)) {
      const o = ctx.world.props.physics.obj(v.slice(4));
      if (o) {
        o.position.set(ca.root.position.x, ca.root.position.y + ca.height + 0.1, ca.root.position.z);
        o.rotation.set(Math.sin(performance.now() / 90) * 0.15, ca.root.rotation.y + Math.PI / 2, Math.PI / 2);
      }
      continue;
    }
    const va = ctx.avatarOf(v);
    if (!ca || !va) continue;
    va.root.position.set(ca.root.position.x, ca.root.position.y + ca.height + 0.15, ca.root.position.z);
    va.root.rotation.y = ca.root.rotation.y + Math.PI / 2;
    if (v === ctx.net.myId) {
      ctx.me.x = ca.root.position.x;
      ctx.me.z = ca.root.position.z;
    }
  }
}

function onPunch(m: Extract<ServerMsg, { t: "punch" }>) {
  const { net, me } = ctx;
  if (m.by === net.myId) ctx.achieve({ type: "punched", ko: m.ko });
  if (m.target === net.myId) ctx.achieve({ type: "got_punched", ko: m.ko });
  ctx.avatarOf(m.by)?.punch();
  const victim = ctx.avatarOf(m.target);
  victim?.hit();
  const nearMe = m.by === net.myId || m.target === net.myId || (victim && Math.hypot(victim.root.position.x - me.x, victim.root.position.z - me.z) < 14);
  if (nearMe) playSound(m.ko ? "ko" : "punch");
  if (m.target === net.myId) {
    me.vx += m.dx * 7;
    me.vz += m.dz * 7;
    ctx.juice.shake(m.ko ? 0.6 : 0.3, m.ko ? 0.5 : 0.25);
    if (m.ko) {
      tased = m.by.startsWith("n:");
      ctx.myKoUntil = m.koUntil;
      ctx.myAvatar.setKO(true);
      if (ctx.panelClose) ctx.panelClose();
      if (ctx.talking) ctx.talking.close();
    }
  } else {
    const r = ctx.remotes.get(m.target);
    if (r && m.ko) {
      r.koUntil = m.koUntil;
      r.avatar.setKO(true);
    }
  }
}

function onWake(m: Extract<ServerMsg, { t: "wake" }>) {
  const { net, me } = ctx;
  if (isNpc(m.id)) {
    npcKo.delete(m.id.slice(4));
    npcSay(m.id, "wake");
    return;
  }
  if (m.id === net.myId) {
    ctx.myKoUntil = 0;
    ctx.myAvatar.setKO(false);
    me.x = m.x;
    me.z = m.z;
    me.vx = me.vz = 0;
    koOverlay.style.display = "none";
    koLabel.text = "KNOCKED OUT";
    if (!tased) ctx.toast("You come round with a headache.");
    tased = false;
    return;
  }
  const r = ctx.remotes.get(m.id);
  if (!r) return;
  r.koUntil = 0;
  r.avatar.setKO(false);
  r.buf = [[net.serverNow(), m.x, m.z, Math.PI]];
}

/** The KO screen's title (EMP2: "PASSED OUT" after one potion too many; back to the default on waking). */
export const koLabel = { text: "KNOCKED OUT" };

function updateKO() {
  if (!ctx.knockedOut()) return;
  const left = Math.max(0, Math.ceil((ctx.myKoUntil - ctx.net.serverNow()) / 1000));
  koOverlay.style.display = "grid";
  koOverlay.innerHTML = `<div>${tased ? "TASED!" : koLabel.text}<div style="font:800 18px Nunito,system-ui,sans-serif;margin-top:8px;text-shadow:2px 2px 0 #1b0f2e">${tased ? "Bzzzt! Wiggle free in" : "Coming round in"} ${left}…</div></div>`;
}

/** The pooled combat effects (tank.ts draws its gun with them). */
export const combatFx = () => fx;

export const combatSystem: System = {
  name: "combat",
  init(c) {
    ctx = c;
    // A ?debug=1 page that hosts the room (P2P / solo) allows __ll.give(...).
    if (ctx.params.get("debug") === "1") COMBAT_DEBUG.on = true;
    fx = createCombatFx(ctx.scene);
    hud = createCombatHud();
    koOverlay = document.createElement("div");
    koOverlay.className = "ll-ko";
    koOverlay.style.cssText = "position:fixed;inset:0;display:none;place-items:center;z-index:15;pointer-events:none;background:radial-gradient(ellipse at center, rgba(27,15,46,0.15) 30%, rgba(27,15,46,0.75));font:900 44px 'Bowlby One',system-ui,sans-serif;color:#fff1d6;text-shadow:4px 4px 0 #1b0f2e;text-align:center;letter-spacing:1px";
    document.body.append(koOverlay);
  },
  update(dt) {
    if (!ctx.net) return;
    const input = ctx.input;
    if (ctx.mode === "onFoot") updateKO();
    updateWeapons(dt);
    if (input.pressed("grab") && !myDownedUntil) grabOrThrow();
    if (ctx.carriedBy()) for (const a of STRUGGLE) if (input.down(a)) { struggle(); break; }
    placeCarried();
  },
  onMessage(m) {
    if (m.t === "punch") onPunch(m);
    else if (m.t === "wake") onWake(m);
    else if (m.t === "grab") onGrab(m);
    else if (m.t === "release") onRelease(m);
    else if (m.t === "shot") onShot(m);
    else if (m.t === "hurt") onHurt(m);
    else if (m.t === "boom") onBoom(m);
    else if (m.t === "arsenal") onArsenal(m);
    else if (m.t === "held") {
      if (m.id === ctx.net.myId) myItem = m.item ?? null;
      (m.id === ctx.net.myId ? ctx.myAvatar : ctx.avatarOf(m.id))?.setHeld(heldItem(m.weapon, m.item));
    }
    else if (m.t === "revived") { upAgain(m.id); if (m.id === ctx.net.myId) { hp = m.hp; ctx.toast("Back on your feet!"); } }
    else if (m.t === "wasted") { upAgain(m.id, m.x, m.z); if (m.id === ctx.net.myId) { hp = MAX_HP; armour = 0; hud.wasted(m.why); } }
    else if (m.t === "busted" && m.id === ctx.net.myId) hud.busted(m.fine, m.took);
    else if (m.t === "escaped" && m.id === ctx.net.myId) hud.escaped(m.stars, m.bonus);
    else if (m.t === "welcome") onWelcome(m);
  },
};
