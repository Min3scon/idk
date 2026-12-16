// IP address and CIDR range parsing for the network block (IPv4 and IPv6, as bigints).

export type Ip = { v: 4 | 6; n: bigint };
export type Cidr = Ip & { bits: number };

const V4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export function parseIp(input: string): Ip | null {
  const s = input.trim();
  const m = V4.exec(s);
  if (m) {
    let n = 0n;
    for (let i = 1; i <= 4; i++) {
      if (m[i].length > 1 && m[i][0] === "0") return null; // "010" is ambiguous (octal in some tools)
      const p = Number(m[i]);
      if (p > 255) return null;
      n = (n << 8n) | BigInt(p);
    }
    return { v: 4, n };
  }
  if (!s.includes(":") || !/^[0-9a-fA-F:.]+$/.test(s)) return null;
  let str = s;
  const tail4 = /(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(s);
  if (tail4) {
    const t = parseIp(tail4[1]);
    if (!t) return null;
    str = s.slice(0, -tail4[1].length) + (t.n >> 16n).toString(16) + ":" + (t.n & 0xffffn).toString(16);
  }
  const halves = str.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const gap = 8 - head.length - tail.length;
  if (halves.length === 1 ? gap !== 0 : gap < 1) return null;
  let n = 0n;
  for (const p of [...head, ...Array<string>(halves.length === 2 ? gap : 0).fill("0"), ...tail]) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(p)) return null;
    n = (n << 16n) | BigInt(parseInt(p, 16));
  }
  // An IPv4-mapped address (::ffff:a.b.c.d) is really that IPv4 address.
  if (n >> 32n === 0xffffn) return { v: 4, n: n & 0xffffffffn };
  return { v: 6, n };
}

export const maxBits = (v: 4 | 6) => (v === 4 ? 32 : 128);

export function maskTo(n: bigint, bits: number, v: 4 | 6): bigint {
  const drop = BigInt(maxBits(v) - bits);
  return (n >> drop) << drop;
}

/** "1.2.3.4" (a single address) or "1.2.3.0/24". Host bits are cleared, so "1.2.3.9/24" means 1.2.3.0/24. */
export function parseCidr(input: string): Cidr | null {
  const parts = input.trim().split("/");
  if (parts.length > 2) return null;
  const ip = parseIp(parts[0]);
  if (!ip) return null;
  const max = maxBits(ip.v);
  const bits = parts.length === 1 ? max : /^\d{1,3}$/.test(parts[1]) ? Number(parts[1]) : NaN;
  if (!(bits >= 0 && bits <= max)) return null;
  return { v: ip.v, n: maskTo(ip.n, bits, ip.v), bits };
}

/** The text that gets hashed for a rule: version, masked network in hex, prefix length. */
export const ruleKey = (c: Cidr) => `${c.v}:${c.n.toString(16)}/${c.bits}`;
