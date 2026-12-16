import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { parseCidr, parseIp, ruleKey } from "./ip";
import { SALT, type Rule } from "./rules";
import { ipBlocked } from "./gate";

const rule = (cidr: string): Rule => {
  const c = parseCidr(cidr)!;
  return { v: c.v, bits: c.bits, h: createHash("sha256").update(SALT + ruleKey(c)).digest("hex"), note: "t" };
};

test("parses IPv4 and rejects junk", () => {
  assert.deepEqual(parseIp("172.16.9.43"), { v: 4, n: 0xac10092bn });
  for (const bad of ["256.1.1.1", "1.2.3", "1.2.3.4.5", "01.2.3.4", "", "a.b.c.d", "1.2.3.4 ; x", "1:2:3"]) assert.equal(parseIp(bad), null, bad);
});

test("parses IPv6, including :: and IPv4-mapped addresses", () => {
  assert.equal(parseIp("2001:db8::1")?.v, 6);
  assert.equal(parseIp("::1")?.n, 1n);
  assert.deepEqual(parseIp("::ffff:203.0.113.7"), parseIp("203.0.113.7"));
  for (const bad of ["2001:db8:::1", "1::2::3", "12345::", "1:2:3:4:5:6:7:8:9"]) assert.equal(parseIp(bad), null, bad);
});

test("CIDR parsing clears host bits and validates the prefix", () => {
  assert.deepEqual(parseCidr("172.16.9.43/22"), parseCidr("172.16.8.0/22"));
  assert.equal(parseCidr("172.16.8.0/22")!.bits, 22);
  assert.equal(parseCidr("1.2.3.4")!.bits, 32);
  for (const bad of ["1.2.3.4/33", "1.2.3.4/-1", "1.2.3.4/x", "1.2.3.4/24/1", "2001:db8::/129"]) assert.equal(parseCidr(bad), null, bad);
});

test("the college LAN example: 172.16.8.0/22 covers .8.0 to .11.255 only", async () => {
  const r = [rule("172.16.8.0/22")];
  for (const ip of ["172.16.8.0", "172.16.9.43", "172.16.11.255"]) assert.equal(await ipBlocked(ip, r), true, ip);
  for (const ip of ["172.16.7.255", "172.16.12.0", "172.17.9.43"]) assert.equal(await ipBlocked(ip, r), false, ip);
});

test("single addresses, IPv6 ranges, and no cross-version matches", async () => {
  assert.equal(await ipBlocked("198.51.100.9", [rule("198.51.100.9")]), true);
  assert.equal(await ipBlocked("198.51.100.10", [rule("198.51.100.9")]), false);
  assert.equal(await ipBlocked("2001:db8:1::5", [rule("2001:db8:1::/48")]), true);
  assert.equal(await ipBlocked("2001:db8:2::5", [rule("2001:db8:1::/48")]), false);
  assert.equal(await ipBlocked("0.0.0.1", [rule("::/0")]), false);
  assert.equal(await ipBlocked("not an ip", [rule("0.0.0.0/0")]), false);
});

test("the shipped test rule blocks TEST-NET-3 and nothing else", async () => {
  assert.equal(await ipBlocked("203.0.113.7"), true);
  assert.equal(await ipBlocked("198.51.100.9"), false);
  assert.equal(await ipBlocked("8.8.8.8"), false);
});
