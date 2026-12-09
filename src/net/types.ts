// What the rest of the client uses to talk to the room. Implemented in src/net/client.ts.

import type { ChallengeInfo, ClientMsg, RoomState, ServerMsg } from "../../shared/protocol";

export type MsgOf<T extends ServerMsg["t"]> = Extract<ServerMsg, { t: T }>;

export interface Net {
  /** Your player id (set after "welcome"). */
  readonly myId: string;
  /** Live room state, kept up to date from every server message BEFORE subscribers run (money, phase, players, tables...). */
  readonly state: RoomState;
  /** Your challenges and cooldowns. */
  readonly challenges: ChallengeInfo[];
  /** Server clock estimate in ms (for countdowns). */
  serverNow(): number;
  /** "online" when connected, "reconnecting" while retrying after a drop. */
  readonly status: "online" | "reconnecting";
  send(msg: ClientMsg): void;
  /** Subscribe to one message type. Returns an unsubscribe function. */
  on<T extends ServerMsg["t"]>(type: T, cb: (msg: MsgOf<T>) => void): () => void;
  /** Called whenever status changes. */
  onStatus(cb: (s: "online" | "reconnecting") => void): () => void;
}
