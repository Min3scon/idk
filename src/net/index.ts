// Pick the network, in order:
//  1. the real multiplayer server (`?server=`, VITE_SERVER_URL, else this host's /ws, skipped on *.github.io
//     where there is never a server, to avoid a 4 s wait),
//  2. peer-to-peer (src/net/p2p.ts): first browser on a room code hosts it, friends join over WebRTC,
//  3. solo mode in the browser (only if P2P can't work, e.g. the matchmaking server is unreachable).
import type { Look } from "../../shared/protocol";
import { connect, serverUrl } from "./client";
import { connectLocal } from "./local";
import { connectP2P } from "./p2p";
import type { Net } from "./types";

export type NetMode = "server" | "p2p-host" | "p2p-client" | "solo";

function serverConfigured(): boolean {
  let param = "";
  try {
    param = new URLSearchParams(location.search).get("server") ?? "";
  } catch {
    /* ignore */
  }
  return !!(param.trim() || ((import.meta.env.VITE_SERVER_URL as string | undefined) ?? "").trim());
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function openNet(
  room: string,
  profile: { name: string; look: Look; level: number },
  opts: { onSolo?(reason: string): void; onMode?(mode: NetMode, info: string): void } = {},
): Promise<Net> {
  const reasons: string[] = [];
  const onPages = /\.github\.io$/i.test(location.hostname);
  if (serverConfigured() || !onPages) {
    try {
      const net = await connect(room, profile);
      opts.onMode?.("server", serverUrl());
      return net;
    } catch (e) {
      // "Room is full" is a real server answer, not a missing server: don't hide it.
      if (/full/i.test(errText(e))) throw e;
      reasons.push(errText(e));
    }
  }
  try {
    return await connectP2P(room, profile, {
      onMode: (mode, info) => opts.onMode?.(mode, info),
      // ?debug=1: browser checks reach the host Room (window.__llRoom) to place players without walking across town.
      onRoom: new URLSearchParams(location.search).has("debug") ? (r) => void ((window as unknown as { __llRoom: unknown }).__llRoom = r) : undefined,
    });
  } catch (e) {
    if (/full/i.test(errText(e))) throw e;
    reasons.push(errText(e));
  }
  const reason = reasons.join("; ");
  const net = await connectLocal(room, profile);
  opts.onMode?.("solo", reason);
  opts.onSolo?.(reason);
  return net;
}
