import { test } from "node:test";
import assert from "node:assert/strict";
import { DOORS, interiorFor } from "../interiors";
import { ITEMS } from "../items";
import { TOWN_BUILDINGS } from "../town";
import { shopKindOf, stockOf } from "./catalog";

/** Every enterable shop, once per name. */
const shops = (() => {
  const out = new Map<string, ReturnType<typeof interiorFor>>();
  TOWN_BUILDINGS.forEach((_, i) => {
    if (!DOORS[i]) return;
    const it = interiorFor(i);
    if (shopKindOf(it) && !out.has(it.name)) out.set(it.name, it);
  });
  return out;
})();
const sells = (name: string) => {
  const it = shops.get(name);
  assert.ok(it, `no shop called ${name}`);
  return stockOf(it).map((w) => w.id);
};

test("each named shop sells things that fit its name", () => {
  const fits: [string, string[]][] = [
    ["Hot Dog Hotline", ["hotdog"]], ["Donut Disturb", ["donut"]], ["Brew-ha-ha Coffee", ["coffee"]], ["Pizza Pizzazz", ["pizza"]],
    ["Taco 'Bout It", ["taco"]], ["Waffle Shuffle", ["waffle"]], ["Wok This Way", ["noodles"]], ["Nacho Average Store", ["nachos"]],
    ["Fried Everything", ["fries"]], ["Juice Is Loose", ["juice"]], ["Bubble Tea Trouble", ["bubble_tea"]], ["Big Hat Emporium", ["hat:tophat", "hat:cowboy"]],
    ["Cheap Wigs", ["hair:afro", "hair:mohawk"]], ["Socks & Regret", ["shoes:sneakers"]], ["Pet Rocks Unlimited", ["pet_rock"]],
    ["The Velvet Painting Gallery", ["painting"]], ["Milk & Regret", ["milk"]], ["Lotto & Lettuce", ["lettuce"]],
    ["Hash Brown Town", ["hashbrown"]], ["Eggs-istential Diner", ["eggs"]], ["Dinah's Diner", ["pie"]], ["The Greasy Spoonful", ["fries"]],
    ["Gas-o-Rama", ["hotdog"]], ["Petrol Pals", ["energy"]], ["Bling Thing Jewellers", ["jewel", "gold_bar"]],
    ["Trigger Happy Hour", ["launcher"]], ["Grow Your Own Way", ["herb"]], ["Nuts, Bolts & Regrets", ["crowbar"]], ["Mullet Over", ["hair:mohawk"]],
  ];
  for (const [name, ids] of fits) for (const id of ids) assert.ok(sells(name).includes(id), `${name} should sell ${id}`);
  // and not the corner-shop snacks everywhere
  for (const name of ["Big Hat Emporium", "Cheap Wigs", "Socks & Regret", "The Velvet Painting Gallery", "Bling Thing Jewellers"]) assert.ok(!sells(name).includes("crisps"), `${name} sells crisps`);
  for (const name of ["Brew-ha-ha Coffee", "Donut Disturb", "Waffle Shuffle", "Dinah's Diner", "Hash Brown Town"]) assert.ok(!sells(name).includes("ammo_light"), `${name} sells bullets`);
});

test("no two shops sell the same stock, and every ware is real, priced and listed once", () => {
  const seen = new Map<string, string>();
  for (const [name, it] of shops) {
    const s = stockOf(it);
    assert.ok(s.length >= 3, `${name}: ${s.length} wares`);
    assert.equal(new Set(s.map((w) => w.id)).size, s.length, `${name}: a ware twice`);
    for (const w of s) {
      assert.ok(Number.isInteger(w.price) && w.price > 0, `${name}: ${w.id} costs ${w.price}`);
      if (w.item) assert.ok(Object.hasOwn(ITEMS, w.item), `${name}: ${w.item}`);
    }
    const key = s.map((w) => `${w.id}@${w.price}`).sort().join();
    assert.ok(!seen.has(key), `${name} sells exactly what ${seen.get(key)} sells`);
    seen.set(key, name);
  }
  assert.ok(shops.size >= 60, `${shops.size} shops`);
});

test("every gun shop sells a pistol and its ammo; the jeweller's prices beat a pawn shop's", () => {
  for (const name of ["Bang For Your Buck", "Lock, Stock & Bargains", "Trigger Happy Hour"]) for (const id of ["pistol", "ammo_light"]) assert.ok(sells(name).includes(id), `${name}: ${id}`);
  const price = (name: string, id: string) => stockOf(shops.get(name)!).find((w) => w.id === id)!.price;
  assert.ok(price("Bling Thing Jewellers", "watch") > price("Pawn Again", "watch"));
});
