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
    "Arr, the deck be cursed. Sit anyway, matey.",
    "I sailed a riverboat for twenty years. It never left the dock. Still counts.",
    (c) => `Ahoy, ${c.playerName}! Ye look like ye need ${fmt(gap(c))} and a parrot.`,
    "Dealer stands on seventeen. Dealer has one leg. Dealer stands on it proudly.",
    "Me parrot counts cards. Don't tell the bouncer.",
    (c) => c.brokeMode ? "Broke? Every pirate starts with a rowboat, matey." : "Hit, stand, or walk the plank. Yer choice.",
  ],
  "dealer:bj-2": [
    "Sit down, dear. I'll deal after this row of purls.",
    "I've dealt since 1961. I am so tired. Take a mint.",
    (c) => `${c.playerName}, sweetie, have you eaten? You look peaky.`,
    "Don't split tens, dear. Your grandfather split tens. Look where it got him.",
    (c) => c.timeLeftS < 90 ? "Hurry up, dear, Nana's nap is at the end of the round." : "No rush, dear. My hip says rush. Ignore my hip.",
    "Back in my day the cards were bigger. And so were the mints.",
  ],
  "dealer:bj-3": [
    "Behold! The Great Mysterio! Dealer! Magician! Mostly dealer!",
    "Is THIS your card? No? It's never your card.",
    "My rabbit left me for a hat in Vegas.",
    (c) => `${c.playerName}! I predict... you will sit down. Please sit down.`,
    "For my next trick, I will deal fairly. Gasp!",
    (c) => c.money < c.target ? `I can't make ${fmt(gap(c))} appear. Believe me, I tried.` : "You're ahead! Quick, vanish before the house notices!",
  ],
  "dealer:roulette-1": [
    "Every spin is a GROWTH OPPORTUNITY, people!",
    "Red? Black? The only color that matters is SUCCESS!",
    (c) => `${c.playerName}! You're not short ${fmt(gap(c))}. You're PRE-RICH!`,
    "Visualize the ball landing on your number. Now BET on it.",
    "I've given this talk to 40,000 people. Mostly this wheel.",
    (c) => `${mins(c)} minutes of POTENTIAL left in round ${c.round}! Let's GO!`,
  ],
  "dealer:roulette-2": [
    "Velcome. Place your bets. Do not place mirrors.",
    "Black is my favorite color. And my second favorite.",
    "I have dealt roulette for three centuries. The wheel was smaller then.",
    (c) => `Ah, ${c.playerName}. Your blood type is... lucky? Never mind.`,
    "Someone ordered garlic fries. I am leaving in eleven minutes.",
    (c) => c.brokeMode ? "No money? Like a castle with no bats. Tragic. Bleh." : "The night is young. I am not. Bet.",
  ],
  "dealer:poker-1": [
    "The cards are watching you. I've seen them blink.",
    "These chips? Government discs. Ask yourself who mints them.",
    "The cat runs this casino. I have photos. They're of a cat.",
    (c) => `${c.playerName}. If that IS your name. Blinds are up.`,
    "Fold early, fold often. Don't give them your data.",
    (c) => c.timeLeftS < 60 ? "Clock's almost out. Or so THEY want you to think." : "Patience. The river is rigged, but it's patient.",
  ],
  "dealer:horses-1": [
    "AND HERE COMES A PUNTER, LOOKING CONFIDENT, FOLKS!",
    "Number four's got a limp. Number four is also my favorite.",
    "I named the slowest horse Kevin, after my ex. Both slow. Both thriving.",
    (c) => `${mins(c)} minutes to post, and ${c.playerName} is circling the paddock!`,
    "Bet on the one with the fancy hat! Or don't! I'm a commentator, not your dad!",
    (c) => c.brokeMode ? "A real underdog story! Bet small and come from behind!" : "The odds are moving! Probably! I painted them on!",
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
    a: { text: "Ahoy! Cap'n Barnacle, retired pirate, current dealer. What brings ye aboard, matey?", choices: [
      go("How do I win?", "how"), go("Tell me about the riverboat.", "boat"), bye("Just lookin'."),
    ] },
    how: { text: "Get closer to 21 than me without sinkin'. Stand on 17. Hit on 11. Weep on 16.", effect: "hint:blackjack", choices: [
      go("Why weep on 16?", "cry"), bye("Aye aye."),
    ] },
    cry: { text: "Sixteen be the worst hand on the seven seas. Like a ship made of crackers.", choices: [bye("Beautiful.")] },
    boat: { text: "The S.S. Lucky Lady. Never left the dock. Never had water. We called it a riverboat for tax reasons.", choices: [
      go("Tax reasons?", "tax"), bye("Classic pirate."),
    ] },
    tax: { text: "Ask the accountant. Actually, don't. He still has nightmares about the boat. Arr.", choices: [bye("Will do. Won't. Bye.")] },
  } },
  "dealer:bj-2": { start: "a", nodes: {
    a: { text: "Oh, hello dear. I'm Nana Dot. Table two. Sit down before you fall down. Mint?", choices: [
      go("How long have you dealt here?", "long"), go("Any advice?", "adv"), bye("No thanks, Nana."),
    ] },
    long: { text: "Since 1961, sweetie. I've dealt to presidents, astronauts and one very rude goat. I am so tired.", choices: [
      go("Why not retire?", "retire"), bye("Respect, Nana."),
    ] },
    retire: { text: "I tried once. Lasted a week. Knitted a sweater for the cat. The cat hired me back.", effect: "lore:nana", choices: [bye("The cat has good taste.")] },
    adv: { text: (c) => c.brokeMode ? "Bet tiny, dear. Pennies make pounds. And eat something." : `Always double on 11, dear. And with ${fmt(c.money)}, don't bet it all. Nana can't watch.`, effect: "hint:blackjack", choices: [bye("Thanks, Nana.")] },
  } },
  "dealer:bj-3": { start: "a", nodes: {
    a: { text: "Behold! The Great Mysterio! Master of illusion! Currently dealing blackjack. Long story.", choices: [
      go("What happened to your show?", "show"), go("Do a trick!", "trick"), bye("Maybe later."),
    ] },
    show: { text: "Sold out! Twice! Then the rabbit went solo. Took the doves. Took the cape. Took my wife.", choices: [
      go("That's rough.", "rough"), go("Do a trick anyway!", "trick"),
    ] },
    rough: { text: "It's fine. The cards never leave me. I've glued several to my sleeves. That's not cheating. It's emotional.", choices: [bye("...I'll sit elsewhere.")] },
    trick: { text: "Pick a card! ...The ace of spades? No? The three of... no. Was it a card at all? Please just play.", effect: "hint:blackjack", choices: [bye("Amazing. Truly.")] },
  } },
  "dealer:roulette-1": { start: "a", nodes: {
    a: { text: "Hey CHAMP! I'm Chad Momentum, croupier and certified life coach. Ready to SPIN your mindset?", choices: [
      go("What should I bet on?", "bet"), go("Certified by who?", "cert"), bye("I'm good, Chad."),
    ] },
    bet: { text: "Red or black pays even. One number pays 35 to 1. Green pays my seminar fees. Choose GREATNESS.", effect: "hint:roulette", choices: [
      go("What if I lose?", "lose"), bye("Red. Obviously."),
    ] },
    lose: { text: "There's no losing, only LEARNING. Expensive learning. Very expensive. Anyway, bet again!", choices: [bye("Deep stuff, Chad.")] },
    cert: { text: "By the Chad Momentum Institute of Momentum. I founded it. In a car. It was a great car.", choices: [
      go("So what should I bet on?", "bet"), bye("Wow."),
    ] },
  } },
  "dealer:roulette-2": { start: "a", nodes: {
    a: { text: "Good evening. I am Count Vladimir Noir. I deal roulette. Please, no mirrors at my table.", choices: [
      go("Why no mirrors?", "mirror"), go("What should I bet on?", "bet"), bye("Goodnight, Count."),
    ] },
    mirror: { text: "When I look in one, I see nothing. Three hundred years and I still don't know if my hair is okay.", choices: [
      go("Your hair looks great.", "hair"), bye("That's sad."),
    ] },
    hair: { text: "...Truly? Nobody has said that since 1742. I shall spin extra dramatically for you.", effect: "mood:dealer-roulette-2", choices: [bye("You're welcome.")] },
    bet: { text: "Red or black pays even, single numbers 35 to 1. I recommend black. I always recommend black.", effect: "hint:roulette", choices: [bye("Black it is.")] },
  } },
  "dealer:poker-1": { start: "a", nodes: {
    a: { text: "Psst. Sit down. Act natural. I'm Dale. The deck is listening.", choices: [
      go("The deck is listening?", "deck"), go("Teach me to bluff.", "bluff"), bye("Nope."),
    ] },
    deck: { text: "Fifty-two cards. Fifty-two weeks. Coincidence? The cat says yes. The cat would say that.", choices: [
      go("Wait, the cat?", "cat"), go("Teach me to bluff.", "bluff"),
    ] },
    cat: { text: "OWNER on the name tag. Never blinks. Knows everyone's debts. Wake up, people.", effect: "lore:owner", choices: [bye("...That's actually true.")] },
    bluff: { text: "Bet like you have it. Look like you don't care. Never hum. You hummed. They heard. They always hear.", effect: "hint:poker", choices: [bye("I did not hum.")] },
  } },
  "dealer:horses-1": { start: "a", nodes: {
    a: { text: "AND A NEW CHALLENGER APPROACHES THE BOOKIE! Lightning Lenny here, what'll it be?", choices: [
      go("Who should I bet on?", "who"), go("Tell me about the slow horse.", "ex"), bye("Not today."),
    ] },
    who: { text: "Favorites pay little and win a lot! Long shots pay big and win... occasionally! Number four limps! I LOVE number four!", effect: "hint:horses", choices: [
      go("Why number four?", "four"), bye("Thanks, Lenny."),
    ] },
    four: { text: "Because nobody bets on her and she RUNS ANYWAY, folks! Every race! Held together with tape! What a mare!", choices: [bye("Go number four!")] },
    ex: { text: "That's Kevin! Named after my ex! Both slow! Both somehow keep getting second chances!", choices: [
      go("Does Kevin ever win?", "kevin"), bye("Oof."),
    ] },
    kevin: { text: "ONCE! The others stopped to watch a pigeon! Paid 40 to 1! I still can't talk about it! I'm talking about it!", choices: [bye("I won't tell.")] },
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
