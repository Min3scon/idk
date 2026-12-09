// Boot only: build the shared game context, start the systems, then show the title (or join from an invite link).
// Gameplay lives in src/game/systems/*, run in order by src/game/registry.ts.

import "./style.css";
import { createGameCtx } from "./game/context";
import { startGame } from "./game/registry";
import { showStart } from "./game/systems/menus";
import { startUpdateWatcher } from "./update";

const ctx = createGameCtx();
startUpdateWatcher();
startGame(ctx);
showStart();
