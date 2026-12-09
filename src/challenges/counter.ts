// "Count the Shoe": a private-table card-counting job. Cards are dealt one by one; keep the Hi-Lo
// running count (2-6 = +1, 7-9 = 0, 10-A = -1) and call it when the pit boss asks. Keys 1/2/3 or tap.

import { BoxGeometry, CanvasTexture, CylinderGeometry, Mesh, MeshBasicMaterial, PlaneGeometry, SphereGeometry, CapsuleGeometry, SRGBColorSpace } from "three";
import { CHALLENGE_NAMES } from "../../shared/layout";
import { ChallengeBase, pct, type Game } from "./common";
import type { ChallengeCtx } from "./index";

const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const SUITS = ["♠", "♥", "♦", "♣"];
const hiLo = (r: string) => ("23456".includes(r) && r !== "10" ? 1 : "789".includes(r) ? 0 : -1);
const CHECKS = 5;
const ANSWER_TIME = 6;

export class CounterRun extends ChallengeBase {
  protected game: Game;
  private readonly keyHandler: (e: KeyboardEvent) => void;
  private readonly panel: HTMLDivElement;

  constructor(ctx: ChallengeCtx) {
    super(ctx, CHALLENGE_NAMES.counter);
    const rng = this.rng;
    const p = ctx.player;
    const emg = ctx.emergency;
    const perCard = emg ? 0.75 : 0.95;
    const cardsPerCheck = emg ? 7 : 6;
    const T = { x: 55, z: 0 };
    p.x = T.x;
    p.z = T.z + 3.4;
    p.ry = Math.PI; // facing the table (-Z)

    // ---- private table: felt, rail, dealer ----
    const top = this.mesh(this.geo(new CylinderGeometry(2.4, 2.4, 0.2, 32, 1, false, 0, Math.PI)), this.toon(0x1f6b45));
    top.rotation.y = Math.PI / 2;
    top.position.set(T.x, 0.95, T.z + 0.2);
    const rail = this.mesh(this.geo(new BoxGeometry(4.9, 0.25, 0.3)), this.toon(0x5a2a14));
    rail.position.set(T.x, 1.0, T.z + 0.2);
    const leg = this.mesh(this.geo(new CylinderGeometry(0.3, 0.5, 0.9, 12)), this.toon(0x2a1a10));
    leg.position.set(T.x, 0.45, T.z + 1.2);
    const floor = this.mesh(this.geo(new BoxGeometry(12, 0.1, 10)), this.toon(0x5a1730));
    floor.position.set(T.x, 0.02, T.z);
    const dealer = this.mesh(this.geo(new CapsuleGeometry(0.4, 1.0, 4, 10)), this.toon(0x1b0f2e));
    dealer.position.set(T.x, 0.95, T.z - 0.9);
    const dHead = this.mesh(this.geo(new SphereGeometry(0.3, 12, 8)), this.toon(0xe0b48a));
    dHead.position.set(T.x, 1.95, T.z - 0.9);
    const shoe = this.mesh(this.geo(new BoxGeometry(0.5, 0.3, 0.7)), this.toon(0x7a1730));
    shoe.position.set(T.x - 1.3, 1.2, T.z + 0.6);

    // ---- card textures (one per drawn card) ----
    const cardG = this.geo(new PlaneGeometry(0.8, 1.12));
    cardG.rotateX(-Math.PI / 2);
    const cardMesh = (rank: string, suit: string) => {
      const c = document.createElement("canvas");
      c.width = 128;
      c.height = 180;
      const g = c.getContext("2d")!;
      g.fillStyle = "#fff1d6";
      g.fillRect(0, 0, 128, 180);
      g.strokeStyle = "#1b0f2e";
      g.lineWidth = 8;
      g.strokeRect(4, 4, 120, 172);
      g.fillStyle = suit === "♥" || suit === "♦" ? "#7a1730" : "#1b0f2e";
      g.font = "bold 64px Georgia, serif";
      g.textAlign = "center";
      g.fillText(rank, 64, 82);
      g.font = "64px Georgia, serif";
      g.fillText(suit, 64, 150);
      const tex = new CanvasTexture(c);
      tex.colorSpace = SRGBColorSpace;
      const m = this.track(new MeshBasicMaterial({ map: tex }));
      const dispose = m.dispose.bind(m);
      m.dispose = () => (tex.dispose(), dispose());
      return new Mesh(cardG, m);
    };

    // ---- answer panel (tap or keys 1/2/3) ----
    this.panel = document.createElement("div");
    this.panel.style.cssText = "position:absolute;left:50%;top:96px;transform:translateX(-50%);display:none;gap:10px;pointer-events:auto;flex-direction:column;align-items:center;";
    const q = document.createElement("div");
    q.style.cssText = "background:#fff1d6;border:3px solid #1b0f2e;border-radius:10px;box-shadow:4px 4px 0 #1b0f2e;padding:6px 14px;font-weight:900;font-size:16px;";
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:10px;";
    const btns = [0, 1, 2].map((i) => {
      const bt = document.createElement("button");
      bt.type = "button";
      bt.style.cssText = "min-width:84px;min-height:56px;font-family:'Bowlby One',Impact,sans-serif;font-size:24px;background:#f2b632;color:#1b0f2e;border:3px solid #1b0f2e;border-radius:10px;box-shadow:4px 4px 0 #1b0f2e;cursor:pointer;";
      bt.addEventListener("click", (e) => (e.stopPropagation(), answer(i)));
      row.append(bt);
      return bt;
    });
    this.panel.append(q, row);
    const hudCard = document.createElement("div");
    hudCard.style.cssText = "position:absolute;left:50%;top:92px;transform:translateX(-50%) rotate(-3deg);width:70px;height:98px;background:#fff1d6;border:3px solid #1b0f2e;border-radius:8px;box-shadow:4px 4px 0 #1b0f2e;display:none;flex-direction:column;align-items:center;justify-content:center;font:900 30px/1 Georgia,serif;";
    this.hudRoot.append(hudCard);
    this.hudRoot.append(this.panel);

    let count = 0;
    let dealt = 0;
    let nextCardAt = 0.4;
    let asking = false;
    let askT = 0;
    let options: number[] = [];
    let checks = 0;
    let correct = 0;
    let lastFeedback = "";
    const onTable: Mesh[] = [];

    const ask = () => {
      asking = true;
      askT = 0;
      const offs = [-2, -1, 1, 2];
      const wrongA = count + offs.splice(Math.floor(rng() * offs.length), 1)[0];
      const wrongB = count + offs[Math.floor(rng() * offs.length)];
      options = [count, wrongA, wrongB].sort(() => rng() - 0.5);
      if (new Set(options).size < 3) options = [count - 1, count, count + 1];
      q.textContent = `Pit boss: "What's the running count?"`;
      btns.forEach((bt, i) => (bt.textContent = `${i + 1}:  ${options[i] > 0 ? "+" : ""}${options[i]}`));
      this.panel.style.display = "flex";
      hudCard.style.display = "none";
    };
    const answer = (i: number) => {
      if (!asking || this.done) return;
      asking = false;
      checks++;
      if (options[i] === count) {
        correct++;
        lastFeedback = "Correct";
      } else lastFeedback = `It was ${count > 0 ? "+" : ""}${count}`;
      this.setBig(lastFeedback === "Correct" ? "SPOT ON" : lastFeedback.toUpperCase(), 44);
      this.panel.style.display = "none";
      nextCardAt = 1.4;
      askT = -1;
    };
    this.keyHandler = (e: KeyboardEvent) => {
      const k = ["Digit1", "Digit2", "Digit3", "Numpad1", "Numpad2", "Numpad3"].indexOf(e.code);
      if (k >= 0 && asking) {
        e.preventDefault();
        e.stopPropagation();
        answer(k % 3);
      }
    };
    addEventListener("keydown", this.keyHandler, true);

    let sinceCard = 0;
    let lastCardAge = 0;
    this.game = {
      animate: (dt) => {
        dHead.rotation.y = Math.sin(performance.now() / 900) * 0.2;
        for (const c of onTable) c.position.y = Math.max(1.07, c.position.y - dt * 3);
        void lastCardAge;
      },
      play: (dt) => {
        p.speed = 0;
        if (asking) {
          askT += dt;
          if (askT >= ANSWER_TIME) answer(-1);
          return false;
        }
        sinceCard += dt;
        if (askT < 0) {
          // feedback pause after answering
          nextCardAt -= dt;
          if (nextCardAt > 0) return false;
          askT = 0;
          sinceCard = perCard;
          this.setBig("");
          for (const c of onTable.splice(0)) this.root.remove(c);
        }
        if (checks >= CHECKS) return true;
        if (sinceCard >= perCard) {
          sinceCard = 0;
          const r = RANKS[Math.floor(rng() * RANKS.length)];
          const s = SUITS[Math.floor(rng() * 4)];
          count += hiLo(r);
          dealt++;
          const m = cardMesh(r, s);
          const k = onTable.length;
          m.position.set(T.x - 1.8 + (k % 7) * 0.6, 1.5, T.z + 0.4 + (k % 2) * 0.05);
          m.rotation.y = (rng() - 0.5) * 0.25;
          this.root.add(m);
          onTable.push(m);
          hudCard.style.display = "flex";
          hudCard.style.color = s === "\u2665" || s === "\u2666" ? "#7a1730" : "#1b0f2e";
          hudCard.innerHTML = `<span>${r}</span><span style="font-size:26px">${s}</span>`;
          hudCard.style.transform = `translateX(-50%) rotate(${dealt % 2 ? -3 : 3}deg)`;
          if (dealt % cardsPerCheck === 0) ask();
        }
        return false;
      },
      score: () => correct / CHECKS,
      status: () => (asking ? `Call the count · ${Math.max(0, Math.ceil(ANSWER_TIME - askT))} s` : `Keep the count · call ${Math.min(checks + 1, CHECKS)}/${CHECKS} · right ${correct}`),
      resultText: (s) => `${correct}/${CHECKS} calls right · ${pct(s)}`,
    };
  }

  override dispose(): void {
    removeEventListener("keydown", this.keyHandler, true);
    this.panel.remove();
    super.dispose();
  }
}
