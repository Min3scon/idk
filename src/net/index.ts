// Pick the network: the real multiplayer server if reachable, else solo mode in the browser.
import type { Look } from "../../shared/protocol";
import { connect } from "./client";
import { connectLocal } from "./local";
import type { Net } from "./types";

export async function openNet(
  room: string,
  profile: { name: string; look: Look; level: number },
  opts: { onSolo?(reason: string): void } = {},
): Promise<Net> {
  try {
    return await connect(room, profile);
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    // "Room is full" is a real server answer, not a missing server: don't hide it behind solo mode.
    if (/full/i.test(reason)) throw e;
    const net = await connectLocal(room, profile);
    opts.onSolo?.(reason);
    return net;
  }
}
