// Contract between the room (wallet, players) and table games (blackjack, roulette).
// Table logic lives in shared/ so the server runs it; it must not touch Node or DOM APIs.

import type { ClientMsg, Table } from "../protocol";
import type { TableSpot } from "../layout";

export interface TableHost {
  now(): number;
  rng(): number;
  /** Take a stake out of the bettor's cash. Returns false (and takes nothing) if their cash can't cover it. */
  take(playerId: string, amount: number, reason: string): boolean;
  /** Pay winnings / refunds into that player's cash. */
  give(playerId: string | null, amount: number, reason: string): void;
  /** Send the table's full state to everyone (call after every change). */
  broadcast(table: Table): void;
  /** floor: ambient news (a race starting, its winner) only for players inside The House, not the whole town (Z18). */
  feed(text: string, kind: "win" | "big" | "loss" | "info" | "danger", floor?: boolean): void;
  nameOf(playerId: string): string;
  /** Bets are only allowed while the run is in phase "playing". */
  canBet(): boolean;
}

export interface TableLogic {
  readonly state: Table;
  /** Seat the player; returns the seat index, or -1 if the table is full. */
  sit(playerId: string): number;
  /** Player stands up or disconnects: forfeit or auto-stand any hand in progress. */
  leave(playerId: string): void;
  /** Handle a table message (bj_bet, bj_action, rl_bet). Returns an error string to show the player, or null. */
  handle(playerId: string, msg: ClientMsg): string | null;
  /** Called every ~50 ms: deadlines, dealer play, spin timing. */
  tick(): void;
  /** Run restarted or ended: clear bets and hands (stakes already taken are not refunded). */
  reset(): void;
}

export type CreateTable = (spot: TableSpot, host: TableHost) => TableLogic;
