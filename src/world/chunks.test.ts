import { test } from "node:test";
import assert from "node:assert/strict";
import { chunkKey, wantedChunks } from "./chunks";

test("wanted chunks: every 128 m chunk whose square is within the draw distance, as a disc not a square", () => {
  const set = new Set(wantedChunks(10, 10, 250, []));
  assert.ok(set.has(chunkKey(0, 0)), "the viewer's own chunk");
  assert.ok(set.has(chunkKey(2, 0)), "x 256..384 is 246 m away");
  assert.ok(set.has(chunkKey(-2, 0)), "x -256..-128 is 138 m away");
  assert.ok(!set.has(chunkKey(3, 0)), "x 384.. is 374 m away");
  assert.ok(!set.has(chunkKey(2, 2)), "the corner chunk is 348 m away diagonally");
  assert.ok(set.has(chunkKey(1, 1)), "diagonal neighbour is 167 m away");
});

test("wanted chunks: negative coordinates land in the right chunk and the nearest chunk comes first", () => {
  const out = wantedChunks(-1, -300, 100, []);
  assert.equal(out[0], chunkKey(-1, -3), "(-1,-300) is inside chunk x -128..0, z -384..-256");
  assert.ok(out.includes(chunkKey(0, -3)), "1 m to the east");
  assert.ok(!out.includes(chunkKey(-1, -1)), "z -128..0 is 172 m away");
});

test("wanted chunks: reuses the given array (no per-frame allocation)", () => {
  const buf: number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
  const out = wantedChunks(64, 64, 10, buf);
  assert.equal(out, buf);
  assert.deepEqual(out, [chunkKey(0, 0)]);
});
