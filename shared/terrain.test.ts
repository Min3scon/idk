import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CITY, DECOR, HIGHWAYS, HIGHWAY_LINES, LAKE, PAD, POWER_LINE, WATER_BOXES, WATER_Y, WORLD, coast, desertWeight, groundY, rawHeight, roadDist, terrainY,
} from "./terrain";
import { ROADS } from "./town";

const each = (r: { minX: number; maxX: number; minZ: number; maxZ: number }, step: number, fn: (x: number, z: number) => void) => {
  for (let z = r.minZ; z <= r.maxZ; z += step) for (let x = r.minX; x <= r.maxX; x += step) fn(x, z);
};

test("the city basin and the desert camp are flat at y 0; off the grid (interiors) is 0", () => {
  each({ ...CITY, maxZ: CITY.maxZ - 6 }, 37, (x, z) => assert.equal(groundY(x, z), 0, `city ${x},${z}`));
  for (let a = 0; a < 6.28; a += 0.5) for (const r of [0, 60, 120, PAD.r - 16]) {
    const x = PAD.x + Math.cos(a) * r, z = PAD.z + Math.sin(a) * r;
    assert.equal(groundY(x, z), 0, `pad ${x},${z}`);
  }
  assert.equal(groundY(4200, 300), 0);
  assert.equal(groundY(3800, 3800), 0);
});

test("an island: sea south of the beach and round every edge, land in the city, the desert and the mountains", () => {
  assert.ok(terrainY(0, 1100) < WATER_Y && terrainY(-600, 1000) < WATER_Y, "sea south of the city");
  for (let x = WORLD.minX; x <= WORLD.maxX; x += 200) assert.ok(coast(x, WORLD.minZ) < 0 && coast(x, WORLD.maxZ) < 0, `edge z at x ${x}`);
  for (let z = WORLD.minZ; z <= WORLD.maxZ; z += 200) assert.ok(coast(WORLD.minX, z) < 0 && coast(WORLD.maxX, z) < 0, `edge x at z ${z}`);
  each(CITY, 64, (x, z) => assert.ok(coast(x, z) > 0, `city land ${x},${z}`));
  assert.ok(coast(PAD.x, PAD.z) > 400);
  assert.ok(desertWeight(PAD.x, PAD.z) === 1 && desertWeight(0, 0) === 0);
  assert.ok(terrainY(LAKE.x, LAKE.z) < WATER_Y, "the lake holds water");
});

test("real relief: a mountain range in the north with a peak, rolling hills, dunes in the desert", () => {
  let peak = 0;
  each({ minX: -1800, maxX: 1000, minZ: -2300, maxZ: -1300 }, 40, (x, z) => { peak = Math.max(peak, terrainY(x, z)); });
  assert.ok(peak > 250 && peak < 500, `peak ${peak}`);
  let hi = 0, lo = Infinity;
  each({ minX: -2800, maxX: -2000, minZ: -700, maxZ: 300 }, 20, (x, z) => {
    if (Math.hypot(x - PAD.x, z - PAD.z) < PAD.r + 160) return;
    const h = terrainY(x, z); hi = Math.max(hi, h); lo = Math.min(lo, h);
  });
  assert.ok(hi - lo > 8, `dunes ${lo}..${hi}`);
});

test("the ground is continuous: no steps between points 1 m apart", () => {
  let worst = 0;
  for (let z = WORLD.minZ + 50; z < WORLD.maxZ - 50; z += 97) for (let x = WORLD.minX + 50; x < WORLD.maxX - 50; x += 1) {
    worst = Math.max(worst, Math.abs(groundY(x + 1, z) - groundY(x, z)));
  }
  assert.ok(worst < 3, `worst step ${worst}`);
});

test("highways start on a city road, stay on land, and are graded flat across and smooth along", () => {
  assert.ok(HIGHWAY_LINES.length >= 3 && HIGHWAYS.length > 100);
  const onCity = (x: number, z: number) => ROADS.some((r) => Math.min(r.ax, r.bx) <= x && x <= Math.max(r.ax, r.bx) && Math.min(r.az, r.bz) <= z && z <= Math.max(r.az, r.bz));
  let tilted = 0;
  for (const l of HIGHWAY_LINES) {
    assert.ok(onCity(l.x[0], l.z[0]), `${l.name} starts on a city road`);
    for (let i = 0; i < l.x.length; i++) {
      const x = l.x[i], z = l.z[i];
      assert.ok(coast(x, z) > 10, `${l.name} #${i} on land (${x.toFixed(0)}, ${z.toFixed(0)}) coast ${coast(x, z).toFixed(0)}`);
      assert.ok(roadDist(x, z) < 6, `${l.name} #${i} road distance`);
      if (i) {
        const len = Math.hypot(x - l.x[i - 1], z - l.z[i - 1]), grade = Math.abs(groundY(x, z) - groundY(l.x[i - 1], l.z[i - 1])) / len;
        assert.ok(grade < 0.3, `${l.name} #${i} grade ${grade.toFixed(2)}`);
        const nx = -(z - l.z[i - 1]) / len, nz = (x - l.x[i - 1]) / len, half = l.width / 2;
        const across = Math.abs(groundY(x + nx * half, z + nz * half) - groundY(x - nx * half, z - nz * half));
        const turn = i + 1 < l.x.length ? Math.abs(Math.atan2(Math.sin(Math.atan2(l.x[i + 1] - x, l.z[i + 1] - z) - Math.atan2(x - l.x[i - 1], z - l.z[i - 1])), 1)) : 0;
        if (turn < 0.1 && across > 0.6) tilted++; // the inside of a hairpin is shared by both legs
        assert.ok(across < 2, `${l.name} #${i} tilt across ${across.toFixed(2)}`);
      }
    }
  }
  assert.ok(tilted < HIGHWAYS.length * 0.05, `${tilted} tilted points`);
  for (const l of HIGHWAY_LINES) l.y.forEach((y, i) => assert.ok(Math.abs(y - rawHeight(l.x[i], l.z[i])) < 20, `${l.name} #${i}: cut or fill over 20 m`));
  const dust = HIGHWAY_LINES[0], end = dust.x.length - 1;
  assert.ok(Math.hypot(dust.x[end] - PAD.x, dust.z[end] - PAD.z) < PAD.r, "Dustbowl Hwy runs into the camp");
});

test("the sea walls: next to land, never on the city, the camp or a highway", () => {
  assert.ok(WATER_BOXES.length > 100);
  const hit = (x: number, z: number) => WATER_BOXES.some((b) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ);
  each({ ...CITY, maxZ: CITY.maxZ - 1 }, 50, (x, z) => assert.ok(!hit(x, z), `city ${x},${z}`));
  assert.ok(!hit(PAD.x, PAD.z));
  for (const r of HIGHWAYS) assert.ok(!hit(r.ax, r.az), `${r.name} at ${r.ax},${r.az}`);
  assert.ok(WATER_BOXES.some((b) => Math.hypot((b.minX + b.maxX) / 2 - LAKE.x, b.minZ - LAKE.z) < LAKE.r * 1.3), "the lake shore is walled");
});

test("scenery: desert things in the desert, pines on the hills, power poles along the desert highway, none on roads", () => {
  const count = (k: string) => DECOR.filter((d) => d.kind === k).length;
  assert.ok(count("cactus") > 100 && count("pine") > 500 && count("pole") > 20, `${count("cactus")} cacti, ${count("pine")} pines, ${count("pole")} poles`);
  assert.equal(POWER_LINE.length, count("pole") * 2);
  for (const d of DECOR) {
    if (d.kind === "cactus" || d.kind === "scrub") assert.ok(desertWeight(d.x, d.z) > 0.5);
    if (d.kind !== "pole") assert.ok(roadDist(d.x, d.z) >= 14, `${d.kind} on a road`);
    assert.ok(Math.hypot(d.x - PAD.x, d.z - PAD.z) > PAD.r, "camp kept clear");
  }
});
