import { test } from "node:test";
import assert from "node:assert/strict";
import { boardSections, cleanTitle, statusOf, type GhIssue } from "./updates-logic";

const NOW = Date.parse("2026-12-15T15:00:00Z");
const iss = (number: number, state: string, labels: string[], title = `[Bug] Issue ${number}`, closed_at: string | null = null, pr = false): GhIssue =>
  ({ number, state, title, closed_at, labels: labels.map((name) => ({ name })), ...(pr ? { pull_request: {} } : {}) });

test("sorts reports into board sections and counts the ones that only show numbers", () => {
  const b = boardSections([
    iss(1, "open", ["feedback", "🕒 queued"]),
    iss(2, "open", ["feedback"]),
    iss(3, "open", ["bug", "👀 reviewing"]),
    iss(4, "open", ["bug", "🔨 in progress"], "[Bug] Downed players can still drive"),
    iss(5, "open", ["feedback", "🧪 testing"]),
    iss(6, "open", ["⏸️ on hold"]),
    iss(7, "open", ["⏸ on hold"]), // no variation selector
    iss(8, "closed", ["✅ fixed (live)"], "[Feedback] Old", "2026-12-01T10:00:00Z"),
    iss(9, "closed", ["✅ fixed (live)"], "[Feedback] New", "2026-12-15T14:00:00Z"),
    iss(10, "closed", ["🕒 queued"], "closed without a fix", "2026-12-15T14:00:00Z"),
    iss(11, "open", ["🔨 in progress"], "a pull request", null, true),
  ], NOW);
  assert.deepEqual(b.fixing.map((r) => [r.number, r.status, r.title]), [[4, "progress", "Downed players can still drive"], [5, "testing", "Issue 5"]]);
  assert.deepEqual(b.fixed.map((r) => r.number), [9, 8], "newest fix first");
  assert.equal(b.fixed[0].title, "New");
  assert.deepEqual([b.waiting, b.reviewing, b.onHold, b.fixedThisWeek], [2, 1, 2, 1]);
});

test("fixed recently keeps the newest 8", () => {
  const many = Array.from({ length: 12 }, (_, k) => iss(k + 1, "closed", ["✅ fixed (live)"], "x", new Date(NOW - k * 36e5).toISOString()));
  const b = boardSections(many.reverse(), NOW);
  assert.deepEqual(b.fixed.map((r) => r.number), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(b.fixedThisWeek, 12);
});

test("labels may come as plain strings; the prefix is stripped only at the start", () => {
  assert.equal(statusOf({ number: 1, title: "", state: "open", labels: ["🧪 testing"], closed_at: null }), "testing");
  assert.equal(statusOf({ number: 1, title: "", state: "open", labels: [{}], closed_at: null }), null);
  assert.equal(cleanTitle("[feedback]   Faster cars"), "Faster cars");
  assert.equal(cleanTitle("Cars [Bug] go"), "Cars [Bug] go");
});
