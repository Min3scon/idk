import { test } from "node:test";
import assert from "node:assert/strict";
import { materialKind } from "./models";

test("GLB material names map to the three shared materials", () => {
  assert.equal(materialKind("toon"), "toon");
  assert.equal(materialKind("glow"), "glow");
  assert.equal(materialKind("glass"), "glass");
  assert.equal(materialKind("glow.001"), "glow");
  assert.equal(materialKind("Glass"), "glass");
  assert.equal(materialKind("Material"), "toon");
  assert.equal(materialKind(""), "toon");
});
