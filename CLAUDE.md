# CLAUDE.md

Instructions for Claude Code in this repo. Keep it short and current: if a rule here is wrong, fix it.
Personal preferences go in `CLAUDE.local.md` (gitignored).

## Project

- **What it is:** House Money: a goofy co-op open-world crime game in the browser (PC). A crew of up
  to 8 friends starts broke next to their RV (the Lucky Rover), owes a loan shark, and makes money by stealing cars, robbing
  shops, brewing and selling bootleg potions, and gambling in a very good casino (the Lucky Lobby). Gamble With Your
  Friends look, GTA freedom, Schedule 1 co-op money. Play money only.
- **Stack:** TypeScript, Vite, three.js, PeerJS (P2P multiplayer on GitHub Pages), optional Node
  `ws` server (`server/`). Models are built in Blender from scripts in `assets-src/`.
- **Spec and decisions:** `docs/spec/open-world.md`, `docs/spec/DECISIONS.md`, `docs/spec/GLOSSARY.md`,
  `docs/spec/assets.md`. Code map: `docs/architecture-map.md`.
- **Install / run:** `npm install`, `npm run dev`, open the printed URL. Add `?debug=1` for the
  `window.__ll` test hook. Dev pages for single systems live in `dev/`.
- **Test:** `npm test` (node test runner, pure logic) and `npm run build` (typecheck + bundle).
- **Deploy:** push to `main`; `.github/workflows/pages.yml` publishes https://min3scon.github.io/idk/.

## Git workflow

- Solo project (Jack). Lucas and Charlie are play-testers, not developers.
- Work on a branch, merge to `main` when tests and build are green; `main` deploys to Pages.
- Commit messages: short imperative summary line, then details if needed.
- Never commit secrets, `.env` files, API keys, or large generated files (GLBs within budget are fine).

## Instructions for Claude

- Follow the existing structure: client gameplay in systems (`src/game/`), host rules in room
  modules (`shared/room/`), pure logic tested next to it.
- Prefer small, simple changes. Don't add dependencies without saying why.
- Run `npm test` and `npm run build` before saying work is done, and report failures honestly.
- Performance is a feature: no per-frame allocations in hot loops, shared materials, instancing,
  models within the triangle budgets in `docs/spec/assets.md`.
- Record decisions that affect the whole game in `docs/spec/DECISIONS.md`.

## Decisions (older, team era)

- 2026-12-09 — Betting uses in-game coins only: earned by playing, never sold, never cashed out.
  Selling coins (or anything that buys bets) would make it gambling under UK law. Sell cosmetics instead.
- 2026-12-09 — Build a 3D web game in TypeScript + Vite + three.js, so it runs on PC with no install.
- 2026-12-02 — Vendor Matt Pocock's skills (github.com/mattpocock/skills @ fe3b143, MIT) into
  `.claude/skills/`. Update by re-copying from upstream.
