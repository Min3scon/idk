# CLAUDE.md

Shared instructions for Claude Code. Three people work on this repo, each with their own
Claude Code. This file is committed, so every session reads the same rules. Keep it short
and current: if a rule here is wrong, fix it in a PR rather than working around it.

Personal preferences go in `CLAUDE.local.md` (gitignored), not here.

## Project

<!-- TODO: fill in once decided -->
- **What it is:** "Swarm 3D" (working name): a 3D browser arena survival game for PC and phone,
  with coins, permanent upgrades, daily streaks, self-bets and coin-stake friend challenges.
- **Stack:** TypeScript, Vite, three.js. No backend yet (progress is saved in localStorage).
- **How to install:** `npm install`
- **How to run:** `npm run dev`, then open the printed URL (the "Network" URL works on a phone on the same Wi-Fi)
- **How to test:** `npm run build` (type-checks and builds). No automated tests yet.
- **How to lint/format:** _TBD_
- **Layout:** `src/sim.ts` game rules (no drawing), `src/render.ts` 3D visuals, `src/main.ts` screens
  and flow, `src/upgrades.ts` balance numbers, `src/challenge.ts` friend challenge links.

When the stack is chosen, update this section in the same PR that adds it.

## Git workflow

- `main` is always working. Never commit or push directly to `main`.
- One branch per task, named `<name>/<short-description>` (e.g. `sam/login-page`).
- Pull `main` before starting, and rebase on it before opening a PR.
- Open a pull request to merge; another teammate reviews it before merge.
- Keep PRs small and focused on one thing. Don't mix refactors with features.
- Commit messages: short imperative summary line (`Add login form`), then details if needed.
- Never force-push to a branch someone else is working on.
- Never commit secrets, `.env` files, API keys, or large generated files.

## Working with other people's code

- Before changing a file, check whether someone else's open PR touches it
  (`gh pr list`, `gh pr diff <n>`). If so, coordinate instead of editing over them.
- Don't rewrite or reformat code outside the scope of your task.
- Don't delete or rename shared files/functions without saying so in the PR description.
- If you hit a merge conflict, resolve it by keeping both people's intent; ask if unsure.

## Instructions for Claude

- Follow the existing structure and style of the code before inventing new patterns.
- Prefer small, simple changes. Don't add dependencies without mentioning it in the PR.
- Run the tests and linter (see Project above) before saying work is done, and report
  failures honestly.
- When a decision affects the whole team (new library, folder layout, API shape),
  record it in **Decisions** below as part of the same PR.
- If you learn a command, gotcha, or convention others will need, add it to this file.

## Decisions

Log of team-wide choices, newest first. One line each: date, decision, why.

- 2026-12-09 — Betting uses in-game coins only: earned by playing, never sold, never cashed out.
  Selling coins (or anything that buys bets) would make it gambling under UK law. Sell cosmetics instead.
- 2026-12-09 — Build a 3D web game in TypeScript + Vite + three.js, so it runs on PC and phone with no install.

- 2026-12-02 — Vendor Matt Pocock's skills (github.com/mattpocock/skills @ fe3b143, MIT) into
  `.claude/skills/` so all three of us get the same skills. Update by re-copying from upstream.
- 2026-12-02 — Use feature branches + PRs with review; `main` stays working.
