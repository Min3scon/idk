// What the casino staff say when players manhandle them. Picked at random, never the same line twice
// in a row per NPC and event.

export type NpcGag = "grab" | "thrown" | "dropped" | "punched" | "ko" | "wake";

const LINES: Record<string, Record<NpcGag, string[]>> = {
  bouncer: {
    grab: ["Put. Me. Down.", "I bench more than you weigh, pal.", "This is not how the velvet rope works.", "You're on the list now. The BAD list."],
    thrown: ["I'm writing this down.", "That's a lifetime ban. From my heart.", "Nice arm. Terrible decision."],
    dropped: ["We will never speak of this.", "I'm gonna pretend I tripped."],
    punched: ["Was that a punch or a high five?", "Cute.", "I've been hit harder by a revolving door.", "Sir, this is a casino."],
    ko: ["...tell my mum... I was... a good bouncer...", "Big Doug... is down..."],
    wake: ["I'm fine. I meant to lie down.", "Who turned the floor on?"],
  },
  waiter: {
    grab: ["UNAUTHORISED ELEVATION DETECTED.", "PLEASE KEEP YOUR HANDS OFF THE STAFF. AND THE DRINKS.", "I AM NOT A PIÑATA."],
    thrown: ["WHEEEEEEE. ERROR.", "FILING INCIDENT REPORT #4,211.", "TIP NOT INCLUDED."],
    dropped: ["THANK YOU FOR FLYING W-8R AIR.", "RECALIBRATING DIGNITY."],
    punched: ["OUCH. THAT IS AN ESTIMATE.", "YOUR DRINK HAS BEEN CANCELLED.", "DENT DETECTED. BILLING YOU."],
    ko: ["SHUTTING DOWN... DRINKS... CANCELLED...", "BLUE SCREEN OF BOOZE."],
    wake: ["REBOOT COMPLETE. I REMEMBER EVERYTHING.", "HELLO AGAIN. I HAVE NOTES."],
  },
  cat: {
    grab: ["Mrrrow?!", "*becomes liquid*", "You have chosen violence. And so have I.", "Hiss. In a formal way."],
    thrown: ["*lands on feet, judgementally*", "Mrrraaa!", "*sticks the landing, does not care*"],
    dropped: ["*licks paw as if nothing happened*", "*stares into your soul*"],
    punched: ["*knocks your drink off the table in revenge*", "Hiss!", "*files a complaint with Mr. Whiskers (also me)*"],
    ko: ["*pretends to be asleep. Was already asleep.*", "*dramatic flop*"],
    wake: ["*yawns* You're still here?", "Mrrp."],
  },
  accountant: {
    grab: ["This isn't in the budget!", "My spreadsheets! My SPREADSHEETS!", "I'm not insured for altitude!", "Please, I have a family of receipts!"],
    thrown: ["AAAAAAA- I'm logging this as a loss!", "That's a depreciation of me!", "I'll need a receipt for that!"],
    dropped: ["Thank you. I think. I'll invoice you.", "My calculator is broken and so am I."],
    punched: ["Ow! That's going in the quarterly report!", "Violence is not deductible!", "Please don't audit me with your fists!"],
    ko: ["...the numbers... they're so beautiful...", "*faints in a perfectly balanced way*"],
    wake: ["Where am I? What year is it? What's the tax rate?", "I've lost count. Of everything."],
  },
  chicken: {
    grab: ["*squeaky inflatable noises*", "BAWK?!", "*deflates slightly in fear*"],
    thrown: ["BAAAAAWK!", "*bounces three times*", "*floats majestically, briefly*"],
    dropped: ["*boing*", "Bawk. (Thank you.)"],
    punched: ["*SQUEAK*", "*bounces back, unbothered*", "BAWK! (Rude.)"],
    ko: ["*slowly deflates with a long, sad whistle*", "*pfffffffffff*"],
    wake: ["*reinflates triumphantly*", "BAWK. (I'm back.)"],
  },
};

const last: Record<string, string> = {};

export function npcLine(id: string, gag: NpcGag): string | null {
  const opts = LINES[id]?.[gag];
  if (!opts?.length) return null;
  const key = `${id}:${gag}`;
  let line = opts[Math.floor(Math.random() * opts.length)];
  if (line === last[key] && opts.length > 1) line = opts[(opts.indexOf(line) + 1) % opts.length];
  last[key] = line;
  return line;
}
