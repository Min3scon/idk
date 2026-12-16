// Prints the rules.ts line that blocks an IP or CIDR range. Usage: npx tsx scripts/access-rule.ts 203.0.113.0/24 "note"
import { createHash } from "node:crypto";
import { parseCidr, ruleKey } from "../src/access/ip";
import { SALT } from "../src/access/rules";

const [input, note = "restricted network"] = process.argv.slice(2);
const c = input ? parseCidr(input) : null;
if (!c) {
  console.error("usage: npx tsx scripts/access-rule.ts <ip or cidr> [note]");
  process.exit(1);
}
const h = createHash("sha256").update(SALT + ruleKey(c)).digest("hex");
console.log(`  { v: ${c.v}, bits: ${c.bits}, h: "${h}", note: ${JSON.stringify(note)} },`);
