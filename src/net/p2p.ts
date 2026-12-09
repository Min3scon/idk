// Peer-to-peer rooms for the static (GitHub Pages) build, where there is no game server.
//
// The first browser to open a room code claims the PeerJS id `lucky-lobby-v1-<CODE>` and becomes the
// HOST: it runs the real shared Room (same rules, same validation as server/index.ts) and every other
// browser that opens the same code connects to it over a WebRTC DataConnection as a CLIENT.
//
// Honest limitation: in P2P mode the host's browser is the authority. Clients' messages are untrusted
// and go through Room.handle exactly like on the server, so clients can't cheat any more than against
// the real server; but the host runs the room in their own browser and could tamper with it (devtools).
// Coins here are in-game only, so that's acceptable for playing with friends. When the host leaves,
// the room ends for everyone (no host migration): clients show "reconnecting" and keep retrying the
// host id, so if the host reloads the page, they rejoin the host's new room.
//
// Signalling uses the free public PeerJS server (0.peerjs.com) and Google STUN. No TURN server, so
// some strict networks (symmetric NAT, some mobile carriers) can't connect peer-to-peer.
//
// The transport is injectable (P2PTransport) so the host/client logic can be tested in memory.
import { Room } from "../../shared/room";
import type { ChallengeInfo, ClientMsg, Look, RoomState, ServerMsg } from "../../shared/protocol";
import type { MsgOf, Net } from "./types";

const TICK_MS = 50; // same as server/index.ts
const MAX_MSG = 4096; // same as server/index.ts
const CONNECT_TIMEOUT_MS = 8000;
const RETRY_MS = 3000;
const KEY_STORAGE = "luckylobby.key";
export const PEER_PREFIX = "lucky-lobby-v1-";

// ---- transport ----

/** One reliable, ordered message channel carrying JSON values. */
export interface P2PConn {
  send(data: unknown): void;
  onData(cb: (data: unknown) => void): void;
  /** Called once when the channel closes or fails. */
  onClose(cb: () => void): void;
  close(): void;
}

export interface P2PTransport {
  /** Claim `id` and accept connections. Resolves "taken" if someone else already holds it. */
  listen(id: string, onConn: (c: P2PConn) => void): Promise<"ok" | "taken">;
  /** Open a channel to the peer holding `id` (rejects if nobody holds it). */
  connect(id: string): Promise<P2PConn>;
  /** Drop everything (used when giving up). */
  destroy(): void;
}

/** The real transport: PeerJS (loaded on demand so the main bundle doesn't pay for it). */
export async function peerjsTransport(): Promise<P2PTransport> {
  const { Peer } = await import("peerjs");
  type PeerT = InstanceType<typeof Peer>;
  type DataConn = ReturnType<PeerT["connect"]>;
  let hostPeer: PeerT | null = null;
  let clientPeer: PeerT | null = null;
  let clientReady: Promise<PeerT> | null = null;
  let pending: ((e: Error) => void) | null = null;

  const wrap = (c: DataConn): P2PConn => {
    let closed = false;
    const closeCbs: (() => void)[] = [];
    const fire = () => {
      if (closed) return;
      closed = true;
      for (const cb of closeCbs) cb();
    };
    c.on("close", fire);
    c.on("error", fire);
    return {
      send: (d) => {
        if (c.open) void c.send(d);
      },
      onData: (cb) => void c.on("data", cb),
      onClose: (cb) => void closeCbs.push(cb),
      close: () => {
        c.close();
        fire();
      },
    };
  };

  return {
    listen(id, onConn) {
      return new Promise((resolve, reject) => {
        const peer = new Peer(id, { debug: 0 });
        let opened = false;
        peer.on("open", () => {
          opened = true;
          hostPeer = peer;
          resolve("ok");
        });
        peer.on("connection", (c) => {
          c.on("open", () => onConn(wrap(c)));
        });
        // Keep the id claimed if the signalling socket drops, so friends can still find us.
        peer.on("disconnected", () => {
          if (!peer.destroyed) setTimeout(() => !peer.destroyed && peer.disconnected && peer.reconnect(), 2000);
        });
        peer.on("error", (err) => {
          if (opened) return;
          peer.destroy();
          if ((err as { type?: string }).type === "unavailable-id") resolve("taken");
          else reject(new Error(`Can't reach the matchmaking server (${(err as { type?: string }).type ?? err.message})`));
        });
      });
    },
    async connect(id) {
      if (!clientReady) {
        clientReady = new Promise<PeerT>((resolve, reject) => {
          const peer = new Peer({ debug: 0 });
          let opened = false;
          peer.on("open", () => {
            opened = true;
            clientPeer = peer;
            resolve(peer);
          });
          peer.on("error", (err) => {
            const type = (err as { type?: string }).type;
            if (!opened) {
              clientReady = null;
              peer.destroy();
              reject(new Error(`Can't reach the matchmaking server (${type ?? err.message})`));
            } else if (type === "peer-unavailable") pending?.(new Error("The host isn't there"));
          });
          peer.on("disconnected", () => {
            if (!peer.destroyed) setTimeout(() => !peer.destroyed && peer.disconnected && peer.reconnect(), 2000);
          });
        });
      }
      const peer = await clientReady;
      return new Promise<P2PConn>((resolve, reject) => {
        const c = peer.connect(id, { reliable: true, serialization: "json" });
        const done = (e: Error | null) => {
          if (pending === fail) pending = null;
          clearTimeout(t);
          if (e) {
            c.close();
            reject(e);
          } else resolve(wrap(c));
        };
        const fail = (e: Error) => done(e);
        pending = fail;
        const t = setTimeout(() => done(new Error("Timed out connecting to the host")), CONNECT_TIMEOUT_MS);
        c.on("open", () => done(null));
        c.on("error", (e) => done(e instanceof Error ? e : new Error(String(e))));
      });
    },
    destroy() {
      hostPeer?.destroy();
      clientPeer?.destroy();
    },
  };
}

// ---- shared helpers ----

function secureRandom(): number {
  if (randPos >= randBuf.length) {
    crypto.getRandomValues(randBuf);
    randPos = 0;
  }
  return randBuf[randPos++] / 2 ** 32;
}
const randBuf = new Uint32Array(1024);
let randPos = randBuf.length;

function randomKey(): string {
  return (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 64);
}
function reconnectKey(): string {
  try {
    let k = sessionStorage.getItem(KEY_STORAGE);
    if (!k) {
      k = randomKey();
      sessionStorage.setItem(KEY_STORAGE, k);
    }
    return k;
  } catch {
    return randomKey(); // no sessionStorage (tests, private mode)
  }
}

/** Room codes are 4-6 of A-Z0-9 (same rule as the server); anything else gets a fresh random code. */
export function p2pCode(raw: string): string {
  const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/^[A-Z0-9]{4,6}$/.test(c)) return c;
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 4; i++) out += A[Math.floor(secureRandom() * A.length)];
  return out;
}

type Status = "online" | "reconnecting";

/** A Net whose state is updated from each ServerMsg before subscribers run. Mirrors client.ts/local.ts. */
function makeNet(clock: "local" | "remote") {
  const subs = new Map<string, Set<(m: ServerMsg) => void>>();
  const statusSubs = new Set<(s: Status) => void>();
  let offset = 0;
  let sendImpl: (msg: ClientMsg) => void = () => {};
  const net = {
    myId: "",
    state: null as unknown as RoomState,
    challenges: [] as ChallengeInfo[],
    status: "reconnecting" as Status,
    serverNow: () => Date.now() + offset,
    send(msg: ClientMsg) {
      sendImpl(msg);
    },
    on<T extends ServerMsg["t"]>(type: T, cb: (msg: MsgOf<T>) => void) {
      let set = subs.get(type);
      if (!set) subs.set(type, (set = new Set()));
      const f = cb as (m: ServerMsg) => void;
      set.add(f);
      return () => void set!.delete(f);
    },
    onStatus(cb: (s: Status) => void) {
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
  const setStatus = (s: Status) => {
    if (net.status === s) return;
    net.status = s;
    for (const cb of [...statusSubs]) cb(s);
  };
  const apply = (msg: ServerMsg) => {
    const st = net.state;
    switch (msg.t) {
      case "welcome":
        net.myId = msg.you;
        net.state = msg.state;
        net.challenges = msg.challenges;
        if (clock === "remote") offset = msg.serverTime - Date.now();
        return;
      case "snap": {
        if (clock === "remote" && typeof msg.serverTime === "number") offset = offset * 0.9 + (msg.serverTime - Date.now()) * 0.1;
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
  return {
    net,
    emit,
    apply,
    setStatus,
    setSend: (f: (msg: ClientMsg) => void) => void (sendImpl = f),
  };
}

/** A timer that doesn't keep Node (tests) alive; a plain setTimeout in browsers. */
function background(f: () => void, ms: number) {
  const t = setTimeout(f, ms);
  (t as unknown as { unref?(): void }).unref?.();
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(what)), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

// ---- entry point ----

export type P2PMode = "p2p-host" | "p2p-client";

export async function connectP2P(
  room: string,
  profile: { name: string; look: Look; level: number },
  opts: { transport?: P2PTransport; onMode?(mode: P2PMode, info: string): void; tickMs?: number } = {},
): Promise<Net> {
  const code = p2pCode(room);
  const peerId = PEER_PREFIX + code;
  const transport = opts.transport ?? (await peerjsTransport());
  try {
    // Accept connections only once the host room exists (queue any that arrive while we set up).
    let accept: ((c: P2PConn) => void) | null = null;
    const early: P2PConn[] = [];
    const got = await withTimeout(
      transport.listen(peerId, (c) => (accept ? accept(c) : early.push(c))),
      CONNECT_TIMEOUT_MS,
      "Timed out reaching the matchmaking server",
    );
    if (got === "ok") {
      const host = await startHost(code, profile, opts.tickMs ?? TICK_MS);
      accept = host.accept;
      for (const c of early.splice(0)) accept(c);
      opts.onMode?.("p2p-host", `Hosting room ${code} in this browser`);
      return host.net;
    }
    const net = await startClient(code, peerId, profile, transport);
    opts.onMode?.("p2p-client", `Joined room ${code} hosted by a friend's browser`);
    return net;
  } catch (e) {
    transport.destroy();
    throw e;
  }
}

// ---- host: the real Room runs here ----

async function startHost(code: string, profile: { name: string; look: Look; level: number }, tickMs: number) {
  const LOCAL = Symbol("local");
  const conns = new Map<string, P2PConn>(); // player id -> remote channel
  let joining: P2PConn | typeof LOCAL | null = null;
  let localId = "";
  const local = makeNet("local");
  local.setStatus("online");

  // Local player: in-order async delivery of copies, like local.ts (the room never shares objects with the UI).
  let welcomed = false;
  const queue: ServerMsg[] = [];
  let flushing = false;
  const flush = () => {
    flushing = false;
    while (queue.length) {
      const msg = queue.shift()!;
      if (!welcomed && msg.t !== "welcome") continue;
      if (msg.t === "welcome") welcomed = true;
      local.apply(msg);
      local.emit(msg);
    }
  };
  const toLocal = (msg: ServerMsg) => {
    queue.push(JSON.parse(JSON.stringify(msg)) as ServerMsg);
    if (!flushing) {
      flushing = true;
      setTimeout(flush, 0);
    }
  };

  const send = (to: string | null, msg: ServerMsg) => {
    if (to === null) {
      if (localId || joining === LOCAL) toLocal(msg);
      for (const c of conns.values()) c.send(msg);
      return;
    }
    if (to === localId) return toLocal(msg);
    // During join() the only addressed message is the newcomer's "welcome": route it to the joining channel
    // (not to an old channel with the same reconnect key).
    if (joining === LOCAL) return toLocal(msg);
    if (joining) return joining.send(msg);
    conns.get(to)?.send(msg);
  };

  const room = new Room({ code, now: () => Date.now(), rng: secureRandom, send });
  joining = LOCAL;
  let id: string | null;
  try {
    id = room.join("host", { t: "join", room: code, key: reconnectKey(), ...profile });
  } finally {
    joining = null;
  }
  if (!id) throw new Error("Couldn't start the room");
  localId = id;
  const iv = setInterval(() => room.tick(), tickMs);
  (iv as unknown as { unref?(): void }).unref?.(); // Node (tests): don't keep the process alive

  local.setSend((msg) => {
    const copy = JSON.parse(JSON.stringify(msg)) as ClientMsg;
    setTimeout(() => {
      if (copy.t !== "join") room.handle(localId, copy);
    }, 0);
  });

  // Each remote channel is one player, handled exactly like a WebSocket in server/index.ts.
  const accept = (c: P2PConn) => {
    let playerId: string | null = null;
    let socketId = randomKey();
    c.onData((raw) => {
      let msg: ClientMsg;
      try {
        // Untrusted input: size-check and re-parse so only plain JSON reaches the room.
        const text = typeof raw === "string" ? raw : JSON.stringify(raw);
        if (typeof text !== "string" || text.length > MAX_MSG) return;
        msg = JSON.parse(text);
      } catch {
        return;
      }
      if (!msg || typeof msg !== "object" || typeof msg.t !== "string") return;
      if (!playerId) {
        if (msg.t !== "join") return;
        joining = c;
        let id: string | null;
        try {
          id = room.join(socketId, { ...msg, room: code });
        } finally {
          joining = null;
        }
        if (!id) {
          c.send({ t: "error", msg: "Room is full (8 players max)" } satisfies ServerMsg);
          setTimeout(() => c.close(), 500); // let the error get out first
          return;
        }
        if (id === localId) return; // can't take over the host's own player
        const old = conns.get(id);
        conns.set(id, c);
        if (old && old !== c) old.close();
        playerId = id;
        return;
      }
      if (msg.t === "join") return;
      room.handle(playerId, msg);
    });
    c.onClose(() => {
      if (playerId && conns.get(playerId) === c) {
        conns.delete(playerId);
        room.disconnect(playerId);
      }
      socketId = "";
    });
  };

  await new Promise<void>((res) => {
    if (welcomed) return res();
    const off = local.net.on("welcome", () => {
      off();
      res();
    });
  });
  return { net: local.net as Net, accept };
}

// ---- client: talk to the host like client.ts talks to the server ----

async function startClient(code: string, peerId: string, profile: { name: string; look: Look; level: number }, transport: P2PTransport): Promise<Net> {
  const key = reconnectKey();
  const n = makeNet("remote");
  let conn: P2PConn | null = null;
  let everWelcomed = false;
  n.setSend((msg) => conn?.send(msg));

  return new Promise<Net>((resolve, reject) => {
    let settled = false;
    const fail = (e: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        conn?.close();
      } catch {
        /* ignore */
      }
      reject(e);
    };
    const timer = setTimeout(() => fail(new Error("Timed out joining the room (the host didn't answer)")), CONNECT_TIMEOUT_MS);

    const open = async () => {
      if (settled && !everWelcomed) return;
      let c: P2PConn;
      try {
        c = await transport.connect(peerId);
      } catch (e) {
        if (!everWelcomed) return fail(e instanceof Error ? e : new Error(String(e)));
        background(open, RETRY_MS);
        return;
      }
      conn = c;
      let closed = false;
      c.onData((raw) => {
        const msg = raw as ServerMsg;
        if (!msg || typeof msg !== "object" || typeof msg.t !== "string") return;
        n.apply(msg);
        if (msg.t === "welcome") {
          const again = everWelcomed;
          everWelcomed = true;
          n.setStatus("online");
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(n.net as Net);
          }
          n.emit(msg);
          if (again) {
            const { players: _p, tables: _t, ...run } = n.net.state;
            void _p;
            void _t;
            n.emit({ t: "state", state: run });
            for (const table of n.net.state.tables) n.emit({ t: "table", table });
          }
          return;
        }
        if (!everWelcomed) {
          if (msg.t === "error") fail(new Error(msg.msg)); // e.g. "Room is full"
          return;
        }
        n.emit(msg);
      });
      c.onClose(() => {
        if (closed || conn !== c) return;
        closed = true;
        if (!everWelcomed) return fail(new Error("The host closed the connection"));
        n.setStatus("reconnecting");
        n.emit({ t: "error", msg: "The host left the casino" });
        background(open, RETRY_MS); // if the host reloads, rejoin their new room
      });
      c.send({ t: "join", room: code, key, ...profile } satisfies ClientMsg);
    };
    void open();
  });
}
