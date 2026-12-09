// Lucky Lobby server: static files from dist/ + WebSocket rooms at /ws.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import { Room } from "../shared/room";
import type { ClientMsg, ServerMsg } from "../shared/protocol";

const PORT = Number(process.env.PORT) || 8787;
const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
const EMPTY_ROOM_MS = 60_000;
const MAX_MSG = 4096;

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".gif": "image/gif", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".webp": "image/webp", ".woff": "font/woff",
  ".woff2": "font/woff2", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".glb": "model/gltf-binary", ".txt": "text/plain; charset=utf-8",
};

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse) {
  let rel: string;
  try {
    rel = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  let file = path.resolve(DIST, "." + rel);
  if (file !== DIST && !file.startsWith(DIST + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  const send = (f: string) =>
    fs.readFile(f, (err, data) => {
      if (err) {
        res.writeHead(404, { "content-type": "text/plain" }).end("Not found (did you run `npm run build`?)");
        return;
      }
      res.writeHead(200, { "content-type": TYPES[path.extname(f).toLowerCase()] ?? "application/octet-stream" }).end(data);
    });
  fs.stat(file, (err, st) => {
    if (!err && st.isDirectory()) file = path.join(file, "index.html");
    else if (err && !path.extname(file)) file = path.join(DIST, "index.html"); // SPA fallback
    send(file);
  });
}

const server = http.createServer(serveStatic);
const wss = new WebSocketServer({ server, path: "/ws", maxPayload: MAX_MSG });

interface RoomEntry { room: Room; sockets: Map<string, WebSocket>; emptySince: number; joining: WebSocket | null }
const rooms = new Map<string, RoomEntry>();

function genCode(): string {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (;;) {
    let c = "";
    for (let i = 0; i < 4; i++) c += A[crypto.randomInt(A.length)];
    if (!rooms.has(c)) return c;
  }
}
function normCode(raw: unknown): string {
  const c = typeof raw === "string" ? raw.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
  return /^[A-Z0-9]{4,6}$/.test(c) ? c : genCode();
}

function getRoom(code: string): RoomEntry {
  const found = rooms.get(code);
  if (found) return found;
  const entry: RoomEntry = { room: null as unknown as Room, sockets: new Map(), emptySince: 0, joining: null };
  const send = (to: string | null, msg: ServerMsg) => {
    const data = JSON.stringify(msg);
    if (to === null) {
      for (const ws of entry.sockets.values()) if (ws.readyState === ws.OPEN) ws.send(data);
    } else {
      const ws = entry.sockets.get(to) ?? entry.joining;
      if (ws && ws.readyState === ws.OPEN) ws.send(data);
    }
  };
  entry.room = new Room({ code, now: () => Date.now(), rng: secureRandom, send });
  rooms.set(code, entry);
  return entry;
}

const alive = new WeakMap<WebSocket, boolean>();

wss.on("connection", (ws) => {
  alive.set(ws, true);
  ws.on("pong", () => alive.set(ws, true));
  let entry: RoomEntry | null = null;
  let playerId: string | null = null;
  const socketId = crypto.randomUUID();

  ws.on("message", (raw, isBinary) => {
    if (isBinary) return;
    const text = raw.toString();
    if (text.length > MAX_MSG) return;
    let msg: ClientMsg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;
    if (!entry) {
      if (msg.t !== "join") return;
      const e = getRoom(normCode(msg.room));
      // join() sends "welcome" to the new id before we know it: route unknown targets to the joining socket.
      e.joining = ws;
      let id: string | null;
      try {
        id = e.room.join(socketId, msg);
      } finally {
        e.joining = null;
      }
      if (!id) {
        ws.send(JSON.stringify({ t: "error", msg: "Room is full (8 players max)" } satisfies ServerMsg));
        ws.close();
        return;
      }
      const old = e.sockets.get(id);
      e.sockets.set(id, ws);
      if (old && old !== ws) old.close();
      entry = e;
      playerId = id;
      return;
    }
    if (msg.t === "join") return;
    entry.room.handle(playerId!, msg);
  });

  ws.on("close", () => {
    if (entry && playerId && entry.sockets.get(playerId) === ws) {
      entry.sockets.delete(playerId);
      entry.room.disconnect(playerId);
    }
  });
});

setInterval(() => {
  const now = Date.now();
  for (const [code, e] of rooms) {
    e.room.tick();
    if (e.room.empty) {
      if (!e.emptySince) e.emptySince = now;
      else if (now - e.emptySince > EMPTY_ROOM_MS) rooms.delete(code);
    } else e.emptySince = 0;
  }
}, 50);

setInterval(() => {
  for (const ws of wss.clients) {
    if (alive.get(ws) === false) {
      ws.terminate();
      continue;
    }
    alive.set(ws, false);
    ws.ping();
  }
}, 10_000);

server.listen(PORT, () => console.log(`Lucky Lobby server on http://localhost:${PORT} (ws at /ws, static from ${DIST})`));

/**
 * Anti-cheat: all game outcomes (cards, wheel, dice, races) come from the OS's cryptographically
 * secure generator, so knowing the source code doesn't let anyone predict the next card or spin.
 * Values are drawn in batches for speed.
 */
function secureRandom(): number {
  if (randPos >= randBuf.length) {
    crypto.getRandomValues(randBuf);
    randPos = 0;
  }
  return randBuf[randPos++] / 2 ** 32;
}
const randBuf = new Uint32Array(1024);
let randPos = randBuf.length;
