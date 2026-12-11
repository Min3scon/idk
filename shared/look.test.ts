import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeLook, randomLook, resolveLook } from "./look";

const OLD = { color: "#ff6b8b", hat: "cap", outfit: "suit", accessory: "shades" };

test("an old look (colour, hat, outfit, accessory only) still validates and maps onto the new slots", () => {
  const l = normalizeLook(OLD);
  assert.ok(l);
  const r = resolveLook(l);
  assert.equal(r.top, "suit");
  assert.equal(r.bottom, "suit");
  assert.equal(r.glasses, "shades");
  assert.equal(r.hat, "cap");
  assert.equal(r.skin, "#ff6b8b");
  assert.equal(r.body, "bean");
});

test("old outfits pick matching new tops and bottoms", () => {
  const top = (outfit: string) => resolveLook(normalizeLook({ ...OLD, outfit })!).top;
  assert.equal(top("tee"), "tee");
  assert.equal(top("hoodie"), "hoodie");
  assert.equal(top("vest"), "shirt");
  assert.equal(top("jacket"), "puffer");
  assert.equal(top("tux"), "suit");
});

test("new slots win over the old fields", () => {
  const l = normalizeLook({ ...OLD, body: "round", eyes: "star", mouth: "gap", hair: "afro", top: "none", bottom: "none",
    shoes: "none", glasses: "visor", colors: { skin: "#8d5a3b", top: "#ffd23f", bottom: "#2fa79b", hair: "#1d1a22" } });
  assert.deepEqual(resolveLook(l!), { body: "round", eyes: "star", mouth: "gap", hair: "afro", hat: "cap", top: "none", bottom: "none",
    shoes: "none", glasses: "visor", skin: "#8d5a3b", topColor: "#ffd23f", bottomColor: "#2fa79b", hairColor: "#1d1a22", hatColor: "" });
});

test("every field is validated: unknown ids, bad colours and junk are rejected", () => {
  for (const bad of [null, 3, "x", { ...OLD, hat: "wizard" }, { ...OLD, color: "red" }, { ...OLD, eyes: "laser" },
    { ...OLD, body: "huge" }, { ...OLD, top: 1 }, { ...OLD, colors: { skin: "#fff", top: "#000000", bottom: "#000000" } },
    { ...OLD, colors: "pink" }, { ...OLD, shoes: "skates" }, { ...OLD, hair: "__proto__" }]) {
    assert.equal(normalizeLook(bad), null, JSON.stringify(bad));
  }
});

test("normalize drops unknown keys", () => {
  const l = normalizeLook({ ...OLD, eyes: "dot", evil: "<script>" }) as unknown as Record<string, unknown>;
  assert.equal(l.evil, undefined);
  assert.equal(l.eyes, "dot");
});

test("random looks are valid, fully dressed and use only level-1 hats", () => {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 200; i++) {
    const l = randomLook(rand);
    assert.deepEqual(normalizeLook(l), l);
    const r = resolveLook(l);
    assert.notEqual(r.top, "none");
    assert.notEqual(r.bottom, "none");
    assert.notEqual(r.shoes, "none");
    assert.ok(["none", "cap", "beanie"].includes(l.hat), l.hat);
  }
});
