# Spec: House Money (Lucky Lobby goes open world)

Status: building (integration branch `jack/open-world`). Owner: Jack. Written 2026-12-09.
Glossary: `docs/spec/GLOSSARY.md`. Decisions with reasons: `docs/spec/DECISIONS.md`.

## Problem Statement

Lucky Lobby is a goofy co-op casino for friends. It plays well for ten minutes, then the run ends:
the round timer and the rising target bankrupt the crew before round 2. Outside the casino there is
a small 400 m town you can drive around, but nothing to do there. The UI and some art read as
template-made. Jack wants the game he would grind with his friends: Gamble With Your Friends' look
and shared-money chaos, plus GTA's freedom (steal cars, rob shops, guns, wanted stars, buy houses),
on a big map with day and night, that runs smoothly in a browser from GitHub Pages.

## Solution

One big, seeded city (about 2 km square) around the existing casino, streamed in chunks.
The casino stays and gets better. Money works like Gamble With Your Friends (one shared crew bank)
plus a GTA layer (each player carries pocket cash that is at risk until banked). No round timer, no
game over: when the crew is broke, they go and rob something. A loan shark's debt gives the long goal.
Wanted stars are per player, police chase whoever did the crime, and a car shares its driver's heat.

## User Stories

Money and goals
1. As a player, I want one crew bank we all spend at the casino, so that gambling stays a shared, chaotic decision like Gamble With Your Friends.
2. As a player, I want my own pocket cash from street crime, so that robbing feels personal and risky.
3. As a player, I want to deposit pocket cash at any ATM or the casino cage, so that my loot becomes crew money.
4. As a player, I want to withdraw from the crew bank to my pocket at an ATM, so that I can buy guns or clothes.
5. As a player, I want no round timer and no game over, so that a session lasts as long as we want.
6. As a crew, I want a loan-shark debt we can pay down, so that we have a long goal and an ending to chase.
7. As a crew, I want the shark to collect a daily payment each in-game morning, so that there is gentle pressure.
8. As a crew, I want the shark's goons to come after us if we miss a payment, instead of the game ending, so that being broke is a chase, not a loss screen.
9. As a host, I want room settings (shark on/off and difficulty, friendly fire, day length, traffic and crowd density), so that we can tune the session like GWYF's per-save settings.
10. As a player, I want losses to hurt only my pocket (wasted: drop some cash; busted: lose some), so that the crew bank is the safe place.

World
11. As a player, I want a city about 2 km across with distinct districts (casino strip, downtown towers, old town shops, suburbs, beach and pier, docks and industry, hills with mansions, outskirts), so that the world feels huge and varied.
12. As a player, I want a full map and a minimap with blips (shops, ATMs, friends, cops, waypoints), so that I can find things.
13. As a player, I want to set a waypoint and get a GPS route, so that driving across the city is easy.
14. As a player, I want a day and night cycle with good lighting (sunset, neon at night, street lamps, headlights, lit windows), so that the city feels alive.
15. As a player, I want the city to load quickly and run smoothly at 60 fps on a normal laptop, so that it feels like a real game, not a web demo.

Crime and police
16. As a player, I want to break into parked cars (smash a window, alarm may go off) and pull drivers out of traffic, so that I can steal any car.
17. As a player, I want to rob shops by aiming at the clerk, so that I can make money fast.
18. As a player, I want witnesses who phone the police unless I stop them, so that crime has believable consequences.
19. As a player, I want wanted stars from 1 to 6 with escalating response (foot cops, patrol cars, roadblocks, SWAT, helicopter, the army), so that chases build up like GTA.
20. As a player, I want to lose stars by breaking line of sight and leaving the search area, a spray shop, or hiding in a house I own, so that escaping is a skill.
21. As a player, I want my stars to be mine, but anyone in my car shares the danger, so that one friend running off does not wreck everyone, and riding together matters.
22. As a player, I want to be BUSTED (lose some pocket cash, wake at the police station) or WASTED (drop some cash, wake at the hospital), so that failure has a cost but does not end the session.
23. As a player, I want friends to revive me when I'm downed, so that co-op matters in fights.

Weapons and combat
24. As a player, I want to hold weapons (fists, bat, pistol, SMG, shotgun, rifle, a silly launcher) and switch them with a weapon wheel, so that combat feels like GTA.
25. As a player, I want over-the-shoulder aiming, recoil, tracers, hit markers and ragdoll-y deaths, so that shooting feels good and goofy.
26. As a player, I want health and armour, food to heal and armour to buy, so that fights have resources.

Places and things to do
27. As a player, I want to walk into shops (shoes, clothes, guns, convenience, diner, jeweller, barber, bar), so that the city has places, not just boxes.
28. As a player, I want to buy houses with the crew bank and use them (respawn there, stash cash, garage, wardrobe, hide from police), so that we have a base and something to save for.
29. As a player, I want odd jobs and heists (bank vault, jewellery store, armoured van), so that there are bigger scores to plan with friends.
30. As a player, I want to keep all the casino games and have them look and feel ten times better, so that gambling is still the heart.
31. As a player, I want to sell stolen cars at a chop shop and repaint at a spray shop, so that car theft pays.

People
32. As a player, I want pedestrians with routines (commuting by day, nightlife at night), reactions (flee, cower, fight back, film you, gossip), so that the city feels populated by people, not props.
33. As a player, I want talking to an NPC to feel like talking to a person: they have a name, a job, a mood, they remember me, they react to what I'm wearing, holding, driving and what just happened nearby, so that conversations are worth having.
34. As a player, I want conversations to be useful (directions with a waypoint, tips about robbable places, deals, fights), so that talking is part of play.

Feel and controls
35. As a player, I want lots of emotes with real body animation (dances, wave, laugh, flex, hands up, the worm...) from an emote wheel, so that we can mess around.
36. As a player, I want better cars: more models, real handling, damage, smoke and fire, headlights, a radio, so that driving is fun.
37. As a player, I want to rebind every key and set mouse sensitivity, aim sensitivity, invert Y, FOV, camera distance and graphics options, so that it plays like a proper PC game.
38. As a player, I want the UI to look hand-made and part of the world (phone, stickers, hand-lettered type), not like a web template, so that it feels like a real game.
39. As a multiplayer crew, I want everything that matters to be the same on everyone's screen (cops, robbed clerks, stolen cars, dead NPCs, money), so that we play the same game together.

## Implementation Decisions

Architecture (the seams; every ticket must follow these)
- Client systems: `main.ts` becomes boot only. Gameplay lives in systems that share one game context
  (scene, camera, renderer, net, input actions, settings, local player, world clock, event bus) and
  implement `init / update(dt, now) / onMessage(msg) / dispose`. New features add a system file and one
  line in the system registry list. Player modes (on foot, driving, seated, in a menu, downed) are an
  explicit state, not `if` chains.
- Input actions: code asks for actions (`move`, `sprint`, `jump`, `interact`, `enterVehicle`, `attack`,
  `aim`, `reload`, `weaponWheel`, `emoteWheel`, `map`, `phone`, `horn`, `handbrake`, `handsUp`,
  `lookBehind`, `chat`, `pause`), never raw key codes. Bindings live in settings and are rebindable.
- Room modules: `shared/room.ts` keeps the core (players, join/leave, rate limit, snapshots) and hosts
  feature modules, each owning its own messages, state and tick. Feature message types live beside
  the module and are joined into the `ClientMsg` / `ServerMsg` unions with one line each.
- Authority (ADR 0001): "ambient is local, consequences are shared". Crowds and traffic are simulated
  per client as cheap decoration. The moment a player touches one (shoots, punches, robs, talks to,
  carjacks), the client promotes it: the host creates a networked entity that everyone sees, and the
  local ambient copy disappears. Police, goons, clerks, mission NPCs and every car a player has been
  in are always networked, simulated by the host (server, P2P host browser, or solo).
- The host simulates networked NPCs with simple steering on the city's road and sidewalk graphs and
  checks against the shared colliders. Snapshots include only entities near each player (interest
  radius) and are quantised.
- Player positions stay client-authoritative with the existing speed checks. Shots are resolved by the
  shooter's client and validated by the host (weapon owned, ammo, fire rate, range, target alive).
  Health, armour, money, stars and ammo are host-authoritative.
- Host migration must carry the new persistent state (bank, debt, pockets, houses, cars, stars).
- City (ADR 0002): flat ground, axis-aligned roads (keeps the existing road graph code), about 2 km
  square, generated deterministically from one seed in shared code so host and clients agree. The
  casino and its frontage stay where they are. Static geometry is merged per chunk (128 m), built
  lazily near the camera and culled per chunk; props are instanced per chunk. Colliders live in a flat
  spatial grid.
- Lighting: one sun/moon directional light whose shadow camera follows the player; everything else
  (street lamps, windows, neon, headlights) is emissive plus fake light pools, so night costs no extra
  lights. Time of day comes from the room so everyone shares it.
- Money (ADR 0003): crew bank (shared, the old wallet; used by the casino, houses, cars, debt) plus
  per-player pocket cash (street income, shops, at risk on death and arrest). No rounds, no target,
  no game over. Loan shark debt with a daily collection; missed collections send goons.
- Wanted (ADR 0004): stars belong to the player who committed the crime. Police target a wanted
  player and the car they are in, so passengers share the danger. Shooting at police gives you
  your own stars.
- Art: keep the current chunky, outlined, toon look (Gamble With Your Friends-style bean people,
  saturated night-neon city). No emoji in the UI: icons are drawn SVG. UI is checked against the
  Slop Patterns library (sloppatterns.com) before it ships.
- Performance budget (high quality, 1080p laptop iGPU): 60 fps target, under 400 draw calls outdoors,
  no per-frame allocations in hot loops, dynamic resolution keeps frame time, crowds instanced.

## Testing Decisions

- Test external behaviour at the highest seam: Room modules through `Room.handle` + `tick` with a fake
  clock (prior art: `shared/room.test.ts`, `src/net/p2p.test.ts`), the city generator through its
  public queries (prior art: `shared/town.test.ts`), pure sims (car physics, NPC steering, wanted
  heat) through their step functions (prior art: `src/vehicles/physics.test.ts`).
- No tests of rendering or DOM; those are checked in the browser on the GitHub Pages build.
- Every ticket keeps `npm test` and `npm run build` green.

## Out of Scope

- Real-money anything (CLAUDE.md decision stands: play money only, never sold).
- Terrain height, swimming, flying aircraft, interiors for every building, voice chat, accounts or a
  database, an LLM in NPC dialogue (needs a paid key; see NEEDS-JACK).

## Further Notes

- Research: `docs/research/gamble-with-your-friends.md` (shared bank, 5-minute quota days, players
  complained about quota and timer, dev later added timer toggle and Endless mode).
- Code map: `docs/architecture-map.md`.
- Tickets: `D:\idk\.scratch\open-world\issues\` (local tracker, one file per ticket).
