// Dev page: openNet with no server reachable should fall back to solo mode. /dev/solo.html
import { openNet } from "../src/net";

const out = document.getElementById("log")!;
const log = (s: string) => {
  out.textContent += s + "\n";
  console.log(s);
};
let solo = "";
const net = await openNet("ABCD", { name: "Tester", look: { color: "#5ad1ff", hat: "none", outfit: "tee", accessory: "none" }, level: 1 }, {
  onSolo: (reason) => {
    solo = reason;
    log(`SOLO: ${reason}`);
  },
});
log(`myId=${net.myId} status=${net.status} money=${net.state.money} phase=${net.state.phase} players=${net.state.players.length} solo=${!!solo}`);
net.on("state", () => log(`state: phase=${net.state.phase} money=${net.state.money} round=${net.state.round}`));
net.send({ t: "start" });
setTimeout(() => {
  log(`RESULT phase=${net.state.phase} money=${net.state.money} tables=${net.state.tables.length}`);
  (window as unknown as { __result: unknown }).__result = { solo, phase: net.state.phase, money: net.state.money, status: net.status };
}, 1000);
