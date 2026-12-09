// Friend challenges, carried in the link itself (no server yet).
// 1. You play a run with a stake. Your time goes into a link you send to a friend.
// 2. They stake the same coins and play the exact same waves (same seed). Better time wins the pot.
// 3. They send a result link back; opening it pays you if you won.
// Anyone could edit a link. That's fine while coins are only for fun; Jack's server will check
// results before coins ever matter more.

export interface ChallengeLink {
  id: string;
  seed: number;
  stake: number;
  name: string;
  t: number;
  kills: number;
}

export interface ResultLink {
  id: string;
  name: string;
  t: number;
  kills: number;
}

const toB64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));

const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : null);

export const newId = () => Math.random().toString(36).slice(2, 10);

export function linkFor(kind: "c" | "r", data: ChallengeLink | ResultLink) {
  return `${location.origin}${location.pathname}#${kind}=${toB64(JSON.stringify(data))}`;
}

/** Reads a challenge or result from the page's #hash, validating every field. */
export function readHash(): { kind: "c"; data: ChallengeLink } | { kind: "r"; data: ResultLink } | null {
  const m = /^#([cr])=([\w-]+)$/.exec(location.hash);
  if (!m) return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(fromB64(m[2]));
  } catch {
    return null;
  }
  const id = str(raw.id, 16);
  const name = str(raw.name, 16) || "A friend";
  const t = num(raw.t, 0, 36000);
  const kills = num(raw.kills, 0, 1e7);
  if (!id || t === null || kills === null) return null;
  if (m[1] === "r") return { kind: "r", data: { id, name, t, kills } };
  const seed = num(raw.seed, 0, 2 ** 32);
  const stake = num(raw.stake, 1, 1000);
  if (seed === null || stake === null) return null;
  return { kind: "c", data: { id, seed: seed >>> 0, stake: Math.round(stake), name, t, kills } };
}

export function clearHash() {
  history.replaceState(null, "", location.pathname + location.search);
}

/** Phone share sheet if there is one, otherwise copy to the clipboard. Returns what happened. */
export async function share(url: string, text: string): Promise<"shared" | "copied" | "failed"> {
  try {
    if (navigator.share) {
      await navigator.share({ title: "Swarm 3D", text, url });
      return "shared";
    }
  } catch {
    // Cancelled or blocked: fall through to copy.
  }
  try {
    await navigator.clipboard.writeText(`${text} ${url}`);
    return "copied";
  } catch {
    return "failed";
  }
}
