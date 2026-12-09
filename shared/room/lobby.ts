// The crew lobby in the Lucky Rover (ticket R1): ready-up, the host's start gate, and where joiners appear
// (in the lobby at their own spawn spot inside the Rover; after the start, beside its door).

import type { ClientMsg, RoomState } from "../protocol";
import { besideDoor, lobbySpot } from "../rv";
import type { Player, RoomApi, RoomModule } from "./module";
import type { CarsModule } from "./cars";
import type { EconomyModule } from "./economy";

export type LobbyClientMsg = { t: "ready"; on: boolean };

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

  onJoin(p: Player) {
    const rv = this.api.mod<CarsModule>("cars").rv();
    let n = 0;
    for (const q of this.api.players()) void q, n++;
    const spot = this.phase === "lobby" ? lobbySpot(rv, n) : besideDoor(rv);
    p.x = spot.x;
    p.z = spot.z;
    p.ry = rv.ry;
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
    // "start" falls through to the economy (which owns the phase) once everyone else is ready.
    if (msg.t === "start" && p.id === this.api.hostId() && this.phase === "lobby") {
      const waiting = [...this.api.players()].filter((q) => q.connected && q.id !== p.id && !this.ready.has(q.id));
      if (waiting.length) {
        this.api.error(p.id, `Waiting for ${waiting.map((q) => q.name).join(", ")} to get ready`);
        return true;
      }
      this.ready.clear();
    }
    return false;
  }
}
