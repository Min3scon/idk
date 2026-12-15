// Players: my movement on foot, my avatar and move updates, other players (interpolated) and their nameplates.

import { TABLES } from "../../../shared/layout";
import type { Anim, PlayerPublic } from "../../../shared/protocol";
import { groundY } from "../../../shared/terrain";
import { isIndoors } from "../../../shared/town";
import { createAvatar } from "../../avatar/avatar";
import { createNameplate } from "../../avatar/nameplate";
import { screenClamp } from "../../avatar/screen-clamp";
import type { Solid } from "../../player";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { npcHeld } from "./combat";
import { peopleNear } from "./npcs";
import { chooseAnim } from "../anim";
import { SNEAK_SPEED, sneaking } from "./robbing";
import { driverPose } from "../../vehicles/driver-pose";
import { cabinPose, cabinWalk, drawAboard, roverAboard, roverSitting, roverSolids, syncRover } from "./rover";
import { doAct } from "./acts";
import { crewPush } from "../crowd";
import { sightGap } from "../sightline";

let ctx: GameCtx;
let moveTimer = 0;
let lastSent = "";
let wasInCar = false;
/** Refilled each frame so the remotes loop doesn't search the player list once per remote. */
const playerById = new Map<string, PlayerPublic>();
/** NPCs and nearby street traffic I bump into; the objects are reused frame to frame. */
const solidPool: Solid[] = [];
const solids: Solid[] = [];
const push = { x: 0, z: 0 };

function addSolid(x: number, z: number, r: number) {
  const s = solidPool[solids.length] ?? (solidPool[solids.length] = { x: 0, z: 0, r: 0 });
  s.x = x;
  s.z = z;
  s.r = r;
  solids.push(s);
}

function addRemote(p: PlayerPublic) {
  const { remotes, net } = ctx;
  if (remotes.has(p.id) || p.id === net.myId) return;
  const avatar = createAvatar(p.look, ctx.quality);
  const plate = createNameplate(p.name, p.level);
  plate.setDim(!p.connected);
  avatar.root.add(plate.sprite);
  plate.sprite.position.y = avatar.height + 0.35;
  screenClamp(plate.sprite, 26); // world-sized tags were 60-75 px tall a few metres off and stacked over each other (Q4 R6, R3)
  avatar.root.position.set(p.x, 0, p.z);
  ctx.scene.add(avatar.root);
  remotes.set(p.id, { avatar, plate, buf: [[0, p.x, p.z, p.ry]], anim: p.anim, lastX: p.x, lastZ: p.z, koUntil: p.koUntil ?? 0, fade: 1 });
  if ((p.koUntil ?? 0) > 0) avatar.setKO(true);
  if (p.carriedBy) ctx.carries.set(p.carriedBy, p.id);
}

function removeRemote(id: string) {
  const r = ctx.remotes.get(id);
  if (!r) return;
  ctx.scene.remove(r.avatar.root);
  r.plate.dispose();
  r.avatar.dispose();
  ctx.remotes.delete(id);
}

export const playersSystem: System = {
  name: "players",
  init(c) {
    ctx = c;
  },
  update(dt, now) {
    if (!ctx.net) return;
    const { me, input, myAvatar, net, remotes } = ctx;
    const vehicles = ctx.world.vehicles;
    const rvOk = syncRover(); // the van's frame this frame, for everyone drawn inside it
    const cabin = rvOk ? cabinPose() : null;
    if (ctx.mode === "onFoot" && cabin) {
      // Inside the Lucky Rover: walk its aisle in the van's own frame (rover.ts), whatever it's doing on the road.
      me.sprint = input.sprint;
      const free = !ctx.knockedOut() && !ctx.carriedBy() && !ctx.panelTable && !ctx.modalOpen && !ctx.talking;
      cabinWalk(dt, free ? ctx.moveInput.x * ctx.combat.speed : 0, free ? ctx.moveInput.y * ctx.combat.speed : 0);
      if ((input.takeJump() || (input.enabled && input.pressed("jump"))) && free && !roverSitting()) me.jump();
    } else if (ctx.mode === "onFoot") {
      me.sprint = input.sprint;
      if (ctx.knockedOut() || ctx.carriedBy()) me.speed = 0;
      else if (!ctx.panelTable && !ctx.modalOpen && !ctx.talking) me.update(dt, ctx.moveInput.x * ctx.combat.speed * (sneaking() ? SNEAK_SPEED : 1), ctx.moveInput.y * ctx.combat.speed * (sneaking() ? SNEAK_SPEED : 1));
      else me.speed = 0;
      solids.length = 0;
      for (const n of ctx.world.props.npcs) if (!npcHeld(n.id)) addSolid(n.x, n.z, 0.45);
      peopleNear(me.x, me.z, 2.5, addSolid); // walkers and networked NPCs who walk into you shove you aside
      if (!isIndoors(me.x, me.z)) for (const c of ctx.world.townLife.solids(me.x, me.z, 4)) addSolid(c.x, c.z, c.r);
      roverSolids(me.x, me.z, addSolid);
      vehicles.solids(me.x, me.z, 3, addSolid);
      me.setExtraSolids(solids);
      if ((input.takeJump() || (input.enabled && input.pressed("jump"))) && !ctx.knockedOut()) me.jump();
      if (me.takeVault()) doAct("vault");
      // Crewmates on one spot (a door, the precinct steps) ease apart instead of merging (Q4 #9); walls win next frame.
      if (!ctx.knockedOut() && !ctx.carriedBy() && net.state) for (const p of net.state.players) {
        const r = p.id !== net.myId && p.connected && !p.inCar && !p.seat && !p.carriedBy ? ctx.remotes.get(p.id) : undefined;
        if (!r || r.buf[r.buf.length - 1]?.[4]) continue; // riding in the Rover: the van's walls keep us apart
        const o = r.avatar.root.position;
        crewPush(me.x, me.z, o.x, o.z, net.myId < p.id, dt, push);
        me.x += push.x; me.z += push.z;
      }
    } else if (ctx.mode === "seated") me.speed = 0;

    if (now > ctx.reactUntil) {
      const car = ctx.myCarId();
      // Combat overrides on foot (aim poses, downed crawl).
      const want: Anim = (!ctx.mySeat() && !car && !roverSitting() && ctx.combat.anim) || chooseAnim({ speed: me.speed, sneak: sneaking(), seat: ctx.mySeat() || roverSitting() ? "table" : car ? (vehicles.state(car)?.driver === net.myId ? "driver" : "passenger") : null });
      if (want !== ctx.myAnim) {
        ctx.myAnim = want;
        myAvatar.setAnim(want);
      }
    }
    const carId = ctx.myCarId();
    const mySeatPos = carId ? vehicles.seatPosition(carId, net.myId) : null;
    myAvatar.root.position.set(me.x, mySeatPos ? mySeatPos.y : ctx.challenge ? 0 : groundY(me.x, me.z) + me.y, me.z);
    myAvatar.root.scale.setScalar(mySeatPos ? mySeatPos.scale : 1);
    myAvatar.root.rotation.set(mySeatPos?.rx ?? 0, me.ry, mySeatPos?.rz ?? 0, "YXZ"); // in a flipping car: tumble with it (Z24)
    const cab = rvOk ? cabinPose() : null; // read again: walking out of the door above may have just cleared it (GitHub #39)
    if (cab && !carId) drawAboard(myAvatar.root, cab.x, cab.z, cab.ry, me.y, roverSitting());
    if (mySeatPos) driverPose(myAvatar, mySeatPos.steer, mySeatPos.lean); // hands on the wheel, leaning out of the turn
    else myAvatar.setLean?.(ctx.challenge ? 0 : -me.lean);
    myAvatar.setAirborne?.(ctx.challenge ? 0 : me.y);
    myAvatar.update(dt, me.speed);

    moveTimer -= dt;
    if (moveTimer <= 0) {
      moveTimer = 1 / 12;
      const at = roverAboard() ? cabinPose()! : me;
      const key = `${at.x.toFixed(2)},${at.z.toFixed(2)},${at.ry.toFixed(2)},${ctx.myAnim}`;
      if (key !== lastSent && !ctx.knockedOut() && !ctx.carriedBy() && !ctx.myCarId()) {
        lastSent = key;
        // inside the Rover: car-local (rv_move), so the host and everyone else keep you in the van as it drives
        net.send(at === me ? { t: "move", x: me.x, z: me.z, ry: me.ry, anim: ctx.myAnim } : { t: "rv_move", x: at.x, z: at.z, ry: at.ry, anim: ctx.myAnim });
      }
    }

    // Remote players are drawn ~130 ms in the past, between snapshots, for smooth movement.
    const renderTime = net.serverNow() - 130;
    playerById.clear();
    for (const p of net.state.players) playerById.set(p.id, p);
    for (const [rid, r] of remotes) {
      const b = r.buf;
      let [, x, z, ry] = b[b.length - 1];
      const aboard = b[b.length - 1][4] === 1; // the buffer only ever holds one frame (snap clears it on a change)
      for (let i = b.length - 1; i > 0; i--) {
        if (b[i - 1][0] <= renderTime && renderTime <= b[i][0]) {
          const k = (renderTime - b[i - 1][0]) / Math.max(1, b[i][0] - b[i - 1][0]);
          x = b[i - 1][1] + (b[i][1] - b[i - 1][1]) * k;
          z = b[i - 1][2] + (b[i][2] - b[i - 1][2]) * k;
          ry = b[i - 1][3] + Math.atan2(Math.sin(b[i][3] - b[i - 1][3]), Math.cos(b[i][3] - b[i - 1][3])) * k;
          break;
        }
      }
      const speed = Math.hypot(x - r.lastX, z - r.lastZ) / Math.max(dt, 0.001);
      r.lastX = x;
      r.lastZ = z;
      const rp = playerById.get(rid);
      const rs = rp?.inCar ? vehicles.seatPosition(rp.inCar, rp.id) : null;
      // In a car this client can't draw (yet): hide them rather than sit them in mid-air with no car (VEH3). On foot, a
      // crewmate within 1.2 m of the camera's line to you (between you and the lens, beside you, at the lens) fades out
      // so you see yourself, not a screen of heads (GTA; Q7 #7: the whole crew stepping out of the Rover). First person
      // in the Rover has its own rule (rover.ts).
      const lens = ctx.camera.position, mine = myAvatar.root.position;
      const near = !rp?.inCar && !roverAboard() && sightGap(lens.x, lens.y, lens.z, mine.x, mine.y + 1.1, mine.z, x, r.avatar.root.position.y, z) < (r.fade < 1 ? 1.4 : 1.2);
      r.fade = ctx.software ? (near ? 0 : 1) : Math.max(0, Math.min(1, r.fade + (near ? -dt : dt) * 5)); // 0.2 s
      r.avatar.root.visible = rp?.inCar ? !!rs : r.fade > 0.02;
      r.avatar.setFade?.(r.fade);
      if (!rs) r.avatar.setLean?.(0);
      if (rs) {
        x = rs.x; z = rs.z; ry = rs.ry;
        driverPose(r.avatar, rs.steer, rs.lean);
        const a = chooseAnim({ speed: 0, seat: vehicles.state(rp!.inCar!)?.driver === rid ? "driver" : "passenger" });
        if (r.anim !== a) { r.anim = a; r.avatar.setAnim(a); }
      }
      r.avatar.root.position.set(x, rs ? rs.y : groundY(x, z), z);
      r.avatar.root.scale.setScalar(rs ? rs.scale : 1);
      r.avatar.root.rotation.set(rs?.rx ?? 0, ry, rs?.rz ?? 0, "YXZ");
      if (aboard && !rs && !drawAboard(r.avatar.root, x, z, ry, 0, r.anim === "sit")) r.avatar.root.position.y = -50; // no van drawn yet
      r.avatar.update(dt, speed);
    }
  },
  onMessage(m) {
    const { me, net, remotes } = ctx;
    switch (m.t) {
      case "welcome":
        // (Re)joined: rebuild remote players from the fresh state.
        for (const id of [...remotes.keys()]) removeRemote(id);
        ctx.myAvatar.getUp(); // a new host knows nothing of a tumble in progress
        ctx.carries.clear();
        for (const p of m.state.players) addRemote(p);
        break;
      case "join":
        addRemote(m.player);
        break;
      case "leave":
        removeRemote(m.id);
        break;
      case "player": {
        const p = m.player;
        if (p.inCar) ctx.avatarOf(p.id)?.getUp(); // never sit in a seat as a ragdoll
        if (p.id === net.myId) {
          if (!p.inCar && wasInCar) {
            // Got out: stand where the server put us, beside the car.
            me.x = p.x;
            me.z = p.z;
            me.vx = me.vz = 0;
            ctx.bus.emit("leftCar", null);
          }
          else if (!p.inCar && !p.seat && !p.carriedBy && ctx.mode === "onFoot" && !roverAboard() && Math.hypot(p.x - me.x, p.z - me.z) > 4) {
            // The host is in charge of where I stand: it refused a move (too fast) and sent me back, or put me
            // somewhere. Ignoring it left me in one place on my screen and another on everyone else's.
            me.x = p.x;
            me.z = p.z;
            me.vx = me.vz = 0;
          }
          wasInCar = !!p.inCar;
          if (p.seat) {
            const spot = TABLES.find((t) => t.id === p.seat!.table);
            const seat = spot?.seats[p.seat.seat];
            if (spot && seat) {
              me.x = seat.x;
              me.z = seat.z;
              me.vx = me.vz = 0;
              me.face(spot.x, spot.z);
            }
          }
          break;
        }
        const r = remotes.get(p.id);
        if (!r) addRemote(p);
        else {
          r.avatar.setLook(p.look);
          r.plate.set(p.name, p.level);
          r.plate.setDim(!p.connected);
        }
        break;
      }
      case "snap":
        for (const p of m.players) {
          const r = remotes.get(p.id);
          if (!r) continue;
          const rv = p.rv ? 1 : 0;
          if ((r.buf[r.buf.length - 1]?.[4] ?? 0) !== rv) r.buf.length = 0; // stepped into or out of the Rover: new frame
          r.buf.push([m.serverTime, p.x, p.z, p.ry, rv]);
          if (r.buf.length > 12) r.buf.shift();
          if (p.anim !== r.anim && !playerById.get(p.id)?.inCar) { // in a car the seat picks the pose (no flip-flop)
            r.anim = p.anim;
            r.avatar.setAnim(p.anim);
          }
        }
        break;
      case "chat":
        ctx.avatarOf(m.id)?.say(m.text);
        break;
      case "emote":
        ctx.avatarOf(m.id)?.emote(m.emoji);
        break;
      case "state":
        if (m.state.phase === "gameover") {
          ctx.myAvatar.flop();
          for (const r of remotes.values()) r.avatar.flop();
        }
        break;
    }
  },
};
