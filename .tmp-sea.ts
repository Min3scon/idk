import { terrainY, WATER_Y, WORLD } from "./shared/terrain";
import { SEA_Z, RV_SPOT, PLACES } from "./shared/town";
const pts: [string, number, number][] = [["corner", 1795, 1299], ["citysea", 300, 1100], ["beach", 300, 950], ["pier", 0, SEA_Z + 30], ["rv", RV_SPOT.x, RV_SPOT.z], ["center", 0, 0]];
for (const [n, x, z] of pts) console.log(n, x, z, terrainY(x, z).toFixed(2), WATER_Y);
let wet = 0; for (const p of PLACES) if (terrainY(p.x, p.z) < WATER_Y) { wet++; console.log("wet place", p.name, p.x, p.z); }
console.log("places", PLACES.length, "wet", wet, WORLD);
