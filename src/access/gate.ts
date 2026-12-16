// Network block. GitHub Pages has no server, so the page checks its own public IP before any game code
// loads. It fails closed (no answer from any provider means no game), and a blocked browser stays blocked
// for 12 hours even if the lookup is later interfered with. Open tabs recheck every 2 minutes, and a changed
// "force" id in version.json reloads them at once.
import { maskTo, parseIp, ruleKey } from "./ip";
import { RULES, SALT, type Rule } from "./rules";
import { showRestricted } from "./restricted";

const PROVIDERS = [
  "https://api.ipify.org?format=json",
  "https://api4.ipify.org?format=json",
  "https://ipv4.icanhazip.com/",
  "https://ipinfo.io/ip",
];
const FLAG = "hm.access.blockedUntil";
const STICKY_MS = 12 * 3600_000;
const RECHECK_MS = 2 * 60_000;
const FORCE_MS = 30_000;

export type Verdict = { ok: true } | { ok: false; reason: "network" | "unchecked" };

async function sha256hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function ipBlocked(ip: string, rules: readonly Rule[] = RULES): Promise<boolean> {
  const p = parseIp(ip);
  if (!p) return false;
  for (const r of rules) {
    if (r.v !== p.v) continue;
    if ((await sha256hex(SALT + ruleKey({ v: p.v, n: maskTo(p.n, r.bits, p.v), bits: r.bits }))) === r.h) return true;
  }
  return false;
}

async function ask(url: string, signal: AbortSignal): Promise<string> {
  const res = await fetch(url, { cache: "no-store", signal, credentials: "omit" });
  if (!res.ok) throw new Error(String(res.status));
  const text = (await res.text()).trim();
  const ip = text.startsWith("{") ? String((JSON.parse(text) as { ip?: unknown }).ip ?? "") : text;
  if (parseIp(ip)?.v !== 4) throw new Error("not an IPv4 address"); // rules are IPv4; an IPv6 answer must not win the race
  return ip;
}

/** Every public IPv4 the providers report in time. All of them, not the first: one provider seeing
 *  another address (a filter's own IP for some sites) must not let a blocked network through. */
export async function publicIps(timeoutMs = 5000): Promise<string[]> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  const got = await Promise.allSettled(PROVIDERS.map((u) => ask(u, ctl.signal)));
  clearTimeout(timer);
  return got.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
}

function stickyUntil(): number {
  try { return Number(localStorage.getItem(FLAG)) || 0; } catch { return 0; }
}
function setSticky(until: number) {
  try { localStorage.setItem(FLAG, String(until)); } catch { /* storage off: the network check still runs */ }
}

export async function checkAccess(now = Date.now()): Promise<Verdict> {
  if (stickyUntil() > now) return { ok: false, reason: "network" };
  const ips = await publicIps();
  if (!ips.length) return { ok: false, reason: "unchecked" };
  for (const ip of ips) {
    if (await ipBlocked(ip)) {
      setSticky(now + STICKY_MS);
      return { ok: false, reason: "network" };
    }
  }
  return { ok: true };
}

let verdict: Promise<boolean> | undefined;
/** Run before any game code: true means the page may load. One check per page, shared by every caller,
 *  so loading the game's own module directly (console, another site's page) still waits for it. */
export function gate(): Promise<boolean> {
  return (verdict ??= checkAccess().then((v) => {
    if (!v.ok) {
      showRestricted(v.reason);
      return false;
    }
    watch();
    return true;
  }));
}

function watch() {
  // Mid-game, only a positive match reloads: a dropped lookup shouldn't throw a crew out of a game.
  setInterval(async () => {
    const v = await checkAccess();
    if (!v.ok && v.reason === "network") location.reload();
  }, RECHECK_MS);
  if (import.meta.env.DEV) return;
  // All bundles sit in assets/, so ../version.json is the site root for the game and for /dev/ alike.
  const url = new URL("../version.json", import.meta.url);
  setInterval(async () => {
    try {
      const res = await fetch(`${url.href}?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return;
      const { force } = (await res.json()) as { force?: string };
      if (force && force !== __FORCE_ID__) location.reload();
    } catch { /* offline: try again */ }
  }, FORCE_MS);
}
