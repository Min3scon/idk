// The game's entry: check the network first, and only then load the game at all.
import { gate } from "./access/gate";

void (async () => {
  if (await gate()) await import("./main");
})();
