import { test } from "node:test";
import assert from "node:assert/strict";
import { sightGap } from "./sightline";

// lens 4 m behind you (-z) and 2 m up, you at the origin, chest 1.1 m
const gap = (x: number, z: number, fy = 0, ly = 2) => sightGap(0, ly, -4, 0, 1.1, 0, x, fy, z);

test("a crewmate between the lens and you is on the line", () => assert.ok(gap(0, -2) < 0.01));
test("a crewmate beside you is within 1.2 m of the line", () => assert.ok(gap(0.9, 0) < 1.2 && gap(0.9, -1) < 1.2));
test("a crewmate 2 m to the side is not", () => assert.ok(gap(2, -1) > 1.2));
test("a crewmate past you can't hide you", () => assert.equal(gap(0, 1.5), Infinity));
test("a crewmate behind the lens, close to it, counts (the near plane cuts them)", () => assert.ok(gap(0.3, -4.6) < 1.2));
test("a lens high over the crowd looks over their heads", () => assert.ok(gap(0, -3.5, 0, 6) > 1.2));
