import fs from "node:fs";
function patch(f, pairs) {
  let s = fs.readFileSync(f, "utf8");
  for (const [a, b] of pairs) { if (!s.includes(a)) throw new Error(f + " missing: " + a.slice(0, 90)); s = s.replace(a, b); }
  fs.writeFileSync(f, s);
}
patch("shared/room/scuffle.ts", [
  [`import { NPC_PUNCH, type NpcsModule } from "./npcs";`, `import { NPC_PUNCH, type NpcsModule } from "./npcs";\nimport type { PotionsModule } from "./potions";`],
  [`          p.lastPunchAt = now;
          npcs.damage(n.id, NPC_PUNCH, p.id, "punch", { x: n.x - p.x, z: n.z - p.z });`, `          p.lastPunchAt = now;
          npcs.damage(n.id, NPC_PUNCH * (this.brute(p) ? 2 : 1), p.id, "punch", { x: n.x - p.x, z: n.z - p.z }); // EMP2: a Knuckle Dragger hits twice as hard`],
  [`        v.lastHitAt = now;
        v.hp--;`, `        v.lastHitAt = now;
        const brute = this.brute(p);
        v.hp -= brute ? 2 : 1;`],
  [`        const k = d > 0.01 ? 1 / d : 0;
        this.api.mod<CombatModule>("combat")?.damage(v, WEAPON.fists.damage, p, "fists", "body", (v.x - p.x) * k, (v.z - p.z) * k);`, `        const k = (d > 0.01 ? 1 / d : 0) * (brute ? 1.8 : 1); // a brute's punch sends you further (the victim's client reads dx/dz)
        this.api.mod<CombatModule>("combat")?.damage(v, WEAPON.fists.damage * (brute ? 2 : 1), p, "fists", "body", (v.x - p.x) * k, (v.z - p.z) * k);`],
  [`  tick(now: number) {
    for (const p of this.api.players()) {
      if (!p.carrying) continue;`, `  /** EMP2: p is a Knuckle Dragger right now (strongest potions): harder punches. */
  private brute(p: Player) { return !!this.api.mod<PotionsModule>("potions")?.brute(p.id); }

  tick(now: number) {
    for (const p of this.api.players()) {
      if (!p.carrying) continue;`],
]);
patch("shared/room/npcs.ts", [
  [`    if (!this.world.blocked(n.x + ux * 0.7, n.z + uz * 0.7, 0.4)) { n.x += ux * 0.7; n.z += uz * 0.7; }
    const rng = () => this.api.rng(), r = n.person ? shovedBy(n.person, rng) : "flee";`, `    const brute = !!this.api.mod<PotionsModule>("potions")?.brute(p.id), step = brute ? 1.8 : 0.7; // EMP2: a Knuckle Dragger's shove sends them flying
    if (!this.world.blocked(n.x + ux * step, n.z + uz * step, 0.4)) { n.x += ux * step; n.z += uz * step; }
    const rng = () => this.api.rng(), r = brute ? "flee" : n.person ? shovedBy(n.person, rng) : "flee";`],
]);
patch("shared/room/inventory.ts", [
  [`import type { CombatModule } from "./combat";`, `import type { CombatModule } from "./combat";\nimport type { PotionsModule } from "./potions";`],
  [`    const n = FOOD_HP[id] ?? 10;
    if (!this.api.mod<CombatModule>("combat")?.heal(p.id, n)) return false;
    this.api.send(p.id, { t: "feed", text: \`Nom! \${ITEMS[id].name} +\${n} HP\`, kind: "win" });`, `    const goblin = !!this.api.mod<PotionsModule>("potions")?.munchies(p.id), n = (FOOD_HP[id] ?? 10) * (goblin ? 2 : 1); // EMP2: the Snack Goblin
    if (!this.api.mod<CombatModule>("combat")?.heal(p.id, n)) return false;
    this.api.send(p.id, { t: "feed", text: \`\${goblin ? "NOM NOM NOM! Snack Goblin:" : "Nom!"} \${ITEMS[id].name} +\${n} HP\`, kind: "win" });`],
]);
