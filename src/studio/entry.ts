// The /dev page's entry: check the network first, and only then show and load the page at all.
import { gate } from "../access/gate";

void (async () => {
  if (!(await gate())) return;
  document.body.style.visibility = ""; // the page stays hidden until the check passes
  await import("./main");
})();
