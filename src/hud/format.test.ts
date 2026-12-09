import { test } from "node:test";
import assert from "node:assert/strict";
import { formatClock, formatDelta, formatMoney } from "./format";

test("money: whole dollars with the reader's digit grouping", () => {
  assert.equal(formatMoney(1234, "en-US"), "$1,234");
  assert.equal(formatMoney(1234567, "de-DE"), "$1.234.567");
  assert.equal(formatMoney(0, "en-US"), "$0");
  assert.equal(formatMoney(99.6, "en-US"), "$100");
});

test("money: debt and losses keep the sign in front of the dollar", () => {
  assert.equal(formatMoney(-50.6, "en-US"), "-$51");
  assert.equal(formatDelta(250, "en-US"), "+$250");
  assert.equal(formatDelta(-1200, "en-US"), "-$1,200");
});

test("clock: 24 h, zero padded", () => {
  assert.equal(formatClock(7, 5), "07:05");
  assert.equal(formatClock(23, 59), "23:59");
});
