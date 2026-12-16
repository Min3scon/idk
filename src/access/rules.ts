// Networks the game refuses to run on. Each rule is a SHA-256 hash of SALT + ruleKey(range), so the
// addresses are not written out in this public repo. That hides them from a casual reader only: an IPv4
// range can be found by brute force. Add a rule with: npx tsx scripts/access-rule.ts <ip or cidr>

export const SALT = "house-money/access/v1:";

export interface Rule { v: 4 | 6; bits: number; h: string; note: string }

export const RULES: readonly Rule[] = [
  // 203.0.113.0/24 is TEST-NET-3, reserved for documentation: no real visitor has it. Used by the tests.
  { v: 4, bits: 24, h: "84967bf416589840c3db8d11444d187bb16ea15795ebb9e128973c9267fb6ddc", note: "test rule (TEST-NET-3)" },
  { v: 4, bits: 23, h: "2a1becda4ffcf867b240cb3b9e4b378a25347ba70d3ead07a2584e9a357d5ec9", note: "restricted network" },
];
