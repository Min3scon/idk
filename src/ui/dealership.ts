// Uncle Buckle's Definitely-Runs Motors: browse CARS, buy one with the SHARED team wallet (fictional money only),
// or sell a parked team car back. The server checks money, MAX_CARS and that you stand in the showroom;
// this is just buttons that send buy_car / sell_car and re-read net.state.
import "./dealership.css";
import type { Net } from "../net/types";
import { CARS as ALL_CARS, CAR_RESALE, MAX_CARS, carSpec, type CarModel, type CarSpec } from "../../shared/cars";
const CARS = ALL_CARS.filter((c) => c.price > 0); // price 0 = not for sale (police, tank, ...)

const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

const HELLO = [
  "Welcome, welcome! Everything here runs. Definitely. Mostly.",
  "Step right up! These beauties have been pre-loved. Very, very loved.",
  "You look like someone who deserves a car. Or at least a lawnmower.",
  "Every car comes with a full tank of optimism!",
];
const BUY = [
  "SOLD! No take-backs. Well, some take-backs. Half-price take-backs.",
  "Pleasure doing business! Keys are in it. Probably.",
  "Congratulations! Don't read the warranty. There isn't one.",
  "Another happy customer! Honk twice if the brakes work.",
];
const SELL = [
  "I'll take it! At half price. Because I'm generous. And it's dented.",
  "Back on the lot it goes. Someone will love it. Someone always does.",
  "Ooh, it barely has any new scratches! Half price it is.",
];
const BROKE = [
  "Ooh. Your wallet's looking a bit... recreational.",
  "Have you considered walking? Very fashionable.",
];
const FULL = ["The lot's full! Sell one back first, I'll make room. For a price."];

export interface DealershipOpts {
  /** Called when a car / colour is picked, so the lead can put it on the 3D turntable. */
  onPreview?: (model: CarModel, color: string) => void;
  /** Called when Buckle quips (e.g. to show it in his 3D speech bubble too). */
  onSay?: (text: string) => void;
}

/** Preview hook for the turntable: forwards to opts.onPreview. */
export function showroomPreview(opts: DealershipOpts | undefined, model: CarModel, color: string): void {
  opts?.onPreview?.(model, color);
}

/** Why the team can't buy `spec` right now, or "" if it can. */
export function buyBlock(spec: CarSpec, wallet: number, owned: number): string {
  if (owned >= MAX_CARS) return `The team already owns ${MAX_CARS} cars (the max). Sell one first.`;
  if (wallet < spec.price) return `The team wallet is ${money(spec.price - wallet)} short.`;
  return "";
}

const carSvg = (color: string, model: CarModel) => {
  // little side-view doodle; long for the limo, tall wheels for the monster truck
  const long = model === "limo" ? 60 : 0, big = model === "monster" ? 10 : 0, low = model === "sports" ? 6 : 0, bed = model === "pickup";
  const w = 140 + long;
  return `<svg viewBox="0 0 ${w + 20} 80" xmlns="http://www.w3.org/2000/svg">
    <g stroke="#1b0f2e" stroke-width="4" stroke-linejoin="round">
      <path d="M10 ${54 - big} L10 ${36 - big} Q14 ${30 - big} 30 ${30 - big} L${40 + low} ${14 + low - big} L${bed ? 80 : 100 + long + low * -2} ${14 + low - big} L${bed ? 86 : 118 + long} ${30 - big} L${w + 4} ${32 - big} Q${w + 10} ${36 - big} ${w + 10} ${44 - big} L${w + 10} ${54 - big} Z" fill="${color}"/>
      <path d="M${46 + low} ${20 + low - big} L${bed ? 76 : 96 + long} ${20 + low - big} L${bed ? 80 : 108 + long} ${30 - big} L${42} ${30 - big} Z" fill="#bfe9ff"/>
      <circle cx="40" cy="${56 - big / 2}" r="${12 + big}" fill="#1b0f2e"/><circle cx="40" cy="${56 - big / 2}" r="${4 + big / 3}" fill="#fff1d6"/>
      <circle cx="${w - 20}" cy="${56 - big / 2}" r="${12 + big}" fill="#1b0f2e"/><circle cx="${w - 20}" cy="${56 - big / 2}" r="${4 + big / 3}" fill="#fff1d6"/>
    </g></svg>`;
};

export function openDealership(root: HTMLElement, net: Net, onClose: () => void, opts: DealershipOpts = {}): { close(): void; update(): void } {
  const wrap = document.createElement("div");
  wrap.className = "dl-root";
  wrap.innerHTML = `
    <div class="dl-card" role="dialog" aria-label="Car dealership">
      <div class="dl-head">
        <div class="dl-title"><div class="dl-kicker">Pre-loved · pre-dented · fictional money only</div>
          <h2>UNCLE BUCKLE'S <span>DEFINITELY-RUNS</span> MOTORS</h2></div>
        <button class="dl-x" data-x>Close</button>
      </div>
      <div class="dl-quip"><div class="dl-face"></div><div class="dl-said" data-said></div></div>
      <div class="dl-money">
        <div class="dl-wallet"><small>TEAM WALLET</small><b data-wallet></b><i data-target></i></div>
        <div class="dl-warn"><b>Heads up:</b> cars are paid from the <b>TEAM's shared wallet</b>, not yours. Every dollar here
          is a dollar not counting toward the round target. Buy a Zoomer GT now and you could miss it. Sold cars only return ${Math.round(CAR_RESALE * 100)}%.</div>
      </div>
      <div class="dl-tabs"><button class="dl-tab on" data-tab="show">Showroom</button><button class="dl-tab" data-tab="garage"></button></div>
      <div class="dl-body" data-body></div>
      <div class="dl-err" data-err></div>
    </div>`;
  root.append(wrap);
  const $ = (k: string) => wrap.querySelector(`[data-${k}]`) as HTMLElement;
  const body = $("body");

  let tab: "show" | "garage" = "show";
  let sel: CarSpec = CARS[0];
  let color = sel.colors[0];
  let pending: "buy" | "sell" | null = null;

  const say = (text: string) => { $("said").textContent = "“" + text + "”"; opts.onSay?.(text); };
  say(pick(HELLO));
  const err = (text: string) => { $("err").textContent = text; };

  const preview = () => showroomPreview(opts, sel.model, color);

  // ---------- showroom tab ----------
  let listEls: HTMLButtonElement[] = [];
  let buyBtn: HTMLButtonElement | null = null, whyEl: HTMLElement | null = null;
  const renderShow = () => {
    body.innerHTML = `<div class="dl-show"><div class="dl-list" data-list></div><div class="dl-detail" data-detail></div></div>`;
    const list = body.querySelector("[data-list]") as HTMLElement;
    listEls = CARS.map((c) => {
      const b = document.createElement("button");
      b.className = "dl-item" + (c === sel ? " on" : "");
      b.innerHTML = `<span class="dl-name"></span><span class="dl-price">${money(c.price)}</span>`;
      (b.firstChild as HTMLElement).textContent = c.name;
      b.onclick = () => { sel = c; color = c.colors[0]; err(""); renderShow(); preview(); };
      list.append(b);
      return b;
    });
    const d = body.querySelector("[data-detail]") as HTMLElement;
    const maxSpeed = Math.max(...CARS.map((c) => c.topSpeed)), maxAcc = Math.max(...CARS.map((c) => c.accel)), maxSeats = Math.max(...CARS.map((c) => c.seats));
    const pct = (v: number, m: number) => Math.max(8, Math.round((v / m) * 100));
    d.innerHTML = `
      <div class="dl-car" data-car></div>
      <h3 data-name></h3><p class="dl-blurb" data-blurb></p>
      <div class="dl-stats">
        <span>Speed</span><div class="dl-bar"><i style="width:${pct(sel.topSpeed, maxSpeed)}%"></i></div><span>${Math.round(sel.topSpeed * 3.6)} kph</span>
        <span>Accel</span><div class="dl-bar acc"><i style="width:${pct(sel.accel, maxAcc)}%"></i></div><span>${sel.accel}</span>
        <span>Seats</span><div class="dl-bar seat"><i style="width:${pct(sel.seats, maxSeats)}%"></i></div><span>${sel.seats}</span>
      </div>
      <div class="dl-swatches" data-sw>Paint:</div>
      <button class="dl-buy" data-buy></button>
      <div class="dl-why" data-why></div>`;
    (d.querySelector("[data-name]") as HTMLElement).textContent = sel.name;
    (d.querySelector("[data-blurb]") as HTMLElement).textContent = sel.blurb;
    const car = d.querySelector("[data-car]") as HTMLElement;
    const drawCar = () => { car.innerHTML = carSvg(color, sel.model) + `<span class="dl-tagline">${sel.price >= 4000 ? "LUXURY-ISH" : sel.price <= 500 ? "BARGAIN!" : "GREAT DEAL*"}</span>`; };
    drawCar();
    const sw = d.querySelector("[data-sw]") as HTMLElement;
    for (const c of sel.colors) {
      const s = document.createElement("button");
      s.className = "dl-sw" + (c === color ? " on" : "");
      s.style.background = c;
      s.title = c;
      s.setAttribute("aria-label", "Paint " + c);
      s.onclick = () => { color = c; sw.querySelectorAll(".dl-sw").forEach((e) => e.classList.toggle("on", e === s)); drawCar(); preview(); };
      sw.append(s);
    }
    buyBtn = d.querySelector("[data-buy]") as HTMLButtonElement;
    whyEl = d.querySelector("[data-why]") as HTMLElement;
    buyBtn.onclick = () => {
      const why = buyBlock(sel, net.state.money, (net.state.cars ?? []).length);
      if (why) { err(why); say(pick((net.state.cars ?? []).length >= MAX_CARS ? FULL : BROKE)); return; }
      err("");
      pending = "buy";
      net.send({ t: "buy_car", model: sel.model, color });
    };
    refreshShow();
  };
  const refreshShow = () => {
    const wallet = net.state.money, owned = (net.state.cars ?? []).length;
    CARS.forEach((c, i) => listEls[i]?.classList.toggle("poor", wallet < c.price));
    if (buyBtn && whyEl) {
      const why = buyBlock(sel, wallet, owned);
      buyBtn.disabled = !!why;
      buyBtn.textContent = `Buy for ${money(sel.price)}`;
      whyEl.textContent = why;
    }
  };

  // ---------- garage tab ----------
  let garageKey = "";
  const renderGarage = () => {
    const cars = net.state.cars ?? [];
    garageKey = cars.map((c) => c.id + ":" + (c.driver ?? "")).join(",");
    if (!cars.length) { body.innerHTML = `<div class="dl-empty">The team owns no cars yet. Buckle is visibly sad about this.</div>`; return; }
    body.innerHTML = `<div class="dl-garage"></div>`;
    const grid = body.firstElementChild as HTMLElement;
    for (const c of cars) {
      const spec = carSpec(c.model);
      const back = Math.floor((spec?.price ?? 0) * CAR_RESALE);
      const el = document.createElement("div");
      el.className = "dl-owned";
      const driver = c.driver ? net.state.players.find((p) => p.id === c.driver)?.name ?? "someone" : null;
      el.innerHTML = `<header><span class="dl-dot"></span><span data-n></span></header><small data-s></small><button class="dl-sell"></button>`;
      (el.querySelector(".dl-dot") as HTMLElement).style.background = c.color;
      (el.querySelector("[data-n]") as HTMLElement).textContent = spec?.name ?? c.model;
      (el.querySelector("[data-s]") as HTMLElement).textContent = driver ? `Being driven by ${driver}` : "Parked";
      const b = el.querySelector(".dl-sell") as HTMLButtonElement;
      b.textContent = driver ? "Can't sell: someone's driving it" : `Sell back for ${money(back)}`;
      b.disabled = !!driver;
      b.onclick = () => { err(""); pending = "sell"; net.send({ t: "sell_car", car: c.id }); };
      grid.append(el);
    }
  };

  const tabs = wrap.querySelectorAll<HTMLButtonElement>(".dl-tab");
  const setTab = (t: "show" | "garage") => {
    tab = t;
    tabs.forEach((b) => b.classList.toggle("on", b.dataset.tab === t));
    if (t === "show") renderShow(); else renderGarage();
  };
  tabs.forEach((b) => { b.onclick = () => setTab(b.dataset.tab as "show" | "garage"); });

  const update = () => {
    const s = net.state, owned = (s.cars ?? []).length;
    $("wallet").textContent = money(s.money);
    $("target").textContent = s.target ? `Round target ${money(s.target)}` : "";
    (wrap.querySelector('[data-tab="garage"]') as HTMLElement).textContent = `Your garage (${owned}/${MAX_CARS})`;
    if (tab === "show") refreshShow();
    else {
      const key = (s.cars ?? []).map((c) => c.id + ":" + (c.driver ?? "")).join(",");
      if (key !== garageKey) renderGarage();
    }
  };

  // quips on the server's answer
  const offs = [
    net.on("car", (m) => {
      if (!pending) return;
      if (m.gone && pending === "sell") say(pick(SELL));
      else if (!m.gone && pending === "buy") say(pick(BUY));
      else return;
      pending = null;
      update();
    }),
    net.on("error", (m) => { if (pending) { err(m.msg); pending = null; } }),
  ];

  setTab("show");
  update();
  preview();

  const onKey = (e: KeyboardEvent) => { if (e.code === "Escape") { e.stopPropagation(); e.preventDefault(); close(); } };
  addEventListener("keydown", onKey, true);
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    removeEventListener("keydown", onKey, true);
    for (const off of offs) off();
    wrap.remove();
    onClose();
  }
  $("x").onclick = close;
  wrap.addEventListener("pointerdown", (e) => { if (e.target === wrap) close(); });
  return { close, update };
}
