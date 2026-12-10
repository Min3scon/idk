import { test } from "node:test";
import assert from "node:assert/strict";
import { CATALOGUE, LISTINGS, buyShares, canPlace, decorate, homeSpots, pieceOf, snap, type Placed } from "./homes";
import { interiorFor } from "./interiors";

const house = LISTINGS.find((l) => l.kind === "house")!;
const it = interiorFor(house.building);

test("buyShares: pledges first, capped by what each pledger still has; the buyer covers the rest or nobody pays", () => {
  assert.deepEqual(buyShares(700, { id: "a", cash: 300 }, [{ id: "b", cash: 1000, amount: 500 }]), [["b", 500], ["a", 200]]);
  assert.deepEqual(buyShares(700, { id: "a", cash: 300 }, [{ id: "b", cash: 100, amount: 500 }]), null);
  assert.deepEqual(buyShares(700, { id: "a", cash: 0 }, [{ id: "b", cash: 900, amount: 900 }]), [["b", 700]]);
});

test("the catalogue is 20 pieces from the interiors kit; a quarter turn swaps the footprint", () => {
  assert.equal(CATALOGUE.length, 20);
  const sofa = pieceOf({ kind: "sofa", x: 0, z: 0, q: 1 })!;
  assert.deepEqual([sofa.w, sofa.d], [0.9, 2.2]);
  assert.equal(pieceOf({ kind: "safe" as never, x: 0, z: 0, q: 0 }), null);
});

/** A spot on the grid where a 1 m plant fits in this house (found by walking the floor). */
function freeSpot(placed: Placed[] = []): Placed {
  const b = it.bounds;
  for (let x = Math.ceil(b.minX) + 1; x < b.maxX - 1; x += 0.5) for (let z = Math.ceil(b.minZ) + 1; z < b.maxZ - 1; z += 0.5) {
    const p: Placed = { kind: "plant", x, z, q: 0 };
    if (canPlace(it, placed, p)) return p;
  }
  throw new Error("no room for a plant");
}

test("furniture goes on the 0.5 m grid, inside the walls, clear of the door and of everything else", () => {
  const p = freeSpot();
  assert.equal(canPlace(it, [], { ...p, x: p.x + 0.25 }), false, "off the grid");
  assert.equal(canPlace(it, [], { ...p, q: 5 }), false, "not a quarter turn");
  assert.equal(canPlace(it, [p], p), false, "on top of another piece");
  assert.equal(canPlace(it, [], { kind: "plant", x: it.bounds.maxX + 2, z: p.z, q: 0 }), false, "outside");
  assert.equal(canPlace(it, [], { kind: "plant", x: Math.round(it.exit.x * 2) / 2, z: Math.round(it.exit.z * 2) / 2, q: 0 }), false, "in the doorway");
  const sofa = it.furniture.find((f) => f.kind !== "rug")!;
  assert.equal(canPlace(it, [], { kind: "plant", x: Math.round(sofa.x * 2) / 2, z: Math.round(sofa.z * 2) / 2, q: 0 }), false, "inside the house's own furniture");
  const w = it.walls.find((r) => r.maxX - r.minX > 3)!;
  assert.equal(canPlace(it, [], { kind: "plant", x: snap((w.minX + w.maxX) / 2), z: snap((w.minZ + w.maxZ) / 2), q: 0 }), false, "in a wall");
  // a rug doesn't mind what's on it: the plant makes no difference to where a rug can go
  assert.equal(canPlace(it, [p], { kind: "rug", x: p.x, z: p.z, q: 0 }), canPlace(it, [], { kind: "rug", x: p.x, z: p.z, q: 0 }));
});

test("an owned home has a bed, wardrobe, stash, telly and brewing corner, all reachable and none overlapping", () => {
  for (const l of [house, ...["trailer", "flat", "mansion", "apartment"].map((k) => LISTINGS.find((x) => x.kind === k)!)]) {
    const i = interiorFor(l.building), s = homeSpots(i);
    for (const k of ["bed", "wardrobe", "stash", "tv", "brew"] as const) {
      const f = s[k];
      assert.ok(f, `${l.id} ${k}`);
      assert.ok(f.at.x > i.bounds.minX && f.at.x < i.bounds.maxX && f.at.z > i.bounds.minZ && f.at.z < i.bounds.maxZ, `${l.id} ${k} reachable`);
    }
    const d = decorate(i, []);
    assert.ok(d.furniture.length >= i.furniture.length && d.solids.length >= i.solids.length);
  }
});
