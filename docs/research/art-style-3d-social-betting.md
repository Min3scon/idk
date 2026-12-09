# Art style for Swarm 3D (3D web game with "gamble with your friends" coins)

Research date: **2026-12-09**

**How sure we are.** This session's network blocked direct fetches of threejs.org, kenney.nl,
quaternius.com, poly.pizza, developers.poki.com, docs.crazygames.com, about.roblox.com and
gamblingcommission.gov.uk. So:

- **three.js facts** were checked against the primary source installed in this repo:
  `node_modules/three` **v0.187.0**. Links point to the same files on GitHub.
- **Policy and licence facts** come from web-search snippets of the owners' own pages. They are
  marked `[unverified]` until someone opens the URL and reads it. Third-party write-ups are
  marked `[secondary]`.
- Statements about how a game *looks* are our own observations (marked *obs*). Check them by
  looking at the game.

Before we ship anything, open each policy URL in section 5 and confirm the wording.

---

## 1. Comparable games

There are very few successful 3D web games with *coin wagering between friends*. The big portals
and Roblox restrict anything gambling-like (see section 5), so most hits keep the "risk" in the
gameplay, not in a betting UI. The closest relatives:

| Game | Where | Risk / social hook | Art style (*obs*) | Why it fits |
|---|---|---|---|---|
| Shell Shockers | browser | PvP shooter where every player is an egg | Clean low-poly, flat colours, one silly character shape. Called "clean low-poly" in [frvr.com](https://frvr.com/blog/guides/lists/best-fps-browser-games/) `[secondary]` | Tiny downloads and a funny silhouette you can read instantly |
| Krunker.io | browser | Fast PvP shooter | Blocky, voxel-like, pixel textures ([sportskeeda](https://sportskeeda.com/esports/best-games-like-krunker-io) `[secondary]`) | Very cheap to render, so it gets high frame rates on weak PCs |
| Smash Karts | CrazyGames/Poki | 3D multiplayer kart-battle .io game ([CrazyGames listing](https://www.crazygames.com/gr/game/smash-karts) `[unverified]`) | Bright, saturated, toy-like low-poly with soft lighting (*obs*) | Cartoon look stays family-friendly (fits PEGI-12 portals) and reads well on phones |
| Liar's Bar | Steam (not web) | A table of four bluffing with friends; a caught liar faces a "roulette" elimination ([Steam](https://store.steampowered.com/app/3097560/Liars_Bar/) `[unverified]`) | Stylised, gritty, cartoon animal characters (*obs*) | Shows that "risk it with friends" sells through tension and face-to-face reactions, not through a betting UI. Its theme would fail the kid-safe portal rules |
| Vampire Survivors | Steam/mobile (2D) | Genre reference: collect gold during a run and spend it on upgrades ([Steam](https://store.steampowered.com/app/1794680/Vampire_Survivors/) `[unverified]`) | Retro pixel art, very busy screens (*obs*) | Shows the genre's "juice" language: gem showers, chests, number spam |
| Fall Guys / Stumble Guys-style party games | console/mobile | Friends competing for one winner | Soft "jellybean" / clay-like toon 3D, pastel colours (*obs*) | Round, friendly shapes make losing funny rather than punishing |

**Pattern:** Every web hit above uses **flat colour or low texture, simple shapes, and one strong
silhouette**. None of them relies on realistic materials. (Describe styles; don't copy any
game's characters, look or assets.)

## 2. Candidate styles for 2 non-specialist artists on web and mobile

| | A. Flat-shaded low-poly (vertex colours) | B. Toon / cel (MeshToonMaterial + outline) | C. Voxel / blocky | D. Soft "clay" 3D (smooth PBR, rounded) |
|---|---|---|---|---|
| Cost for non-specialists | **Lowest.** Primitives plus Blender low-poly, no UVs or textures; CC0 packs exist (section 3) | **Low.** Same models as A; the look comes from the material | Low (MagicaVoxel-style editors), but animation looks stiff | **High.** Needs smooth sculpting, good lighting and AO to look right |
| Readability, 300+ enemies on a phone | Good if each enemy type has its own colour and silhouette | **Best.** Banded shading plus dark outlines separate overlapping blobs | Good; boxy shapes merge in crowds | Weakest: soft shading turns crowds into mush at small sizes |
| three.js cost | 1 draw call per type; tiny shader (Lambert); no textures | 1 call per type, **+1 per type for the outline hull**; one 4×1 gradient texture | Like A, but more triangles unless meshes are merged or greedy-meshed | `MeshStandardMaterial` (what we use now) is the heaviest built-in shader; it looks best with environment maps, which cost texture memory |
| "Juice" (hits, coins, wins) | Good: white flash per instance already works | **Best.** A white flash, gold coins with a sharp specular band, and big outlined pop-ups all read as "cartoon impact" | Good (cube particles suit it) | Good for squash-and-stretch, but subtle |

Performance notes come from the current architecture: one `InstancedMesh` per thing type, so
about 10 draw calls total ([src/render.ts](../../src/render.ts)). `MeshToonMaterial` and
`MeshLambertMaterial` are non-PBR materials in three.js
([MeshToonMaterial.js](https://github.com/mrdoob/three.js/blob/r187/src/materials/MeshToonMaterial.js),
checked locally in v0.187.0). That they are *cheaper* than `MeshStandardMaterial` on our target
phones is an expectation: **measure it**.

**Verdict:** **B (toon/cel on low-poly models)**, with A as the fallback for low-power devices.
The same models and vertex colours serve both, so we never pay for art twice.

## 3. Building it in three.js (compatible with InstancedMesh)

All facts below were checked in `node_modules/three` v0.187.0.

**Toon material and gradient map**
- `MeshToonMaterial.gradientMap`: the docs require `minFilter` and `magFilter` set to
  `NearestFilter`. It is non-colour data, so leave `colorSpace` as `NoColorSpace` (the default)
  ([source](https://github.com/mrdoob/three.js/blob/r187/src/materials/MeshToonMaterial.js)).
  A 3- or 4-texel `DataTexture` (dark / mid / light) gives crisp bands.
- `MeshToonMaterial` has **no `flatShading` option** in r187. Only Lambert, Matcap, Normal,
  Phong and Standard have it (grep of `src/materials/*.js`). For a faceted toon look, call
  `geometry.toNonIndexed()` and then `computeVertexNormals()`, so each face gets its own normal.
- It respects scene fog (`fog = true` by default, same file), so our fog setup keeps working.
- Per-instance colour works with any built-in material: the `color_vertex` chunk multiplies by
  `instanceColor` ([color_vertex.glsl.js](https://github.com/mrdoob/three.js/blob/r187/src/renderers/shaders/ShaderChunk/color_vertex.glsl.js)).
  Our current `setColorAt` hit-flash keeps working unchanged.

**Outlines**
- `OutlineEffect` (`three/addons/effects/OutlineEffect.js`) is WebGLRenderer-only. For
  WebGPURenderer the docs point to `ToonOutlinePassNode`
  ([source](https://github.com/mrdoob/three.js/blob/r187/examples/jsm/effects/OutlineEffect.js)).
  It renders every mesh a second time. **Caveat (our reading of the shader):** it pushes vertices
  out along a direction computed with `modelViewMatrix` *without* `instanceMatrix`. So on an
  `InstancedMesh`, outline width and direction are probably wrong for rotated or scaled instances
  (`project_vertex` applies `instanceMatrix`, but `calculateOutline` doesn't). Test before
  relying on it.
- **Recommended: a manual "inverted hull".** For each instanced type, add a second
  `InstancedMesh` built from the same geometry scaled by about 1.06. Give it
  `MeshBasicMaterial({ color: 0x111111, side: BackSide })`, share the instance data
  (`outline.instanceMatrix = enemies.instanceMatrix`), and copy `count` every frame. This costs
  one extra draw call per type and no post-processing. It works best on convex, blobby shapes.
- `OutlinePass` (post-processing) also exists in `examples/jsm/postprocessing/`. It costs
  full-screen passes, which is too expensive for phones with hundreds of enemies (our judgement).

**Palette.** Use a fixed palette of about 8 colours, stored as constants in render.ts:
- background and floor (dark, low saturation)
- player (cyan)
- basic enemy (red), elite enemy (purple)
- XP gems (green)
- coins (gold, the *only* yellow-gold thing in the scene)
- hit flash (white), outline (near-black)

The current code already roughly follows this (`0x5ad1ff`, `0xff4d64`, `0xb84dff`, `0x7dff8a`,
`0xffc83d`). Keep reward colours exclusive so coins are never confused with enemies or bullets.
**Today's bullets use `0xfff27a`, which is too close to coin gold.**

**glTF models and instancing.** Load glTF with `GLTFLoader` (`three/addons/loaders/GLTFLoader.js`).
Take the first mesh's `geometry`, use it to build the `InstancedMesh`, and throw the scene graph
away. Skinned animation doesn't instance cheaply. Keep enemy motion procedural (the bob, lean
and squash we already do in `render()`). Bake colours into vertex colours or one shared palette
texture, so each enemy type stays one material.

**CC0 asset sources** (the licence pages could not be opened from this session; confirm per pack):

| Source | Licence as found | Status |
|---|---|---|
| Kenney | "All game assets on the asset pages are public domain licensed (CC0)", commercial use OK, licence file in each download ([kenney.nl/support](https://kenney.nl/support)) | `[unverified]` snippet of the owner's page |
| Quaternius | CC0, "allowed even for commercial uses" ([quaternius.itch.io bundle](https://quaternius.itch.io/quaternius-lowpoly-bundle)) | `[unverified]`; check the pack page on quaternius.com |
| Poly Pizza | "hand picked creative commons and public domain" models ([poly.pizza/docs/press](https://poly.pizza/docs/press)). **Mixed licences**: some are CC-BY, which needs credit | `[unverified]`; check each model's licence field |

Rule for the team: only import CC0 (or CC-BY with a credits entry), and log every asset with its
URL and licence in a `CREDITS.md`.

## 4. Making coins, wins and wagers feel exciting

Techniques (design practice, *obs*; we already have the hooks in render.ts):
- **Coin burst then magnet:** coins spray out (our `burst()`), pause for about 0.1 s, then fly
  in an arc to the HUD counter. The counter scales up about 1.2× and ticks up rather than
  jumping.
- **Rolling counters:** animate the pot or payout number from 0 to its final value over
  0.5–1.5 s, with ticks that speed up. A bigger win means a longer roll and bigger text.
- **Tiers:** small win = colour pop only; big win = extra shake plus confetti in palette
  colours; "beat your friend" = a full-screen banner with both players' times side by side.
- **Streaks:** a flame or "x3" badge that grows with each win in a row. Keep it on the
  *survival* streak (skill) rather than the bet streak, which feeds the policy point below.
- **Losses:** show the friend's better time and a "rematch same seed" button. No sad
  near-miss teases.

First-party accessibility guidance we should follow:
- Microsoft's Xbox Accessibility Guideline 117: avoid camera shake and bobbing **or provide a
  way to turn them off**
  ([learn.microsoft.com XAG 117](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/117))
  `[unverified]`. Add a "Screen shake" toggle; `shake()` is the single place to gate it.
- Avoid flashing more than 3 times per second over 25% or more of the screen
  ([gameaccessibilityguidelines.com](https://gameaccessibilityguidelines.com/avoid-flickering-images-and-repetitive-patterns/),
  [XAG 118](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/118))
  `[unverified]`. This matters for big-win flashes.

**Presentation rule that comes from section 5:** frame wagers as a *challenge*, not a *casino*.
Use stopwatch or trophy iconography and the words "stake", "pot", "challenge" and "rematch".
**No** chips, slot reels, roulette wheels, card tables, dice, "jackpot" or casino sounds.

## 5. Policy constraints that affect presentation

| Body | What it says | Effect on us |
|---|---|---|
| **Poki** | Content guide lists **gambling as out of scope**; games that don't align "won't be accepted or may be removed" ([developers.poki.com/guide/content-player-safety](https://developers.poki.com/guide/content-player-safety)) `[unverified]`. The requirements also say: "No Internal Purchases. Remove any in-game UI elements for purchasing currency" ([sdk.poki.com/requirements](https://sdk.poki.com/requirements)) `[unverified]` | **Highest risk.** A visible "bet coins" feature may be read as gambling even with no money involved. Ask Poki before submitting, or ship a Poki build with wagers off or re-framed as "challenges" |
| **CrazyGames** | Audience 13+; "Your game must be PEGI 12 compliant" ([docs.crazygames.com/requirements/gameplay](https://docs.crazygames.com/requirements/gameplay/)); not meeting PEGI-12 is a rejection reason ([FAQ](https://docs.crazygames.com/faq/)) `[unverified]`. No explicit gambling rule found | Hangs on PEGI (next row). No casino imagery; keep wagers skill-based |
| **PEGI** | Since 2020, new games that "teach or encourage gambling" (simulated gambling) are always **PEGI 18** ([askaboutgames.com](https://www.askaboutgames.com/news/pegi-rating-for-gambling-is-now-always-18) `[secondary]`; [pegi.info labels](https://www.pegi.info/what-do-the-labels-mean) `[unverified]`). 2026 reform reportedly sets minimum PEGI 16 for paid random items ([Reed Smith](https://www.reedsmith.com/articles/pegi-launches-interactive-risk-categories-overhauls-age-ratings-for-loot-boxes-in-game-spending-and-communication-features/) `[secondary]`) | If a rater sees "bet coins on an outcome" as simulated gambling, the game becomes 18 and is **blocked from CrazyGames (PEGI-12) and likely Poki (kid-safe)**. Betting on *your own skill result* is arguably not a game of chance, but that is our argument, not a ruling |
| **Roblox** (if we ever port) | Bans "both simulated and actual gambling" ([Community Standards](https://about.roblox.com/community-standards)). Gambling is defined as exchanging real money, Robux **or in-experience items** for a game of chance; **playable** gambling, including simulated, is not allowed; unplayable depictions are OK in Moderate/Restricted ([content-maturity docs](https://create.roblox.com/docs/production/promotion/content-maturity)). Paid random items (bought with Robux or currency bought with Robux) must disclose odds before purchase and must check `PolicyService` `ArePaidRandomItemsRestricted` ([Community Standards](https://about.roblox.com/community-standards)). All `[unverified]` | Coin wagers on a chance outcome would be banned. Skill-based staking is a grey zone; avoid any random payout |
| **UK Gambling Commission** | Virtual currency, chips or tokens won in social gaming are **not "money or money's worth"** unless they can be converted to cash or traded for items of value ([CMS summary of the UKGC position](https://cms.law/en/gbr/legal-updates/gambling-commission-clarifies-position-on-virtual-currencies-esports-and-social-gaming) `[secondary]`; UKGC page [digital and virtual currencies](https://www.gamblingcommission.gov.uk/licensees-and-businesses/guide/page/digital-and-virtual-currencies) `[unverified]`). An advisory report on the UKGC site notes children still *perceive* such mechanics as gambling ([ABSG loot box advice](https://www.gamblingcommission.gov.uk/guidance/lootboxes-advice-to-the-gambling-commission-from-absg/executive-summary-lootboxes-advice-to-the-gambling-commission-from-absg)) `[unverified]` | Not licensable gambling **as long as coins can't be bought, cashed out, or traded between players**. Coins moving from loser to winner is a form of transfer, so it must never be possible to deliberately lose to "gift" coins tied to anything of value. Ratings (PEGI) are a separate question from the law |

**Blockers to note.** No source found says a coin-staking survival game is *banned*. However:
1. Poki lists gambling as out of scope.
2. CrazyGames requires PEGI 12, while PEGI gives simulated gambling an 18.

Together these make the *presentation* of wagers the deciding factor. Neutral, skill-challenge
framing is the only safe direction, and we should ask both portals before launch.

---

## Recommendation

**Style: toon/cel-shaded low-poly.** That means `MeshToonMaterial` with a 3-band gradient map,
inverted-hull outlines, flat vertex colours from a fixed palette, chunky readable silhouettes,
and a "challenge/trophy" (not casino) reward look. Why:
- It is the most readable in big crowds on small screens.
- It is cheap enough for two non-specialists, using CC0 low-poly packs plus primitives.
- It keeps one `InstancedMesh` per type (plus one outline mesh each).
- It makes coin and hit "juice" pop.
- Low-power devices can drop to plain flat Lambert without new art.

First 5 steps in `src/render.ts`:
1. **Palette constants.** Move all colours into one `PALETTE` object. Change bullet colour away
   from coin gold (for example to white-cyan), so gold means only "coins".
2. **Toon materials.** Build one 3-texel gradient `DataTexture` (`NearestFilter`, default
   colour space). Swap enemy, gem, coin and player `MeshStandardMaterial` for `MeshToonMaterial`
   with that `gradientMap`; if `lowPower`, use `MeshLambertMaterial` instead. Keep
   `setColorAt` flashes.
3. **Outlines.** Extend `instanced()` with an `outline` flag that creates a BackSide black
   `MeshBasicMaterial` `InstancedMesh` on a ~1.06× scaled clone of the geometry, sharing
   `instanceMatrix`. Sync `count` in `render()`. Enable it for enemies, player and coins only.
   Check draw calls with `renderer.info.render.calls`.
4. **Silhouettes.** Replace the enemy cube with a low-poly blob, prefer a CC0 glTF (Kenney or
   Quaternius after confirming its licence). Load it via `GLTFLoader`, extract its geometry,
   and keep instancing. Make elites a *different shape*, not just bigger and purple. Give the
   coin a thicker rim plus an embossed face.
5. **Juice plus a safety toggle.** Add coin "fly-to-HUD" particles and a rolling counter hook.
   Gate `shake()` and big-win flashes behind a settings flag (XAG 117/118). Then profile on a
   real mid-range phone and record the frame time in this file.

## Open questions

1. Will Poki and CrazyGames accept coin wagers framed as "challenges"? Email both with
   screenshots before building the wager UI further.
2. Do we target Roblox at all? If yes, wagers probably need to go entirely.
3. Can coins be transferred between players other than by challenge pots? If yes, the "items of
   value" risk under UKGC rises; recommend no.
4. Who owns art direction (palette, silhouettes) so the two design teammates stay consistent?
5. Does the inverted-hull outline hold up on our chosen models (concave shapes can show gaps)?
   Prototype on 3 enemy types first.
6. Someone with full network access should re-open every `[unverified]` URL above (licence
   pages, Poki/CrazyGames/Roblox/UKGC) and update this file.
