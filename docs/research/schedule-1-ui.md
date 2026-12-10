# Schedule I (TVGS, 2025) - in-game UI research

Confidence tags: [C] confirmed from a screenshot I viewed or a page I read; [S] from search-result snippets (not opened in full); {unverified} guess.

## Sources actually used
- Steam store API `store.steampowered.com/api/appdetails?appids=3164500` gave 22 screenshot URLs (1920x1080). I downloaded and viewed 14 of them (1-14). The store HTML page itself exposes no screenshots to a text fetcher.
- Thunderstore SirTidez SimpleHealthBarMono page (mod docs, read in full).
- Search snippets: dotesports "how to enable and disable hud in schedule 1"; SteamDB patch-note titles ("HEALTH UI" v0.1k, "ENEMY HEALTH BARS"); HonestMainMenu mod changelog; Steam discussions.
- Blocked / not read: Fandom + wiki.gg wikis (401/402), SteamDB patch pages (403), dotesports article (403). So no first-hand patch-note text, no review-sentiment sources.

## Honest limit
Of 14 screenshots viewed, only ONE (#7, blackjack) shows the on-foot HUD. Screenshot #5 shows dialogue UI, #11 a computer-screen UI, #13 the phone. None show health bar, time/day clock, notifications, interaction prompt, crosshair, or main menu. Those items below are marked unverified unless a text source covers them.

## 1. HUD on foot

### Bottom-centre strip [C, screenshot 7, measured at 1920x1080]
One horizontal row, centred, along the bottom edge. Left to right:
- 8 inventory slots (screenshot shows gun "7", skateboard, 5 empty, a powder bag "10x"). Fan guides say slots 1-9 {the 9th may be the item beside the separator; unverified}.
- A thin vertical divider (about 1 px, low-opacity white).
- A clipboard/pen slot (journal or tasks) [C, icon]. Purpose {unverified}.
- A cash slot: banknote icon, balance "$2,486" in bright green, tinted green slot.
- An online/bank slot: card icon, balance "$23,500" in bright cyan/blue, tinted dark teal slot with brighter teal border.

Measured geometry (from the 1920x1080 image):
- Slot: about 75 x 75 px, rounded square, radius about 10 px.
- Pitch about 95 px (gap about 20 px).
- Strip spans x about 448 to 1493 (about 1045 px wide), slot tops at y about 983, bottoms at y about 1057, so bottom margin about 23 px. The strip is not perfectly centred on 960 (it is centred near 970).
- Empty slot: dark translucent fill (roughly black at 35-45% opacity), 1-2 px slightly lighter border, so the world shows through.
- Stack counts: small text in the bottom-right of the slot. Plain count for a weapon (ammo, "7") in white; "10x" for a stack in amber/orange (#E0A030-ish). A blue star icon in the top-left marks a product quality/rank {star meaning unverified}.
- Item icons: flat 2D renders of the 3D item, about 50-55 px tall, centred in the slot, no outline.
- Selected slot: NOT visible in screenshot 7 (nothing equipped), so selection style is {unverified}. In-game it is commonly a brighter border/slight scale-up {unverified}.

### Cash and online balance [C, S]
Not a top corner counter. They live in the right end of the bottom strip as two slot-like tiles (see above). dotesports snippet: HUD shows "cash and online (debit) balance" plus slots 1-9. Cash is green, online is blue. This is the single most recognisable Schedule I HUD trait.

### Time/day, health, crosshair, prompts, notifications [not confirmed]
- Time/day: {unverified} small clock/day text near the top-right or bottom-left with day name; no screenshot shows it.
- Crosshair: {unverified}; likely a small centre dot. Screenshot 2 (shotgun) is a clean marketing shot with no HUD.
- Interaction prompts: {unverified}. Dialogue (screenshot 5, below) shows how text is styled in this game.
- Notifications: {unverified}.
- Hide HUD: console `hideui` removes it; there is no menu toggle [S, dotesports].

### Dialogue overlay [C, screenshot 5]
- NPC line: white text, centred just above the character's chest, no box, about 20 px, soft shadow.
- Choices: two full-width-ish rows (about 465 x 42 px each, left edge about 727 px, top about 630 and 675) with dark translucent fill (about #222 at 55-60%), rounded corners about 8 px. Text italic, white, with the key hint in light blue italic brackets: "[1] Yeah", "[2] Not yet".
- Choices appear low-centre over the character's body.

### Other in-world UI [C]
- Blackjack panel (screenshot 7): top-centre dark translucent rounded panel (about 800 x 150, at top y=0), title "Blackjack" bold white, grey subtext, a player tile with name and green bet "$610" and small grey label "Bet Amount". Hit button is dark red (#8E2B33-ish), Stand is near-black (#1E2228-ish) in rounded bars about 300 x 40 on the right. Totals are in italic amber/gold.
- Business computer (screenshot 11): a diegetic CRT screen with a dark navy (#2A4560-ish) panel, header "Business Management" bold white, a light blue chevron progress bar, an orange "Launder" button (#F8A01A-ish), green dollar amounts, light-blue small labels. The game puts menus on in-world screens.

## 2. Health bar
- Vanilla visibility is a setting: a patch added "Health Bar Visibility" in Display Settings, default "In Inventory" (only visible in the inventory/backpack view), other option "always on screen" [S, search snippet, patch title "Release Notes - v0.1k - HEALTH UI" on SteamDB; patch text not read].
- So by default the on-foot HUD shows no health bar at all. That matches screenshot 7 (no bar).
- Enemy health bars: added in an earlier update; they appear only after damage and show for about 3 seconds [S].
- Look of the vanilla bar {unverified}. The fan mod places its bar "just above your inventory UI" (confirms bottom-centre placement of the vanilla row) and offers fade after 10 s idle (speed 5) or only-on-damage [C, Thunderstore mod page]. Mod defaults: font 12, fade delay 10 s. These describe the mod, not the vanilla bar.
- A separate fan XP bar mod draws a full-width bar at the bottom of the screen (rank + progress), which suggests vanilla has no always-on XP bar {inference}.

## 3. Hotbar / backpack
- Hotbar: 8 visible slots in screenshot, fan sources say 9 (keys 1-9) [S]. Number keys select; item icons flat; stack counts bottom-right. Full detail in section 1.
- Backpack opening and the inventory grid look: not seen. {unverified} Opened with Tab / a key; likely a grid screen with the health bar visible only there (by the vanilla default above).

## 4. Phone UI [C, screenshot 13, plus snippets]
- Held up as a big on-screen phone, centred, about 490 x 925 px (x 715-1205, y 78-1000), vertical. Background world is blurred and dimmed.
- Body: dark brown/near-black (#1E1410-ish) chunky rounded rectangle, radius about 50 px, with an earpiece slot at the top and a home button (rounded rectangle, brown) at the bottom. Cartoon/cel look, slightly rough outline.
- Screen (about 400 x 740 px): light mode, off-white #F0F0EE, header bar light grey (#E6E6E4) with a blue back chevron, round contact avatar and the name in dark bold sans ("Trent Sherman").
- Messages: light grey rounded speech bubble (#DADAD8, radius about 20 px) with dark text about 24 px; money amounts in green (#3CC84B-ish). Replies are two blue pill buttons (#4DAEE3-ish) with white text, stacked at the bottom.
- Style is iMessage-like. App grid, home screen icons: not seen {unverified}. A mobile banking mod handles ATM deposits/withdrawals through the phone, implying a banking-capable phone [S].

## 5. Main menu
Not confirmed. No source found describing it. Search found only that a mod (HonestMainMenu) changes Continue/Load buttons, implying the vanilla menu has Continue / New Game style buttons [S]. The RV/outside-camera idea is {unverified}; I found nothing supporting it.

## 6. Visual language
- Low-poly, flat-shaded, cartoon 3D world with warm/cool colour-graded lighting (purple grow lights, orange dusk, rain at night).
- UI is minimal and mostly diegetic or translucent: dark semi-transparent rounded tiles, white text, a few saturated accents (money green, bank cyan, amber for counts/totals, orange for primary action, red for danger).
- Font: a clean humanist sans-serif, medium/bold weight for UI, italic for choices and totals. The exact face is {unverified}; it looks like Open Sans / Noto Sans-style in the hotbar numbers and dialogue.
- Rounded corners everywhere (8-12 px on small tiles, larger on the phone). No heavy borders, no gradients except subtle tints.
- Praise/dislike: not sourced. The only visible community signals are mods (health bar, XP bar, hide-UI, main-menu) {inference: players want an always-on health/XP readout and a quicker Continue button}. HUD layout drift of the mod's bar after HUD changes (mod v1.5.1 note) shows the HUD changed between updates.

---

# Spec for House Money (1920x1080 reference)

Scale everything with `--u: calc(100vw / 1920)`; treat 1920x1080 as the design size.

## Screen zones
| Zone | Box | Contents |
|---|---|---|
| Bottom strip | centred, bottom 24 px, height 75, width about 1045 | 8 item slots, divider, journal slot, cash tile, bank tile |
| Top-centre panel | top 0, 800 x 150, centred | context panel for minigames (blackjack style) only when active |
| Dialogue | NPC line at about y 530; choices at y 630-720, x 727-1190 | white line + 2-4 choice rows |
| Phone | 490 x 925, centred, y 78 | overlay on dim 55% black + blur 6 px |
| Top-right {my choice} | 24 px margins | day/time text, no box |
| Health | 360 x 14 px, centred, 14 px above the strip (y 955) | hidden by default |
| Crosshair | 6 px dot at 960,540 | white 85% opacity, 1 px dark shadow |
| Prompt | below crosshair at y 600 | key chip + verb text |
| Notifications | top-left stack, x 24, y 24, 320 wide | toast cards |

## Component styles
- Slot: 75x75, radius 10, fill rgba(0,0,0,0.40), border 1.5 px rgba(255,255,255,0.10). Selected: border #FFFFFF 90%, fill rgba(255,255,255,0.14), scale 1.06.
- Slot count: 16 px bold, bottom-right 6 px inset, white; "Nx" stacks amber #E8A83A. Quality star: 14 px #4DAEE3 top-left.
- Cash tile: same box, fill rgba(30,80,30,0.55), amount 19 px bold #3DDC3D; Bank tile: fill rgba(10,60,80,0.65), border 1.5 px rgba(60,190,230,0.6), amount #3CC8F0.
- Divider: 1 x 60 px, rgba(255,255,255,0.12), 20 px margin.
- Panels (top/dialogue): rgba(20,20,22,0.60), radius 12, no border.
- Choice rows: 465x42, rgba(34,34,34,0.58), radius 8, italic 22 px white; key hint `[1]` #7CC4F0.
- Buttons: primary #F8A01A (text #1A1A1A), danger #8E2B33, neutral #1E2228, radius 8, height 40, 18 px bold.
- Health bar: track rgba(0,0,0,0.5) radius 7; fill #D8403F (flash #FFFFFF 40% on hit), 14 px high, small "72 / 100" 12 px label right-aligned. {Colours are my design; vanilla look unverified.}
- Phone: body #1E1410 radius 50, screen #F0F0EE, header #E6E6E4, bubble #DADAD8 radius 20 text #222 24 px, accent blue #4DAEE3, money green #3CC84B.
- Fonts: "Open Sans" / "Noto Sans" self-hosted (SemiBold for UI, Bold for money, SemiBold Italic for choices); fallback `system-ui, "Segoe UI", sans-serif`. Text shadow `0 1px 3px rgba(0,0,0,.8)` on world-overlay text.

## Show/hide rules
- Strip: always visible on foot; hidden in phone, menus and cutscenes; dimmed to 35% opacity while a dialogue is open.
- Health: hidden by default (matches vanilla default "In Inventory"). Shows when (a) backpack/inventory open, (b) HP < 100 and damaged within 5 s, (c) HP < 30% persistently (pulsing). Add setting "Always" like vanilla.
- Cash/bank: always in strip; on change, tile flashes (green up, red down) and shows a "+$120" float above it for 1.2 s.
- Day/time: always, 14 px, 70% opacity, fades to 100% for 3 s at the hour change.
- Prompt: only when an interactable is under the crosshair within 2.5 m.
- Notifications: max 3 visible, 4 s each.
- Phone: toggle key opens; closes on same key or Esc.

## Animation timings
- Slot select: 80 ms ease-out (border + scale).
- Strip show/hide: 200 ms fade, 8 px translateY.
- Health show: fade-in 150 ms; auto-hide after 5 s idle, fade-out 400 ms. Damage: red flash 120 ms, bar eases down over 300 ms with a trailing lighter "ghost" segment 600 ms.
- Money float: rises 24 px, 1200 ms ease-out, fades last 400 ms.
- Toast: slide in from left 220 ms ease-out, out 180 ms ease-in.
- Dialogue choice: 120 ms fade, 40 ms stagger; hover brightens fill by 10%.
- Phone: slides up from y+120 px with 250 ms ease-out, world dims/blurs 250 ms; message bubble pop 150 ms (scale 0.9 to 1).
- Prompt: 100 ms fade.
