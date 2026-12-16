import { test } from "node:test";
import assert from "node:assert/strict";
import { DOORS, MAX_NODES, SEARCH_RANGE, generateInterior, interiorFor, nextStep, slotOf, wallsClear, type Interior } from "./interiors";
import { PLACES, TOWN_BUILDINGS, townBlocked } from "./town";

/** Grid flood fill from the exit for a player of radius 0.3: returns "is there a reachable spot within r of (x, z)". */
function reach(it: Interior) {
  const S = 0.25, R = 0.3, b = it.bounds;
  const nx = Math.ceil((b.maxX - b.minX) / S), nz = Math.ceil((b.maxZ - b.minZ) / S);
  const blocked = new Uint8Array(nx * nz), seen = new Uint8Array(nx * nz);
  const cx = (i: number) => b.minX + (i + 0.5) * S, cz = (k: number) => b.minZ + (k + 0.5) * S;
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
    const x = cx(i), z = cz(k);
    if (x < b.minX + R || x > b.maxX - R || z < b.minZ + R || z > b.maxZ - R) blocked[i + k * nx] = 1;
  }
  for (const c of it.solids) {
    if (c.kind !== "box") continue;
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      const x = cx(i), z = cz(k);
      const dx = Math.max(c.minX - x, 0, x - c.maxX), dz = Math.max(c.minZ - z, 0, z - c.maxZ);
      if (dx * dx + dz * dz < R * R) blocked[i + k * nx] = 1;
    }
  }
  const start = Math.floor((it.exit.x - b.minX) / S) + Math.floor((it.exit.z - b.minZ) / S) * nx;
  const q = [start];
  if (!blocked[start]) seen[start] = 1;
  while (q.length && seen[start]) {
    const c = q.pop()!, i = c % nx, k = (c - i) / nx;
    for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, d = k + dk, n = a + d * nx;
      if (a < 0 || d < 0 || a >= nx || d >= nz || blocked[n] || seen[n]) continue;
      seen[n] = 1;
      q.push(n);
    }
  }
  return {
    exitFree: seen[start] === 1,
    near(x: number, z: number, r: number) {
      for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) if (seen[i + k * nx] && Math.hypot(cx(i) - x, cz(k) - z) <= r) return true;
      return false;
    },
    inRect(m: { minX: number; maxX: number; minZ: number; maxZ: number }) {
      for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) if (seen[i + k * nx] && cx(i) > m.minX && cx(i) < m.maxX && cz(k) > m.minZ && cz(k) < m.maxZ) return true;
      return false;
    },
  };
}

const overlap = (a: { minX: number; maxX: number; minZ: number; maxZ: number }, b: typeof a) =>
  a.minX < b.maxX - 0.01 && a.maxX > b.minX + 0.01 && a.minZ < b.maxZ - 0.01 && a.maxZ > b.minZ + 0.01;

// One of each kind plus every 9th building keeps the flood fills quick.
const sample = (() => {
  const seen = new Set<string>(), out: number[] = [];
  TOWN_BUILDINGS.forEach((_, i) => {
    if (!DOORS[i]) return;
    const k = interiorFor(i).kind + (interiorFor(i).sub ?? "");
    if (!seen.has(k) || i % 9 === 0) out.push(i);
    seen.add(k);
  });
  return out;
})();

test("interiors are deterministic and sized from the footprint (8-40 m)", () => {
  for (const i of [0, 7, 500, 1234, TOWN_BUILDINGS.length - 1]) {
    assert.deepEqual(generateInterior(i), generateInterior(i));
    const b = interiorFor(i).bounds;
    for (const s of [b.maxX - b.minX, b.maxZ - b.minZ]) assert.ok(s >= 8 && s <= 40, `building ${i}: ${s} m`);
  }
});

test("every building has a front door, clear in the city, except the casino and the dealership (own walk-in interiors)", () => {
  const shut = TOWN_BUILDINGS.map((_, i) => i).filter((i) => !DOORS[i]);
  assert.ok(shut.length <= 3, `closed: ${shut.length}`);
  const blocked = DOORS.filter((d) => d && townBlocked(d.x, d.z, 0.3));
  assert.equal(blocked.length, 0, `doors inside something: ${JSON.stringify(blocked.slice(0, 3))}`);
  // places keep their door
  for (const p of PLACES.filter((q) => q.kind === "bank" || q.kind === "convenience")) {
    const i = TOWN_BUILDINGS.findIndex((b) => b.x === p.x && b.z === p.z);
    assert.deepEqual({ x: DOORS[i]!.x, z: DOORS[i]!.z }, p.door);
  }
});

test("each interior lives in its own slot outside the city", () => {
  for (const i of [0, 63, 64, 1900]) {
    const it = interiorFor(i);
    assert.ok(it.bounds.minX >= 3900 && it.bounds.minZ >= 3900);
    assert.equal(slotOf(it.exit.x, it.exit.z), i);
  }
  assert.equal(slotOf(0, 0), -1);
});

test("kinds follow the building and its place: houses, offices, shops with a clerk at the till, banks with a vault", () => {
  const kinds = new Set<string>(TOWN_BUILDINGS.map((_, i) => (DOORS[i] ? interiorFor(i).kind : "none")));
  for (const k of ["house", "apartment", "office", "shop", "warehouse", "diner", "bar", "bank", "police", "hospital", "mansion", "trailer"]) assert.ok(kinds.has(k), k);
  const shop = interiorFor(TOWN_BUILDINGS.findIndex((b) => PLACES.some((p) => p.kind === "convenience" && p.x === b.x && p.z === b.z)));
  assert.equal(shop.kind, "shop");
  assert.ok(shop.containers.some((c) => c.kind === "register"));
  assert.ok(shop.spawns.some((s) => s.role === "clerk"));
  const bank = interiorFor(TOWN_BUILDINGS.findIndex((b) => b.style === "bank"));
  assert.ok(bank.containers.filter((c) => c.kind === "safe").length >= 2);
  const house = interiorFor(TOWN_BUILDINGS.findIndex((b) => b.style === "house"));
  assert.ok(house.furniture.some((f) => f.kind === "bed"));
  assert.ok(house.spawns.some((s) => s.role === "resident" && s.when === "night"));
});

test("every interior is walkable: exit, every room, every container and spawn reachable; no furniture in walls", () => {
  for (const i of sample) {
    const it = interiorFor(i), r = reach(it), tag = `building ${i} (${it.kind})`;
    assert.ok(r.exitFree, `${tag}: exit blocked`);
    for (const room of it.rooms) assert.ok(r.inRect(room), `${tag}: ${room.kind} unreachable`);
    for (const c of it.containers) assert.ok(r.near(c.x, c.z, SEARCH_RANGE - 0.4), `${tag}: ${c.id} out of reach`);
    for (const s of it.spawns) if (s.when !== "night") assert.ok(r.near(s.x, s.z, 0.6), `${tag}: ${s.role} spawn stuck`);
    for (const f of it.furniture) {
      const box = { minX: f.x - f.w / 2, maxX: f.x + f.w / 2, minZ: f.z - f.d / 2, maxZ: f.z + f.d / 2 };
      assert.ok(!it.walls.some((w) => overlap(w, box)), `${tag}: ${f.kind} in a wall`);
    }
    assert.ok(it.furniture.length >= it.rooms.length * 2, `${tag}: too empty`);
  }
});

test("GitHub #34: from the entrance, nextStep finds the way into every room through the doorways, never through a wall", () => {
  const at = { x: 0, z: 0 };
  for (const i of sample) {
    const it = interiorFor(i);
    for (const room of it.rooms) {
      const gx = (room.minX + room.maxX) / 2, gz = (room.minZ + room.maxZ) / 2;
      let x = it.exit.x, z = it.exit.z, k = 0;
      for (; k < 400 && Math.hypot(gx - x, gz - z) > 0.3; k++) {
        nextStep(it, x, z, gx, gz, at);
        const d = Math.hypot(at.x - x, at.z - z), s = Math.min(0.3, d), nx = x + ((at.x - x) / d) * s, nz = z + ((at.z - z) / d) * s;
        assert.ok(wallsClear(it, x, z, nx, nz), `building ${i} (${it.kind}): stepped through a wall going to the ${room.kind}`);
        x = nx; z = nz;
      }
      assert.ok(k < 400, `building ${i} (${it.kind}): never reached the ${room.kind}`);
    }
  }
  for (let i = 0; i < DOORS.length; i++) if (DOORS[i]) assert.ok((interiorFor(i).doors.length - 1) * 2 <= MAX_NODES, `building ${i}: more doorways than the way-finder holds`);
  assert.ok(!wallsClear(interiorFor(sample[0]), interiorFor(sample[0]).bounds.minX - 1, interiorFor(sample[0]).exit.z, interiorFor(sample[0]).exit.x, interiorFor(sample[0]).exit.z), "an outer wall blocks the view");
});

test("generating every interior is quick", () => {
  const t0 = performance.now();
  for (let i = 0; i < TOWN_BUILDINGS.length; i++) generateInterior(i);
  const ms = (performance.now() - t0) / TOWN_BUILDINGS.length;
  assert.ok(ms < 3, `${ms.toFixed(2)} ms each`);
});

// ---------------------------------------------------------------- I2: every building its own layout
const every = TOWN_BUILDINGS.map((_, i) => i).filter((i) => DOORS[i]);
const half = (v: number) => Math.round(v * 2) / 2;
/** Rooms and furniture relative to the building's corner: two buildings with the same layout give the same string. */
const layoutOf = (it: Interior) => JSON.stringify([
  it.rooms.map((m) => [m.kind, half(m.minX - it.bounds.minX), half(m.maxX - it.bounds.minX), half(m.minZ - it.bounds.minZ), half(m.maxZ - it.bounds.minZ)]),
  it.furniture.map((f) => [f.kind, half(f.x - it.bounds.minX), half(f.z - it.bounds.minZ)]),
]);

test("no two buildings of a kind share a layout (Jack: 'all very similar inside')", () => {
  const seen = new Map<string, Set<string>>(), n = new Map<string, number>();
  for (const i of every) {
    const it = generateInterior(i), k = it.kind;
    if (!seen.has(k)) seen.set(k, new Set());
    seen.get(k)!.add(layoutOf(it));
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  for (const [k, s] of seen) assert.equal(s.size, n.get(k), `${k}: ${s.size} layouts for ${n.get(k)} buildings`);
});

test("shops are laid out differently: tills on different walls, stock rooms behind or beside, every shop has a till", () => {
  const tills = new Set<number>(), stock = new Set<string>(), doors = new Set<number>();
  for (const i of every) {
    const it = generateInterior(i);
    if (it.kind !== "shop" && it.kind !== "diner" && it.kind !== "bar") continue;
    assert.ok(it.spawns.some((s) => s.role === "clerk") && it.containers.some((c) => c.kind === "register"), `${it.name} (${i}) has no till`);
    tills.add(Math.round(it.furniture.find((f) => f.kind === "counter")!.ry * 2 / Math.PI));
    const back = it.rooms[1];
    if (back) stock.add(back.minZ <= it.bounds.minZ + 0.1 && back.maxZ >= it.bounds.maxZ - 0.1 ? "beside" : "behind");
    doors.add(half(it.doors[0].x - (it.bounds.minX + it.bounds.maxX) / 2));
  }
  assert.ok(tills.size >= 3, `tills face ${[...tills]}`);
  assert.deepEqual([...stock].sort(), ["behind", "beside"]);
  assert.ok(doors.size >= 3, `entrances at ${[...doors]}`);
});

test("each kind of shop has its own fittings", () => {
  const fit = (pick: (it: Interior) => boolean) => {
    const i = every.find((j) => pick(generateInterior(j)))!;
    const it = generateInterior(i), c = new Map<string, number>();
    for (const f of it.furniture) c.set(f.kind, (c.get(f.kind) ?? 0) + 1);
    return c;
  };
  const sub = (s: string) => fit((it) => it.sub === s);
  assert.ok((sub("garden").get("plant") ?? 0) >= 6, "a garden centre is full of plants");
  assert.ok(sub("hardware").has("pallet") || sub("hardware").has("rack"), "hardware: racks and pallets");
  assert.ok(sub("gas").has("fridge"), "gas station: drinks fridges");
  assert.ok(sub("barber").has("barberchair") && sub("barber").has("sink"), "barber: chairs and sinks");
  assert.ok(sub("clothes").has("wardrobe"), "clothes: changing rooms");
  assert.ok(sub("jeweller").has("display") && sub("gun").has("rack"), "jeweller cases, gun racks");
  assert.ok((fit((it) => it.name === "Mattress Mountain").get("bed") ?? 0) >= 3, "Mattress Mountain sells beds");
  assert.ok((fit((it) => it.name === "Lamps & Lamps").get("lamp") ?? 0) >= 6, "Lamps & Lamps is lamps");
  assert.ok(fit((it) => it.name === "Brew-ha-ha Coffee").has("dinette"), "a coffee shop has tables");
});
