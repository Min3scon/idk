# Decisions (open-world build)

Newest first. Each: what, why, what else was considered. Made overnight on 2026-12-09 while Jack
slept; he was asked these in chat with these defaults.

## 0043 Police follow you indoors (GitHub #34)
- 2026-12-16: a player said going into a house shook the police for free: nobody can see you indoors, so the search just ran out while you stood there. Now if a cop saw you go into a building (or sees you inside one: a bank guard or the station's staff count), the police know you're in there: the first of the units sent after you (up to 4 cops, no tank) go to its front door; the first cop there goes in, the next waits outside the door, the next goes in (at most 2 inside a building, shared/room/wanted.ts IN_MAX). Inside they chase you round the walls and through the doorways (shared/interiors nextStep: the shortest way over the doorways), and can taser, cuff or (serious crimes) shoot you there like outside; police sight indoors is seeLine (same building, no wall between), while witnesses, curfew and robbing keep clearLine. While they know you're in there no search starts until a cop is inside looking (or a minute passes with none getting in), so waiting it out never clears the stars; the HUD says "THE COPS SAW YOU GO IN". It stays escapable: lose the cops inside out of sight and the search runs as usual; tucked in by a wardrobe, a locker, the fridge, a cupboard, the bathtub or the crates is an indoor hiding spot once they know you're in (police spot you only within 1.5 m, the search runs twice as fast). When the search runs out they give up ("Nobody in here"), walk out (a cop who can't find the way is out after 10 s), and the stars clear only once every cop is back outside. Leaving by the front door while one waits there gets you seen. Nobody saw you go in: nothing changes (an owned place still clears your stars at once, the houses rule). Police near a door stay about while a player is inside (NPCs near a building's door count as near that player). Considered: a back door in every building (changes every floor plan and needs a free street spot behind each building; parked for later) and cops waiting at the door with no time limit (a dead end with no way out).

## 0042 Aimed shots ignore what's behind your shoulder (GitHub #40)
- 2026-12-16: a player said the pistol's aim kept pointing upwards and wouldn't look away from one spot. Reproduced headless: aiming with a parking meter, post, tree or bin just behind the right shoulder sent every aimed shot about 155 degrees off the crosshair, backwards and 14-16 degrees up into that object, wherever you looked, for every gun (the launcher blew you up). The crosshair ray was cast from the over-the-shoulder camera, about 2.5 m behind the gun, so anything between the camera and you (props, parked cars, NPCs, a crewmate) became the target. Now the ray starts level with the muzzle (src/combat/aim.ts muzzleDepth) less a body's width, so someone at arm's length on the crosshair is still hit; a wall, prop or car in that strip beside your shoulder is skipped by casting again from the muzzle. The gun aims at what the ray meets, and at a person's middle rather than the edge it grazes (up close the muzzle's line only skimmed them and missed about half the time). Ruled out: recoil (it climbs 1-7 degrees and settles back level within a second for every gun), the aim pitch limits (the first nudge back leaves them) and, by reading the input code, the drag-look fallback (it only turns while a button is held, as designed). Considered: pulling the aim camera in front of obstacles instead; rejected because the shot would still start behind the gun whenever the camera had room.

## 0041 Flips fly under gravity and bounce; bigger crash bursts (GitHub #31)
- 2026-12-16: a player said flips looked "animated", not physical like GTA. A flip is still the one host-picked record of 0037 (nothing new is sent); only the pose every screen draws from it changed (shared/crash.ts flipPose). The crash throws the car up in a parabola under 12 m/s² gravity, for 0.55 s + 0.09 s per radian of the turn it makes (a roll onto the side ~0.7 s and 0.7 m up, a whole turn onto the roof ~1.4 s and ~2.9 m), so harder hits fly higher. It spins hardest as it's thrown and slows to a stop (the turn rate falls off exponentially to exactly 0 at the end, ~92% of the turn done before it first lands), then bounces twice, each keeping 45% of the speed it landed with (each bounce flies 0.45x as long and 0.2x as high). A tumble now lasts ~1.1-2.3 s (was 0.8-2.3 s); the 4 s rest and the righting are unchanged.
- 2026-12-16: crash effects scale with the hit: as a flip starts and at each touchdown, every screen within 120 m throws sparks where the body meets the road and bits of panel, trim and glass, plus a thump and camera shake, all sized by how hard that hit was (flipHitV), and a ring of 1-5 dust puffs as it is thrown and where it first lands. Plain crashes throw more sparks (up to 24), more bits (up to 10) and glass past 12 m/s; their dust is as before. (The release retest found 8 players at 640x360 lost 3-5 fps, with dips to 33, while lots of cars crashed at once: the see-through dust every screen near a crash draws was the cost, so the bounces lost their dust and the puffs got fewer and smaller; after that it ran 57.6-58.8 fps against 57.5-58.1 without #31.) All from the existing pooled instanced meshes (96 bits, 64 puffs; half the bits and counts on the low / software tier), so nothing new is drawn while nothing flies. Considered: real rigid-body physics (0037: too heavy for 8 players on school laptops) and sliding the car sideways as it rolls (the car's position belongs to its driver's sim, so a drawn-only slide would snap back).

## 0040 Cops on foot are slower than you walk, and only three close in (GitHub #32)
- 2026-12-15: a player said the police "have speed hacks". Measured first (2 and 4 stars, host and joiner screens): cops on foot really ran 4.4 m/s (SWAT 4.8) against a 4.6 walk and 6.0 sprint, so nothing cheated, but walkers could never shake them, SWAT gained on walkers, and every chasing cop came to arm's length, so a whole squad (they're solid) boxed you in. Now cops on foot chase at 4.2 m/s and SWAT at 4.4, both under the walk: walking keeps your lead and Shift-sprinting loses them. Only the 3 of a wanted player's own chasers nearest them (that can see them) close in to cuff; the rest wait 6 m back (past the 5 m taser), off the road where they can (traffic stops for anyone standing in it: a first try jammed the street and cost 30% more draw calls with 8 players). Police car speeds (0019) stay as they are: that's Jack's call. Considered: slowing cops further (then 1-2 stars stop being a chase at all) and fewer units (0019 already tuned those).

## 0039 Knocked-down bodies stop at walls (GitHub #30)
- 2026-12-15: a ragdoll (NPC shot or run over, player blasted, jumping out of the moving Rover) slides at most to 1 m short of the first wall along its push: town colliders and the dealership's walls outside, the interior's walls, furniture and outer edge inside (shared/combat/weapons.ts wallSafePush). The tumble is fixed in the world from the moment it falls, so a root that turns or is shoved meanwhile (a blasted player turning toward the blast's push) neither swings the body round nor carries it past the wall. Pinned against a wall with more room behind, the body bounces off it at half the push instead. Each screen works it out from the same static map, so nothing new is sent. Considered: full ragdoll-vs-collider physics per frame (more code and per-frame cost for the same look).

## 0038 Downed players stay out of vehicles; wasted always ends on foot (GitHub #29)
- 2026-12-15: a downed (shot, blasted, run over) or knocked-out player can't get into a car, steal a traffic car, walk into the Rover or take its wheel: the host refuses it, and on foot the game shows no prompts and ignores E / F while you're down. Being wasted takes you out of your car first, so you wake at the hospital on foot on every screen (it used to leave you in the driver's seat where the car was). Considered: letting downed players ride as passengers (GTA doesn't; a crewmate's revive is the way back up).

## 0037 Crashes dent, smoke and flip cars, the same on every screen (ticket Z24, GitHub #28)
- 2026-12-10: the host owns crash damage. A crash report carries the side it hit (nose / tail / either flank, from where the hit landed on the car) and the hit's flip speed; the host adds a dent to that side (0..1, 3x the health share it took) and may start a flip. Dents and the flip ride in the car's state (CarState.dents / flip), so a late joiner and a host reload get them too, and a repair (the phone mechanic, a Rover respawn) clears them. Health still drives smoke: grey under 50%, dark under 25%, flames near the end.
- 2026-12-10: a flip is one host-picked record (start time, roll or end-over-end, direction, whole turns, lands on wheels / side / roof, when it rights itself); every screen computes the pose from it and the shared clock, so a tumble costs nothing per snapshot. Light cars flip at a lower speed (12.5 m/s for a 1200 kg car, scaled by the cube root of mass); nose and tail hits need 1.35x more. The flip speed is capped by the closing speed, so nosing a parked heavy car never launches you. The Rover dents and smokes but never flips.
- 2026-12-10: a car on its side or roof rights itself after 4 s (20 s after a host reload, so the crew finds it as it was), or anyone in it or beside it pushes it back (Space in the car, F / E on foot, as the prompt shows). Nobody can get into a car that is lying down. Riders stay in their seats and tumble with it; the chase camera follows only position and heading, so it stays level.
- 2026-12-10: the driver who hits an unmanned networked car (a parked or police car) reports the ram for it (car_ram, checked by the host: the reporter drives a car touching it). Host traffic cars get a dent level and side in their snapshot flags from players' knocks; it is not saved (traffic is re-rolled on a reload). Considered: per-snapshot body angles (more bandwidth, jittery) and real rigid-body physics (too heavy for 8 players on school laptops).

## 0036 Bug hunt fixes that change a rule (ticket Z22)
- 2026-12-10: The House counts as indoors for the curfew: nobody on the casino floor is stopped, warned or fined at night (it said "Indoors is safe" and still fined players at the tables). A blackjack hand left mid-round still settles to the player who played it (it paid no one). Considered: refunding the stake on leaving (blackjack has no surrender; the hand plays out as stood).

## 0035 The story is optional GTA Online style jobs (ticket Z21, docs/spec/story.md)
- 2026-12-11: every story mission is a job a player chooses to start (phone > Story > Start job); nothing story-related starts by itself (no scene, goal panel, GPS pin, Fortune Bay arrow or reason text). The leader's crewmates get one invite toast and can join (phone > Story) or keep free-roaming; a new job unlocking is one small toast. Jack picked this after real multiplayer play. Considered: keeping the "more than half the crew at the spot" auto start (it pulled free roamers into scenes), a world marker with E (skipped: most job spots move, the phone is GTA's way too).
- 2026-12-11: only the job crew's doings count (crew-state polls still do), only they get its lines, scene and skip vote, and everyone in the job is paid when it's done: $400 / $800 / $1,200 / $2,000 / $2,000 per job by chapter (a chapter's jobs = about an hour of potion selling then), +10% each with crewmates (CO1's bonus). Quitting keeps progress; a reload stays in the job; a host reload drops the running job, not its progress.
- 2026-12-11: nothing is gated by a chapter any more: table limits and the high-limit room were the gates (Z20 removed them; the rope opens to $50,000 cash in any chapter), the Fortune Bay arrow only shows in the city job. Homes, the RV lab, cars, dealers and the city never were.

## 0034 A real casino: house odds, table maxes, no story limits; GTA house locks (ticket Z20)
- 2026-12-11: no chapter bet limits (ST1/Z9 $25/$50/$250/$1,000 are gone; playtesters hated them). Each table has a fixed max like a real casino (shared/layout.ts tableMax): $1,000 a hand/spin/race on the floor (blackjack, roulette per spin, Casino Hold'em ante, horses, every machine, Rocket Rover, the big wheel), $100 a slots spin, the high-limit room $1,000-$50,000. Panels say "Max $X". The velvet rope opens to anyone with $50,000 cash on them in any chapter; Nana's VIP pass still lets the crew in from chapter 5 (the ch5 mission needs it).
- 2026-12-11: house locks (GTA Online): the owner sets the door to Just me / Crew (default) / Everyone in the home's panel (host message home_lock, from anywhere, so a phone app can use it later); the host refuses everyone but the owner at the door under Just me ("Locked. Ann keeps the house to themselves"); saved with the run. One room is one crew (GLOSSARY), so Crew and Everyone let the same players in today; bought cars already work for the whole crew, so no car lock. Considered: kicking guests out when the lock changes (GTA doesn't).
- 2026-12-11: every game returns less than it takes, measured by simulating 1,000,000 rounds through the host logic (shared/tables/odds.test.ts): blackjack ~99% (3:2, S17, 6 decks, no splits), roulette 97.3% (single zero), slots ~93% with the jackpot, horses ~85% (15% track take), Casino Hold'em ~98% (real ante table, house-banked: no rake), machines and room games 94-97.5%. Fixed: slots paid 108% (the $25k jackpot seed at 1/2500 alone returned ~13%: now $10k seed, 1/10,000, 1% of bets, one cherry 0.4x), Casino Hold'em paid 100.5% (flush 3:1, quads 20:1, SF 50:1: now 2:1, 10:1, 20:1, ante paid by the table when the dealer doesn't qualify), horses took 8%, machines rounded payouts to the nearest dollar (now down). Casino events (Happy Hour etc.) still boost payouts while they run: a short promo, not the odds.

## 0033 Last leftovers (ticket Z17)
- 2026-12-11: windows 420 px tall or less (640x360 school laptops) get their own compact layouts: Pause is the full-height right panel with no logo, Settings has one tab row with SEND FEEDBACK and DONE on one row, the feedback box puts its two questions side by side, the phone is taller with five apps a row, and riding in the Rover hides the hotbar and the goal hint line.
- 2026-12-11: on foot, a crewmate within 1.2 m of the camera's line to your chest (between the lens and you, beside you, or at the lens) fades out over 0.2 s; past you they stay. The camera itself is not moved. Considered: pitching the camera up (it rose above the Rover's awning).
- 2026-12-11: the feed's top follows the goal card's bottom, whatever its height (hud.ts sets --goal-b); a feed line cut by it hides whole.
- 2026-12-11: no mugging at gunpoint inside a shop interior (diners and bars too); the gun there is for the till.

## 0032 Camera under roofs, prompt keys, press feedback (ticket Z16)
- 2026-12-11: overheads (petrol canopy, awnings, porch and pitched roofs, balconies, fire escapes, porticos, casino and dealership door canopies, the bus stop roof, crane boom) are camera boxes hit from any side; a boom that goes in under one keeps only the rise that passes under it, so the camera dips under the canopy (GTA) on foot and in every car instead of rising through or being pulled in. Considered: pulling in along the boom (shortens the view a lot under a 5 m canopy).
- 2026-12-11: prompts name the key as bound (Settings > Controls), never a hard-coded letter; the car key is F everywhere with E working too.
- 2026-12-11: a press that waits on the host answers at once on the presser's screen (car enter/exit hides the prompt until the seat changes, leaving a building plays the door act); the host still decides.

## 0031 Q7 leftovers (ticket Z15)
- 2026-12-11: traffic never runs over a player standing still: drivers look for players as far ahead as reacting and braking takes at their speed, an angry driver honks longer then goes round (nobody "shoves through" a person), and the 500 ms reaction only applies to someone moving into the road (stepping out in front of a car still gets you hit).
- 2026-12-11: host crash: a client whose host is silent 4 s checks the WebRTC link and asks the matchmaking server whether the room id is still held; a crashed host is dropped then, a hung one keeps the 20 s grace. A second welcome on the same connection (host move, reconnect) shows no newcomer card, recap or Sal line; only the page's first welcome does (a new joiner or the reloader).
- 2026-12-11: after a host move everyone goes back to exactly where they were (from the live snapshots, in the Rover or out), not their home, the line-up or the save's spot.
- 2026-12-11: E anywhere beside the parked Rover walks you in; E never takes its wheel (F does).
- 2026-12-11: first person in the Rover hides crewmates within 1.6 m of the lens; on foot, a crewmate within 2 m of the camera and nearer to it than you is hidden that frame (stepping out of the Rover with the whole crew). Considered: pitching the exit camera up (it rose above the awning and showed its roof).
- 2026-12-11: stars set by the debug cheat pay no getaway bonus.
- 2026-12-11: a curfew cop stopping a car walks up beside its cab, a step back, on his own side; while that stop is live (the pull-over grace too) a car hitting him is no crime and he jumps clear. Driving off is still the pull-over warning, then the two-star run.
- 2026-12-11: Rover keys answer on the frame you press them. Door in/out is predicted on the client (the host still decides: its rv_door confirms or corrects, no answer in 1.5 s undoes it); taking or leaving the wheel needs the host to seat you, so the screen dips at once and the new view arrives under the fade. Considered: predicting the wheel too (it means faking the car's driver in the mirrored state; a stale snapshot would flip it back).
- 2026-12-11: at the Rover's wheel E and F both stand you up and the prompt shows E; rolling, the van brakes itself to a stop first ("Stop and stand up"), since the host still refuses a stand-up above 2 m/s. The first-person eye in the cabin is capped under the roof (and the over-cab bunk), in the van's body frame.

## 0030 Q6 playtest fixes (ticket Z14)
- 2026-12-11: a story mission never waits for something the crew already did before it started: whatever can't simply be done again is polled from the room's state (a dealer hired, the stash raided today, the debt already at $0, a home, lab gear, a mixed recipe, the cauldron), with one test per case.
- 2026-12-11: street selling keeps the cop veto (any cop or soldier within 25 m), but it is said: the calm ones name the officer, the Offer prompt adds "(cop nearby: no sale)". A building door no longer turns Offer into "Talk to" when you're looking at the stranger.
- 2026-12-11: looking at a crewmate (within ~60 degrees), Give beats the car behind them; F is still the car key.
- 2026-12-11: a street mugging is 1 star, 2 at most (a till robbery stays 2 at once); the aim camera sits 0.95 m right at 1.9 m so your own head stays out of the way.
- 2026-12-11: an emptied till is remembered by every client for the day (no Rob prompt, no aim hold-up); the host answers a late try with one "empty" event, not an error.
- 2026-12-11: street NPC names are unique within 150 m (story cast excepted); the new-version banner leaves after 20 s or with its X.

## 0029 Q4/Q5 playtest logic (ticket Z11)
- 2026-12-11: a player's knockout ends in one place (ScuffleModule.wake, which tells every client); busted, wasted and time-up all go through it.
- 2026-12-11: riding in the walk-in Rover counts as inside a vehicle (inVehicle()): no run-overs, punches, shots, tasers, cuffs or curfew stops reach riders.
- 2026-12-11: a player keeps their id across a host reload or a rejoin (by player key, like their money).
- 2026-12-11: ch1's finale zone is Fortune Park's block plus the roads round it, not a radius round its middle; the Fortune Bay banner stays up until chapter 2.
- 2026-12-11: curfew: nobody is stopped in a car; someone stopped on foot who drives off gets 4 s to pull over. Potions found at a stop are a choice (stay put: a fine and they're kept; E: a bribe and you keep them; run: stars), not a star and an arrest; a weapon is still a star. 3 minutes' grace after the precinct or the hospital lets you out. Considered: no stops at all at night (curfew stops being a threat).
- 2026-12-11: the arrest fine is 10% of your cash a star, at most 30%; Sal's 06:00 collection never takes a player's last $100 (the shortfall is the usual late fee).
- 2026-12-11: the police send each wanted player their own star level's units, taken in turns, at most 8 in all (3 on low caps), and each unit chases the player it was sent for (GTA). Considered: one pool chasing the most wanted (two wanted players walked off unchased).
- 2026-12-11: city customer orders and casino event news wait while the crew is out in the desert.
- 2026-12-11: E: walking casino staff never take E within 2 m of a table's reach, the police aren't a talk target while you're wanted, and nobody is while you're knocked out.
- 2026-12-11: every knock-down and WASTED names what did it ("a passing car", "Officer X's pistol"), on the feed, the card and the wallet line.

## 0028 Q4 UI fixes (ticket Z12)
- 2026-12-11: standing inside the Rover is first person (your own body hidden, crewmates within 1 m hidden); sitting keeps the third-person cab view. Considered: an over-the-shoulder boom (the cab is too narrow, your head still filled the frame).
- 2026-12-11: only F takes the Rover's wheel; E on the wheel spot does nothing, so "get out" and "take the wheel" never mix. Two players can't share the wheel spot (the later one is pushed aside).
- 2026-12-11: speech bubbles, emotes and name tags are capped in screen size and kept inside a safe area (10 px sides, 100 px under the top HUD) by a per-draw sprite clamp (src/avatar/screen-clamp.ts); name tags fade by distance to the tag, not the feet.
- 2026-12-11: the in-game feedback box offers "Send on GitHub" (issue form prefilled by URL) and "Copy text" only: nothing is sent anywhere else. A no-login form needs Jack.
- 2026-12-11: the game keeps running behind Pause; being hurt there shows a red line over the menu instead of pausing the game. The phone and big map never open over Pause.
- 2026-12-11: the HUD stays the top layer, but any HUD zone that would draw over an open panel hides until it closes (src/hud/hud.ts); short windows get a smaller minimap. Considered: drawing panels above the HUD (they'd cover the money and minimap the deals need, and every panel's z-index would change).
- 2026-12-11: story scenes and the opening film hide the game HUD; the city is not drawn under the opaque opening card.

## 0027 Ghost players and draw cost (ticket Z13)
- 2026-12-11: P2P keepalive: host and clients ping each other every 2 s and drop a channel silent for 10 s (src/net/p2p.ts keepAlive); a closing page sends "bye" so the drop is instant. A dropped player's slot frees at once (Room only counts connected players); a reload within 60 s gets the same player and spot, later the wallet comes back by player key. A client whose host goes silent takes the normal host-migration path. Considered: watching the WebRTC ICE state (PeerJS-only, and a hung tab keeps its ICE alive).
- 2026-12-11: a full room shows a player card "This crew is full (8/8)" with Try again and Back; the join screen never shows developer wording (npm, server).
- 2026-12-11: town prop pools stay one InstancedMesh per kind, but chunks hold their instances per 32 m cell and only cells in view (box grown by their biggest instance) or within 8 m of the camera are packed into the buffer; FOR SALE signs are culled one by one. Considered: one InstancedMesh per chunk and kind (hundreds more draw calls), BatchedMesh (needs the kit shader hooks redone).
- 2026-12-11: the casino is drawn from outside only through its door: every casino-set mesh wholly inside the shell (and *-static merged meshes) is on the inside layer, and from the street a portal frustum through the door opening hides the ones it can't frame; NPC avatars inside the shell follow the same test. Anything new placed inside the shell must be enclosed by town-exterior.ts's walls and roof.

## 0026 Leftovers round 2 (ticket Z10)
- 2026-12-11: backed against a wall on foot, the camera swings along the wall to the side with more room instead of rising over your head and looking straight down (that stays only for a corner with no room either way). Considered: a shorter boom plus hiding your own body (a first-person view in a third-person game).
- 2026-12-11: a seated NPC gambler never stands up to cheer or slump (there is no seated version of those anims); their line, the show-off line and the high five carry the reaction.
- 2026-12-11: one card for a late joiner: when the story shows "Previously on House Money", CO1's catch-up lines (who's here, crew bank, debt, Z/B) go on it instead of a second card.
- 2026-12-11: no clouds over the title and lobby (the golden-hour orbit only ever caught one puff, cut by the frame top).

## 0025 NPC gamblers at the casino tables (ticket CAS2, shared/room/gamblers.ts)

- 2026-12-10: NPC gamblers sit in the same table games as players (blackjack, roulette, Casino Hold'em, the horse counter, one slot machine) with the same rules and the chapter's table limits, from their own bankroll: their stakes and winnings never touch the crew's cash, and their win/loss lines stay off the feed. Five personalities (bold, luck, chatty, sore) set bet size and table talk; poker NPCs call a pair or ace/king high and bluff now and then. They leave broke or after 6-15 hands and are replaced (walking in from the door, or walking over from another table). (Z20, 0034: table maxes, not chapter limits.)
- 2026-12-10: NPCs always leave seats for players: a table with several seats keeps one free plus one for every player standing near it, a slot machine goes to any player who walks up, and a player who presses E at a full table gets the seat of the NPC with the smallest stack (after the hand in blackjack/poker). The high-limit room gets NPCs only from chapter 4 (the room's $1,000 minimum is over the earlier limits). (Z20: the high-limit room has NPCs in every chapter now.)
- 2026-12-10: casino floor budget: the static rail birds are gone; 13 gamblers, 3 watchers (stroll between busy tables, hurry over to a big win or a heater and cheer) and 2 waiters with drinks replace them, so The House holds the same ~25 networked people and clients keep their avatar caps (8 on the software tier). Considered: instanced blob crowds for far gamblers (a second look for the same people; not needed at this count).

## 0024 Leftover polish (ticket Z9)
- 2026-12-11: casino panels show the chapter's table limit (shared/story.ts maxBet): chips over it are disabled and every bet is clamped to it, so no bet bounces off the host's "Table limit" error. Considered: bigger chips with a toast (that was the bug). (Z20, 0034: the table max, not the chapter.)
- 2026-12-11: E on a crewmate gives ONE of what you hold (ammo: the stack); press again for more. Considered: an amount picker (more UI than it's worth).
- 2026-12-11: going broke is a 3 s red pulse, not a red screen edge that stays on (Sal's 06:00 collection leaves everyone broke every morning). The loud music still follows being broke.
- 2026-12-11: Leave table closes the table panel (watching is only for a full table), and Escape closes an open board (the brew station) before it can open Pause.

## 0023 Potion strength and side effects (ticket EMP2)

- 2026-12-10: strength 1-5 (Tickly, Zingy, Wonky, Bonkers, Gorilla Grog) = floor(1 + 0.75 x quality + 0.5 per extra effect + 0.5 x kick), kick: zoomies/dragon/floaty/rainbow 1, toast/moonwalk/glowing 0.5; capped at quality + 2; Legendary is always 5. Shown as fizz bubbles (●●●○○ Wonky) on the bottle tooltip, the brew preview ("Fizz: 2 to 4"), the street offer and deal buttons. No skulls.
- 2026-12-10: twelve made-up side effects, unlocked by strength and brought on by the bottle's effects: Cherry Peepers (red eyes, no blood), Giggle Loop, Swamp Brow (sweat drops), Eyelid Disco (twitch), Jelly Fingers (aim sway for players), Noodle Legs (stumble), Spin Cycle (the drinker's screen sways; reduce-motion calms it), Word Soup (jumbled speech bubbles), Rattlebones (jitters), Snack Goblin (food heals double; NPCs walk to the nearest diner), The Copper Creeps (fake siren and cop lights only the drinker sees), Knuckle Dragger (the brute). Every strength has a floor so stronger always looks worse; at most 2/3/4/6/6 at once, wildest first.
- 2026-12-10: durations 20/25/32/40/45 s by strength; strength 3+ then crashes (sleepy droop, low jump) for 12/16/24 s, the brute's crash is a big flop.
- 2026-12-10: strength 5 is always the Knuckle Dragger: bulked hunched torso, small head, long arms hanging to the ground, gorilla walk, grunts, stomps shake the drinker's camera. Punches do double (2 hits, double health damage, 1.8x knockback), shoves throw players and NPCs flat (NPCs always flee). Pose offsets on existing bones only, shared drop material; the software tier skips the sweat drops.
- 2026-12-10: overdoing it: each bottle adds its strength to a dose that fades a point every 20 s; each 3 points still in you lift the next bottle a tier; past 9 you pass out for 12 s (cartoon stars, PASSED OUT, no damage, no death) and wake with a 15 s headache wobble. Not while driving, carried, carrying or in a challenge.
- 2026-12-10: street buyers: shady and brave strangers are fans (keener, pay up to +36% at strength 5); anyone else may refuse strength 4+ (30%/60%: "That bottle is SMOKING. No way."). Buyers who drink a strong one hulk out too.
- 2026-12-10: a (re)joining client sends potion_sync and the host replays live potions to it. Considered a welcome field, but the first welcome is rebuilt client-side from net.state, so module fields never reach the systems.

## 0022 Anti-cheat: the host trusts no joiner (ticket AC1, attack tests in shared/room/anticheat.test.ts)
- 2026-12-11: the P2P host's browser runs the room, so a host can always cheat its own game (edit memory, its save). Everyone else is closed: every ClientMsg handler checks amounts (whole, positive, capped by what you have), range to the ATM/shop/table/NPC, ownership of items, cooldowns, and the host decides hits.
- 2026-12-11: debug cheats (__ll.give, stars, story, teleport) keep working on the live site for the host of a room or solo (?debug=1 on the host page); the host refuses them from joiners, even joiners with ?debug=1. Read-only __ll helpers stay for everyone.
- 2026-12-11: movement (on foot and cars) spends a distance credit that refills at top speed and holds 3 s of it: jitter and bursts pass, message spam can't beat top speed, standing still banks no teleport. Cars are capped at their own model's top speed +25%. Refused moves count a strike and snap you back.
- 2026-12-11: run-overs use the speed the host measured; gun hits on NPCs get the same range and line-of-fire check as players; pickpocket stops must keep the player's usual lag (+-120 ms, the client still times its own arrow).
- 2026-12-11: a joiner's money, items and homes come from the host's save (by a hash of their player key), never from the joiner's browser; the host can edit its own save (same rule as above).
- 2026-12-11: player text (names, chat, potion names) has `<` `>` turned into look-alike quotes on the host, and the client escapes or uses textContent wherever player text is shown.
- 2026-12-11: accepted limits: the potion stir score and challenge scores are client-reported (clamped 0..1, challenges also capped by the path the host saw); casino staff gags (punch/grab, no damage or money) have no host positions.

## 0021 Co-op is really a thing: pings, emotes, crew bonus, help up, joining the crew (ticket CO1)
- 2026-12-10: pings (Apex/Fortnite style): Z or middle mouse marks what's near the camera's line (a person within ~3 degrees or 0.8 m: "Cop!", "Customer", "Target"; a car; a shop's lot by name; else "Here"). Everyone sees the label, who pinged and the distance on screen (clamped to the edge when off screen) and a pin on the minimap for 9 s; one live ping per player, 0.4 s apart, within 260 m. Host: shared/room/crew.ts.
- 2026-12-10: B opens the crew wheel: 8 body emotes, a high five and 6 quick lines (chat). Body emotes are seen by everyone now (phone selfie poses too: group photos). A high five needs two crewmates within 4 m pressing it within 2.5 s: both cheer, a feed line names them.
- 2026-12-10: crew bonus: a street potion sale, a pinch of cash, a mugging or a till robbery with crewmates within 15 m pays the earner +10% and up to 3 of those crewmates a 10% lookout cut each (new money, nobody's share taken). Shown as a toast to each. Considered: splitting the earner's money (feels like a tax), bigger bonuses (makes solo play feel punished).
- 2026-12-10: E by a knocked-out or tased crewmate helps them up at once (a shot-down one is still combat's hold-E revive); the cuff timer then needs the full 2.5 s again.
- 2026-12-10: mid-run joiners land beside the host (or another crewmate) when nobody is within 60 m of the Rover, inside the Rover when someone is at its wheel, else at the Rover's line-up; someone who drops while riding in the Rover is put back inside it on reconnect; anyone else reconnects where they were. A catch-up card shows who's here, the crew bank, the debt and the Z / B keys.
- 2026-12-10: crewmates' name tags fade out within 4.5 m of the camera (they filled the screen when the crew crowded round).
- Not done: police / NPC scaling by crew size, a crew stash in the Rover, a brew-bottle-sell chain bonus, bonuses on ST1's mission `role`s.

## 0020 The story: chapters, crew jobs, never mandatory (ticket ST1, docs/spec/story.md)
- 2026-12-10: one story per crew, run by the host (shared/room/story.ts, data in shared/story.ts), saved with the run; `chapter` is in the room state. Chapter gating owns only the table limits ($25/$50/$250/$1,000/none) and the high-limit room (closed before ch4, $50,000 cash in ch4, open from ch5). Nothing else is ever locked. (Z20, 0034: the casino has no chapter limits now; only Nana's VIP pass is left.)
- 2026-12-10: the story is the expected path, never mandatory (Jack: "like GTA or Schedule 1"): missions wait, no forced police tip-off, chapter scenes wait until most of the crew meets at the chapter's spot or votes to watch; the goal panel and pin can be untracked in phone > Story.
- 2026-12-10: crew jobs (Jack: co-op must be "really a thing"): a mission can have `parts` with a `role` (seller, driver, brewer, buyer, muscle, high roller) done at the same time by different players; counts scale with crew size; the done line names who did a part. CO1 can hang pings and teamwork bonuses on `role`.
- 2026-12-10: a game day is 40 real minutes (was 24); reaching Fortune Bay after 16:00 sleeps the crew to 08:00, so the city starts in daylight. Old saves with dayMinutes 24 load as 40 (settings allow 20/40/60).
- 2026-12-10: avatar glasses sit at the eye style's height (the kit's glasses were modelled for one eye height).
- 2026-12-11: (found in ST1's 4-player run) P2P messages over 2500 chars go as ordered parts: PeerJS's JSON channel errors at 16,300 bytes, which dropped players 3+ (a joiner's first snapshot of a busy street is ~21 KB). A channel error now also closes it, so the far side reconnects instead of staying "online" to nobody.

## 0019 Police that are fun to run from (ticket POL4, Jack's class playtest + Q3 #3, #9, #16)
- 2026-12-10: cops never stand in a player: every police NPC on foot is pushed out to 1.1 m of any player each tick, chasing cops take fanned-out slots in front of you and walk round you, cop cars brake for anyone on foot within 7 m ahead, cops get out of cars on a clear side. Measured: 3-minute 3-star two-player chase, closest cop 0.73 m (was 0.37 m).
- 2026-12-10: arrests are telegraphed: cuffing needs a cop standing within 1.6 m for 2.5 s, after a shout and a "BEING CUFFED! RUN!" HUD line; from 2 stars a cop within 5 m shouts "Taser!" and aims 1.2 s before the zap (2.2 s stun, then a 0.9 s cuff if a cop reaches you). Never shooting downed players and arrest-not-kill (C3) stay.
- 2026-12-10: standing next to a wanted crewmate gives no stars; riding in their car does, and you're told. Police go after the most-wanted player within 60 m (a friend can play decoy).
- 2026-12-10: GTA IV search circle (20 + 15 x stars m) round where they last saw you, on the minimap with each cop's view cone; outside it the search runs twice as fast. Searching cops see in a 120 degree cone (or 8 m all round) and need 0.7 s to react; chasing cops see all round.
- 2026-12-10: fewer, smarter cops: 1 cruiser at 1 star, 2 at 2-3, then SWAT; one new unit per 4 s, spawned 100+ m away out of every player's sight; every other unit cuts you off where you're heading. Cruisers chase at 80% of their VEH3 top speed at 1-2 stars and flat out (34 m/s) from 3. So 1-2 stars are escapable on foot, 3+ want a car or a hiding spot.
- 2026-12-16 (GitHub #32 follow-up): 80% of a cruiser is 27 m/s, faster than every starter car (sedan 21, hatchback and van 19.5), so no driving could lose a 1-2 star chase. Now 1-2 star cruisers chase at no more than 90% of a sedan's top speed (18.9 m/s, shared/room/wanted.ts LOW_CHASE and chaseTop), so a starter car driven well gets away; 3+ stars stay flat out, searching stays at 55%. Considered 95% (20 m/s): faster than the hatchback and the van, which then couldn't escape. Recheck this if starter car speeds change. Also: a cruiser that rams you no longer counts as you running over the cops sitting in it (that jumped a 2-star chase to 5 stars at the first bump; shared/room/cars.ts runOver skips NPCs at the wheel).
- 2026-12-10: busted = a fine of 30% of the cash on you (banks are safe), the police keep potions and valuables you carry (weapons, food and the rest stay); you're let out side by side on the station steps facing the street. The card says the fine and what they kept.
- 2026-12-10: police wear navy caps (LookColors.hat paints a hat). The radio names the street and your clothes or car, and says when a cruiser is stolen. Curfew stops walk up in front of you; potions clinking near a cop mean a stop and pat-down, never an instant star.

## 0018 Street robbing: pickpocketing, mugging, looting the knocked out (ticket ROB1, Jack's class playtest)

- 2026-12-10: pickpocketing is Schedule 1's: hold C to sneak (tiptoe crouch, 45% speed, anim "sneak" seen by everyone; C was the unused look-behind key, now unbound), get within 1.6 m behind a calm stranger (or a cop), E. A bar shows one green zone per pocket item (cash, food, herbs, "Somebody's phone" $70, rare gold watch); rarer things get narrower zones (14/11/8%), cops -2%, a stranger chatting to a crewmate +5% (the crew distraction bonus). Space/E/click on a zone takes it; a miss means they felt it: glare and storm off, phone the police while facing you (3 s; knock them out or scare them to stop it) or square up for 6 s. Cops always call it in. Each grab a cop (12 m, 8 at night) or a bystander (7 m, 4 at night, 35%) facing you can spot it and phone it in. One thief per stranger at a time. The arrow is timed on the thief's screen; the host clamps the stop into a 600 ms lag window (shortcut, documented in the module).
- 2026-12-10: mugging stays (GTA's, not in Schedule 1): aim a weapon at a stranger within 8 m. They comply (hands up, throw their cash and any phone at your feet as pickups for anyone to grab), run, scream, fight back, or draw if armed. It's a "rob" crime through the wanted API; the victim phones once you're 5 m+ away (wanted's hold-up rule). Mugging someone you already robbed dry just makes them cower.
- 2026-12-10: knocked-out strangers (punches) sleep 20 s on the street (was 7) and their pockets can be searched (E): everything spills as pickups around them; a "pickpocket" crime for witnesses. They wake up angry: if you're still in sight within 25 m, brave/grumpy ones fight, the rest phone the police.
- 2026-12-10: a robbed or hurt stranger remembers you for 4 min: refuses your potions ("From YOU?") and phones the police if they spot you again within 14 m. New crime "pickpocket" (100 heat, 2 stars max). Keys/clues loot is not in: no item for it yet (ST1 can add one).
- 2026-12-10: story hooks for ST1: `RobbingModule.hooks.onEvent(e)` (chain the previous handler) gets `pinch {by, npc, loot, first}`, `caught {by, npc, outcome}`, `mug {by, npc, cash, first}` (fires when a held-up stranger hands over), `search {by, npc, first}`; `stats {pinches, mugs, searches}` is saved with the run.

## 0017 The walk-in Rover and multiplayer cameras (ticket RV3, Jack's class playtest)

- 2026-12-10: the Lucky Rover is walked into, not sat in: no passenger seats. Crew inside stand and walk in the van's own frame (Player.aboard {x, z, ry} car-local; clients send rv_move, the host checks speed and walls and keeps the world spot at the van; snapshots carry aboard players car-local with rv: 1, drawn on the van's rolling body), so nobody slides or lags behind while it drives. Considered: the old separate Rover room (a realm far away) - gone; teleporting into a room broke the camera, the minimap and riding together.
- 2026-12-10: the door is the side door (rv.glb has no back door): E or walking into it when the van is under 2 m/s; jumping out is always allowed, a small tumble above 4 m/s, never damage. The wheel: E (or F) at the front of the aisle takes it, F stands you up into the cabin behind it (stop first). The front passenger seat is a look out of the windscreen (E to sit, E to stand).
- 2026-12-10: the awning and camp come out only after the van has stood parked with nobody at the wheel for 8 s (out at the start of a run), and roll up the moment someone takes the wheel; the side door is shut above 2 m/s.
- 2026-12-10: cab riders sit at y 0.45 (faces show in the windscreen from outside); the cabin's over-cab bunk is squashed up to clear their heads; one steering wheel (VEH3's turnWheel).
- 2026-12-10: cameras never show through walls: the outdoor boom stops 0.45 m off building boxes (the near plane's corners), also when you hug the wall; props that stick out at lens height (lamp heads, street-sign blades, tree canopies, palms, rocks, umbrellas) are upright cylinders over a height band; parked cars and crewmates stop it too; with no room behind you it rises over your head. Inside the Rover a tight over-shoulder boom runs down the aisle. Seated at a table the camera looks past the middle of the table over your head.

## 0016 Cars: smooth, faster, stealable police cars (ticket VEH3, Jack's class playtest)
- 2026-12-10: other players' cars are drawn 230 ms behind (was 130) from samples stamped with when the driver's car was there (driver clock + the smallest lag the host has seen); drivers send 20 Hz (was 12). Measured jitter seen by the other player fell about 10x (mean 37-40 mm -> 3.5 mm per frame). Considered: keep stamping with the snapshot time (that was the jerk), extrapolate more (overshoots on turns).
- 2026-12-10: every car ~30% more top speed and accel (#27: Zoomer GT 39 m/s), brakes at least 14 m/s2, reverse at full accel to 45% of top; the Rover only +15% and 6000 kg. Police AI keeps its own 24 m/s cap (POL4 decides chase speed).
- 2026-12-10: crashes count 40% of their energy as damage and one report takes at most 30% (a 13 m/s wall hit dents a sedan by ~11%); a burning car blows after 6 s (was 4).
- 2026-12-10: police cars can be taken: a parked or roadblock cruiser, or one whose cop is at the wheel once it's under 4 m/s (the cop is pulled out). It becomes a stolen world car and a carjack the police see at once; H switches its siren and light bar for everyone (other cars still honk on H).
- 2026-12-10: cars drive through posts thinner than 0.25 m radius (street signs, meters) instead of stopping dead; they don't fall over yet.
- 2026-12-10: riders stay full size (Jack's earlier rule) and sink under low roofs; a dark underbody box between the wheels hides the hips and feet that showed below the sills.

## 0015 Potions are the main game: street selling, mixing, the empire (ticket EMP1, Jack's class playtest)
- 2026-12-10: any stranger on the street can be offered the potion in your hand (E): a price or a free sample. They buy, haggle once (down to what they'd pay), refuse, are broke, call you weird, or (cops/army within 25 m, jumpy tempers) threaten to call the police, which gives light heat. Pay by temper (grumpy x0.8 .. shady x1.25), keenness 30-90% (+30% for a sample), richer districts +10% each, better quality +8% a tier. One answer per stranger for 90 s.
- 2026-12-10: buyers drink on the spot: everyone sees the drink anim, then 1.3 s later the effect on the stranger for 30 s (eyes red/spiral/glowing, tiny/big head, tint or rainbow, float, bounce, wobble, shiver, moonwalk, sparkles, a line). Players who drink show the same look to the crew. The tint shows on the skinned kit characters only (procedural fallback avatars keep their colour).
- 2026-12-10: a happy buyer (or sampler) can become a regular with their own face and name (phone contact who texts orders) if their district is open at the crew's rank. Old regulars stay where they were.
- 2026-12-10: rep: 1 per $10 of a sale (street, delivery or dealer, at least 1), 1 per free sample, 10 per new recipe. Ranks: Fizz Kid 0 (1 district), Corner Brewer 60 (2 districts, 1 dealer), Potion Peddler 200 (3, 1, lab helper), Bottle Boss 500 (4, 2), Fizz Baron 1000 (6, 3), Brew Tycoon 2000 (8, 4). Rank-ups are a crew-wide feed line.
- 2026-12-10: mixing: up to 8 mix-ins in order (the old I2 effect rules and shop stock stay). Quality Flat/Fine/Good/Great/Legendary = 2 tiers from the stir + 1 for 2+ home lab pieces (2 for 4+) + 1 for a premium mix-in (value $18+: moon salt, cosmic dust, ghost pepper), capped. Regulars have a standard (0-2, pickier uptown): below it they pay 60%, each tier above +15%.
- 2026-12-10: every recipe has one auto name built from its last effect, last mix-in and base ("Zoomy Thunder Fizz"), so the whole crew calls it the same; you can still name a batch. A recipe the crew hasn't made before is a discovery (crew feed, +10 rep). The crew recipe book keeps 30 with effects and who found it.
- 2026-12-10: bottle colour (6 swatches) is cosmetic; fancy bottles cost $3 each and add 15% to the value.
- 2026-12-10: dealers (Schedule 1): hire in the Fizz Biz phone app for $500 / $1500 / $3000 / $5000 (slots by rank). They take the free regulars of the open district with most of them (max 8; reassign in the phone), stand at a meeting spot there, and every 40 s sell 1-3 bottles to one due regular at 90% of your in-person price; they keep 20%. Stock (max 60) and cash change hands in person (E at their corner). Each sale has a 2% (6% at 21:00-05:00) arrest chance: stock gone, half the takings, 4 min in jail. Their regulars stop texting you.
- 2026-12-10: lab helper (Potion Peddler+): $1500, brews the chosen book recipe every 2.5 min (a cauldron batch, Fine quality) out of supply money you give them (base + mix-ins at item value + $20 wage a batch); bottles wait on a shelf (max 60) you empty at any brew station. Considered: helper restocks dealers automatically (cut: you carry bottles, which keeps players moving and the police risk on you).
- 2026-12-10: balance (rough, per hour of play): a 2-mix-in Fizz batch costs ~$51 and makes 5-7 bottles worth ~$65; hand-selling on the street is ~1 sale per 30-45 s while stock lasts, ~$5-8k/h hands-on; a fully stocked dealer caps at ~90 sales/h (~$90 net each, ~$8k/h) but needs ~130 bottles/h and loses everything about every 30-50 sales; one helper makes ~120 bottles/h. Robbing a till pays $80-$1400 once per shop per day with stars. So potions are the best steady earner and robbing stays the burst. Tune ORDER_MS, DEALER and HELPER in shared/potions.ts after a playtest.
- 2026-12-10: story hooks for ST1: `PotionsModule.hooks.onEvent(e)` (chain the previous handler) gets `sale {by, cash, street, first}`, `sample {by, first}`, `brew {by, mixins, first, firstMix}`, `recipe {by, name}`, `customer {by, name}`, `rank {rank, name}`, `dealer {by, name}`, `helper {by}`; also `addRep(n)`, `rep`, `stats {sales, street, samples, brews, mixes}`, `open()` (districts open), `dealers`, `helper`. The brew logic only needs `station(p)` to say where a station is, so RV3 can move the Rover's corner inside.

## 0014 Crew bank and saved crews (ticket ECO2, Jack's class playtest; supersedes 0006's personal banks)
- 2026-12-10: cash stays personal; the bank is ONE crew account. Anyone deposits or withdraws; every move is logged (last 30: who, amount, game day and time) and announced in the feed ("Lucas took $500 from the crew bank"). Old saves sum everyone's bank into it.
- 2026-12-10: deposit anywhere by phone (GTA's rule), but not while you have stars unless you're at an ATM; withdraw only at an ATM or the casino's Piggy Bank booth (both open the phone's Crew bank app). Phone transfers between players are gone: hand cash over face to face.
- 2026-12-10: Sal is paid from the crew bank by wire from anywhere, or in cash at his office door; the 06:00 collection takes the crew bank first, then splits the rest over cash.
- 2026-12-10: shops, cars and homes still charge the buyer's cash (withdraw first for a crew buy); no automatic crew-bank spending.
- 2026-12-10: the host's browser keeps up to 3 save slots (Continue crew: crew names, chapter, game day, crew bank, last played); New crew/Solo with 3 used asks which to overwrite, Delete asks twice. A friend's copy of a crew's save never takes a new slot. Saves happen every 30 s, on page hide, and 1 s after a big moment (a "big" or "win" feed line, a purchase, the debt paid). A story module shows on the card by saving a numeric `chapter`.

## 0013 Fortune Bay is an island; runs start in the desert (ticket W2)
Jack (playtest 2): "not a square", real hills and mountains; then "you start the game outside, in an abandoned
desert ... hop into the RV ... and drive back to the main city. Exactly Schedule 1."
- **One shared height function.** shared/terrain.ts builds an 8 m height grid at load (deterministic, ~0.3 s, host and
  client agree); `groundY(x, z)` is where feet and wheels go (bilinear, never below the water line, 0 off the grid,
  so interiors at x 3800+ are unaffected). Gameplay stays 2D: positions are x/z, `y` stays "height above ground"
  and renderers add groundY. Cars pitch and roll to the slope; no slope physics (arcade).
- **The city keeps its flat basin (y 0) and its grid; the island grows round it**: a desert lobe in the west (dunes,
  mesas, cacti), a mountain range across the north (Jackpot Peak ~400 m, snow), hills, Lake Lucky, beaches. The desert
  camp pad is flat at y 0 too, so the city generator's buildings and the Rover camp scene need no heights.
- **Highways are separate from the city streets**: `HIGHWAYS` (any-angle pieces, graded into the terrain, max 22%)
  join `ROADS` (axis-aligned city grid, unchanged) at their first point. GPS routes over both; ambient traffic and
  walkers stay on `ROADS` for now. Sea and lake edges are wall colliders (`WATER_BOXES`).
- **RV_SPOT is the Dustbowl camp** (about 1.3 km of winding Dustbowl Hwy, ~2 min in the Rover, to the city's west
  edge); Shady Acres stays a trailer park in town. Considered: a flat bigger square, hills inside the city (every
  building and street would need heights; later, if wanted).

## 0012 Inventory rules (ticket I1)
- **Death keeps your items.** Getting wasted already drops 10% of your cash where you fell and getting busted
  costs 30%; the backpack (weapons, ammo, loot, potions) stays with you, like GTA V and Schedule 1. Losing a
  whole haul to one bad fight is not fun in a goofy co-op game. Considered: dropping the backpack as a pickup
  (GTA Online-style) or confiscating weapons on a bust; revisit if death feels free.
- **Empty hands by default.** Selected slot -1 = nothing in hand (no fists widget); 1-8 or the mouse wheel pick
  a hotbar slot and the same key again puts it away. A gun you pick up is only in your hand if it lands in the selected slot.
- **Tab / I = backpack.** The GTA weapon wheel is gone: weapons are hotbar items. Considered keeping the wheel on
  Tab and the backpack on I only; one way to pick weapons is simpler.
- **The inventory owns weapons and ammo.** The gun in the selected slot is the gun in hand; its loaded rounds live
  in the item (a dropped or handed-over gun keeps them), its reserve is the ammo items you carry.
- **No drop hotkey.** G is already pick up / throw a person; drag an item out of the backpack to drop it.
  Give = stand next to a crewmate with the item in hand and press E.

## 0011 NPCs and traffic live on the host; every person has a life (ticket N2, supersedes 0001)
Jack (playtest 2): "copy GTA 6 NPCs 1-to-1", "everything on the server: if he steals a car and the NPC gets annoyed,
everyone sees it". Research: docs/research/gta6-npcs.md.
- The host simulates the street crowd (shared/room/life.ts, ~22 people per player within 110 m, fewer at night) and
  traffic (shared/room/traffic.ts, ~10 cars per player within 120 m); players standing together share them. Clients
  draw them from snapshots with interpolation; no local walkers remain (the gag characters stay local decoration).
- One NPC brain (shared/npc/sim.ts + life.ts): a person from a seed (job by district, uniform, temperament, ~5% armed,
  cash), routines by the room clock, activities (phone, sitting, window shopping, chatting groups), witnesses flee,
  cower, film or gawp, carjacked drivers chase / draw / cower / phone the police, armed people draw only when properly
  provoked (never unprovoked). Interiors are peopled by purpose (patients in beds, worshippers, office workers...).
- Drivers keep lanes, stop at lights on the room clock, indicate, queue, honk at people in the road, go round them;
  an angry one shoves through. Gunfire makes them floor it; a timid one bails out.
- Budget: brains near a player every 100 ms, far ones every 2nd / 4th tick; snapshots carry traffic as a flat number
  list, far NPCs every other snapshot. Measured (shared/room/life.perf.ts, node): whole room tick 0.2 ms (1 player)
  to 0.66 ms (8 players spread out, 97 NPCs + 36 cars); ~13 KB/s of snapshots per player.
- Considered: keeping 0001 (cheap, but friends saw different crowds and the carjack victim was invented by one
  client), deterministic clock-driven traffic (free sync but can't react to players).

## 0010 The casino is called The House (2026-12-09)

Jack: the game is House Money; nothing is called Lucky Lobby any more. The casino in Fortune Bay is
**The House** ("the house always wins"). The van stays the Lucky Rover. Old localStorage keys keep the
`luckylobby.` prefix so saves and settings survive.

## 0009 Jack's first playtest (21:20 UTC): polish over breadth
- Main menu is Schedule 1-style from OUTSIDE the Lucky Rover (you standing beside it); the run starts with
  everyone standing outside, third person, never stuck in a seat (F always gets you out).
- The Rover's inside is its own enclosed room, bigger on the inside, no view of the outside world.
- UI rebuilt from scratch in Schedule 1's look and layout; no legacy casino-run widgets, nothing overlaps,
  every UI change animates, no HUD in menus, health only shown when it matters.
- Schedule 1-style hotbar + backpack inventory; unarmed shows no weapon widget.
- Every action has a real animation (car smash/entry/carjack, safe cracking, searching...), fluid blends.
- Every model is audited by eye for clipping and fit (Rover interior first).

## 0008 "House Money": nothing fake, every building enterable, start next to the Lucky Rover (21:30)
- The game is called **House Money** (gambling phrase + you rob every house; runners-up Snake Eyes, Bad
  Odds). The crew's RV is the **Lucky Rover** (Jack's name for the van). The casino keeps the name Lucky Lobby.
- You start standing next to the Rover (free, yours) at the trailer park outside Fortune Bay and drive
  into the city, like Schedule 1. The Rover is drivable and you can walk inside it.
- Nothing is fake: every building can be entered and robbed (procedural interiors generated from the
  building's kind and seed, entered through its door), every NPC can be talked to and interacted with and
  can act for itself (including pulling a weapon when provoked, never for no reason), and every car can
  be stolen, including one someone is driving (pull them out).
- The design mixes Schedule 1, GTA and Gamble With Your Friends; research in docs/research/.

## 0007 Art direction "Toybox Neon" and the rest of the grilling (20:40, all approved)
- Style name **Toybox Neon**: chunky toy shapes, fat bevels, flat toon colours, warm golden-hour days,
  purple/teal neon nights, slightly squashed and bouncy. Every asset is remade in Blender to it, modelled
  properly (edit-mode modelling, subdivision, booleans, remesh/sculpt), never raw intersecting boxes; the
  old procedural cars/people/buildings are replaced, not kept beside them.
- Characters: egg-bean body, head about half the height, stubby limbs; eyes/brows/mouth inset in the face so
  nothing pokes through hats or hair; hats on a fitted head socket; squashy blinking eyes; swappable mouths;
  body colour + 3 shapes + 6 eyes + 6 mouths + 8 hairstyles, then clothes.
- Clothes slots hat/top/bottoms/shoes/accessory; stripping goes down to patterned boxers and a vest, never less.
- No blood: cartoon puffs (stars, dust, a tooth or a coin), goofy ragdolls that poof away. Guns are chunky and
  cartoonish with bright accents.
- City name **Fortune Bay**; game and casino stay Lucky Lobby.
- Opening: wake up in the RV, the shark calls on a flip phone, ~40 s, skippable.
- If time runs short, protect in this order: looks and polish; GTA core (cars, guns, cops, robbing); RV start +
  3D menu + loading screen; casino; potions; houses.
- Low preset keeps the same models and drops extras (shadows, distance, crowd size).
- Police: forgiving at 1-2 stars, dangerous from 4, silly army with a tank at 6. Busted/wasted cost pocket cash.
- If a school network blocks P2P the game falls back to solo; a hosted server is a NEEDS-JACK note.

## 0006 Jack's answers (19:45): Schedule 1 money, RV start, potions, clothes memory
Supersedes 0003's shared crew bank. Each player has their own cash and bank and can give money to
friends (in person or by phone transfer), like Schedule 1's co-op. The crew still shares one loan-shark
debt (anyone pays; goons if a morning collection fails; never game over). The crew starts together in
an RV at the trailer park; the main menu is 3D inside that RV with a crew lobby; late joiners spawn at
the RV. A Schedule 1-style production loop uses made-up, school-safe products: bootleg fizzy potions
brewed in the RV. Clothes can be changed or removed, and police and witnesses remember a suspect's
outfit. Wanted heat is shared by anyone with the wanted player or in their car. PC only. Models are
built in Blender (scripts in `assets-src/`) under strict triangle budgets. No LLM for NPCs (no free key).
Teammates are play-testers, so merging to `main` needs no review.

## 0005 Merge milestones to main so GitHub Pages can be tested
Pages deploys only from `main`. Jack asked for testing on the real Pages build, so finished,
green milestones go to `main` through PRs on the `jack/open-world` integration branch, merged
without a teammate review. Considered: a second Pages site for previews (needs repo settings
changes only Jack can make).

## 0004 Wanted stars are per player; a car shares its driver's heat
Each player has their own 0-6 stars (host-authoritative). Police target the wanted player and the
vehicle they are in, so passengers share the danger. Shooting at police gives you your own stars.
Why: one friend running off with 5 stars should not ruin everyone's evening (Jack's own worry),
but riding along should be risky. Same model as GTA Online. Considered: one shared crew wanted level
(punishes bystanders; no "split up" tactics).

## 0003 Money: shared crew bank plus personal pocket cash; no rounds, no game over
The crew bank is Gamble With Your Friends' shared account ("it's not my money, it's our money"):
the casino, houses, cars and the loan-shark debt use it. Pocket cash is per player: earned on the
street, spent on guns, clothes and food, partly lost when wasted (dropped as a cash bag) or busted
(confiscated), safe once deposited at an ATM, a bank or the casino cage. The round timer, targets
and the game-over screen are gone. The long goal is a loan-shark debt with a payment collected each
in-game morning; missing it sends goons after the crew instead of ending the run. Paying it all off
plays an ending and the game continues. Host settings can switch the shark off.
Why: Jack's crew never reached round 2. GWYF's own players complained about the quota and timer,
and its developer added a timer toggle and Endless mode. Considered: fully separate wallets (loses
the shared-pot comedy), keeping rounds with a softer curve (still ends sessions).

## 0002 One 2 km city, flat, axis-aligned roads, streamed in 128 m chunks
Big enough to feel huge in a browser (5 minutes to cross on foot, about a minute by car), cheap to
generate on the server, and it keeps the existing road-graph traffic code. Considered: terrain
height and curved roads (looks nicer, but every system - cars, peds, colliders, camera - would need
height and spline work; not doable well in one night).

## 0001 Ambient is local, consequences are shared (superseded by 0011: the host simulates the crowd and traffic)
Crowds and traffic are simulated per client as decoration. When a player touches one, it becomes a
networked entity the host simulates. Police, goons, clerks, mission people and cars players used
are always networked. Why: a P2P host is a browser; simulating a full crowd for 8 players there and
syncing it would cost the frame rate we need, while everything players actually interact with is
still the same on every screen. Considered: host-simulates-everything (true sync of every ped,
heavy), fully local NPCs (friends would see different victims and police).
- 2026-12-11: casino ambient results (horse race start/finish, Rocket Rover crash point, big wheel landing) go only to players on The House floor; a player's own wins, crew wins, jackpots, events and the wheel's "open for bets" invite still go to everyone.
- 2026-12-11: brewing in the Rover out in the desert never draws the "nosy neighbour" star (nobody lives out there); in town the 25% roll stays.
- 2026-12-10: Z19: nobody is ever stuck off the land. Inside a building the maps show you (and crewmates) at its front door. The host washes up anyone on foot off the land (sea, lake, an interior's far-off spot) for 2 s at the nearest front door ("Washed up at ..."), cash kept; the water walls only stop you leaving land; Pause has "Stuck? Get unstuck" (60 s cooldown, not at 3+ stars or while the police can see you).
- 2026-12-10: Z25: players follow their reports in-game (Settings / Pause / title line -> Updates). The board reads the issue desk's status labels from the public GitHub API only when it shows, cached 60 s. Titles appear only once a report passed review (in progress, testing, fixed); queued, reviewing and on hold are counts. Never issue bodies, authors or comments.
