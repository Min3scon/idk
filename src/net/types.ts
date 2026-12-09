// What the rest of the client uses to talk to the room. Implemented in src/net/client.ts.

import type { ClientMsg, Quest, RoomState, ServerMsg } from "../../shared/protocol";

export type MsgOf<T extends ServerMsg["t"]> = Extract<ServerMsg, { t: T }>;

export interface Net {
  /** Your player id (set after "welcome"). */
  readonly myId: string;
  /** Live room state, kept up to date from server messages (pot, phase, players, team quests...). */
  readonly state: RoomState;
  /** Your own quests. */
  readonly quests: Quest[];
  /** Server clock estimate in ms (use for night timer and crash multiplier). */
  serverNow(): number;
  /** True when running the room inside this browser (no server reachable): solo play. */
  readonly offline: boolean;
  send(msg: ClientMsg): void;
  /** Subscribe to one message type. Returns an unsubscribe function. Called after `state` is updated. */
  on<T extends ServerMsg["t"]>(type: T, cb: (msg: MsgOf<T>) => void): () => void;
}
