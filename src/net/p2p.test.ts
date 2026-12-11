// P2P host/client logic over an in-memory transport (no WebRTC): two Nets must share one Room.
import { test } from "node:test";
import assert from "node:assert/strict";
import { connectP2P, joiner, keepAlive, PEER_PREFIX, splitMessage, type KV, type P2PConn, type P2PTiming, type P2PTransport } from "./p2p";
import type { Room } from "../../shared/room";
import type { Look } from "../../shared/protocol";
import type { Net } from "./types";

const look: Look = { color: "#5ad1ff", hat: "none", outfit: "tee", accessory: "none" };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(f: () => boolean, ms = 2000) {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await wait(10);
  }
}

/** A fake signalling "server": ids -> listeners. Channels deliver JSON copies asynchronously, in order. */
type FakeConn = P2PConn & { freeze(): void };
function fakeNetwork() {
  const listeners = new Map<string, (c: FakeConn) => void>();
  const held = new Set<string>();
  /** Every successful claim of an id, in order (to check there was never more than one room). */
  const claims: string[] = [];
  const pair = () => {
    const mk = () => ({ data: [] as ((d: unknown) => void)[], close: [] as (() => void)[], closed: false });
    const a = mk();
    const b = mk();
    const end = (me: ReturnType<typeof mk>, other: ReturnType<typeof mk>): FakeConn => ({
      send: (d) => {
        if (me.closed) return;
        const copy = JSON.parse(JSON.stringify(d));
        setTimeout(() => !other.closed && other.data.forEach((f) => f(copy)), 0);
      },
      onData: (cb) => void me.data.push(cb),
      onClose: (cb) => void me.close.push(cb),
      close: () => {
        if (me.closed) return; // closed, or frozen: a dead tab can't tell anyone
        for (const s of [me, other]) {
          if (s.closed) continue;
          s.closed = true;
          setTimeout(() => s.close.forEach((f) => f()), 0);
        }
      },
      // The tab vanished without a close event (crash, killed browser): nothing in or out, nobody told.
      freeze: () => void (me.closed = true),
    });
    return [end(a, b), end(b, a)] as const;
  };
  /** One browser tab. kill() = the tab closes; holdMs = PeerJS keeps its id reserved that long afterwards.
   *  freeze() = the tab dies and its channels just go silent (no close event on the other end). */
  const transport = (): P2PTransport & { kill(holdMs?: number): void; freeze(): void } => {
    const mine: string[] = [];
    const open: FakeConn[] = [];
    let dead = false;
    const gone = () => new Error("tab closed");
    return {
      async listen(id, onConn) {
        if (dead) throw gone();
        if (listeners.has(id) || held.has(id)) return "taken";
        listeners.set(id, (c) => (open.push(c), onConn(c)));
        mine.push(id);
        claims.push(id);
        return "ok";
      },
      async connect(id) {
        if (dead) throw gone();
        const l = listeners.get(id);
        if (!l) throw new Error("The host isn't there");
        const [x, y] = pair();
        open.push(x);
        l(y);
        return x;
      },
      destroy() {},
      kill(holdMs = 0) {
        dead = true;
        for (const id of mine) {
          listeners.delete(id);
          if (holdMs > 0) {
            held.add(id);
            setTimeout(() => held.delete(id), holdMs);
          }
        }
        for (const c of open) c.close();
      },
      freeze() {
        dead = true;
        for (const id of mine) listeners.delete(id);
        for (const c of open) c.freeze();
      },
    };
  };
  return { transport, claims, hosting: (id: string) => listeners.has(id) };
}

const profile = (name: string) => ({ name, look, level: 1 });

test("two browsers with the same code share one room; host leaving is reported", async () => {
  const world = fakeNetwork();
  const tA = world.transport();
  const tB = world.transport();
  const modes: string[] = [];
  const a: Net = await connectP2P("abcd", profile("Alice"), { transport: tA, onMode: (m) => modes.push(m) });
  const b: Net = await connectP2P("ABCD", profile("Bob"), { transport: tB, onMode: (m) => modes.push(m) });
  assert.deepEqual(modes, ["p2p-host", "p2p-client"]);
  assert.notEqual(a.myId, b.myId);
  await until(() => a.state.players.length === 2 && b.state.players.length === 2);
  assert.equal(a.state.code, "ABCD");
  assert.equal(b.state.code, "ABCD");
  assert.equal(a.state.hostId, a.myId);
  assert.equal(b.state.hostId, a.myId);

  // A client can't start the run (not the room host); the host can, and both see it.
  b.send({ t: "start" });
  await wait(50);
  assert.equal(a.state.phase, "lobby");
  b.send({ t: "ready", on: true });
  await wait(50);
  a.send({ t: "start" });
  await until(() => a.state.phase === "playing" && b.state.phase === "playing");
  assert.deepEqual(cashes(a), cashes(b));
  assert.ok(Math.abs(b.serverNow() - Date.now()) < 1000);

  // Client changes its profile: host sees it via the room.
  b.send({ t: "profile", name: "Bobby", look, level: 2 });
  await until(() => a.state.players.find((p) => p.id === b.myId)?.name === "Bobby");

  // Untrusted junk is ignored without breaking the channel.
  (b as unknown as { send(m: unknown): void }).send({ t: "wallet", money: 1e9 });
  await wait(50);
  assert.deepEqual(cashes(a), cashes(b));

  // A third browser joins, then leaves: host sees it disconnected.
  const tC = world.transport();
  const c = await connectP2P("ABCD", profile("Cat"), { transport: tC });
  await until(() => a.state.players.length === 3 && b.state.players.length === 3);
  tC.kill();
  await until(() => [a, b].every((n) => n.state.players.find((p) => p.id === c.myId)?.connected === false));

  // Host leaves: client goes "reconnecting" and gets a notice.
  const errors: string[] = [];
  b.on("error", (m) => errors.push(m.msg));
  const statuses: string[] = [];
  b.onStatus((s) => statuses.push(s));
  tA.kill();
  await until(() => statuses.includes("reconnecting"));
  assert.ok(errors.includes("The host left the casino"));
  // ...and, being the only one left, takes over hosting the same room (same run).
  await until(() => b.status === "online" && b.state.hostId === b.myId);
  assert.deepEqual(statuses, ["reconnecting", "online"]);
  assert.equal(b.state.phase, "playing");
  assert.equal(b.state.code, "ABCD");
});

test("room full: the ninth browser is refused with the server's message", async () => {
  const world = fakeNetwork();
  const nets: Net[] = [];
  for (let i = 0; i < 8; i++) nets.push(await connectP2P("FULL", profile("P" + i), { transport: world.transport() }));
  await until(() => nets.every((n) => n.state.players.length === 8));
  await assert.rejects(connectP2P("FULL", profile("Late"), { transport: world.transport() }), /full/i);
});

// ---- reloads and host migration ----

/** Fast timings so migration tests run in well under a second each. */
const fast = { retryMs: 30, probeMs: 300, staggerMs: 400, connectTimeoutMs: 500, saveMs: 20, startupGiveUpMs: 5000 };
/** A tab's sessionStorage: survives a reload of that tab (reuse the same object), not shared between tabs. */
const tabStorage = (): KV => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};

/** A tab: its own transport (= one page load) and its own sessionStorage. */
function tab(world: ReturnType<typeof fakeNetwork>, code: string, name: string, storage = tabStorage(), timing: Partial<P2PTiming> = {}) {
  const t = world.transport();
  const modes: string[] = [];
  let room: Room | null = null;
  const open = () =>
    connectP2P(code, profile(name), {
      transport: t,
      storage,
      timing: { ...fast, ...timing },
      tickMs: 20,
      onMode: (m) => modes.push(m),
      onRoom: (r) => {
        room = r;
        // Keep random casino events (which move the wallet) out of these tests. Needed because a restored
        // Room can't have its private event timer set yet (see restoreRun in migrate.ts).
        Reflect.set(r, "nextEventAt", Number.MAX_SAFE_INTEGER);
      },
    });
  return { t, storage, modes, open, room: () => room };
}

/** Everybody sees the same, fully connected room of `count` players. */
async function oneRoom(nets: Net[], count: number, ms = 4000) {
  await until(
    () =>
      nets.every((n) => n.status === "online" && n.state.players.filter((p) => p.connected).length === count) &&
      nets.every((n) => n.state.hostId === nets[0].state.hostId) &&
      new Set(nets.map((n) => n.myId)).size === nets.length &&
      nets.every((n) => nets.every((m) => n.state.players.some((p) => p.id === m.myId && p.connected))),
    ms,
  );
}

const cashes = (n: Net) => n.state.players.map((p) => [p.id, p.cash]);
/** My own cash as this browser sees it. */
const myCash = (n: Net) => n.state.players.find((p) => p.id === n.myId)?.cash;

/** Start a run and give everyone a recognisable amount of cash (so we can see it survive). */
async function startRunWithMoney(hostTab: ReturnType<typeof tab>, host: Net, others: Net[], money: number) {
  for (const n of others) n.send({ t: "ready", on: true });
  await until(() => others.every((n) => host.state.ready?.includes(n.myId)));
  host.send({ t: "start" });
  await until(() => [host, ...others].every((n) => n.state.phase === "playing"));
  const economy = Reflect.get(hostTab.room()!, "economy") as { give(pid: string, n: number, why: string): void };
  for (const n of [host, ...others]) economy.give(n.myId, money - myCash(n)!, "test");
  await until(() => [host, ...others].every((n) => myCash(n) === money));
}

test("host reloads the page: lands back in the same room with the same people and wallet", async () => {
  const world = fakeNetwork();
  const A = tab(world, "RLD1", "Alice");
  const B = tab(world, "RLD1", "Bob");
  const C = tab(world, "RLD1", "Cat");
  const a = await A.open();
  const b = await B.open();
  const c = await C.open();
  await oneRoom([a, b, c], 3);
  await startRunWithMoney(A, a, [b, c], 4321);
  const gameTime = a.serverNow() - a.state.clock.epoch;
  const ids = Object.fromEntries(a.state.players.map((p) => [p.name, p.id]));
  await wait(60); // let the snapshot be saved

  // Reload = the old page's peer dies (PeerJS keeps its id a little while), a new page opens with the same sessionStorage.
  A.t.kill(250);
  const A2 = tab(world, "RLD1", "Alice", A.storage);
  const a2 = await A2.open();
  await oneRoom([a2, b, c], 3);
  for (const n of [a2, b, c]) {
    assert.equal(n.state.phase, "playing");
    assert.equal(myCash(n), 4321);
    assert.ok(Math.abs(n.serverNow() - n.state.clock.epoch - gameTime) < 3000, "world clock carried over");
  }
  assert.ok(a2.state.players.some((p) => p.name === "Alice" && p.connected));
  // Q4 #5: everyone keeps their player id through the host move (no p1 <-> p2 reshuffle).
  for (const n of [a2, b, c]) assert.deepEqual(Object.fromEntries(n.state.players.filter((p) => p.connected).map((p) => [p.name, p.id])), ids);
  // Exactly one browser holds the room id, and nobody ever ran a second room next to it.
  assert.ok(world.hosting(PEER_PREFIX + "RLD1"));
  assert.equal(world.claims.filter((id) => id === PEER_PREFIX + "RLD1").length, 2); // Alice, then one successor
});

test("host leaves for good: the earliest joiner takes over and everyone follows", async () => {
  const world = fakeNetwork();
  const tabs = ["Ann", "Ben", "Cy", "Dee"].map((nm) => tab(world, "MIG1", nm));
  const nets: Net[] = [];
  for (const t of tabs) nets.push(await t.open());
  const [a, b, c, d] = nets;
  await oneRoom(nets, 4);
  await startRunWithMoney(tabs[0], a, [b, c, d], 777);
  await wait(60);

  tabs[0].t.kill(200); // PeerJS holds the id for a bit: the successor must retry, not give up or fork
  await until(() => b.status === "reconnecting" || tabs[1].modes.includes("p2p-host"));
  await oneRoom([b, c, d], 3);
  assert.deepEqual(tabs[1].modes, ["p2p-client", "p2p-host"]); // Ben joined second, so he hosts now
  assert.deepEqual(tabs[2].modes, ["p2p-client"]);
  assert.deepEqual(tabs[3].modes, ["p2p-client"]);
  assert.equal(b.state.hostId, b.myId);
  for (const n of [b, c, d]) {
    assert.equal(myCash(n), 777);
    assert.equal(n.state.phase, "playing");
  }
  // The new host's room works: a message from a client still reaches everyone.
  const seen: string[] = [];
  b.on("chat", (m) => seen.push(m.text));
  d.on("chat", (m) => seen.push(m.text));
  c.send({ t: "chat", text: "still here" });
  await until(() => seen.length === 2);
});

test("no split brain: if the favourite successor is gone too, the next one hosts and there is one room", async () => {
  const world = fakeNetwork();
  const tabs = ["Ann", "Ben", "Cy", "Dee"].map((nm) => tab(world, "SPL1", nm));
  const nets: Net[] = [];
  for (const t of tabs) nets.push(await t.open());
  await oneRoom(nets, 4);
  await startRunWithMoney(tabs[0], nets[0], nets.slice(1), 555);
  await wait(60);

  // Host and the favourite successor vanish together.
  tabs[0].t.kill(100);
  tabs[1].t.kill();
  const [, , c, d] = nets;
  await oneRoom([c, d], 2);
  assert.deepEqual(tabs[2].modes, ["p2p-client", "p2p-host"]);
  assert.deepEqual(tabs[3].modes, ["p2p-client"]);
  assert.equal(myCash(c), 555);
  assert.equal(world.claims.filter((id) => id === PEER_PREFIX + "SPL1").length, 2);
});

test("no split brain: everyone racing to claim at once still ends up in one room", async () => {
  const world = fakeNetwork();
  const tabs = ["Ann", "Ben", "Cy", "Dee", "Eve"].map((nm) => tab(world, "SPL2", nm, tabStorage(), { staggerMs: 0 }));
  const nets: Net[] = [];
  for (const t of tabs) nets.push(await t.open());
  await oneRoom(nets, 5);
  await wait(60);
  // staggerMs 0: every client tries to claim at once (as if their views of the room disagreed).
  tabs[0].t.kill(150);
  const rest = nets.slice(1);
  await oneRoom(rest, 4);
  const hosts = tabs.slice(1).filter((t) => t.modes.includes("p2p-host"));
  assert.equal(hosts.length, 1);
  assert.equal(world.claims.filter((id) => id === PEER_PREFIX + "SPL2").length, 2);
  // A newcomer with the code joins that same room rather than starting one.
  const late = await tab(world, "SPL2", "Late").open();
  await oneRoom([...rest, late], 5);
});

test("a fresh tab with a code nobody holds hosts right away (no reload probe delay)", async () => {
  const world = fakeNetwork();
  const t0 = Date.now();
  const A = tab(world, "NEW1", "Solo");
  const a = await A.open();
  assert.deepEqual(A.modes, ["p2p-host"]);
  assert.equal(a.state.phase, "lobby");
  assert.ok(Date.now() - t0 < fast.probeMs);
});

test("a host alone reloads: its own saved run comes back; a client reload rejoins the same room", async () => {
  const world = fakeNetwork();
  const A = tab(world, "SOLO", "Alice");
  const a = await A.open();
  a.send({ t: "start" });
  await until(() => a.state.phase === "playing");
  await wait(60);
  A.t.kill(100);
  const A2 = tab(world, "SOLO", "Alice", A.storage);
  const a2 = await A2.open();
  assert.deepEqual(A2.modes, ["p2p-host"]);
  assert.equal(a2.state.phase, "playing");
  assert.equal(a2.state.round, 1);

  const B = tab(world, "SOLO", "Bob");
  const b = await B.open();
  await oneRoom([a2, b], 2);
  B.t.kill();
  const b2 = await tab(world, "SOLO", "Bob", B.storage).open();
  await oneRoom([a2, b2], 2);
  assert.equal(b2.state.phase, "playing");
});

test("money survives: both tabs reload at once, and an old host who left comes back to the friend's room", async () => {
  const world = fakeNetwork();
  const A = tab(world, "BTH1", "Alice");
  const B = tab(world, "BTH1", "Bob");
  const a = await A.open();
  const b = await B.open();
  await oneRoom([a, b], 2);
  await startRunWithMoney(A, a, [b], 887);
  const economy = Reflect.get(A.room()!, "economy") as { give(pid: string, n: number, why: string): void };
  economy.give(b.myId, 100, "test"); // different wallets, so a swap would show
  await until(() => myCash(b) === 987);
  await wait(60);

  // Both reload together: whoever claims the id restores, and each wallet goes back to its owner.
  A.t.kill(150);
  B.t.kill();
  const A2 = tab(world, "BTH1", "Alice", A.storage);
  const B2 = tab(world, "BTH1", "Bob", B.storage);
  const [a2, b2] = await Promise.all([A2.open(), B2.open()]);
  await oneRoom([a2, b2], 2);
  assert.deepEqual([myCash(a2), myCash(b2)], [887, 987]);

  // The host leaves; Bob hosts on; Alice reloads back in and finds her money in Bob's room.
  const host = A2.modes.includes("p2p-host") ? A2 : B2;
  const other = host === A2 ? B2 : A2;
  const otherNet = host === A2 ? b2 : a2;
  await wait(60);
  host.t.kill(100);
  await until(() => other.modes.at(-1) === "p2p-host" && otherNet.status === "online");
  const back = await tab(world, "BTH1", host === A2 ? "Alice" : "Bob", host.storage).open();
  await oneRoom([otherNet, back], 2);
  assert.deepEqual([myCash(back), myCash(otherNet)], host === A2 ? [887, 987] : [987, 887]);
});

// ---- keepalive (PeerJS often fires no "close" when a tab closes or crashes) ----

const hb = { pingMs: 20, deadMs: 200 };

test("keepalive: a tab that dies silently is dropped and its slot frees for a new friend; quiet players stay in", async () => {
  const world = fakeNetwork();
  const ts = Array.from({ length: 8 }, () => world.transport());
  const nets: Net[] = [];
  for (const t of ts) nets.push(await connectP2P("GHST", profile("P" + nets.length), { transport: t, timing: hb }));
  await until(() => nets.every((n) => n.state.players.filter((p) => p.connected).length === 8));
  await wait(3 * hb.deadMs); // nobody sends game messages: the pings alone keep everyone in
  assert.ok(nets.every((n) => n.state.players.length === 8 && n.state.players.every((p) => p.connected)));

  const t0 = Date.now(), gone = nets[7].myId;
  ts[7].freeze();
  await until(() => nets.slice(0, 7).every((n) => n.state.players.find((p) => p.id === gone)?.connected === false));
  assert.ok(Date.now() - t0 >= hb.deadMs - hb.pingMs, "not dropped before the timeout");
  const late = await connectP2P("GHST", profile("Late"), { transport: world.transport(), timing: hb });
  await until(() => nets[0].state.players.some((p) => p.id === late.myId && p.connected));
  assert.equal(nets[0].state.players.filter((p) => p.connected).length, 8);
});

test("keepalive: a host that dies silently is noticed; the crew elects a new host and keeps the run", async () => {
  const world = fakeNetwork();
  const tabs = ["Ann", "Ben", "Cy"].map((nm) => tab(world, "SILT", nm, undefined, hb));
  const nets: Net[] = [];
  for (const t of tabs) nets.push(await t.open());
  const [a, b, c] = nets;
  await oneRoom(nets, 3);
  await startRunWithMoney(tabs[0], a, [b, c], 555);
  await wait(60);

  tabs[0].t.freeze();
  await until(() => b.status === "reconnecting" || tabs[1].modes.includes("p2p-host"));
  await oneRoom([b, c], 2);
  assert.equal(b.state.hostId, b.myId);
  for (const n of [b, c]) {
    assert.equal(myCash(n), 555);
    assert.equal(n.state.phase, "playing");
  }
});

test("Z15: a crashed host (its id freed, channels just silent) is replaced long before the dead timeout", async () => {
  const world = fakeNetwork();
  const slow = { pingMs: 20, deadMs: 10_000, quietMs: 100 }; // generous: the full suite runs in parallel
  const tabs = ["Ann", "Ben", "Cy", "Dee"].map((nm) => tab(world, "CRSH", nm, undefined, slow));
  const nets: Net[] = [];
  for (const t of tabs) nets.push(await t.open());
  await oneRoom(nets, 4);
  await startRunWithMoney(tabs[0], nets[0], nets.slice(1), 444);
  await wait(60);
  const t0 = Date.now();
  tabs[0].t.freeze();
  await until(() => nets.slice(1).every((n) => n.status === "online" && n.state.hostId !== nets[0].myId && n.state.players.filter((p) => p.connected).length === 3), slow.deadMs / 2)
    .catch(() => assert.fail(JSON.stringify(nets.map((n) => [n.myId, n.status, n.state.hostId, n.state.players.map((p) => p.id + (p.connected ? "+" : "-")).join(" ")]))));
  assert.ok(Date.now() - t0 < slow.deadMs / 2, `took over in ${Date.now() - t0} ms`);
  for (const n of nets.slice(1)) assert.equal(myCash(n), 444);
});

test("Z15: a host that is only slow (still holds its id) is not dropped before the dead timeout", async () => {
  let asked = 0;
  const gone = async () => (asked++, false);
  const closed: string[] = [];
  const c = keepAlive({ send() {}, onData() {}, onClose() {}, close: () => void closed.push("x") }, 100, 1000, { ms: 250, gone });
  await wait(600);
  assert.ok(asked >= 1 && closed.length === 0, `asked ${asked}, closed ${closed.length}`);
  await wait(1200);
  assert.ok(closed.length >= 1, "dropped at the dead timeout");
  c.close();
  // a crashed tab: its WebRTC link goes down, so it is dropped as soon as it has been quiet, without asking anyone
  const shut: string[] = [];
  const d = keepAlive({ send() {}, onData() {}, onClose() {}, close: () => void shut.push("x"), linkDown: () => true }, 100, 5000, { ms: 250, gone: async () => false });
  await wait(600);
  assert.ok(shut.length >= 1, "link down + quiet: dropped early");
  d.close();
});

test("messages over PeerJS's 16 KB JSON limit go in parts and come back whole; small ones go as they are", () => {
  const small = { t: "snap", n: 1 };
  assert.deepEqual(splitMessage(small, 1), [small]);
  const big = { t: "snap", npcs: Array.from({ length: 900 }, (_, i) => ({ id: "n:" + i, x: i * 1.5, name: "Zoë \"Twin\" Gravel · " + i })) };
  const parts = splitMessage(big, 7);
  assert.ok(parts.length > 1);
  for (const p of parts) assert.ok(new TextEncoder().encode(JSON.stringify(p)).byteLength < 16300, "every part fits the channel");
  const join = joiner();
  let whole: unknown;
  for (const p of parts) { const r = join(p); if (r.done) whole = r.data; }
  assert.deepEqual(whole, big);
  // other messages still pass straight through after a big one
  assert.deepEqual(join(small), { done: true, data: small });
});
