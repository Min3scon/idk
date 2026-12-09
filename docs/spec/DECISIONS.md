# Decisions (open-world build)

Newest first. Each: what, why, what else was considered. Made overnight on 2026-12-09 while Jack
slept; he was asked these in chat with these defaults.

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

## 0001 Ambient is local, consequences are shared
Crowds and traffic are simulated per client as decoration. When a player touches one, it becomes a
networked entity the host simulates. Police, goons, clerks, mission people and cars players used
are always networked. Why: a P2P host is a browser; simulating a full crowd for 8 players there and
syncing it would cost the frame rate we need, while everything players actually interact with is
still the same on every screen. Considered: host-simulates-everything (true sync of every ped,
heavy), fully local NPCs (friends would see different victims and police).
