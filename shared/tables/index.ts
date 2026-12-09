import type { CreateTable } from "./types";
import { createBlackjack } from "./blackjack";
import { createHorses } from "./horses";
import { createMachine } from "./machines";
import { createPoker } from "./poker";
import { createRoulette } from "./roulette";

export const createTable: CreateTable = (spot, host) => {
  switch (spot.kind) {
    case "blackjack":
      return createBlackjack(spot, host);
    case "roulette":
      return createRoulette(spot, host);
    case "horses":
      return createHorses(spot, host);
    case "poker":
      return createPoker(spot, host);
    case "machine":
      return createMachine(spot, host);
  }
};
