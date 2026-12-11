// Peer-to-peer rooms for the static (GitHub Pages) build, where there is no game server.
//
// One browser holds the PeerJS id `lucky-lobby-v1-<CODE>` and is the HOST: it runs the real shared Room
// (same rules, same validation as server/index.ts) and every other browser that opens the same code connects
// to it over a WebRTC DataConnection as a CLIENT.
//
// Reloads and host migration (so everyone stays in the same lobby):
//  - On startup a browser first tries to JOIN whoever holds the id; it only claims the id if nobody answers.
//    A tab that was already in this room (it has a saved snapshot, i.e. it was reloaded) keeps trying to join
//    for a few seconds before claiming, so a reloading host doesn't open a fresh empty room next to everyone.
//  - Every browser saves the run it sees (wallet, round, target, phase, timer, stats: see migrate.ts) to
//    sessionStorage each second, together with its reconnect key.
//  - When clients lose the host they elect a successor from their last view of the room (earliest joiner still
//    connected; the next one steps up after a delay if the favourite is gone too). The successor claims the id
//    (retrying while PeerJS still holds it for the old host) and starts a Room restored from its snapshot; the
//    others keep trying to connect to the same id meanwhile. Whoever wins, everyone ends up behind one id.
//  - No split brain: claiming the PeerJS id is atomic, and a browser that can't claim it never starts a room;
//    it keeps trying to connect as a client.
//
// Honest limitations:
//  - The host's browser is the authority. Clients' messages are untrusted and go through Room.handle exactly
//    like on the server, but the host could tamper with the room (devtools). Coins are in-game only, so that's
//    acceptable for playing with friends.
//  - Migration keeps the run (see migrate.ts) but not table hands in progress, challenge cooldowns, seats or
//    positions, and player ids change (everyone rejoins the new Room).
//  - If the host only loses the signalling server (not its friends) and another browser grabs the id in that
//    window, two rooms can exist until the old host's tab is reloaded. Rare; not handled.
//
// Signalling uses the free public PeerJS server (0.peerjs.com) and Google STUN. No TURN server, so
// some strict networks (symmetric NAT, some mobile carriers) can't connect peer-to-peer.
//
// The transport and storage are injectable so the host/client/migration logic can be tested in memory.
import { Room } from "../../shared/room";
import type { ChallengeInfo, ClientMsg, Look, RoomState, ServerMsg } from "../../shared/protocol";
import { SAVE_EVERY_MS, autosave, bigMoment, claimRank, keepSave, localSaves, parseSnapshot, playerKey, readSave, restoreRun, takeSnapshot, type RunSnapshot } from "./migrate";
import type { MsgOf, Net } from "./types";

const TICK_MS = 50; // same as server/index.ts
const MAX_MSG = 4096; // same as server/index.ts
const CONNECT_TIMEOUT_MS = 8000;
const KEY_STORAGE = "luckylobby.key";
const RUN_STORAGE = "luckylobby.p2p.run.";
export const PEER_PREFIX = "lucky-lobby-v1-";

export interface P2PTiming {
  /** Give up on one connect / listen / welcome attempt after this. */
  connectTimeoutMs: number;
  /** Pause between join/claim attempts while looking for the host. */
  retryMs: number;
  /** A reloaded tab tries to join this long before it may claim the host id itself. */
  probeMs: number;
  /** After losing the host, election rank r waits r × this before trying to claim the id. */
  staggerMs: number;
  /** At startup, give up (solo fallback) if we neither joined nor hosted within this. */
  startupGiveUpMs: number;
  /** How often the run snapshot is saved to sessionStorage. */
  saveMs: number;
  /** Keepalive: each end pings this often... */
  pingMs: number;
  /** ...and drops a channel that has been silent this long (see keepAlive). */
  deadMs: number;
  /** A client whose host has been silent this long asks the matchmaking server if the host is still there: a crashed
   *  tab's id is gone at once, so the crew takes over in seconds instead of waiting deadMs (Z15). */
  quietMs: number;
}
const DEFAULT_TIMING: P2PTiming = {
  connectTimeoutMs: CONNECT_TIMEOUT_MS,
  retryMs: 2000,
  probeMs: 5000,
  staggerMs: 8000,
  startupGiveUpMs: 60_000, // PeerJS can keep a dead host's id for a while
  saveMs: 1000,
  pingMs: 2000,
  deadMs: 20_000, // slow school laptops can stall ~10 s on load; a closed tab still leaves at once (bye)
  quietMs: 4000,
};

/** The bits of Storage we use (sessionStorage in browsers; injectable for tests). */
export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}
function defaultStorage(): KV | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

/** Extra P2P-only messages from the host (not part of the shared protocol): which player runs the room. */
interface P2PInfo {
  t: "p2p";
  host: string;
}
const isP2PInfo = (m: unknown): m is P2PInfo => !!m && typeof m === "object" && (m as P2PInfo).t === "p2p" && typeof (m as P2PInfo).host === "string";

// ---- transport ----

/** One reliable, ordered message channel carrying JSON values. */
export interface P2PConn {
  send(data: unknown): void;
  onData(cb: (data: unknown) => void): void;
  /** Called once when the channel closes or fails. */
  onClose(cb: () => void): void;
  close(): void;
  /** The link itself is down (WebRTC ICE disconnected/failed): a crashed tab's is within seconds, a hung tab's is not. */
  linkDown?(): boolean;
}

export interface P2PTransport {
  /** Claim `id` and accept connections. Resolves "taken" if someone else already holds it. */
  listen(id: string, onConn: (c: P2PConn) => void): Promise<"ok" | "taken">;
  /** Open a channel to the peer holding `id` (rejects if nobody holds it). */
  connect(id: string): Promise<P2PConn>;
  /** Drop everything (used when giving up). */
  destroy(): void;
}

/** PeerJS's JSON channel refuses (errors and so drops) any message of 16300 bytes or more, e.g. a joiner's first
 *  snapshot of a busy street with 4+ players. Bigger messages go as parts and are put back together on arrival.
 *  2500 chars is under the limit even if every char took 6 bytes (escaped) in the part's JSON. */
const PART_CHARS = 2500;
type Part = { t: "__part"; id: number; i: number; n: number; s: string };
const isPart = (d: unknown): d is Part => !!d && typeof d === "object" && (d as Part).t === "__part";

/** What to send for `data`: itself, or its JSON in parts. */
export function splitMessage(data: unknown, id: number): unknown[] {
  const s = JSON.stringify(data);
  if (s === undefined || s.length <= PART_CHARS) return [data];
  const n = Math.ceil(s.length / PART_CHARS), out: Part[] = [];
  for (let i = 0; i < n; i++) out.push({ t: "__part", id, i, n, s: s.slice(i * PART_CHARS, (i + 1) * PART_CHARS) });
  return out;
}

/** Put parts back together (the channel is ordered): returns the whole message once its last part is in. */
export function joiner() {
  let id = -1, got: string[] = [];
  return (d: unknown): { done: true; data: unknown } | { done: false } => {
    if (!isPart(d)) return { done: true, data: d };
    if (d.i === 0) { id = d.id; got = []; }
    if (d.id !== id || d.i !== got.length) return { done: false }; // a part from a message we didn't start: drop it
    got.push(d.s);
    if (got.length < d.n) return { done: false };
    const s = got.join("");
    got = [];
    return { done: true, data: JSON.parse(s) };
  };
}

const PING = { t: "__ping" }, BYE = { t: "__bye" };
const isCtl = (d: unknown, c: { t: string }) => !!d && typeof d === "object" && (d as { t?: unknown }).t === c.t;

/** PeerJS often never fires "close" when the far tab closes or crashes, so the host kept a ghost player holding a
 *  slot for good. Both ends ping every pingMs and close a channel that stays silent for deadMs (the host frees the
 *  slot; a client looks for the room again, which elects a new host). A closing page sends "bye" so the far end
 *  doesn't have to wait. Pings and byes never reach the room. quiet: silent for quiet.ms and the link is down (a crashed
 *  tab; a hung one keeps its WebRTC link up), or quiet.gone() says the far end is gone for good (a crashed host's id is
 *  free again): close now rather than after deadMs. */
export function keepAlive(c: P2PConn, pingMs: number, deadMs: number, quiet?: { ms: number; gone: () => Promise<boolean> }): P2PConn {
  let seen = Date.now(), ticked = seen, asking = false;
  const cbs: ((d: unknown) => void)[] = [];
  const bye = () => c.send(BYE);
  const iv = setInterval(() => {
    const now = Date.now();
    // Our own tab was stalled (busy main thread, throttled timers): don't blame the far end for that silence.
    if (now - ticked > pingMs * 2) seen = now;
    ticked = now;
    if (now - seen > deadMs) return c.close();
    c.send(PING);
    if (!quiet || now - seen < quiet.ms) return;
    if (c.linkDown?.()) return c.close();
    if (asking) return;
    asking = true;
    quiet.gone().then((gone) => { asking = false; if (gone && Date.now() - seen >= quiet.ms) c.close(); }, () => { asking = false; });
  }, pingMs);
  (iv as unknown as { unref?(): void }).unref?.(); // Node (tests): don't keep the process alive
  globalThis.addEventListener?.("pagehide", bye);
  c.onClose(() => {
    clearInterval(iv);
    globalThis.removeEventListener?.("pagehide", bye);
  });
  c.onData((d) => {
    seen = Date.now();
    if (isCtl(d, BYE)) c.close();
    else if (!isCtl(d, PING)) for (const f of cbs) f(d);
  });
  return { send: (d) => c.send(d), onData: (cb) => void cbs.push(cb), onClose: (cb) => c.onClose(cb), close: () => c.close(), linkDown: () => !!c.linkDown?.() };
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
    // An error ends the channel for us, so end it for the far side too (it would stay "online", talking to nobody).
    c.on("error", () => { fire(); c.close(); });
    let partId = 0;
    const join = joiner();
    return {
      send: (d) => {
        if (c.open) for (const m of splitMessage(d, ++partId)) void c.send(m);
      },
      onData: (cb) => void c.on("data", (d) => { const r = join(d); if (r.done) cb(r.data); }),
      onClose: (cb) => void closeCbs.push(cb),
      close: () => {
        c.close();
        fire();
      },
      linkDown: () => ["disconnected", "failed", "closed"].includes((c as { peerConnection?: RTCPeerConnection }).peerConnection?.iceConnectionState ?? ""),
    };
  };

  return {
    listen(id, onConn) {
      return new Promise((resolve, reject) => {
        const peer = new Peer(id, { debug: 0 });
        let opened = false;
        // Never leave a half-open claim behind: it would hold the room id with nobody serving it.
        const t = setTimeout(() => {
          if (opened) return;
          opened = true; // ignore late events
          peer.destroy();
          reject(new Error("Timed out reaching the matchmaking server"));
        }, CONNECT_TIMEOUT_MS);
        peer.on("open", () => {
          if (opened) return;
          opened = true;
          clearTimeout(t);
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
          opened = true;
          clearTimeout(t);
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
function reconnectKey(storage: KV | null): string {
  try {
    let k = storage?.getItem(KEY_STORAGE);
    if (!k) {
      k = randomKey();
      storage?.setItem(KEY_STORAGE, k);
    }
    return k;
  } catch {
    return randomKey(); // storage blocked (private mode)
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

/**
 * A Net whose state is updated from each ServerMsg before subscribers run. Mirrors client.ts/local.ts.
 * One instance lives for the whole page, across host/client role changes, so the UI keeps its reference.
 */
function makeNet() {
  const subs = new Map<string, Set<(m: ServerMsg) => void>>();
  const statusSubs = new Set<(s: Status) => void>();
  let clock: "local" | "remote" = "remote";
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
        offset = clock === "remote" ? msg.serverTime - Date.now() : 0;
        return;
      case "snap": {
        if (clock === "remote" && typeof msg.serverTime === "number") offset = offset * 0.9 + (msg.serverTime - Date.now()) * 0.1;
        if (!st) return;
        for (const s of msg.players) {
          const p = st.players.find((q) => q.id === s.id);
          if (p) Object.assign(p, { x: s.x, z: s.z, ry: s.ry, anim: s.anim, rv: s.rv }); // rv: car-local in the Rover (migrate.ts)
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
    setClock: (c: "local" | "remote") => void ((clock = c), c === "local" && (offset = 0)),
    setSend: (f: (msg: ClientMsg) => void) => void (sendImpl = f),
  };
}
type NetCtl = ReturnType<typeof makeNet>;

/** A timer that doesn't keep Node (tests) alive; a plain setTimeout in browsers. */
function background(f: () => void, ms: number) {
  const t = setTimeout(f, ms);
  (t as unknown as { unref?(): void }).unref?.();
  return t;
}
/** keepAlive: someone is awaiting this (startup), so Node shouldn't exit under it. */
const sleep = (ms: number, keepAlive = false) => new Promise<void>((r) => (keepAlive ? setTimeout(r, ms) : background(r, ms)));

// ---- entry point ----

export type P2PMode = "p2p-host" | "p2p-client";
type Profile = { name: string; look: Look; level: number };

export async function connectP2P(
  room: string,
  profile: Profile,
  opts: {
    transport?: P2PTransport;
    onMode?(mode: P2PMode, info: string): void;
    tickMs?: number;
    timing?: Partial<P2PTiming>;
    /** Where the reconnect key and run snapshot live. Default: sessionStorage. */
    storage?: KV | null;
    /** Tests/debug only: called with the Room whenever this browser starts hosting. */
    onRoom?(room: Room): void;
  } = {},
): Promise<Net> {
  const code = p2pCode(room);
  const peerId = PEER_PREFIX + code;
  const tm: P2PTiming = { ...DEFAULT_TIMING, ...opts.timing };
  const storage = opts.storage === undefined ? defaultStorage() : opts.storage;
  const transport = opts.transport ?? (await peerjsTransport());
  const key = reconnectKey(storage);
  const pkey = playerKey(localSaves());
  const n = makeNet();

  // ---- run snapshot (survives reloads; restored by whoever hosts next) ----
  const runKey = RUN_STORAGE + code;
  const loadSaved = (): RunSnapshot | null => {
    try {
      const raw = storage?.getItem(runKey);
      return raw ? parseSnapshot(JSON.parse(raw), code, Date.now()) : null;
    } catch {
      return null;
    }
  };
  const save = (s: RunSnapshot) => {
    try {
      storage?.setItem(runKey, JSON.stringify(s));
    } catch {
      /* storage full / blocked */
    }
  };
  // Hosting: the room's own save, fresh (the state mirror's is as old as the last state message: the Rover driven since is lost).
  const snapshotNow = () => (n.net.state ? takeSnapshot(hostSave ? { ...n.net.state, saved: hostSave() } : n.net.state, n.net.serverNow(), Date.now()) : null);
  // While connected, keep the saved snapshot fresh. While reconnecting, keep the one frozen at the loss.
  let keptAt = 0;
  const saver = setInterval(() => {
    if (n.net.status !== "online") return;
    const s = snapshotNow();
    if (s) save(s);
    // Clients keep the save game too (the host's own autosave covers it while hosting).
    if (s?.modules && !hosting && Date.now() - keptAt >= SAVE_EVERY_MS / 3) {
      keptAt = Date.now();
      keepSave(localSaves(), code, s.modules);
    }
  }, tm.saveMs);
  (saver as unknown as { unref?(): void }).unref?.();

  let everWelcomed = false;
  let hostPlayer = ""; // player id of the browser running the room (from the host's P2PInfo)
  let conn: P2PConn | null = null; // our channel to the host while we're a client
  let hosting = false;
  let hostSave: (() => Record<string, unknown>) | null = null;
  let frozen: RunSnapshot | null = null; // run as last seen before losing the host
  let rank = 0;

  /** Every ServerMsg reaches the UI through here, whichever role we're in. */
  const deliver = (msg: ServerMsg) => {
    n.apply(msg);
    if (msg.t === "welcome") {
      const again = everWelcomed;
      everWelcomed = true;
      n.emit(msg);
      if (again) {
        // Back after a reconnect/migration: refresh screens that only listen to state/table.
        const { players: _p, tables: _t, ...run } = n.net.state;
        void _p;
        void _t;
        n.emit({ t: "state", state: run });
        for (const table of n.net.state.tables) n.emit({ t: "table", table });
      }
      return;
    }
    n.emit(msg);
  };

  // Connections that arrive on our listening id before (or while) the room is set up wait here.
  let accept: ((c: P2PConn) => void) | null = null;
  const early: P2PConn[] = [];
  const onConn = (raw: P2PConn) => {
    const c = keepAlive(raw, tm.pingMs, tm.deadMs);
    if (accept) accept(c);
    else early.push(c);
  };

  /** Is the room's id free (its host's tab crashed or closed), or held by a new host (the room moved on without us)?
   *  A hung or slow host still holds it (connect times out, or it answers as itself). */
  const hostGone = () => transport.connect(peerId).then(
    (c) => new Promise<boolean>((resolve) => {
      const end = (gone: boolean) => (clearTimeout(t), c.close(), resolve(gone));
      const t = background(() => end(false), 1500);
      c.onData((m) => {
        if (!isP2PInfo(m)) return;
        if (m.host !== hostPlayer) console.info(`p2p: host quiet; the room moved to ${m.host}`);
        end(m.host !== hostPlayer);
      });
    }),
    (e: Error) => {
      console.info(`p2p: host quiet; asked the matchmaking server: ${e.message}`);
      return /isn't there/.test(e.message);
    },
  );

  /** Try once to join whoever holds the id. "full" etc. come back as { error }. */
  const tryJoin = () =>
    new Promise<"joined" | "none" | { error: string }>((resolve) => {
      let done = false;
      let c: P2PConn | null = null;
      const finish = (r: "joined" | "none" | { error: string }) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (r !== "joined") c?.close();
        resolve(r);
      };
      const timer = background(() => finish("none"), tm.connectTimeoutMs);
      transport.connect(peerId).then(
        (raw) => {
          if (done) return raw.close();
          const ch = keepAlive(raw, tm.pingMs, tm.deadMs, { ms: tm.quietMs, gone: hostGone });
          c = ch;
          let welcomed = false;
          let closed = false;
          ch.onData((raw) => {
            if (isP2PInfo(raw)) {
              hostPlayer = raw.host;
              return;
            }
            const msg = raw as ServerMsg;
            if (!msg || typeof msg !== "object" || typeof msg.t !== "string") return;
            if (!welcomed) {
              if (msg.t === "error") return finish({ error: msg.msg }); // e.g. "Room is full"
              if (msg.t !== "welcome" || done) return;
              welcomed = true;
              conn = ch;
              n.setClock("remote");
              n.setSend((m) => conn === ch && ch.send(m));
              deliver(msg);
              n.setStatus("online");
              finish("joined");
              return;
            }
            if (conn === ch) deliver(msg);
          });
          ch.onClose(() => {
            if (closed) return;
            closed = true;
            if (!welcomed) return finish("none");
            if (conn === ch) lost();
          });
          ch.send({ t: "join", room: code, key, pkey, ...profile } satisfies ClientMsg);
        },
        () => finish("none"),
      );
    });

  /** Claim the id. "ok" = we hold it now (the transport times out and releases a half-open claim itself). */
  const tryClaim = () => transport.listen(peerId, onConn);

  const becomeHost = async (snap: RunSnapshot | null, why: string) => {
    hosting = true;
    conn = null;
    const host = await startHost(code, n, deliver, key, pkey, profile, opts.tickMs ?? TICK_MS, snap, opts.onRoom);
    hostPlayer = n.net.myId;
    accept = host.accept;
    hostSave = host.save;
    for (const c of early.splice(0)) accept(c);
    n.setStatus("online");
    opts.onMode?.("p2p-host", why);
  };

  /** Find the room again: join whoever holds the id, or claim it when it's our turn. */
  const seek = async (startup: boolean): Promise<void> => {
    const t0 = Date.now();
    const reloaded = startup && loadSaved() !== null;
    for (;;) {
      const r = await tryJoin();
      if (r === "joined") return;
      if (typeof r === "object" && startup) throw new Error(r.error);
      const elapsed = Date.now() - t0;
      const mayClaim = startup ? !reloaded || elapsed >= tm.probeMs : elapsed >= rank * tm.staggerMs;
      if (mayClaim) {
        let got: "ok" | "taken" = "taken";
        try {
          got = await tryClaim();
        } catch (e) {
          if (startup) throw e; // matchmaking server unreachable: let the caller fall back
        }
        if (got === "ok") {
          if (startup) await becomeHost(loadSaved(), `Hosting room ${code} in this browser`);
          else await becomeHost(frozen ?? loadSaved(), `The host left: this browser now hosts room ${code}`);
          return;
        }
      }
      if (startup && Date.now() - t0 > tm.startupGiveUpMs) throw new Error("Couldn't join or host the room (the room code seems stuck)");
      await sleep(tm.retryMs, startup);
    }
  };

  /** The host went away (closed/reloaded the tab or the connection died). */
  const lost = () => {
    conn = null;
    n.setSend(() => {});
    frozen = snapshotNow();
    if (frozen) save(frozen); // a reload during the migration keeps the run too
    rank = claimRank(n.net.state, hostPlayer, n.net.myId);
    n.setStatus("reconnecting");
    n.emit({ t: "error", msg: "The host left the casino" });
    void seek(false).catch((e) => console.error("p2p: couldn't find the room again", e));
  };

  const back = loadSaved() !== null; // a reload: this tab was in the room a moment ago
  try {
    await seek(true);
  } catch (e) {
    clearInterval(saver);
    transport.destroy();
    throw e;
  }
  if (!hosting) opts.onMode?.("p2p-client", back ? `Back in room ${code}` : `Joined room ${code} hosted by a friend's browser`);
  return n.net as Net;
}

// ---- host: the real Room runs here ----

async function startHost(
  code: string,
  n: NetCtl,
  deliver: (msg: ServerMsg) => void,
  key: string,
  pkey: string | undefined,
  profile: Profile,
  tickMs: number,
  snap: RunSnapshot | null,
  onRoom: ((room: Room) => void) | undefined,
) {
  const LOCAL = Symbol("local");
  const conns = new Map<string, P2PConn>(); // player id -> remote channel
  let joining: P2PConn | typeof LOCAL | null = null;
  let localId = "";
  n.setClock("local");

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
      deliver(msg);
    }
  };
  const toLocal = (msg: ServerMsg) => {
    queue.push(JSON.parse(JSON.stringify(msg)) as ServerMsg);
    if (!flushing) {
      flushing = true;
      setTimeout(flush, 0);
    }
  };

  let saveSoon = () => {};
  const send = (to: string | null, msg: ServerMsg) => {
    if (bigMoment(msg)) saveSoon();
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
  // Host migration / reload: put the saved run back before anyone joins, so every "welcome" carries it.
  // No fresher migration snapshot: continue the crew's save game for this room code, if any.
  const saves = localSaves();
  const saved = snap ? null : readSave(saves, code, pkey);
  if (snap) restoreRun(room, snap);
  else if (saved) room.restoreRun(saved);
  onRoom?.(room);
  joining = LOCAL;
  let id: string | null;
  try {
    id = room.join("host", { t: "join", room: code, key, pkey, ...profile });
  } finally {
    joining = null;
  }
  if (!id) throw new Error("Couldn't start the room");
  localId = id;
  // A hidden tab runs setInterval once a second at best, so a host who alt-tabs would lag the whole crew.
  // A worker's timer isn't throttled like that: it pokes the room every tick. Node (tests) has no Worker.
  if (typeof Worker !== "undefined" && typeof Blob !== "undefined") {
    const ticker = new Worker(URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${tickMs})`], { type: "text/javascript" })));
    ticker.onmessage = () => room.tick();
  } else {
    const iv = setInterval(() => room.tick(), tickMs);
    (iv as unknown as { unref?(): void }).unref?.(); // Node (tests): don't keep the process alive
  }
  saveSoon = autosave(saves, room).soon;

  n.setSend((msg) => {
    const copy = JSON.parse(JSON.stringify(msg)) as ClientMsg;
    setTimeout(() => {
      if (copy.t !== "join") room.handle(localId, copy);
    }, 0);
  });

  // Each remote channel is one player, handled exactly like a WebSocket in server/index.ts.
  const accept = (c: P2PConn) => {
    let playerId: string | null = null;
    let socketId = randomKey();
    c.send({ t: "p2p", host: localId } satisfies P2PInfo); // at once too: a quiet-host probe asks who runs the room now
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
        c.send({ t: "p2p", host: localId } satisfies P2PInfo); // who to exclude when electing a successor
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
    const off = n.net.on("welcome", () => {
      off();
      res();
    });
  });
  return { accept, save: () => room.save() };
}
