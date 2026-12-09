// The crew lobby beside the Lucky Rover (tickets R1/R2): ready-up, the host's start gate, where joiners appear
// (in the lobby lined up outside the Rover; after the start, beside its door), and the Rover's room: E at the
// side door moves you into its realm (bigger on the inside, far from town), E at the inside door back out.

import type { ClientMsg, RoomState } from "../protocol";
import { RV_ENTER_MAX_SPEED, RV_REALM, RV_ROOM, besideDoor, doorAction, lobbySpot, realmDoor } from "../rv";
import type { Player, RoomApi, RoomModule } from "./module";
import type { CarsModule } from "./cars";
import type { EconomyModule } from "./economy";

export type LobbyClientMsg = { t: "ready"; on: boolean } | { t: "rv_door"; in: boolean };
/** You stepped into (in) or out of the Rover's room: stand at x, z facing ry. */
export type LobbyServerMsg = { t: "rv_door"; in: boolean; x: number; z: number; ry: number };

export class LobbyModule implements RoomModule {
  name = "lobby";
  private api!: RoomApi;
  private ready = new Set<string>();

  init(api: RoomApi) {
    this.api = api;
  }

  private get phase() {
    return this.api.mod<EconomyModule>("economy").phase;
  }

  private get rv() {
    return this.api.mod<CarsModule>("cars").rv();
  }

  onJoin(p: Player) {
    const rv = this.rv;
    let n = 0;
    for (const q of this.api.players()) void q, n++;
    const spot = this.phase === "lobby" ? lobbySpot(rv, n) : besideDoor(rv);
    p.x = spot.x;
    p.z = spot.z;
    p.ry = rv.ry - Math.PI / 2; // facing out, away from the door side
  }

  onLeave(p: Player) {
    if (this.ready.delete(p.id)) this.api.sendState();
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
    // "start" falls through to the economy (which owns the phase) once everyone else is ready.
    if (msg.t === "start" && p.id === this.api.hostId() && this.phase === "lobby") {
      const waiting = [...this.api.players()].filter((q) => q.connected && q.id !== p.id && !this.ready.has(q.id));
      if (waiting.length) {
        this.api.error(p.id, `Waiting for ${waiting.map((q) => q.name).join(", ")} to get ready`);
        return true;
      }
      this.ready.clear();
      // Everyone starts on foot outside the Rover, at their line-up spot.
      let i = 0;
      for (const q of this.api.players()) {
        const s = lobbySpot(this.rv, i++);
        Object.assign(q, { x: s.x, z: s.z, lastMoveAt: this.api.now() });
      }
    }
    return false;
  }

  /** E at the Rover's side door (in) or at the inside of it (out). */
  private door(p: Player, goIn: boolean) {
    const rv = this.rv;
    if (this.phase !== "playing" || p.inCar || p.seat || p.challenge || p.carriedBy) return;
    const inside = p.realm === RV_ROOM;
    if (goIn) {
      if (inside || p.realm || doorAction(rv, p.x, p.z) !== "enter") return;
      Object.assign(p, { realm: RV_ROOM, x: RV_REALM.door.x, z: RV_REALM.door.z, ry: RV_REALM.doorRy, lastMoveAt: this.api.now() });
    } else {
      if (!inside || !realmDoor(p.x, p.z)) return;
      if (Math.abs(rv.speed) > RV_ENTER_MAX_SPEED) return this.api.error(p.id, "Wait till it stops");
      const out = besideDoor(rv);
      Object.assign(p, { realm: null, x: out.x, z: out.z, ry: rv.ry - Math.PI / 2, lastMoveAt: this.api.now() });
    }
    this.api.send(p.id, { t: "rv_door", in: goIn, x: p.x, z: p.z, ry: p.ry });
  }
}
