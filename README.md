# House Money

A goofy co-op open-world crime game that runs in the browser. Up to 8 friends start broke in the
desert next to their old RV, the **Lucky Rover**, owing Big Sal the loan shark. Drive into Fortune
Bay and make money any way you like: steal cars, rob any building, brew and sell fizzy potions in
the Rover, and gamble at The House, the casino. A game by Jack.

**Play money only. No real-money gambling.** Play it at https://min3scon.github.io/idk/.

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

Default keys (rebind them in Settings).

| Key | Action |
| --- | --- |
| WASD | Move / drive |
| Mouse | Look, aim (right button), shoot or punch (left button) |
| E | Use, enter, talk |
| F | Get in or out of a car |
| Tab (hold) | Weapon wheel |
| P | Phone |
| M | Map |
| Esc | Pause (crew, invite code, settings) |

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
