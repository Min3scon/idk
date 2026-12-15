// Z25: the Updates board's sections, from GitHub's issue list (the issue desk moves each report through one status label).

/** The fields we read from GET /repos/{owner}/{repo}/issues. Titles are player text: render them with textContent only. */
export interface GhIssue {
  number: number;
  title: string;
  state: string;
  labels: ({ name?: string } | string)[];
  closed_at: string | null;
  pull_request?: unknown;
}

export type Status = "queued" | "reviewing" | "progress" | "testing" | "fixed" | "hold";
/** Label text without the emoji, so a missing variation selector in "⏸️" can't break the match. */
const KEYS: [Status, string][] = [["queued", "queued"], ["reviewing", "reviewing"], ["progress", "in progress"], ["testing", "testing"], ["fixed", "fixed (live)"], ["hold", "on hold"]];
export const CHIPS: Record<Status, string> = {
  queued: "🕒 queued", reviewing: "👀 reviewing", progress: "🔨 in progress", testing: "🧪 testing", fixed: "✅ fixed (live)", hold: "⏸️ on hold",
};

export function statusOf(i: GhIssue): Status | null {
  for (const l of i.labels) {
    const name = (typeof l === "string" ? l : l.name ?? "").toLowerCase();
    const hit = KEYS.find(([, k]) => name.endsWith(k));
    if (hit) return hit[0];
  }
  return null;
}

export interface BoardRow { number: number; title: string; status: Status; closedAt: number }
export interface Board { fixing: BoardRow[]; fixed: BoardRow[]; waiting: number; reviewing: number; onHold: number; fixedThisWeek: number }

const WEEK = 7 * 864e5;
/** The template's "[Bug] " / "[Feedback] " prefix is noise on the board. */
export const cleanTitle = (t: string) => t.replace(/^\s*\[(bug|feedback)\]\s*/i, "").trim();

/** Only in progress / testing / fixed show titles (those passed review); queued, reviewing and on hold are counts. Open
 *  issues without a status label yet are waiting too. Pull requests are skipped. */
export function boardSections(issues: GhIssue[], now = Date.now()): Board {
  const b: Board = { fixing: [], fixed: [], waiting: 0, reviewing: 0, onHold: 0, fixedThisWeek: 0 };
  for (const i of issues) {
    if (i.pull_request) continue;
    const s = statusOf(i);
    const row = (): BoardRow => ({ number: i.number, title: cleanTitle(i.title), status: s!, closedAt: i.closed_at ? Date.parse(i.closed_at) : 0 });
    if (i.state === "closed") {
      if (s !== "fixed") continue;
      const r = row();
      b.fixed.push(r);
      if (now - r.closedAt < WEEK) b.fixedThisWeek++;
    } else if (s === "progress" || s === "testing") b.fixing.push(row());
    else if (s === "reviewing") b.reviewing++;
    else if (s === "hold") b.onHold++;
    else if (s !== "fixed") b.waiting++; // queued or not labelled yet
  }
  b.fixed.sort((x, y) => y.closedAt - x.closedAt);
  b.fixed.length = Math.min(b.fixed.length, 8);
  return b;
}
