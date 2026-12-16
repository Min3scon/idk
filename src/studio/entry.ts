// The /dev page's entry: check the network first, and only then load the page at all.
import { gate } from "../access/gate";

void (async () => {
  if (await gate()) await import("./main");
})();
