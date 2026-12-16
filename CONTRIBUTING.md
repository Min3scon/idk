# Contributing to House Money

This page is for people working on the code. Players don't need any of it: the game is played at https://min3scon.github.io/idk/.

Work happens on a branch and is merged to `main` once `npm test` and `npm run build` pass; every push to `main` publishes the site. Project rules for code are in [CLAUDE.md](CLAUDE.md), the design in [docs/spec](docs/spec), and the code map in [docs/architecture-map.md](docs/architecture-map.md).

## Run locally

```sh
npm install
npm run dev
```

Open http://localhost:5173. A friend on the same Wi-Fi can open the **Network** URL that
Vite prints. To play in a specific room, share a link with `?room=CODE`
(e.g. `http://localhost:5173/?room=PIZZA`).

## Play with friends over the internet

Deploy the game (see below) and send everyone the URL, optionally with `?room=CODE`.

## Deploy

The production server (`server/index.ts`) serves the built client from `dist/` and
WebSockets at `/ws` on `PORT` (default 8787).

**Render:** push to GitHub, then in Render choose **New → Blueprint** and connect the repo.
It picks up `render.yaml` (one free web service). Free instances sleep when idle, so the
first visit after a while takes ~30–60 s to wake up.

Every push to `main` redeploys and restarts the server. Render's auto-deploy does this, and as a
backup `.github/workflows/render-deploy.yml` calls the service's deploy hook. To enable that, copy the
hook URL (Render: service > Settings > Deploy Hook) into a repo secret named `RENDER_DEPLOY_HOOK_URL`.
Open tabs then show an "update available" banner (`src/update.ts`).

**Docker:**

```sh
docker build -t lucky-lobby .
docker run -p 8787:8787 lucky-lobby
```

Then open http://localhost:8787.

Note: `tsx` (which runs the server) is a devDependency, so `npm ci` must install dev
dependencies. It does by default, unless `NODE_ENV=production` is set at install time
(don't set it during the build, or use `npm ci --include=dev`).

**GitHub Pages (static, solo mode):** `.github/workflows/pages.yml` builds and publishes the
client on every push to `main`. One-time setup: repo **Settings → Pages → Build and deployment →
Source = "GitHub Actions"** (then re-run the workflow from the Actions tab). Pages can't run the
WebSocket server, so the page falls back to **solo mode** (the same room rules running in your
browser, just you). For multiplayer, deploy the server on Render (above), then add a repo variable
**Settings → Secrets and variables → Actions → Variables → `SERVER_URL`** =
`wss://<your-service>.onrender.com/ws` and re-run the workflow. You can also point any build at a
server with `?server=wss://host/ws` in the URL.

## Project layout

- `shared/`: game rules, room state and network protocol used by both client and server.
- `server/`: Node WebSocket server; also serves `dist/` in production.
- `src/`: Vite + three.js browser client (world, avatars, games, UI).
