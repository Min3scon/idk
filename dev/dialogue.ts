// Dev page: click through every NPC's dialogue tree. /dev/dialogue.html?npc=bouncer&broke=1
import { TREES, NPC_LINES, ambientLine, openDialogue, type DialogueCtx } from "../src/npc/dialogue";

const q = new URLSearchParams(location.search);
const ctx: DialogueCtx = { money: 1250, target: 2000, round: 3, brokeMode: q.has("broke"), timeLeftS: 95, playerName: "Kiki" };
const names: Record<string, [string, string]> = {
  bouncer: ["Big Doug", "Bouncer"], waiter: ["W-8R", "Waiter robot"], cat: ["Mr. Whiskers", "Cat in a tuxedo"],
  accountant: ["Gary Pennyworth", "Accountant"], chicken: ["The Chicken", "Inflatable chicken"],
};
const dev = document.getElementById("dev")!, log = document.getElementById("log")!;
let close: (() => void) | null = null;
function open(id: string) {
  close?.();
  const [npcName, role] = names[id] ?? [id.replace("dealer:", "Dealer "), "Dealer"];
  close = openDialogue(document.body, {
    npcName, role, tree: TREES[id], ctx,
    onSay: (t) => { log.textContent = `[bubble] ${t}`; },
    onClose: () => { close = null; log.textContent = `(closed ${id})`; },
  });
}
for (const id of Object.keys(TREES)) {
  const b = document.createElement("button"); b.textContent = id; b.onclick = () => open(id); dev.appendChild(b);
}
const amb = document.createElement("button"); amb.textContent = "ambient (all)";
amb.onclick = () => { log.innerHTML = Object.keys(NPC_LINES).map((id) => `${id}: ${ambientLine(id, ctx)}`).join("<br>"); };
dev.appendChild(amb);
open(q.get("npc") ?? "accountant");
