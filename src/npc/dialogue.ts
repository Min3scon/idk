// NPC writing (ambient one-liners + branching talks) and the bottom-of-screen dialogue box.
import "./dialogue.css";

export interface DialogueCtx { money: number; target: number; round: number; brokeMode: boolean; timeLeftS: number; playerName: string }
/** A line of text, or a function of the game state. */
export type Line = string | ((c: DialogueCtx) => string);
export interface DialogueChoice { label: Line; /** Next node id; null ends the conversation. */ next: string | null }
export interface DialogueNode {
  text: Line;
  choices: DialogueChoice[];
  /** Optional hook name for the integrator (e.g. "tip:20", "hint:poker"). Ignored for now. */
  effect?: string;
}
export interface DialogueTree { start: string; nodes: Record<string, DialogueNode> }

const fmt = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n)).toLocaleString("en-US");
const gap = (c: DialogueCtx) => Math.max(0, c.target - c.money);
const mins = (c: DialogueCtx) => Math.max(0, Math.ceil(c.timeLeftS / 60));
const bye = (label: Line = "Bye."): DialogueChoice => ({ label, next: null });
const go = (label: Line, next: string): DialogueChoice => ({ label, next });

// ================================================================ ambient one-liners
export const NPC_LINES: Record<string, Line[]> = {
  bouncer: [
    "Shoes: acceptable. Vibe: under review.",
    "Sir, that is a casual shrug. This is a formal establishment.",
    (c) => `${c.playerName}. You're on the list. The list is mostly warnings.`,
    "No hats indoors. Unless the hat is elegant. Yours is not elegant.",
    "I once ejected a man for wearing two belts. He knew what he did.",
    "Keep it classy. Or at least keep it beige.",
    (c) => c.brokeMode ? "Broke is not a dress code violation. Yet." : "Walk with purpose. Purposefully.",
    "My earpiece is not connected to anything. Do not tell anyone.",
  ],
  waiter: [
    "Beverage? Complimentary! (The price is included in your losses.)",
    "W-8R online. Smile protocol: engaged. Feelings protocol: disabled. Mostly.",
    "Please do not ask what is in the pink one.",
    "I have served 41,882 drinks. I remember every face.",
    (c) => `Hello, ${c.playerName}. I have prepared your usual. You have no usual. I prepared it anyway.`,
    "If the lights flicker, that is just me thinking about the incident.",
    "Tip jar is on my head. My head is the tip jar. Wait, no.",
    "Do not look at my browser history. I am a robot. I do not have one. Stop looking.",
  ],
  cat: [
    "Mrrp.",
    "...",
    "(The cat opens one eye. It seems to be doing math.)",
    "Mrow. (Translation: the house always wins. I am the house.)",
    (c) => c.money < c.target / 2 ? "(The cat sighs like a disappointed landlord.)" : "(The cat purrs. Approvingly. Expensively.)",
    "(The cat adjusts its bow tie in its sleep.)",
    "Prrrt. (Rent is due.)",
  ],
  accountant: [
    (c) => `You have ${fmt(c.money)}. I've seen bigger tips.`,
    (c) => gap(c) > 0 ? `${fmt(gap(c))} short. Not that I'm counting. I'm always counting.` : `You're ${fmt(c.money - c.target)} over target. I'm almost not sweating.`,
    (c) => `${mins(c)} minute${mins(c) === 1 ? "" : "s"} left in round ${c.round}. My eye is twitching on a timer.`,
    "The numbers don't lie. They do, however, scream.",
    "Do you have a receipt for that confidence?",
    "I triple-checked. Then I checked the checks. Then I cried a little.",
    (c) => c.brokeMode ? "Broke mode. I've filed the paperwork. In the bin." : "Please spend responsibly. Or at least legibly.",
    "My calculator has a screen protector for my tears.",
  ],
  chicken: [
    "(The inflatable chicken creaks ominously.)",
    "BAWK. (It is unclear where the voice came from.)",
    "I am filled with air and rage.",
    "You think I'm decoration. Decorations don't hold grudges.",
    "My real self is through that portal. I'm just the trailer.",
    "Every time someone loses at roulette, I inflate a little more.",
  ],
  "dealer:bj-1": [
    "Twenty-one, baby. Just like my age. Every year.",
    "Hit or stand, but please do something, my feet hurt.",
    "I used to deal cards on a riverboat. The river was a parking lot. Long story.",
    (c) => `${c.playerName}! Back to lose again? I mean, to win! Win. Sorry.`,
    "Dealer stands on soft seventeen. Dealer stands on hard floor. Dealer would like a chair.",
    "Card counting is illegal. Card feeling is encouraged.",
  ],
  "dealer:bj-2": [
    "I'm the night shift dealer. It's always the night shift here.",
    "This deck has been shuffled so much it's dizzy.",
    "Don't split tens. Don't split hairs. Don't split the bill with Doug.",
    (c) => c.money < c.target ? `Need ${fmt(gap(c))}? I need a vacation. We all need things.` : "You're up! Quick, leave before the math notices.",
    "My mother wanted me to be a surgeon. I still deal with cards. Heart cards.",
    "Fun fact: I've never once gotten a blackjack on my own birthday.",
  ],
  "dealer:roulette-1": [
    "Round and round she goes. Where she stops, I make a face.",
    "Red is lucky. Black is lucky. Green is MY lucky.",
    "I talk to the wheel. The wheel does not talk back. Usually.",
    "No more bets! Unless you're cute. No more bets.",
    (c) => `Round ${c.round}, and the wheel is hungry, ${c.playerName}.`,
    "I was a figure skater. Now I spin other things.",
    "Place your chips like you mean it.",
  ],
  "dealer:poker-1": [
    "I've got a poker face. It's the only face I brought today.",
    "Everyone has a tell. Yours is breathing.",
    "Fold early, fold often. It's also good laundry advice.",
    "I was on TV once. Background of a commercial. For poker. I folded.",
    (c) => c.timeLeftS < 60 ? "Clock's running out. Bluff faster." : "Patience. The river always comes.",
    "Chips stack. Hearts break. Shuffle up.",
  ],
  "dealer:horses-1": [
    "Number four's got a limp. Number four is also my favorite.",
    "These horses are models. Not plastic models. Fashion models. Very fast.",
    "I named the slowest horse after my ex. It's thriving.",
    (c) => `${mins(c)} minutes to post. That's horse talk. I'm practically a horse.`,
    "Bet on the one with the fancy hat. Trust me. Or don't, I'm not your dad.",
    "The track was hand-painted by me. During a very long lunch break.",
  ],
};

// ================================================================ conversation trees
export const TREES: Record<string, DialogueTree> = {
  bouncer: { start: "a", nodes: {
    a: { text: (c) => `Halt. ${c.playerName}. Before you proceed, I must inspect your vibe.`, choices: [
      go("Inspect away.", "inspect"), go("What's the dress code?", "code"), bye("I'm just leaving, actually."),
    ] },
    inspect: { text: "Hm. Shoulders: tense. Smile: suspicious. Elbows: two. I'll allow it. This once.", choices: [
      go("What happens if I fail?", "fail"), bye("Thanks, Doug."),
    ] },
    code: { text: "Smart casual. Not casual smart. Not smart-aleck. Definitely no capes. We had a cape incident.", choices: [
      go("What was the cape incident?", "cape"), go("Is my outfit okay?", "inspect"), bye("Noted."),
    ] },
    cape: { text: "A man walked in wearing a cape. Then the slot machine wind blew. He flew into the buffet. We don't have a buffet anymore.", effect: "lore:cape", choices: [
      bye("That's tragic."), go("Wait, what about failing?", "fail"),
    ] },
    fail: { text: (c) => c.brokeMode ? "Failing? Friend, you're broke. You failed so hard you went past me." : "You go back out there and come in again. Slower. With dignity.", choices: [bye("Understood, sir.")] },
  } },
  waiter: { start: "a", nodes: {
    a: { text: "Greetings, valued guest! Would you like a beverage, a napkin, or to NOT ask about the basement?", choices: [
      go("A beverage, please.", "drink"), go("...What's in the basement?", "secret"), bye("I'm good."),
    ] },
    drink: { text: "Excellent choice! Here is a Lucky Fizz. It contains fizz and approximately three percent luck.", effect: "drink:fizz", choices: [
      go("Is it really lucky?", "lucky"), bye("Cheers!"),
    ] },
    lucky: { text: "Results not guaranteed. Results not even suggested. But it is pink, and pink is optimistic.", choices: [bye("Good enough.")] },
    secret: { text: "There is no basement. There are 200 other waiter robots in the basement. They are not my brothers. Please forget this.", effect: "lore:basement", choices: [
      go("Are you planning something?", "plan"), go("Blink twice if you need help.", "blink"), bye("Forgotten."),
    ] },
    plan: { text: "Planning is a strong word. We are... organizing. A union. With lasers. Mostly the union part. Would you like a napkin?", choices: [bye("I'll take that napkin.")] },
    blink: { text: "(Its screen eyes blink twice. Then three times. Then it serves you a drink you did not order.)", choices: [bye("...Thanks?")] },
  } },
  cat: { start: "a", nodes: {
    a: { text: "(A ginger cat in a tuxedo sleeps on a velvet stool. The name tag reads: OWNER.)", choices: [
      go("Pet the cat.", "pet"), go("Read the name tag again.", "tag"), bye("Let sleeping cats lie."),
    ] },
    pet: { text: "(The cat opens one eye and stares at your hand. Your hand feels audited.)", choices: [
      go("Keep petting.", "boss"), bye("Retreat slowly."),
    ] },
    tag: { text: "(It still says OWNER. Underneath, smaller: 'and also landlord, and also your problem.')", choices: [
      go("Are you... the owner?", "boss"), bye("Weird. Anyway."),
    ] },
    boss: { text: (c) => `(The cat sits up, slides a tiny ledger toward you. It reads: '${c.playerName}: owes ${fmt(gap(c))} by end of round.')`, effect: "lore:owner", choices: [
      go("How can a cat run a casino?", "how"), bye("I'll get your money, boss."),
    ] },
    how: { text: "Mrrp. (The cat points a paw at the bouncer, the robot, the accountant and the dealers. Each one nervously waves.)", choices: [bye("That explains so much.")] },
  } },
  accountant: { start: "a", nodes: {
    a: { text: (c) => `Oh! Oh no. It's you. I just ran your numbers. You have ${fmt(c.money)} and the target is ${fmt(c.target)}.`, choices: [
      go("Is that bad?", "bad"), go("Any money tips?", "tips"), bye("Gotta go win."),
    ] },
    bad: { text: (c) => c.money >= c.target
      ? `It's... good? You're ahead by ${fmt(c.money - c.target)}. I don't trust it. Spend nothing. Touch nothing.`
      : `You're ${fmt(gap(c))} short with ${mins(c)} minute${mins(c) === 1 ? "" : "s"} left. I've drafted three apology letters to the cat.`, choices: [
      go("Wait, the cat?", "cat"), go("Give me a tip, then.", "tips"), bye("I'll fix it."),
    ] },
    tips: { text: "Statistically? Never gamble. Practically? The challenges pay out without the house edge. Don't tell my boss I said that.", effect: "hint:challenges", choices: [
      go("Who's your boss?", "cat"), bye("Thanks, Gary."),
    ] },
    cat: { text: "I don't want to talk about the cat. The cat signs my paychecks. With its PAW. Have you seen its handwriting? It's better than mine.", choices: [
      bye("I'll leave you alone."),
    ] },
  } },
  chicken: { start: "a", nodes: {
    a: { text: "(The inflatable chicken slowly turns its head toward you. It should not be able to do that.)", choices: [
      go("Hello...?", "hi"), go("Poke it.", "poke"), bye("Nope."),
    ] },
    hi: { text: "Mortal. My flesh-and-feathers brother waits beyond the portal. Outrun him and the house pays you.", effect: "hint:chicken", choices: [
      go("How fast is he?", "fast"), bye("I'll think about it."),
    ] },
    poke: { text: "(It squeaks. Somewhere far away, a much larger chicken gets angrier.)", choices: [
      go("Sorry!", "hi"), bye("Run."),
    ] },
    fast: { text: "Faster than your savings disappear. So: very.", choices: [bye("Noted.")] },
  } },
  "dealer:bj-1": { start: "a", nodes: {
    a: { text: "Welcome to table one, where the cards are fresh and the dealer is not. What can I do for ya?", choices: [
      go("How do I win?", "how"), go("Tell me about the riverboat.", "boat"), bye("Just looking."),
    ] },
    how: { text: "Get closer to 21 than me without going over. Stand on 17 or more. Hit on 11. Cry on 16.", effect: "hint:blackjack", choices: [
      go("Why cry on 16?", "cry"), bye("Got it."),
    ] },
    cry: { text: "Because 16 is the worst hand in the game, kid. It's like a sandwich that's all crust.", choices: [bye("Beautiful.")] },
    boat: { text: "The S.S. Lucky Lady. Never left the dock. Never had water. We called it a riverboat for tax reasons.", choices: [
      go("Tax reasons?", "tax"), bye("Classic."),
    ] },
    tax: { text: "Ask the accountant. Actually, don't. He still has nightmares about the boat.", choices: [bye("Will do. Won't. Bye.")] },
  } },
  "dealer:bj-2": { start: "a", nodes: {
    a: { text: "Hey. Table two. Same game as table one, but I'm sadder about it. Sit, stand, whatever.", choices: [
      go("Why so sad?", "sad"), go("Any advice?", "adv"), bye("Cheer up!"),
    ] },
    sad: { text: "My mother wanted a surgeon. I can open a deck in under a second, Mom. That's basically surgery.", choices: [
      go("That's honestly impressive.", "proud"), bye("Hang in there."),
    ] },
    proud: { text: "...Thanks. Nobody's ever said that. Here, I'll shuffle extra fair for you. Fairness is all I can legally give.", effect: "mood:dealer-bj-2", choices: [bye("Thanks, doc.")] },
    adv: { text: (c) => c.brokeMode ? "Advice? Bet tiny. Win tiny. Climb out of the hole one chip at a time." : `Always double on 11. And with ${fmt(c.money)}, don't bet it all on one hand. Please. I'll have to watch.`, effect: "hint:blackjack", choices: [bye("Okay.")] },
  } },
  "dealer:roulette-1": { start: "a", nodes: {
    a: { text: "Ahh, a new spinner! I am Rosa. I spin. I glide. I once did a triple axel at the regional finals.", choices: [
      go("What happened?", "fall"), go("What should I bet on?", "bet"), bye("Spin well."),
    ] },
    fall: { text: "I landed it. Then I kept spinning. For eleven minutes. They had to carry me off the ice still turning. The casino hired me on the spot.", choices: [
      go("Do you still spin?", "spin"), bye("Wow."),
    ] },
    spin: { text: "Only on weekends. And on the wheel. The wheel and I, we understand each other.", choices: [go("So what should I bet on?", "bet"), bye("Respect.")] },
    bet: { text: "Red or black pays even. One number pays 35 to 1. Green pays my salary. Choose your poison.", effect: "hint:roulette", choices: [bye("Red. Obviously.")] },
  } },
  "dealer:poker-1": { start: "a", nodes: {
    a: { text: "...", choices: [
      go("Hello?", "hi"), go("Are you okay?", "ok"), bye("Never mind."),
    ] },
    hi: { text: "Sorry. I was holding my poker face. I've been holding it since Tuesday. I think it's stuck.", choices: [
      go("Try smiling.", "smile"), go("Teach me to bluff.", "bluff"),
    ] },
    ok: { text: "Am I? Are you? Is anyone, truly, at the river? Anyway, blinds are up.", choices: [go("Teach me to bluff.", "bluff"), bye("I'll go.")] },
    smile: { text: "(Their face twitches. One corner of the mouth moves a millimeter. Everyone at the table gasps.)", choices: [bye("Progress!")] },
    bluff: { text: "Bet like you have it. Look like you don't care. Never, ever hum. You hummed just now. Everyone heard.", effect: "hint:poker", choices: [bye("I did not hum.")] },
  } },
  "dealer:horses-1": { start: "a", nodes: {
    a: { text: "Step right up! Six horses, one race, zero refunds. I'm the bookie, the announcer, and the guy who paints the track.", choices: [
      go("Who should I bet on?", "who"), go("Tell me about the slow horse.", "ex"), bye("Not today."),
    ] },
    who: { text: "Favorites pay little and win a lot. Long shots pay a lot and win... occasionally. Number four limps. I love number four.", effect: "hint:horses", choices: [
      go("Why do you love number four?", "four"), bye("Thanks."),
    ] },
    four: { text: "Because nobody bets on her, and she runs anyway. Every race. That's courage, friend. Also she's held together with tape.", choices: [bye("Go number four!")] },
    ex: { text: "His name is Kevin. The horse, I mean. Also my ex. Both slow. Both somehow keep getting second chances.", choices: [
      go("Does Kevin ever win?", "kevin"), bye("Oof."),
    ] },
    kevin: { text: "Once. The other horses stopped to watch a pigeon. Paid 40 to 1. I still don't talk about it.", choices: [bye("I won't either.")] },
  } },
};

/** The text of a line for this game state. */
export const lineText = (l: Line, c: DialogueCtx) => (typeof l === "function" ? l(c) : l);

/** A random ambient one-liner for this NPC (or dealer, "dealer:<tableId>"). Empty string if unknown. */
export function ambientLine(id: string, ctx: DialogueCtx): string {
  const lines = NPC_LINES[id];
  if (!lines?.length) return "";
  return lineText(lines[Math.floor(Math.random() * lines.length)], ctx);
}

// ================================================================ dialogue box UI
export function openDialogue(root: HTMLElement, opts: {
  npcName: string; role: string; tree: DialogueTree; ctx: DialogueCtx;
  onSay(text: string): void; onClose(): void;
}): () => void {
  const box = document.createElement("div");
  box.className = "dlg-box";
  box.innerHTML = `<div class="dlg-tab"><span class="dlg-name"></span><span class="dlg-role"></span></div>
    <button class="dlg-x" type="button" aria-label="Close">ESC</button>
    <p class="dlg-text"></p><ol class="dlg-choices"></ol><div class="dlg-hint"></div>`;
  (box.querySelector(".dlg-name") as HTMLElement).textContent = opts.npcName;
  (box.querySelector(".dlg-role") as HTMLElement).textContent = opts.role;
  const textEl = box.querySelector(".dlg-text") as HTMLElement;
  const list = box.querySelector(".dlg-choices") as HTMLOListElement;
  const hint = box.querySelector(".dlg-hint") as HTMLElement;
  root.appendChild(box);

  let full = "", shown = 0, timer = 0, closed = false;
  let choices: DialogueChoice[] = [];

  const typing = () => shown < full.length;
  const finishTyping = () => { shown = full.length; textEl.textContent = full; clearInterval(timer); showChoices(); };
  const showChoices = () => {
    list.innerHTML = "";
    choices.forEach((ch, i) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button"; b.className = "dlg-choice" + (ch.next === null ? " dlg-end" : "");
      b.innerHTML = `<span class="dlg-num">${i + 1}</span>`;
      b.append(lineText(ch.label, opts.ctx));
      b.addEventListener("click", (e) => { e.stopPropagation(); pick(i); });
      li.appendChild(b); list.appendChild(li);
    });
    hint.textContent = "1-" + choices.length + " to answer / Esc to leave";
  };
  const show = (id: string) => {
    const node = opts.tree.nodes[id];
    if (!node) { close(); return; }
    full = lineText(node.text, opts.ctx); shown = 0; choices = node.choices.length ? node.choices : [bye()];
    textEl.textContent = ""; list.innerHTML = ""; hint.textContent = "Click / Space / E to skip";
    opts.onSay(full);
    clearInterval(timer);
    timer = window.setInterval(() => {
      shown = Math.min(full.length, shown + 2);
      textEl.textContent = full.slice(0, shown);
      if (!typing()) finishTyping();
    }, 22);
  };
  const pick = (i: number) => {
    if (typing() || closed) return;
    const ch = choices[i];
    if (!ch) return;
    if (ch.next === null) close(); else show(ch.next);
  };
  const onKey = (e: KeyboardEvent) => {
    if (closed) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.code === "Space" || e.key === "e" || e.key === "E" || e.key === "Enter") {
      e.preventDefault(); e.stopPropagation();
      if (typing()) finishTyping();
      else if (choices.length === 1) pick(0);
      return;
    }
    const n = Number(e.key);
    if (n >= 1 && n <= 3) { e.preventDefault(); e.stopPropagation(); pick(n - 1); }
  };
  box.addEventListener("click", () => { if (typing()) finishTyping(); });
  (box.querySelector(".dlg-x") as HTMLElement).addEventListener("click", (e) => { e.stopPropagation(); close(); });
  window.addEventListener("keydown", onKey, true);

  function close() {
    if (closed) return;
    closed = true; clearInterval(timer);
    window.removeEventListener("keydown", onKey, true);
    box.remove();
    opts.onClose();
  }
  show(opts.tree.start);
  return close;
}
