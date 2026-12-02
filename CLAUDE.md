# CLAUDE.md

Shared instructions for Claude Code. Three people work on this repo, each with their own
Claude Code. This file is committed, so every session reads the same rules. Keep it short
and current: if a rule here is wrong, fix it in a PR rather than working around it.

Personal preferences go in `CLAUDE.local.md` (gitignored), not here.

## Project

<!-- TODO: fill in once decided -->
- **What it is:** a league and tournament platform for gaming communities (Discord servers,
  creator-run events, university esports societies): signups, brackets, scheduling, results,
  and player stats history. Organisers pay a monthly subscription. The moat is the history.
- **Stack (proposed, change in a PR if you disagree):** TypeScript everywhere; Next.js frontend;
  Postgres database; Stripe for billing.
- **Who does what:** Jack = backend, results and stats engine. Lucas = public league pages and
  streamer overlays. Charlie = organiser dashboard and the student/society side.
- **How to install:** _TBD_
- **How to run:** _TBD_
- **How to test:** _TBD_
- **How to lint/format:** _TBD_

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

- 2026-12-02 — Build a league/tournament platform for gaming communities, picked from our
  three answers in docs/ideas/team-questions.md (all know gaming; Jack backend, Lucas and
  Charlie frontend). Stack proposed: TypeScript, Next.js, Postgres, Stripe.
- 2026-12-02 — Vendor Matt Pocock's skills (github.com/mattpocock/skills @ fe3b143, MIT) into
  `.claude/skills/` so all three of us get the same skills. Update by re-copying from upstream.
- 2026-12-02 — Use feature branches + PRs with review; `main` stays working.
