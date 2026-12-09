# Schedule 1 + GTA V/Online: mechanics research for "Lucky Rover"

Date of research: 2026-12-09. Format follows gamble-with-your-friends.md.

Research limits (read first): schedule-1.fandom.com and gta.fandom.com returned HTTP 402; Rockstar support timed out; Steam review JSON, Prima, Destructoid, Sportskeeda article bodies returned 403/405. There is no developer-run wiki that I could read. Sources actually read: the Steam store page (primary), the fan wikis schedule1wiki.org and gta.wiki / grandtheftwiki.com, and guide sites. Schedule 1 numbers come from fan guides and can differ by patch (the game is in Early Access). Anything not confirmed is marked {unverified}. No Rockstar newswire or Schedule 1 patch-notes page was read.

## A. Schedule 1

Store facts (https://store.steampowered.com/app/3164500/Schedule_I/): developer and publisher TVGS, Early Access since 24 March 2025, GBP 16.75, single-player plus online co-op. Reviews at fetch: Overwhelmingly Positive, 97% of 206,297 (last 30 days 97% of 2,669). Tags: Simulation, Crime, Co-op, Management, Open World, First-Person, Automation, Base Building, Stealth, Driving. Store text: you are a small-time dealer in the city of Hyland Point, you hire dealers and employees, buy properties, automate supply chains, and deal with law enforcement and cartel rivals. Developers say Early Access lasts about 2 years (exit expected Q4 2027) with monthly updates.

### A1. Start and tutorial flow
- After Uncle Nelson is arrested you escape in the RV to the town of Hyland Point. First task: a payphone call to Uncle Nelson, who hid three cash stashes around town (marked on the map). Sources: https://scalacube.com/blog/schedule-1/all-quests-in-schedule-1 , https://www.fdaytalk.com/schedule-1-all-quests-list/ (search summaries, not read in full).
- The starting RV holds a watering can, 2 plant pots, 2 LED grow lights, 2 suspension racks, a large storage rack and a packaging station. Answering the payphone destroys the RV and everything left in it, so players are told to empty it first (https://www.switchbladegaming.com/schedule-i/beginners-guide-2/).
- Next step: the motel manager rents your first room for $800 cash; it becomes the first grow base. A dealer-style supplier ("Albert") supplies the first seeds on credit via a dead drop. Same source.
- First money: pick up trash for cash, then the first real customer buys about 5 bags for about $200. Customers appear as map markers and need a free sample before they will buy. Same source.
- Known early bug: the "Welcome to Hyland Point" quest sometimes stalls after the stashes (Steam threads, search summary only).
- Employees unlock after a warehouse mission (Hoodlum I rank). Same beginner guide.

### A2. Co-op
- Host runs their own save: phone > Multiplayer > Host Session (Private / Friends Only / Public). Guests join by lobby code or Steam invite (https://www.switchbladegaming.com/schedule-i/multiplayer-guide-2/).
- Cap: 4 players total (host + 3 guests) per switchbladegaming and gamerblurb (https://gamerblurb.com/articles/schedule-1-how-co-op-works).
- Money: the BANK balance is shared; CASH in a player's pocket is personal until deposited (switchbladegaming; also Insider Gaming and a Steam thread per search summary). Undeposited guest cash can be lost to the crew. Gamerblurb instead says all money is shared: sources conflict. Dedicated-server hosts can choose separate or shared banks (BisectHosting help page, search summary).
- Shared: bank, product in shared storage. Host-owned: properties and vehicles (guests can use them). Guest XP/level/perks saved to the guest's own profile; unlocks, dealers and territory follow the host's progression (switchbladegaming). Gamerblurb says properties and progress are "shared": conflict.
- Giving money: no direct transfer described; you carry cash and drop it into the bank or hand over product {unverified that no trade UI exists}.
- Saves: host machine is the session; session ends when the host leaves; host save updates at disconnect, guests need no save. Employees: a Steam user reported employee assignments showing differently for host and guests {unverified, one report}.
- Reported bugs: infinite loading, desync, lost co-op saves (search summary of reviews; aggregator, {unverified}). Co-op only, no PvP (gamerblurb).

### A3. Production loop (abstract)
Source: https://www.switchbladegaming.com/schedule-i/production-guide/ (fan guide, some figures patch-dependent).
1. Base product is made at a grow or cook station from seeds/ingredients, with optional additives that set QUALITY (five tiers, from Very Low to Heavenly). Quality sets which neighbourhoods/customers will buy (e.g. lowest tier only in the starter area, top tiers in the rich areas), not the sale price.
2. Raw products have base prices by product type (examples $35, $70, $150).
3. Mixing station: you add one ingredient at a time; each ingredient adds or transforms an EFFECT. Cycle time about 60 in-game minutes per ingredient; max 8 effects. Mk1 station handles 10 units manually; Mk2 (unlocked at Peddler II) 20 units automatically, half the time.
4. Value formula: final price = base price x (1 + sum of effect multipliers). Most effects add +0.10 to +0.60; nine "bad" effects (paranoia, toxic, explosive etc.) add 0.00. Example from PC Gamer search summary: a $150 base with a combined 3.00 multiplier sold at $450 {unverified exact math}.
5. Packaging station ($100): baggie, jar, brick. Dealers only carry packaged product.
6. Automation: botanist tends plants (up to 8 pots), chemist runs up to 4 mixing stations, handler moves product on up to 5 routes, cleaner tidies.
7. Product naming: players can name each unique mix {unverified; not confirmed in any source I could read}.
8. Cost/profit example from the same guide: a $14 starter recipe sold at about $167; a 7-ingredient recipe cost about $38 and sold at about $340.

### A4. Selling
- Customers: an NPC texts you for a quantity. You deliver in person or via a dealer. First contact needs a free sample (beginner guide).
- Pricing: a "fair price" indicator is shown while dealing; small markups are accepted, large ones fail. At max affinity customers accept up to a 60% markup (beginner guide).
- Counteroffers: if the buyer wants a quantity you do not hold in that package size, you can counter by rounding up quantity and raising price, or hand over the whole jar for a small generosity bonus. Acceptance odds are NOT documented in anything I read (https://gamerblurb.com/articles/schedule-1-counter-offer-guide).
- Addiction/loyalty (abstract): each product has a dependency strength. At 33% a customer asks for night deals; at 100% they order daily. A strongly habit-forming product reaches 100% in about 5 sales; affinity (trust) maxes in about 7 deals (beginner guide).
- Curfew bonus: night deliveries pay up to +$100 (counteroffer guide).
- Regions: rank-gated (Streetrat: Northtown with 10 customers; Hoodlum: Westville; Hustler: Downtown; Enforcer: Docks). Beginner guide.
- Dealers (https://www.schedule1wiki.org/dealers): buy-in $500, $1,000, $2,000, $3,000, $4,000, $5,000 for six named dealers; each takes 20% of sales, handles up to 8 customers, can be fired without refund, managed in a phone app.

### A5. Police
Sources are guides, not wiki pages: https://www.destructoid.com/how-to-escape-the-police-in-schedule-1/ (blocked, search summary), https://gameranx.com/features/id/534022/article/schedule-1-how-to-escape-the-police/ (read), beginner guide.
- Curfew about 9pm to 5am; one Steam thread says arrested after 6pm {unverified}. Barriers/checkpoints with body searches at night (guide says 12pm-5am in-game {unverified}).
- Being spotted fills a red indicator while an officer has line of sight; full = under arrest. States escalate: Under Arrest (officers try to cuff), Wanted (tasers), Wanted Dead or Alive (firearms) (deltiasgaming search summary).
- Pat-down: police search your pockets and car; illegal items are confiscated and you get a fine; spreading items across inventory slots reportedly avoids a full seizure (search summary of a player tip).
- Consequences: fine (curfew fine about $100 in the beginner guide; scales with crimes), loss of illegal goods carried, teleport to the station. Not game over. Cannot enter your base while flagged.
- Escape: break line of sight, hide in dumpsters or alleys until the meter drains, avoid officers' radius.

### A6. Properties, employees, progression, laundering, vehicles
- Ranks: 55 tiers in 11 groups (Streetrat, Hoodlum, Peddler, Hustler, Enforcer ...); each unlocks products, areas, dealers, gear (beginner guide).
- Properties: motel room ($800), then bigger buys via a realtor (specific prices {unverified}).
- Employees: cleaner $100/day, botanist $200/day, handler $200/day, chemist $300/day; botanist hire fee $1,500 (PC Gamer / search summaries; beginner guide). Hired via a contact after the warehouse mission.
- Cash handling: dirty cash is accepted for illegal purchases; ATM deposits capped at $10,000/week, which is why laundering fronts exist (beginner guide).
- Laundering fronts (bisecthosting / destructoid search summaries): laundromat $4,000 for $2,000/day, post office $10,000 for $4,000/day, car wash $20,000 for $6,000/day, taco restaurant $50,000 for $8,000/day.
- Vehicles: an in-game vehicles list exists (https://www.schedule1wiki.org/ , /vehicles) but I did not read it {unverified details}; skateboard $75 is an early item.

### A7. Praise and complaints
- Praise: Overwhelmingly Positive at 97% (Steam page). Players say the loop is charming, worth the price, and satisfying to automate (search summaries of forum posts).
- Complaints: worker pathing/management bugs, multiplayer desync and lost saves, frame drops (search summary of Steam discussions, aggregator vaporlens.app). One April 2025 review-bomb was tied to a publisher dispute, so some negatives are not about gameplay (https://www.pcgamer.com/games/there-is-no-lawsuit-against-schedule-i-as-negative-steam-reviews-pile-up-drug-dealer-simulator-publisher-makes-a-public-plea-for-peace). Late-game repetitiveness: not confirmed by any source I read.

## B. GTA V / Online (mechanics only)

### B1. Wanted levels
Source: https://gta.wiki/w/Wanted_Level_in_GTA_V (read).
- 1 star: 1-2 cruisers, officers try to arrest at gunpoint; resisting raises to 2.
- 2 stars: shoot to kill, at least 3 cars; they fire back only if you shoot or aim.
- 3 stars: roadblocks, spike strips, vests, a helicopter.
- 4 stars: SWAT-style teams, at least 5 vehicles and 2 helicopters, they shoot without provocation.
- 5 stars: no vehicle limit, multiple roadblocks, civilian traffic nearly disappears.
- Search: no fixed radius; each officer has a vision cone; radar shows search cones when you are unseen. Stars flash while hidden, timer resets if spotted. Putting a mask or sunglasses on/off during a search can drop one star. Railways are an easy escape. Failure = arrest or death; nearby personal vehicle may be impounded.
- Pay 'n' Spray was CUT from V (https://gta.wiki/w/Pay_%27n%27_Spray). The unfinished design cost $500 / $2,000 / $5,000 / $10,000 / $30,000 for 1-5 stars. Online, Los Santos Customs can change a vehicle's look to drop the stolen status, but not while police are pursuing (https://www.grandtheftwiki.com/Wanted_Level_in_GTA_V).
- Online: call a contact (Lester) to remove the wanted level for a fee that scales with level (grandtheftwiki); cannot join a Job while wanted; stolen vehicles are recognised until their look changes; disguises can drop a star. Bribe Authorities for CEO/VIP: price sources conflict (about $15,000 for 2 stars per GameSpot vs a few hundred to a couple of thousand per CyberPost) {unverified}.

### B2. Carjacking and car theft
Source: https://gta.wiki/w/Carjacking (read).
- Each protagonist pulls the driver out with a different animation. Taxi drivers and gang members often fight back (drag you out, retake the car, start a fight); drawing a gun usually makes the driver flee, an armed one starts a shootout. In gang territory, nearby members attack.
- Locked cars: slim jim opens some quietly; with a wanted level the character smashes windows instead. Entering a road car can trigger an alarm that draws police if an officer has line of sight, usually 1 star.
- Online: stealing an NPC car has a random chance of a "bounty" text from an unknown contact (https://gta.wiki/w/Bounty).

### B3. Store robberies and ped reactions
Source: https://www.grandtheftwiki.com/Armed_Robbery_in_GTA_V (read).
- Aim a weapon at the clerk in an LTD, 24/7 or liquor store; the clerk bags the register cash and throws/drops it. Payout typically $400-$950; if you kill the clerk first about $120-$240.
- Wanted level goes to 1 when the clerk finishes, 2 when you leave. Bystanders run unless gang-affiliated. A clerk who recognises you (same outfit) may run or pull a shotgun; late shotgun pulls happen. Changing outfit prevents recognition. Online: drawing a weapon inside gives 2 stars immediately (highgroundgaming, search summary).

### B4. Money, passive mode, bounties, crews
- Cash vs bank: only cash on hand is lost on death; deposit at ATM/phone. Threshold figures conflict {unverified} (https://mein-mmo.de/en/gta-online-how-much-money-do-you-lose-when-you-die,657907 , search summary).
- Passive Mode (https://gta.wiki/w/Passive_Mode): players cannot kill or be killed by players; cops and NPCs still can. Killing a player makes it unusable for 2 minutes; manual deactivation causes a 5-minute cooldown; leaving it starts a 30-second window where you cannot use weapons. Cannot be on while a bounty is active; cannot join events/business battles.
- Bounties (https://gta.wiki/w/Bounty): placed via Lester, $2,000-$10,000, Lester keeps $1,000; target must survive 24 in-game hours (about 48 real minutes) to keep the money; claim by killing target. Unlocks at rank 10.
- Crews: Social Club groups with ranks and crew-only sessions (gta.fandom.com/wiki/Online, search summary). Giving money: older "share cash from last job" menu; one article says cash dropping was removed in 2020 {unverified}.

### B5. Interiors
- Only a small fraction of buildings can be entered, typically ammu-nation style stores, strip clubs, bars, safehouses, a few shops; the rest are shells with static non-opening doors (https://www.gtaboom.com/Why_Does_GTA_5_Have_So_Few_Interiors , search summary). Some closed doors have unused interiors behind them (tcrf.net, https://tcrf.net/Grand_Theft_Auto_V_(Windows)/Unused_Interiors). Reason for the limit is community speculation (loading/hardware/mission scope), not confirmed.
- How the fake is sold: solid exteriors, closed doors, no enter marker; interiors that exist are streamed in behind a door or marker.

## C. Synthesis for Lucky Rover (design proposals, not facts)

Design ideas below are mine, built from the findings above. Everything is renamed: fizzy potions, no real drug words.

### C1. Core loop (one sentence)
Steal or find a car, rob a building for a quick hit of cash, buy ingredients, brew a potion in the RV or a rented shed, sell it by text to NPC customers, launder or gamble the profits in the casino, and spend what is left on bigger properties, workers and better cars. Heat (wanted level) ties every step together.

Rules lifted from sources:
- From Schedule 1: shared bank + personal pocket cash, host-owned properties (browser: the lobby creator owns the world), phone as the menu, text-order customers, free sample first, effect-stack pricing (base x (1 + sum)), quality gates areas, rank unlocks, dealers take 20%, curfew night bonus, ATM deposit cap that forces laundering businesses.
- From GTA: stars, line-of-sight cones, search-and-hide, shells vs enterable buildings, clerk robbery with recognition, carjacking with fight-back chance, bounty on death/steals, passive mode, cash-on-hand lost on death.
- From Gamble With Your Friends: one shared pot, casino as the high-variance money sink, group votes on risky bets.

### C2. First 30 minutes (target)
Min 0-2: all 8 spawn at the trailer park next to a free RV. Phone shows: "Get to town." RV has a cooker, a tiny shared safe and 3 seats, plus sample fizzy potions.
Min 2-5: tutorial text: hold E to hop in the RV, drive onto the highway, a single minimap line to town. Co-driver can shoot from the roof for fun.
Min 5-8: first rule in town: a parked car with an open door. Press to steal; an alarm and a 1-star chase teach stars, line of sight and hiding (GTA wanted rules).
Min 8-12: a corner shop robbery: aim at the clerk, bag fills, 1 star then 2 on exit; recognition rule shown when a player returns the same outfit. Cash goes to pocket; deposit at an ATM to share it.
Min 12-16: buy starter ingredients; brew the first 1-ingredient fizzy potion in the RV (3 minutes); name it.
Min 16-20: first NPC customer texts; give a free sample; deliver; counteroffer pops once (round up the quantity, raise the price).
Min 20-25: dump cash at the casino: wheel/slots/roulette with a shared "high roller table" in the middle; bank vs pocket cash lesson when someone dies and loses carried cash.
Min 25-30: rank-up unlocks the second ingredient slot, a first rented shed, and the first dealer hire at a small buy-in; a night curfew bonus appears; first bounty text arrives for the carjacker.

### C3. 15 systems ranked by fun-per-effort (high to low)
1. Car theft with 1-5 star chase, line-of-sight cones and hiding (cheap AI, huge fun).
2. Shared bank + personal pocket cash with ATM deposit.
3. Casino with a few games and group betting.
4. Phone UI: texts, orders, map, bank (one UI, many features).
5. Corner-shop robbery with clerk reaction and recognition.
6. Effect-stack potion pricing (base x (1 + sum), 8-slot cap).
7. RV as home base, drivable, shared storage.
8. Rank-based unlocks of districts and ingredients.
9. NPC customers with sample, counteroffer, loyalty.
10. Bounty on players who steal or die (social drama).
11. Passive mode / safe zone in the trailer park.
12. Dealers (20% cut, 8 customers).
13. Hired workers (botanist, mixer, runner).
14. Laundering fronts to beat the weekly deposit cap.
15. Fully enterable interiors for every building (highest effort; keep most as shells, enter only shops, casino, bank).
