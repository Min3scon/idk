// The shop counter panel (ticket 14): the clerk's line, your cash, what's on sale with big prices, and at the pawn
// shop what they'd give you for your loot. Buttons only: the host (shared/room/shops.ts) checks everything.
import "./shop.css";
import { ITEMS, type ItemId } from "../../shared/items";
import { STOCK, pawnPrice, type ShopKind, type Ware } from "../../shared/shops/catalog";

const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
const pick = (a: readonly string[]) => a[Math.floor(Math.random() * a.length)];
const KIND: Record<ShopKind, string> = { convenience: "Corner shop", gun: "Gun shop", clothes: "Clothes", shoes: "Shoes", diner: "Diner", bar: "Bar", jeweller: "Jeweller", barber: "Barber", pawn: "Pawn shop", garden: "Garden centre", hardware: "Hardware" };
const HELLO: Record<ShopKind, readonly string[]> = {
  convenience: ["Pay first, eat after. House rules.", "The hot dogs are from Tuesday. Which Tuesday? Don't ask."],
  gun: ["Everything here is for sport. Very loud sport.", "Cash only, no refunds, no funny business."],
  clothes: ["Try it on. The mirror is very forgiving.", "That top? Bold. I respect bold."],
  shoes: ["Left AND right, both included. Big spender.", "These ones squeak. Fashion squeaks."],
  diner: ["Pie fixes most things. Not taxes.", "Sit anywhere. Not there. Anywhere else."],
  bar: ["Fizzy Grog: zero percent anything, one hundred percent wobble.", "First one's not free. None of them are free."],
  jeweller: ["Please don't breathe on the glass.", "Everything sparkles. Especially the prices."],
  barber: ["What are we thinking? Brave? Very brave?", "Sit still. I've only had two coffees."],
  pawn: ["Where'd you get it? Don't tell me. I don't wanna know.", "I'll give you a fair price. Fair for me."],
  garden: ["Swamp herbs, fresh from the swamp. Mostly.", "Water them, talk to them, don't eat them raw."],
  hardware: ["Crowbars are for DIY. Very specific DIY.", "Need a bag? Big enough for... groceries."],
};
export const SHOP_BOUGHT = ["Pleasure doing business.", "Enjoy! No refunds.", "Good choice. I think."];
export const SHOP_BROKE = ["Your wallet's looking a bit see-through.", "Come back with more money. Or less taste."];

export interface ShopHandlers {
  cash(): number;
  /** Items in my bag the pawn shop buys. */
  sellables(): { id: ItemId; n: number }[];
  buy(w: Ware): void;
  sell(id: ItemId, n: number): void;
  /** Hovering a piece of clothing / hairstyle: try it on (null = take it off again). */
  preview(w: Ware | null): void;
  onClose(): void;
}

export function openShop(root: HTMLElement, name: string, kind: ShopKind, h: ShopHandlers, wares: Ware[] = STOCK[kind]) {
  const el = document.createElement("div");
  el.className = "sh-root";
  el.innerHTML = `<div class="sh-head"><div><div class="sh-kicker"></div><h2></h2></div><button class="sh-x">Close</button></div>
    <div class="sh-said"></div><div class="sh-wallet">Your cash <b></b></div><div class="sh-list"></div>`;
  (el.querySelector(".sh-kicker") as HTMLElement).textContent = KIND[kind];
  (el.querySelector("h2") as HTMLElement).textContent = name;
  const said = el.querySelector(".sh-said") as HTMLElement, wallet = el.querySelector(".sh-wallet b") as HTMLElement, list = el.querySelector(".sh-list") as HTMLElement;
  const say = (t: string) => { said.textContent = `“${t}”`; };
  say(pick(HELLO[kind]));
  root.append(el);

  const row = (label: string, price: number, btn: string, cls: string, act: () => void) => {
    const r = document.createElement("div");
    r.className = "sh-row";
    r.innerHTML = `<span class="sh-name"></span><span class="sh-price"></span><button class="${cls}"></button>`;
    (r.children[0] as HTMLElement).textContent = label;
    (r.children[1] as HTMLElement).textContent = money(price);
    const b = r.children[2] as HTMLButtonElement;
    b.textContent = btn;
    b.onclick = act;
    list.append(r);
    return r;
  };
  const head = (t: string) => { const e = document.createElement("h3"); e.textContent = t; list.append(e); };
  let buyRows: [HTMLElement, Ware][] = [];
  const render = () => {
    list.textContent = "";
    if (kind === "pawn") head("Buy");
    buyRows = wares.map((w) => {
      const r = row(w.name, w.price, "Buy", "", () => h.buy(w));
      if (w.look) { r.onmouseenter = () => h.preview(w); r.onmouseleave = () => h.preview(null); }
      return [r, w];
    });
    if (kind !== "pawn") return;
    head("Sell");
    const loot = h.sellables();
    if (!loot.length) { const e = document.createElement("div"); e.className = "sh-empty"; e.textContent = "Nothing Ricky wants. Valuables, weapons and tools sell here."; list.append(e); }
    for (const s of loot) row(`${ITEMS[s.id].name}${s.n > 1 ? ` x${s.n}` : ""}`, pawnPrice(s.id) * s.n, "Sell", "sell", () => h.sell(s.id, s.n));
  };
  const update = () => {
    const c = h.cash();
    wallet.textContent = money(c);
    for (const [r, w] of buyRows) { r.classList.toggle("poor", w.price > c); (r.lastElementChild as HTMLButtonElement).disabled = w.price > c; }
  };
  render();
  update();
  let closed = false;
  const close = () => { if (closed) return; closed = true; el.remove(); h.preview(null); h.onClose(); };
  (el.querySelector(".sh-x") as HTMLElement).onclick = close;
  return { update, say, close, refresh: () => { render(); update(); } };
}
