// P2P host/client logic over an in-memory transport (no WebRTC): two Nets must share one Room.
import { test } from "node:test";
import assert from "node:assert/strict";
import { connectP2P, type P2PConn, type P2PTransport } from "./p2p";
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
function fakeNetwork() {
  const listeners = new Map<string, (c: P2PConn) => void>();
  const pair = (): [P2PConn, P2PConn] => {
    const mk = () => ({ data: [] as ((d: unknown) => void)[], close: [] as (() => void)[], closed: false });
    const a = mk();
    const b = mk();
    const end = (me: ReturnType<typeof mk>, other: ReturnType<typeof mk>): P2PConn => ({
      send: (d) => {
        if (me.closed) return;
        const copy = JSON.parse(JSON.stringify(d));
        setTimeout(() => !other.closed && other.data.forEach((f) => f(copy)), 0);
      },
      onData: (cb) => void me.data.push(cb),
      onClose: (cb) => void me.close.push(cb),
      close: () => {
        for (const s of [me, other]) {
          if (s.closed) continue;
          s.closed = true;
          setTimeout(() => s.close.forEach((f) => f()), 0);
        }
      },
    });
    return [end(a, b), end(b, a)];
  };
  const transport = (): P2PTransport & { kill(): void } => {
    const mine: string[] = [];
    const open: P2PConn[] = [];
    return {
      async listen(id, onConn) {
        if (listeners.has(id)) return "taken";
        listeners.set(id, (c) => (open.push(c), onConn(c)));
        mine.push(id);
        return "ok";
      },
      async connect(id) {
        const l = listeners.get(id);
        if (!l) throw new Error("The host isn't there");
        const [x, y] = pair();
        open.push(x);
        l(y);
        return x;
      },
      destroy() {},
      kill() {
        for (const id of mine) listeners.delete(id);
        for (const c of open) c.close();
      },
    };
  };
  return { transport };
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
  a.send({ t: "start" });
  await until(() => a.state.phase === "playing" && b.state.phase === "playing");
  assert.equal(a.state.money, b.state.money);
  assert.ok(Math.abs(b.serverNow() - Date.now()) < 1000);

  // Client changes its profile: host sees it via the room.
  b.send({ t: "profile", name: "Bobby", look, level: 2 });
  await until(() => a.state.players.find((p) => p.id === b.myId)?.name === "Bobby");

  // Untrusted junk is ignored without breaking the channel.
  (b as unknown as { send(m: unknown): void }).send({ t: "wallet", money: 1e9 });
  await wait(50);
  assert.equal(a.state.money, b.state.money);

  // A third browser joins, then leaves: host sees it disconnected.
  const tC = world.transport();
  const c = await connectP2P("ABCD", profile("Cat"), { transport: tC });
  await until(() => a.state.players.length === 3 && b.state.players.length === 3);
  tC.kill();
  await until(() => a.state.players.find((p) => p.id === c.myId)?.connected === false);

  // Host leaves: client goes "reconnecting" and gets a notice.
  const errors: string[] = [];
  b.on("error", (m) => errors.push(m.msg));
  const statuses: string[] = [];
  b.onStatus((s) => statuses.push(s));
  tA.kill();
  await until(() => b.status === "reconnecting");
  assert.deepEqual(statuses, ["reconnecting"]);
  assert.ok(errors.includes("The host left the casino"));
});

test("room full: the ninth browser is refused with the server's message", async () => {
  const world = fakeNetwork();
  const nets: Net[] = [];
  for (let i = 0; i < 8; i++) nets.push(await connectP2P("FULL", profile("P" + i), { transport: world.transport() }));
  await until(() => nets.every((n) => n.state.players.length === 8));
  await assert.rejects(connectP2P("FULL", profile("Late"), { transport: world.transport() }), /full/i);
});
