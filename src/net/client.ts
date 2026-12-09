// Browser side of the room connection. Keeps a live RoomState copy and reconnects on drops.
import type { ChallengeInfo, ClientMsg, Look, RoomState, ServerMsg } from "../../shared/protocol";
import type { MsgOf, Net } from "./types";

const KEY_STORAGE = "luckylobby.key";
const RETRY_MS = 1500;
const FIRST_CONNECT_TIMEOUT_MS = 4000;

function reconnectKey(): string {
  try {
    let k = sessionStorage.getItem(KEY_STORAGE);
    if (!k) {
      k = (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 64);
      sessionStorage.setItem(KEY_STORAGE, k);
    }
    return k;
  } catch {
    return Math.random().toString(36).slice(2);
  }
}

/**
 * Where the game server lives, in order: `?server=` URL param, the VITE_SERVER_URL build variable
 * (e.g. wss://lucky-lobby.onrender.com/ws, needed when the page is on GitHub Pages), else this host's /ws.
 * http(s):// URLs are turned into ws(s)://, and a bare host gets /ws added.
 */
export function serverUrl(): string {
  let raw = "";
  try {
    raw = new URLSearchParams(location.search).get("server") ?? "";
  } catch {
    /* ignore */
  }
  if (!raw) raw = (import.meta.env.VITE_SERVER_URL as string | undefined) ?? "";
  raw = raw.trim();
  if (!raw) return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;
  if (!/^[a-z]+:\/\//i.test(raw)) raw = `${location.protocol === "https:" ? "wss" : "ws"}://${raw}`;
  const u = new URL(raw);
  if (u.protocol === "https:") u.protocol = "wss:";
  else if (u.protocol === "http:") u.protocol = "ws:";
  if (u.pathname === "/" || u.pathname === "") u.pathname = "/ws";
  return u.toString();
}

export async function connect(room: string, profile: { name: string; look: Look; level: number }): Promise<Net> {
  const url = serverUrl();
  const key = reconnectKey();
  const subs = new Map<string, Set<(m: ServerMsg) => void>>();
  const statusSubs = new Set<(s: "online" | "reconnecting") => void>();
  let ws: WebSocket | null = null;
  let offset = 0;
  let roomCode = room;
  let everWelcomed = false;

  const net = {
    myId: "",
    state: null as unknown as RoomState,
    challenges: [] as ChallengeInfo[],
    status: "reconnecting" as "online" | "reconnecting",
    serverNow: () => Date.now() + offset,
    send(msg: ClientMsg) {
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    },
    on<T extends ServerMsg["t"]>(type: T, cb: (msg: MsgOf<T>) => void) {
      let set = subs.get(type);
      if (!set) subs.set(type, (set = new Set()));
      const f = cb as (m: ServerMsg) => void;
      set.add(f);
      return () => void set!.delete(f);
    },
    onStatus(cb: (s: "online" | "reconnecting") => void) {
      statusSubs.add(cb);
      return () => void statusSubs.delete(cb);
    },
  };

  const emit = (msg: ServerMsg) => {
    const set = subs.get(msg.t);
    if (!set) return;
    for (const cb of [...set]) {
      try {
        cb(msg);
      } catch (e) {
        console.error("net subscriber failed", msg.t, e);
      }
    }
  };
  const setStatus = (s: "online" | "reconnecting") => {
    if (net.status === s) return;
    net.status = s;
    for (const cb of [...statusSubs]) cb(s);
  };

  /** Apply a server message to the local state. */
  const apply = (msg: ServerMsg) => {
    const st = net.state;
    switch (msg.t) {
      case "welcome":
        net.myId = msg.you;
        net.state = msg.state;
        net.challenges = msg.challenges;
        offset = msg.serverTime - Date.now();
        roomCode = msg.state.code;
        return;
      case "snap": {
        offset = offset * 0.9 + (msg.serverTime - Date.now()) * 0.1;
        if (!st) return;
        for (const s of msg.players) {
          const p = st.players.find((q) => q.id === s.id);
          if (p) Object.assign(p, { x: s.x, z: s.z, ry: s.ry, anim: s.anim });
        }
        return;
      }
      case "join":
      case "player": {
        if (!st) return;
        const i = st.players.findIndex((q) => q.id === msg.player.id);
        if (i >= 0) st.players[i] = msg.player;
        else st.players.push(msg.player);
        return;
      }
      case "leave":
        if (st) st.players = st.players.filter((q) => q.id !== msg.id);
        return;
      case "state":
        if (st) Object.assign(st, msg.state);
        return;
      case "wallet":
        if (st) st.money = msg.money;
        return;
      case "table": {
        if (!st) return;
        const i = st.tables.findIndex((t) => t.id === msg.table.id);
        if (i >= 0) st.tables[i] = msg.table;
        else st.tables.push(msg.table);
        return;
      }
      case "challenges":
        net.challenges = msg.challenges;
        return;
    }
  };

  return new Promise<Net>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        ws?.close();
      } catch {
        /* ignore */
      }
      reject(new Error("Can't reach the game server"));
    }, FIRST_CONNECT_TIMEOUT_MS);

    const open = () => {
      if (settled && !everWelcomed) return; // first connect already gave up
      const sock = new WebSocket(url);
      ws = sock;
      sock.onopen = () => sock.send(JSON.stringify({ t: "join", room: roomCode, key, ...profile } satisfies ClientMsg));
      sock.onmessage = (ev) => {
        let msg: ServerMsg;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        if (!msg || typeof msg.t !== "string") return;
        apply(msg);
        if (msg.t === "welcome") {
          const again = everWelcomed;
          everWelcomed = true;
          setStatus("online");
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(net as Net);
          }
          emit(msg);
          if (again) {
            const { players: _p, tables: _t, ...run } = net.state;
            void _p;
            void _t;
            emit({ t: "state", state: run });
            for (const table of net.state.tables) emit({ t: "table", table });
          }
          return;
        }
        if (!everWelcomed) {
          // e.g. "Room is full" before welcome
          if (msg.t === "error" && !settled) {
            settled = true;
            clearTimeout(timer);
            reject(new Error(msg.msg));
          }
          return;
        }
        emit(msg);
      };
      sock.onclose = () => {
        if (ws !== sock) return;
        if (!everWelcomed && settled) return; // first connect failed and was rejected: give up
        if (everWelcomed) setStatus("reconnecting");
        setTimeout(open, RETRY_MS);
      };
      sock.onerror = () => {
        /* onclose follows */
      };
    };
    open();
  });
}
