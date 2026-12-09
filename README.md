# Lucky Lobby

A goofy 3D multiplayer casino that runs in the browser. 2–8 friends share **one wallet of
fictional money** and try to hit each round's target. If the wallet hits zero, you're
bankrupt and the game is over. Play blackjack, roulette, and 3 silly challenges.

**Fictional money only. No real-money gambling.**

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

## Controls

| Key        | Action          |
| ---------- | --------------- |
| WASD / ←↑↓→ | Move           |
| E          | Sit / use       |
| Enter      | Chat            |
| Esc        | Close           |

## Deploy

The production server (`server/index.ts`) serves the built client from `dist/` and
WebSockets at `/ws` on `PORT` (default 8787).

**Render:** push to GitHub, then in Render choose **New → Blueprint** and connect the repo.
It picks up `render.yaml` (one free web service). Free instances sleep when idle, so the
first visit after a while takes ~30–60 s to wake up.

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
