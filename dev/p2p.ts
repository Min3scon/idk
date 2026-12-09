// Dev page: open /dev/p2p.html?room=ABCD in two tabs (with no game server) — the first hosts, the second joins.
import { openNet } from "../src/net";

const out = document.getElementById("log")!;
const log = (s: string) => {
  out.textContent += s + "\n";
  console.log(s);
};
const room = new URLSearchParams(location.search).get("room") ?? "ABCD";
let mode = "";
const t0 = Date.now();
const net = await openNet(room, { name: "Tester", look: { color: "#5ad1ff", hat: "none", outfit: "tee", accessory: "none" }, level: 1 }, {
  onMode: (m, info) => {
    mode = m;
    log(`MODE ${m}: ${info} (${Date.now() - t0} ms)`);
  },
});
const show = () => log(`mode=${mode} myId=${net.myId} status=${net.status} players=${net.state.players.length} phase=${net.state.phase} money=${net.state.money}`);
show();
for (const t of ["join", "player", "leave", "state", "error"] as const) net.on(t, show);
net.onStatus(show);
const w = window as unknown as Record<string, unknown>;
w.__net = net;
w.__mode = () => mode;
