// Boot: the 3D loading screen while the models load and the town warms up, then the game context, the
// systems and the title inside the Lucky Rover (or straight in from an invite link).
// Gameplay lives in src/game/systems/*, run in order by src/game/registry.ts.

import "./style.css";
import { MODELS, preload } from "./assets/models";
import { createGameCtx } from "./game/context";
import { cheapRendering, softwareGpu } from "./game/software";
import { startGame } from "./game/registry";
import { showStart } from "./game/systems/menus";
import { openLoading3D } from "./ui/loading3d";
import { loadSettings } from "./ui/settings";
import { startUpdateWatcher } from "./update";
import { gate } from "./access/gate";

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

async function boot() {
  const t0 = performance.now();
  const q = new URLSearchParams(location.search).get("q");
  const soft = softwareGpu();
  if (soft) cheapRendering(); // before the first shader compiles
  const low = soft || q === "low" || (q !== "high" && (matchMedia("(pointer: coarse)").matches || navigator.hardwareConcurrency <= 4)) || loadSettings().quality === "low";
  const loading = openLoading3D(low);
  let skip = false;
  const skipIt = () => void (skip = true);
  addEventListener("pointerdown", skipIt);
  addEventListener("keydown", skipIt);
  await preload(MODELS, (d, n) => loading.progress(0.05 + 0.55 * (d / n), "Loading the Rover")).catch((e) => console.error("model preload failed", e));
  loading.progress(0.62, "Building Fortune Bay");
  await frame();
  await frame();
  const ctx = createGameCtx();
  startUpdateWatcher();
  startGame(ctx);
  // Let the town stream its first chunks and compile its shaders under the cover: 24 frames, but at most 2.5 s
  // (a weak PC or a background tab crawls); a click or key since the loading screen opened skips it (the player
  // wants the menu now).
  const warm = performance.now();
  for (let i = 1; i <= 24 && !skip && performance.now() - warm < 2500; i++) {
    await frame();
    loading.progress(0.62 + 0.38 * (i / 24), "Warming up the engine");
  }
  removeEventListener("pointerdown", skipIt);
  removeEventListener("keydown", skipIt);
  Object.assign(window, { __hmLoadMs: Math.round(performance.now() - t0) });
  showStart();
  await loading.close();
}
void gate().then((ok) => { if (ok) void boot(); });
