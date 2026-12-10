# Gamble With Your Friends (research)

Steam app 3892270. Developer TEAM GWYF, publisher TENSTACK, released 1 May 2026 (Steam store page; one aggregator says 2 May). 1-6 player online co-op "casino crawler", first person, about GBP 6.69. Steam reviews at fetch time: Very Positive, 90% of 14,929 English reviews; last 30 days 97% of 6,533.
Source: https://store.steampowered.com/app/3892270

Research limits: Steam review JSON, Steam news, SteamDB patch notes, Reddit and the guide-site pages for beginner/achievements returned 403 or nothing usable. Everything below comes from the Steam store page, review sites and fan guides. Per-review quotes were NOT obtained. Anything not confirmed is marked {unverified}.

## 1. Money model

- ONE shared bank account and ONE shared debt for the whole group. Store text: "It's not my money, it's our money." (https://store.steampowered.com/app/3892270)
- Every bet, win, purchase and loss hits the same pool (https://www.keengamer.com/games/gamble-with-your-friends/). One reckless player can spend money a teammate just earned (https://gamble-with-your-friends.pages.dev/beginner-guide, fan guide; https://allthings.how/gamble-with-your-friends-tips-and-tricks-to-beat-the-quota/).
- No personal cash balance is described anywhere I could read. Direct give/steal of money between players: not described in any source {unverified that it does not exist}. The end-of-day review tracks who gained and who lost (beginner guide), which is stats, not wallets.
- Personal-ish layer is TICKETS and cosmetics, not cash:
  - Tickets come from hitting quota, finishing Loan Shark challenges, selling body parts, and an item (Bonus Draw). Tickets buy items (about 15) and rerolls; cosmetics are bought back in the neighbourhood. Store page: https://store.steampowered.com/app/3892270
  - One guide says items and tickets from co-op are pooled with the team while cosmetics bought are permanent on your account (https://allthings.how/gamble-with-your-friends-tips-and-tricks-to-beat-the-quota/). Each player holds one item at a time; items do not carry across runs (same source).
  - Guide mentions per-person spend caps and a "treasurer" approving big bets: this is a player social convention, not clearly a game rule {unverified}.
- Observed numbers (fan guide, early game): start about $1,000, quota about $1.2K, scaling by floor; overshooting quota gave about +17% (https://gamble-with-your-friends.pages.dev/beginner-guide). Another review says going over 100% gives no reward and raises next day's quota, and ticket reward is the same however far above quota (https://noobfeed.com/reviews/gamble-with-your-friends-review).
- Body parts convert to money: the Quota Gun (5 tickets) shoots a body part off a player for 33% of quota each; the Body Shredder in the lobby trades Eye/Mouth/Body for cash/tickets. Losing an eye darkens part of the screen, mouth means no talking, body means you can only roll and must be carried (noobfeed, finalweapon.net review https://finalweapon.net/2026/05/18/gamble-with-your-friends-review/, beginner guide). Penalty carries into the next day (beginner guide).

## 2. Structure

- A "day" = 5 minutes in the casino (default) to reach the loan shark's daily quota. Hit quota and you can leave early and bank winnings or keep playing (noobfeed). Store: https://store.steampowered.com/app/3892270
- Four casino floors, 17 games, randomised games each entry, higher floors unlock as you get richer (store page).
- Fan-derived layout (gamebrief, says the dev never published a day count): 12 quota days, 3 per floor; floor 2 opens day 4, floor 3 day 7, floor 4 day 10; then a Final Day (day 13) with no quota. https://www.gamebrief.net/blog/gamble-with-your-friends-ending-how-many-days  {unverified by dev}
- Endings (Final Day): pay off the debt at the central ATM (needs full debt in the shared bank), or coin flip win/lose. 3 endings total. Same source.
- Quota rises each day; minimum bets and payouts scale up (noobfeed).
- Failing the quota: "consequences"/punishment scene per store and guides. Noobfeed says missing quota ends the run (grim death scene). Beginner guide says penalty may cost body parts OR end the run depending on situation. Gamebrief found only one source for "run ends" and left it out. So: fail = punishment scene, run end likely {partly unverified}. No explicit bankruptcy rule found. Debt amount: {unverified}.
- Run length: store says about 2-3 hours, 3 endings. Casino time alone is about 1 hour at 5 min x 12 days (gamebrief). A reviewer felt they had seen most content in 1-2 hours (finalweapon); a Steam-derived scan quotes 6.7 h completion and 0.5 h average session (https://vaporlens.app/app/3892270/gamble_with_your_friends.md).
- Complaints about pace/difficulty: "quota system" and timer are among top review complaints (vaporlens: quota stacks on winnings and rises steeply, 5-min day too short); noobfeed: 5 minutes is too short for newcomers and too long for veterans, early days harsh. Specific complaint that runs end before round 2: not found {unverified}.
- Dev fixes found:
  - V1.0.10 (8 May 2026): added the Final Day; quota no longer displayed on it (via gamebrief).
  - V1.0.30 (24 Jul 2026): save settings: casino timer on/off and length, Difficulty (quota scaling), starting money and tickets, Endless Mode (no ending, blocks ending achievements); settings locked at save creation, 3 save slots; dev console (backtick) can enable all floors (gamebrief). Primary patch-note text not read.

## 3. What you can do

- Games (17 total; names confirmed by one guide, https://allthings.how/gamble-with-your-friends-tips-and-tricks-to-beat-the-quota/): Street Craps, Slot Machine, Blackjack, Plinko, Crash, Money Wheel, Dragon Tower, Mine Sweeper, Penguin Cross (floor 2), Duck Race (floor 1), others not listed.
- Items, ticket cost (same source): Angel's Reel 3 (may revert last loss), Devil's Reel 3 (triple win or lose last win), Taser 4 (raises keypad max bet), Mystery Box 4, Golden Chip 4 (one free all-in), Quota Gun 5, Drink 5, Camera 6, Time Machine 6, Stake Holder 6, Microphone 6, Insurance 7, Gambler's Confidence 7, Holy Statue 7, Bonus Draw 8. First item reroll 2 tickets, rising. Prices may change with versions.
- Side activities: Loan Shark challenges (rerollable with tickets), 50+ achievements, neighbourhood/lobby with cosmetics room and Body Shredder, proximity voice chat. One-sentence sign on each game is the only tutorial (finalweapon).
- Player interaction: baseball bat ragdolls a teammate (noobfeed); gun removes a teammate's body part for quota; carrying a body-less player; items can be handed to others; proximity voice. Stealing cash between players: not described {unverified}.
- Player broke / group broke: no source describes a per-player broke state. Group shortfall triggers quota-failure punishment (see section 2).
- Solo is possible but reviewers call it harder/worse (gaming.net https://www.gaming.net/reviews/gamble-with-your-friends-review-pc/, noobfeed).

## 4. Art style

Very little primary description exists. Confirmed:
- "Very distinctive aesthetically", stylised, no attempt at realism, cartoonish feel; may look budget-driven but works across all locations; menus have their own personality (https://noobfeed.com/reviews/gamble-with-your-friends-review).
- Casino has four relatively small floors and lacks the "dazzling lights of Las Vegas" (gaming.net).
- First-person 3D, physics-based interactive environment (store tags: First-Person, 3D, Physics, Comedy; vaporlens). Camera options: bobbing, smoothing, smoothing slider; some players report motion sickness; third person requested (noobfeed).
- Character shapes, proportions, palette, lighting, UI fonts: NOT found in text sources {unverified}. Needs a look at Steam screenshots/trailer directly.
- Goofiness sources that ARE confirmed: ragdoll hits, body parts being removed/carried, eye going black, absurd debt premise.

## 5. Emotes / physics comedy

- Store lists "many emotes and customization options"; emotes bought with tickets per KeenGamer (https://www.keengamer.com/games/gamble-with-your-friends/). Specific emote list: {unverified}.
- Ragdoll via baseball bat on teammates; body-part loss (eye blackout, mouth silenced, body = roll only); players screaming over proximity voice are repeatedly cited as the main comedy (finalweapon, noobfeed).

## 6. Praises and complaints

Aggregate of Steam review themes, weighted by mention frequency, from https://vaporlens.app/app/3892270/gamble_with_your_friends.md (paraphrased summary, not verbatim reviews).

Top 5 praises
1. Fun with friends / co-op chaos (most common)
2. Gambling mechanics and games are engaging
3. Creative strategies and systems (items, body parts, tickets)
4. Strong early game
5. Good value at about $5-8 (also: performance good, music liked)

Top 5 complaints
1. Gambling mechanics feel unfun/punishing/rigged (Blackjack most cited; some items too strong)
2. Lack of content, gets stale quickly
3. Quota system: short timer, stacks and rises steeply
4. Bugs (broken achievements, lobby crashes, a save-corrupting integer overflow at extreme money per noobfeed)
5. Timer (5-minute day) plus disconnects/performance; no meta progression (minor)

Critic scores: OpenCritic average 81 (https://opencritic.com/game/20546/gamble-with-your-friends), noobfeed 79/100, gaming.net 8, finalweapon 2.5.
