import { test } from "node:test";
import assert from "node:assert/strict";
import { bjMove, floorPath, npcMove, npcResult, npcRoom, npcStake, PERSONAS, pokerCall, seatName } from "./gamblers";
import { COLLIDERS, overlaps } from "../colliders";
import { TABLES } from "../layout";
import type { BlackjackTable, Table } from "../protocol";

const [grandma, intern, bigshot] = PERSONAS;

test("npc stake: table min x boldness, chapter cap, a quarter of the stack, 0 when broke", () => {
  assert.equal(npcStake(intern, 10, Infinity, 1000, 0), 10);
  assert.equal(npcStake(bigshot, 10, Infinity, 1000, 0), 45);
  assert.equal(npcStake(bigshot, 10, 25, 1000, 0), 25); // chapter 1 limit
  assert.equal(npcStake(bigshot, 10, Infinity, 100, 0), 25); // a quarter of 100
  assert.equal(npcStake(bigshot, 10, Infinity, 12, 0), 10); // the minimum while they can cover it
  assert.equal(npcStake(bigshot, 10, Infinity, 9, 0), 0); // broke
  assert.equal(npcStake(bigshot, 1000, 250, 50_000, 0), 0); // high-limit table over the chapter's limit
  assert.equal(npcStake(grandma, 10, Infinity, 1000, 2), 25); // chases losses: 18 x 1.5 = 27 -> 25
  for (const p of PERSONAS) for (const cap of [25, 50, 250, 1000, Infinity]) for (const stack of [10, 77, 500, 9999]) {
    const b = npcStake(p, 10, cap, stack, 3);
    assert.ok(b === 0 || (Number.isInteger(b) && b >= 10 && b <= cap && b <= stack), `${p.id} ${cap} ${stack} -> ${b}`);
  }
});

test("npc blackjack: hits low, stands on 17, doubles 11 when bold", () => {
  const c = (rank: number) => rank - 1; // spades, rank 1 = ace .. 13 = king
  assert.equal(bjMove([c(5), c(4)], c(10), 0.1, true), "hit");
  assert.equal(bjMove([c(10), c(7)], c(10), 0.9, true), "stand");
  assert.equal(bjMove([c(10), c(3)], c(5), 0.5, true), "stand");
  assert.equal(bjMove([c(10), c(3)], c(9), 0.5, true), "hit");
  assert.equal(bjMove([c(6), c(5)], c(6), 0.9, true), "double");
  assert.equal(bjMove([c(6), c(5)], c(6), 0.9, false), "hit");
});

test("npc poker: calls a pair, folds rags unless bluffing", () => {
  assert.equal(pokerCall([1, 14], [30, 40, 50], 0.1, 0.99), true); // pair of twos
  assert.equal(pokerCall([2, 18], [30, 40, 49], 0.1, 0.99), false); // 3 and 6 high, no bluff
  assert.equal(pokerCall([2, 18], [30, 40, 49], 0.9, 0.2), true); // the big shot bluffs
});

test("seats: NPCs always leave one free, give up seats to players waiting nearby", () => {
  assert.equal(npcRoom(5, 0, 0, 3), 3);
  assert.equal(npcRoom(5, 2, 0, 3), 2);
  assert.equal(npcRoom(5, 2, 2, 3), 0);
  assert.equal(npcRoom(5, 4, 0, 3), 0);
  assert.equal(npcRoom(1, 0, 0, 1), 1); // a slot machine
  assert.equal(npcRoom(1, 0, 1, 1), 0); // ...until a player walks up
});

test("npc moves: bet in betting, act on their turn; results once settled", () => {
  const t: BlackjackTable = { kind: "blackjack", id: "bj-1", phase: "betting", dealer: [], turn: -1, deadline: 0,
    seats: [{ playerId: "n:1", bet: 0, cards: [], status: "waiting", doubled: false, payout: null }] };
  assert.deepEqual(npcMove(t, "n:1", intern, 10, 100, Math.random), { t: "bj_bet", table: "bj-1", amount: 10 });
  assert.equal(npcMove(t, "n:1", intern, 0, 5, Math.random), null); // broke: no bet
  Object.assign(t, { phase: "playing", turn: 0, dealer: [9, -1] });
  Object.assign(t.seats[0], { status: "playing", bet: 10, cards: [9, 6] });
  assert.deepEqual(npcMove(t, "n:1", intern, 10, 100, Math.random), { t: "bj_action", table: "bj-1", action: "stand" });
  assert.equal(npcResult(t, "n:1"), null);
  Object.assign(t, { phase: "payout", deadline: 5 });
  t.seats[0].payout = 20;
  assert.deepEqual(npcResult(t, "n:1"), { staked: 10, back: 20, key: 5 });
  const tt: Table = { ...t, npcs: { "n:1": "Dot" } };
  assert.equal(seatName({ players: [{ id: "p1", name: "Ann" }], tables: [tt] }, "n:1"), "Dot");
  assert.equal(seatName({ players: [{ id: "p1", name: "Ann" }], tables: [tt] }, "p1"), "Ann");
});

test("floor paths go round the tables and machines to a seat", () => {
  const blocked = (x: number, z: number) => COLLIDERS.some((c) => overlaps(c, x, z, 0.3));
  for (const id of ["bj-1", "roulette-2", "poker-1", "horses-1", "slots-3", "hl-bj"]) {
    const t = TABLES.find((s) => s.id === id)!, seat = t.seats[0];
    const path = floorPath(0, 20, seat.x, seat.z);
    assert.ok(path.length >= 2);
    assert.deepEqual(path.slice(-2), [seat.x, seat.z]);
    let ax = 0, az = 20;
    for (let k = 0; k < path.length - 2; k += 2) { // every leg but the last step onto the seat is clear
      const bx = path[k], bz = path[k + 1], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.2);
      for (let i = 1; i <= n; i++) assert.ok(!blocked(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n), `${id} leg ${k / 2} hits something`);
      ax = bx; az = bz;
    }
  }
});
