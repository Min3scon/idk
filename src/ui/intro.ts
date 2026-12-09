// The opening (DECISIONS 0007, ticket R1): you wake up in the Lucky Rover, the flip phone buzzes, and Big Sal
// (a loan shark in a suit) mumbles through the deal: you owe him, the city is that way, go make money.
// About 40 s, first run only per save, Space / Esc / Skip ends it.
import { sfxBus } from "./sounds";
import "./intro.css";

const SEEN = "hm.introSeen.v1";
export const introSeen = () => localStorage.getItem(SEEN) === "1";

function lines(debt: number): string[] {
  const owe = `$${debt.toLocaleString("en-US")}`;
  return [
    "Rise and shine, sunshine. It's Big Sal. Your favourite shark.",
    `That Rover you're snoring in? Bought with my money. Your crew owes me ${owe}.`,
    "Fortune Bay is down the road. East. Follow the pretty lights.",
    "Rob a shop. Brew fizzy potions in that van. Win big at the Lucky Lobby. I don't care how.",
    "Six o'clock every morning, I collect. Miss it and I send the boys.",
    "Now get driving. Sal loves you. Sal is watching.",
  ];
}

/** Sal's voice: low square-wave syllables, one per couple of letters. */
function mumble(text: string) {
  const bus = sfxBus();
  if (!bus) return;
  const { ac, out } = bus;
  const f = ac.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = 900;
  f.connect(out);
  const n = Math.min(28, Math.ceil(text.length / 3));
  for (let i = 0; i < n; i++) {
    const t = ac.currentTime + i * 0.075, o = ac.createOscillator(), g = ac.createGain();
    o.type = "square";
    o.frequency.value = 110 + Math.random() * 70;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
    o.connect(g).connect(f);
    o.start(t);
    o.stop(t + 0.08);
  }
}

function buzz() {
  const bus = sfxBus();
  if (!bus) return;
  for (let i = 0; i < 2; i++) {
    const t = bus.ac.currentTime + i * 0.45, o = bus.ac.createOscillator(), g = bus.ac.createGain();
    o.type = "sawtooth";
    o.frequency.value = 62;
    g.gain.setValueAtTime(0.08, t);
    g.gain.setValueAtTime(0, t + 0.3);
    o.connect(g).connect(bus.out);
    o.start(t);
    o.stop(t + 0.32);
  }
}

export function playIntro(root: HTMLElement, debt: number, onDone: () => void): void {
  const el = document.createElement("div");
  el.className = "hm-intro";
  el.innerHTML = `
    <div class="hm-bar"></div><div class="hm-bar hm-bar-b"></div>
    <div class="hm-wake"></div>
    <div class="hm-phone"><div class="hm-phone-lid"><span>BIG SAL</span><small>calling</small></div>
      <div class="hm-phone-screen"><div class="hm-sal">Big Sal</div><p></p></div><div class="hm-phone-keys"></div></div>
    <button type="button" class="hm-skip">Skip <kbd>Space</kbd></button>`;
  root.append(el);
  const phone = el.querySelector<HTMLElement>(".hm-phone")!, text = el.querySelector("p")!;
  const timers: ReturnType<typeof setTimeout>[] = [];
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    for (const t of timers) clearTimeout(t);
    removeEventListener("keydown", onKey, true);
    localStorage.setItem(SEEN, "1");
    el.classList.add("hm-out");
    setTimeout(() => el.remove(), 400);
    onDone();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.code === "Space" || e.code === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      finish();
    }
  };
  addEventListener("keydown", onKey, true);
  el.querySelector(".hm-skip")!.addEventListener("click", finish);

  const at = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
  at(2200, () => { phone.classList.add("hm-buzz"); buzz(); });
  at(3600, () => { phone.classList.remove("hm-buzz"); phone.classList.add("hm-open"); });
  let t = 4400;
  for (const line of lines(debt)) {
    at(t, () => {
      text.textContent = "";
      mumble(line);
      let i = 0;
      const type = () => {
        if (done) return;
        text.textContent = line.slice(0, ++i);
        if (i < line.length) timers.push(setTimeout(type, 28));
      };
      type();
    });
    t += 3200 + line.length * 45;
  }
  at(t + 600, finish);
}
