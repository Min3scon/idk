// Solo mode: runs the real shared Room inside the browser when no game server is reachable
// (e.g. the static GitHub Pages build). One local player, no fake opponents. Implements the
// same Net interface as client.ts and applies every ServerMsg the same way, so the UI can't tell
// the difference except that nobody else can join.
import { Room } from "../../shared/room";
import type { ChallengeInfo, ClientMsg, Look, RoomState, ServerMsg } from "../../shared/protocol";
import type { MsgOf, Net } from "./types";
import { autosave, bigMoment, localSaves, playerKey, readSave } from "./migrate";

/** Same tick rate as server/index.ts. */
const TICK_MS = 50;

function secureRandom(): number {
  if (randPos >= randBuf.length) {
    crypto.getRandomValues(randBuf);
    randPos = 0;
  }
  return randBuf[randPos++] / 2 ** 32;
}
const randBuf = new Uint32Array(1024);
let randPos = randBuf.length;

function soloCode(raw: string): string {
  const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^[A-Z0-9]{4,6}$/.test(c) ? c : "SOLO";
}

export async function connectLocal(room: string, profile: { name: string; look: Look; level: number }): Promise<Net> {
  const subs = new Map<string, Set<(m: ServerMsg) => void>>();
  let welcomed = false;
  let myId = "";

  const net = {
    myId: "",
    state: null as unknown as RoomState,
    challenges: [] as ChallengeInfo[],
    status: "online" as "online" | "reconnecting",
    serverNow: () => Date.now(),
    send(msg: ClientMsg) {
      // Round-trip through JSON like the socket does, and run it after the caller returns.
      const copy = JSON.parse(JSON.stringify(msg)) as ClientMsg;
      setTimeout(() => {
        if (!myId || copy.t === "join") return;
        r.handle(myId, copy);
      }, 0);
    },
    on<T extends ServerMsg["t"]>(type: T, cb: (msg: MsgOf<T>) => void) {
      let set = subs.get(type);
      if (!set) subs.set(type, (set = new Set()));
      const f = cb as (m: ServerMsg) => void;
      set.add(f);
      return () => void set!.delete(f);
    },
    onStatus(_cb: (s: "online" | "reconnecting") => void) {
      void _cb; // never changes in solo mode
      return () => {};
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

  /** Apply a room message to the local state. Mirrors client.ts. */
  const apply = (msg: ServerMsg) => {
    const st = net.state;
    switch (msg.t) {
      case "welcome":
        net.myId = msg.you;
        net.state = msg.state;
        net.challenges = msg.challenges;
        return;
      case "snap": {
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

  // Messages are delivered in order, asynchronously, as copies (the room must never share objects with the UI).
  const queue: ServerMsg[] = [];
  let flushing = false;
  const flush = () => {
    flushing = false;
    while (queue.length) {
      const msg = queue.shift()!;
      if (!welcomed && msg.t !== "welcome") continue; // like the socket: nothing before welcome
      if (msg.t === "welcome") welcomed = true;
      apply(msg);
      emit(msg);
    }
  };
  let saveSoon = () => {};
  const deliver = (_to: string | null, msg: ServerMsg) => {
    void _to; // one player: everything is for us
    if (bigMoment(msg)) saveSoon();
    queue.push(JSON.parse(JSON.stringify(msg)) as ServerMsg);
    if (!flushing) {
      flushing = true;
      setTimeout(flush, 0);
    }
  };

  const r = new Room({ code: soloCode(room), now: () => Date.now(), rng: secureRandom, send: deliver });
  // ?debug=1: browser checks reach the solo Room too (window.__llRoom), like a P2P host.
  if (new URLSearchParams(location.search).has("debug")) (window as unknown as { __llRoom: unknown }).__llRoom = r;
  const saves = localSaves();
  const saved = readSave(saves, r.code, playerKey(saves));
  if (saved) r.restoreRun(saved);
  saveSoon = autosave(saves, r).soon;
  const id = r.join("local", { t: "join", room: soloCode(room), key: "local", pkey: playerKey(saves), ...profile }); // same money key as P2P: a reload re-opens this save as a P2P host
  if (!id) throw new Error("Couldn't start solo room");
  myId = id;
  setInterval(() => r.tick(), TICK_MS);

  // Resolve once the welcome has been applied (state ready), like connect().
  await new Promise<void>((res) => {
    const off = net.on("welcome", () => {
      off();
      res();
    });
  });
  return net as Net;
}
