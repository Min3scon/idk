import { test } from "node:test";
import assert from "node:assert/strict";
import { WEAPON, newGun, tryFire, startReload, shotDamage, applyDamage, segBlocked } from "./weapons";

test("a pistol fires one round per trigger interval and runs dry after a magazine", () => {
  const w = WEAPON.pistol;
  const g = newGun("pistol");
  assert.equal(g.mag, w.mag);
  let t = 1000;
  assert.equal(tryFire(g, w, t), "ok");
  assert.equal(tryFire(g, w, t + 10), "ok", "a little network bunching is forgiven");
  assert.equal(tryFire(g, w, t + 20), "ok");
  assert.equal(tryFire(g, w, t + 30), "rate", "but not a sustained machine-gun pistol");
  for (let i = 3; i < w.mag; i++) { t += w.interval; assert.equal(tryFire(g, w, t + 1000), "ok"); }
  assert.equal(g.mag, 0);
  assert.equal(tryFire(g, w, t + 5000), "empty");
});

test("reloading takes the reload time, fills from the reserve and blocks firing meanwhile", () => {
  const w = WEAPON.smg;
  const g = newGun("smg");
  const reserve = g.ammo;
  for (let i = 0; i < 5; i++) tryFire(g, w, 1000 + i * 1000);
  assert.equal(startReload(g, w, 10_000), true);
  assert.equal(startReload(g, w, 10_001), false, "already reloading");
  assert.equal(tryFire(g, w, 10_000 + w.reloadMs - 1), "reloading");
  assert.equal(tryFire(g, w, 10_000 + w.reloadMs), "ok");
  assert.equal(g.mag, w.mag - 1);
  assert.equal(g.ammo, reserve - 5);
  const full = newGun("smg");
  assert.equal(startReload(full, w, 0), false, "a full magazine needs no reload");
  assert.equal(startReload(newGun("bat"), WEAPON.bat, 0), false, "bats have no ammo");
});

test("melee never runs out but still has a swing rate", () => {
  const g = newGun("bat");
  assert.equal(tryFire(g, WEAPON.bat, 0), "ok");
  assert.equal(tryFire(g, WEAPON.bat, 5), "ok");
  assert.equal(tryFire(g, WEAPON.bat, 10), "ok");
  assert.equal(tryFire(g, WEAPON.bat, 15), "rate");
  for (let i = 1; i < 100; i++) assert.equal(tryFire(g, WEAPON.bat, i * 10_000), "ok");
});

test("damage: headshots x1.5, shotgun pellets add up, long shots fall off, armour soaks first", () => {
  assert.equal(shotDamage(WEAPON.pistol, "head", 1, 5), WEAPON.pistol.damage * 1.5);
  assert.equal(shotDamage(WEAPON.shotgun, "body", 4, 3), WEAPON.shotgun.damage * 4);
  assert.equal(shotDamage(WEAPON.shotgun, "body", 99, 3), WEAPON.shotgun.damage * WEAPON.shotgun.pellets, "no more pellets than the shell holds");
  assert.ok(shotDamage(WEAPON.rifle, "body", 1, WEAPON.rifle.range) < WEAPON.rifle.damage);
  assert.deepEqual(applyDamage(100, 30, 50), { hp: 80, armour: 0 });
  assert.deepEqual(applyDamage(10, 0, 50), { hp: 0, armour: 0 });
});

test("a shot through a building is blocked; down an open street it is not", () => {
  // Near Saint Jinx General Hospital (lot centred on 381.5, -72.5).
  assert.equal(segBlocked(400, -200, 400, -60), true);
  assert.equal(segBlocked(-100, -512, 100, -512), false, "Big Wheel Hwy");
});
