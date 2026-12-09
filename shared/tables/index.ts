import type { CreateTable } from "./types";
import { createBlackjack } from "./blackjack";
import { createRoulette } from "./roulette";
import { createMachine } from "./machines";

export const createTable: CreateTable = (spot, host) =>
  spot.kind === "blackjack" ? createBlackjack(spot, host) : spot.kind === "roulette" ? createRoulette(spot, host) : createMachine(spot, host);
