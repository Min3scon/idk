// Piggy Bank & Trust: move team money between the wallet (bettable) and savings (safe from bets and
// the Tax Man, earns interest each cleared round, 10% raccoon fee to take out). The server checks
// everything; this is just buttons.
import { BANK_FEE, BANK_INTEREST } from "../../shared/layout";
import type { Net } from "../net/types";

const QUIPS = [
  "Welcome to Piggy Bank & Trust. Mostly trust.",
  "Your money is safe with me. Mostly from you.",
  "Interest is paid every round. I find it very uninteresting.",
  "No, you can't see the vault. There is no vault. There's a pig.",
  "Withdrawals cost ten percent. I have a family of nine to feed.",
  "Deposits are free. Regret costs extra.",
];

const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");

export function openBankPanel(root: HTMLElement, net: Net, onClose: () => void): { close(): void; update(): void } {
  const wrap = document.createElement("div");
  wrap.className = "ll-bank";
  wrap.style.cssText =
    "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:30;width:min(440px,94vw);pointer-events:auto;" +
    "background:#fff1d6;color:#1b0f2e;border:4px solid #1b0f2e;border-radius:10px;box-shadow:6px 6px 0 #1b0f2e;" +
    "font:700 14px Nunito,system-ui,sans-serif;padding:14px 16px 16px";
  wrap.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
      <div style="font:900 22px 'Bowlby One',system-ui,sans-serif">PIGGY BANK &amp; TRUST</div>
      <button data-x style="font:900 14px Nunito,system-ui;border:3px solid #1b0f2e;background:#ff6b8b;color:#1b0f2e;border-radius:6px;padding:2px 10px;cursor:pointer">Close</button>
    </div>
    <div data-quip style="margin:6px 0 10px;font-style:italic;opacity:.85"></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px">
      <div style="background:#1b0f2e;color:#ffc83d;border-radius:6px;padding:8px;text-align:center">
        <div style="font-size:11px;letter-spacing:1px">WALLET (can bet)</div><div data-wallet style="font:900 22px 'Bowlby One',system-ui"></div></div>
      <div style="background:#ff8fb8;color:#1b0f2e;border:3px solid #1b0f2e;border-radius:6px;padding:5px;text-align:center">
        <div style="font-size:11px;letter-spacing:1px">SAVINGS (safe)</div><div data-savings style="font:900 22px 'Bowlby One',system-ui"></div></div>
    </div>
    <div style="font-size:12px;margin-bottom:6px">Savings count toward the target, can't be bet or taxed, and earn ${Math.round(BANK_INTEREST * 100)}% each cleared round. Taking money out costs ${Math.round(BANK_FEE * 100)}%.</div>
    <div style="font-weight:900;margin:8px 0 4px">Stash it</div><div data-dep style="display:flex;gap:6px;flex-wrap:wrap"></div>
    <div style="font-weight:900;margin:10px 0 4px">Take it out</div><div data-wd style="display:flex;gap:6px;flex-wrap:wrap"></div>
    <div data-err style="color:#b3123c;font-weight:900;min-height:18px;margin-top:6px"></div>`;
  root.append(wrap);
  const $ = (k: string) => wrap.querySelector(`[data-${k}]`) as HTMLElement;
  $("quip").textContent = "“" + QUIPS[Math.floor(Math.random() * QUIPS.length)] + "”";

  const btnCss = "font:900 13px Nunito,system-ui;border:3px solid #1b0f2e;border-radius:6px;padding:6px 10px;cursor:pointer;box-shadow:2px 2px 0 #1b0f2e;";
  const opts: [string, (n: number) => number][] = [["$100", () => 100], ["25%", (n) => n * 0.25], ["Half", (n) => n * 0.5], ["All", (n) => n]];
  const make = (host: HTMLElement, action: "deposit" | "withdraw") => {
    const bs: HTMLButtonElement[] = [];
    for (const [label, f] of opts) {
      const b = document.createElement("button");
      b.textContent = label;
      b.style.cssText = btnCss + (action === "deposit" ? "background:#ffc83d" : "background:#7ef0c8");
      b.onclick = () => {
        const have = action === "deposit" ? net.state.money : net.state.savings ?? 0;
        const amount = Math.floor(Math.min(have, f(have)));
        if (amount < 1) { $("err").textContent = action === "deposit" ? "The wallet is empty." : "Nothing saved yet."; return; }
        $("err").textContent = "";
        net.send({ t: "bank", action, amount });
      };
      host.append(b);
      bs.push(b);
    }
    return bs;
  };
  const dep = make($("dep"), "deposit");
  const wd = make($("wd"), "withdraw");

  const update = () => {
    const w = net.state.money, s = net.state.savings ?? 0;
    $("wallet").textContent = money(w);
    $("savings").textContent = money(s);
    for (const b of dep) b.disabled = w < 1;
    for (const b of wd) b.disabled = s < 1;
  };
  update();
  const onKey = (e: KeyboardEvent) => { if (e.code === "Escape") { e.stopPropagation(); close(); } };
  addEventListener("keydown", onKey, true);
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    removeEventListener("keydown", onKey, true);
    wrap.remove();
    onClose();
  }
  $("x").onclick = close;
  return { close, update };
}
