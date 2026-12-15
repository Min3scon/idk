// The crew lobby beside the Lucky Rover (tickets R1/R2): ready-up, the host's start gate, where joiners appear
// (in the lobby lined up outside the Rover; after the start, beside its door), and the walk-in Rover (RV3): E (or
// walking) at the side door steps you INSIDE the real van; you then walk its aisle in car-local metres (rv_move), ride
// along wherever it drives, take the wheel from inside (and stand up from it back into the cabin), and step or jump out.

import { ANIMS, type ClientMsg, type RoomState } from "../protocol";
import { RV_BEHIND_WHEEL, RV_ENTER_MAX_SPEED, RV_ID, RV_IN, RV_SHELL, RV_TUMBLE_SPEED, besideDoor, cabinAction, canReachWheel, doorAction, lobbySpot, toWorld } from "../rv";
import { clamp, num, quant, type Player, type RoomApi, type RoomModule, type SnapshotBuilder } from "./module";
import type { CarsModule } from "./cars";
import type { EconomyModule } from "./economy";

export type LobbyClientMsg = { t: "ready"; on: boolean } | { t: "rv_door"; in: boolean } | { t: "rv_move"; x: number; z: number; ry: number; anim: string };
/** Player `id` stepped into (in: x, z, ry car-local in the Rover) or out of the Rover (x, z, ry in the world); tumble =
 *  jumped out of a moving Rover at that speed (m/s). Sent to everyone (the tumble shows on every screen). */
export type LobbyServerMsg = { t: "rv_door"; id: string; in: boolean; x: number; z: number; ry: number; tumble?: number };

const WALK_MAX = 6.5; // room.ts MAX_SPEED (not imported: room.ts imports this file)

export class LobbyModule implements RoomModule {
  name = "lobby";
  private api!: RoomApi;
  private ready = new Set<string>();
  /** Aboard players: where in the world this module last put them (anyone else moving them = they left the van). */
  private put = new Map<string, { x: number; z: number }>();

  init(api: RoomApi) {
    this.api = api;
  }

  private get phase() {
    return this.api.mod<EconomyModule>("economy").phase;
  }

  private get cars() {
    return this.api.mod<CarsModule>("cars");
  }

  private get rv() {
    return this.cars.rv();
  }

  onJoin(p: Player) {
    const rv = this.rv;
    let n = 0;
    for (const q of this.api.players()) void q, n++;
    const spot = lobbySpot(rv, n); // the line-up beside the door, mid-run too: joiners never land on one spot
    p.x = spot.x;
    p.z = spot.z;
    p.ry = rv.ry - Math.PI / 2; // facing out, away from the door side
    p.aboard = null;
  }

  onLeave(p: Player) {
    if (this.ready.delete(p.id)) this.api.sendState();
    // A dropped rider gets out on the next tick (CO1's crew module still sees p.aboard now). Keeping an entry that can
    // never match also keeps tick() running when they were the only rider, instead of leaving them frozen "aboard".
    if (p.aboard && p.connected) this.put.set(p.id, { x: Infinity, z: Infinity });
    else this.put.delete(p.id);
  }

  state(): Partial<RoomState> {
    return { ready: [...this.ready] };
  }

  handle(p: Player, msg: ClientMsg): boolean {
    if (msg.t === "ready") {
      if (this.phase !== "lobby") return true;
      if (msg.on === true) this.ready.add(p.id);
      else this.ready.delete(p.id);
      this.api.sendState();
      return true;
    }
    if (msg.t === "rv_door") {
      this.door(p, msg.in === true);
      return true;
    }
    if (msg.t === "rv_move") {
      this.move(p, msg);
      return true;
    }
    // The Rover's wheel from inside: F/E at the front of the aisle. Outside, a taken wheel means walk in at the door.
    if (msg.t === "car_enter" && msg.car === RV_ID) {
      const rv = this.rv;
      if (p.aboard) {
        if (!canReachWheel(p.aboard.x, p.aboard.z)) return true;
        if (rv.driver) return this.api.error(p.id, "Someone's driving"), true;
        if (rv.wreck) return true;
        this.leaveCabin(p);
        return false; // the cars module seats the driver (it is free, the van is stopped: it has no driver)
      }
      if (rv.driver) {
        if (doorAction(rv, p.x, p.z) === "enter") this.door(p, true);
        else this.api.error(p.id, "Walk in through the side door");
        return true;
      }
      return false;
    }
    // Standing up from the Rover's wheel: back into the cabin behind the seat (stop first).
    if (msg.t === "car_exit" && p.inCar === RV_ID && this.rv.driver === p.id) {
      const rv = this.rv;
      if (Math.abs(rv.speed) > RV_ENTER_MAX_SPEED) return this.api.error(p.id, "Stop the Rover first"), true;
      this.board(p, RV_BEHIND_WHEEL);
      this.cars.standUp(p);
      return true;
    }
    if (p.aboard && (msg.t === "car_enter" || msg.t === "car_exit")) return true; // no other car from inside the van
    // "start" falls through to the economy (which owns the phase) once everyone else is ready.
    if (msg.t === "start" && p.id === this.api.hostId() && this.phase === "lobby") {
      const waiting = [...this.api.players()].filter((q) => q.connected && q.id !== p.id && !this.ready.has(q.id));
      if (waiting.length) {
        this.api.error(p.id, `Waiting for ${waiting.map((q) => q.name).join(", ")} to get ready`);
        return true;
      }
      this.ready.clear(); // everyone is already on foot outside the Rover at their line-up spot
    }
    return false;
  }

  /** In the Rover at car-local `at`: placed in the world at the van, told (everyone, so they draw you inside). */
  board(p: Player, at: { x: number; z: number; ry: number }) {
    p.aboard = { x: at.x, z: at.z, ry: at.ry };
    p.lastMoveAt = this.api.now();
    this.place(p);
    this.api.send(null, { t: "rv_door", id: p.id, in: true, x: at.x, z: at.z, ry: at.ry });
  }

  /** Out of the cabin without being told (taking the wheel). */
  private leaveCabin(p: Player) {
    p.aboard = null;
    this.put.delete(p.id);
  }

  /** E at the Rover's side door (in) or at the inside of it (out: walk out when it's parked, jump out when it moves). */
  private door(p: Player, goIn: boolean) {
    const rv = this.rv;
    if (this.phase !== "playing" || p.inCar || p.seat || p.challenge || p.carriedBy || p.carrying) return;
    if (goIn) {
      if (p.aboard || p.realm || rv.wreck || this.cars.down(p, this.api.now()) || doorAction(rv, p.x, p.z) !== "enter") return;
      return this.board(p, RV_IN);
    }
    if (!p.aboard || cabinAction(p.aboard.x, p.aboard.z) !== "exit") return;
    const speed = Math.abs(rv.speed);
    this.leaveCabin(p);
    let out = besideDoor(rv);
    for (let k = 1; k < 6 && [...this.api.players()].some((q) => q !== p && !q.aboard && Math.hypot(q.x - out.x, q.z - out.z) < 0.8); k++) out = besideDoor(rv, k);
    Object.assign(p, { x: out.x, z: out.z, ry: rv.ry - Math.PI / 2, lastMoveAt: this.api.now(), anim: "idle" });
    // Beside the door is inside the moving van's hit box: its driver ran every jumper over (downed, lying flat)
    this.cars.spare(p.id, 2000);
    this.api.send(null, { t: "rv_door", id: p.id, in: false, x: quant(p.x), z: quant(p.z), ry: quant(p.ry), ...(speed > RV_TUMBLE_SPEED ? { tumble: quant(speed) } : {}) });
  }

  /** Walking in the cabin: car-local, held inside the van's shell, no faster than on foot. */
  private move(p: Player, msg: Extract<LobbyClientMsg, { t: "rv_move" }>) {
    const a = p.aboard;
    if (!a || !num(msg.x) || !num(msg.z) || !num(msg.ry)) return;
    // Moved out by someone else (wasted, busted...): tick() takes them out. Placing them would undo it (Q4 #2: wasted, still seated).
    const was = this.put.get(p.id);
    if (!was || Math.hypot(p.x - was.x, p.z - was.z) > 0.01) return;
    const now = this.api.now(), B = RV_SHELL;
    const nx = clamp(msg.x, B.minX, B.maxX), nz = clamp(msg.z, B.minZ, B.maxZ);
    if (Math.hypot(nx - a.x, nz - a.z) > WALK_MAX * (Math.max(now - p.lastMoveAt, 1) / 1000) + 1.5) {
      p.strikes++;
      this.api.send(p.id, { t: "rv_door", id: p.id, in: true, x: a.x, z: a.z, ry: a.ry }); // snap back
      return;
    }
    a.x = nx;
    a.z = nz;
    a.ry = msg.ry % (Math.PI * 2);
    p.lastMoveAt = now;
    if ((ANIMS as readonly string[]).includes(msg.anim)) p.anim = msg.anim as Player["anim"];
    this.place(p);
  }

  /** Aboard players stand in the world where the van is (police, NPCs, the map and the snapshots see them there). */
  private place(p: Player) {
    const a = p.aboard!, rv = this.rv, w = toWorld(rv, a.x, a.z);
    p.x = w.x;
    p.z = w.z;
    p.ry = rv.ry + a.ry;
    this.put.set(p.id, w);
  }

  tick() {
    if (!this.put.size) return;
    const rv = this.rv;
    for (const p of this.api.players()) {
      if (!p.aboard) continue;
      const was = this.put.get(p.id);
      // Moved by someone else (wasted, busted, a challenge...) or the van burns: they're out of it.
      if (!was || Math.hypot(p.x - was.x, p.z - was.z) > 0.01 || p.inCar || p.challenge || p.realm || rv.wreck || rv.hp === 0) {
        this.leaveCabin(p);
        if (rv.wreck || rv.hp === 0) {
          const out = besideDoor(rv);
          Object.assign(p, { x: out.x, z: out.z, ry: rv.ry - Math.PI / 2, lastMoveAt: this.api.now() });
        }
        this.api.send(null, { t: "rv_door", id: p.id, in: false, x: quant(p.x), z: quant(p.z), ry: quant(p.ry) });
        continue;
      }
      this.place(p);
    }
  }

  /** Aboard players go out car-local (rv: 1): every client draws them inside its own drawing of the van, never behind it. */
  snapshot(_me: Player, out: SnapshotBuilder) {
    if (!this.put.size) return;
    for (const e of out.players) {
      const a = this.api.player(e.id)?.aboard;
      if (!a) continue;
      e.x = quant(a.x);
      e.z = quant(a.z);
      e.ry = quant(a.ry);
      e.rv = 1;
    }
  }
}
