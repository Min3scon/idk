// What each dev team member is really doing, from the public GitHub data of Min3scon/idk (pure, no DOM; tested with
// saved JSON in fixtures/). Only this is live: the 3D walking about, coffee and TV are invented on top (life.ts).
//   working    owns an open issue labelled "in progress" (Maya: triaging a new report at her desk)
//   testing    owns one labelled "testing"; Ruth (QA) also tests whenever anything is in testing
//   reviewing  the review panel, while a report waits for its decision and for 20 min after a decision comment
//   meeting    the meeting attendees, for 45 min after a comment on the roadmap issue #44 is updated
//   free       none of the above
import { ATTENDEES, BY_NAME, PANEL, type Key, TEAM } from "./team";

export interface GhIssue {
  number: number; title: string; labels: ({ name: string } | string)[]; body?: string | null;
  created_at: string; updated_at: string; html_url?: string; pull_request?: unknown;
}
export interface GhComment { issue_url: string; body: string; created_at: string; updated_at: string; html_url?: string }
export interface GhData { issues: GhIssue[]; comments: GhComment[]; /** body of #44, when it isn't in the issues list */ roadmap?: string | null }

export type State = "working" | "testing" | "reviewing" | "meeting" | "free";
export interface Activity {
  key: Key; state: State; issue?: number; title?: string; stage?: string;
  /** Their latest signed comment (markdown stripped), when it was posted (ms), its link and issue. */
  lastSaid?: string; lastAt?: number; lastUrl?: string; lastIssue?: number;
}
export interface Row { order: string; report: string; issue?: number; owners: Key[]; owner: string; state: string }

export const REPO = "Min3scon/idk";
export const ROADMAP = 44;
/** A "team meeting in progress" status counts while it was updated this recently (and no minutes came after it). */
export const MEETING_MS = 30 * 60_000;
export const REVIEW_MS = 20 * 60_000;
/** An in-progress or testing label is only work while its issue saw activity (a status update, a comment) this
 *  recently: a label left behind when work paused is not work. */
export const LIVE_MS = 2 * 3600_000;
const STATUS = ["queued", "reviewing", "in progress", "testing", "fixed (live)", "on hold", "won't do"];

const t = (s: string) => Date.parse(s) || 0;
const numOf = (c: GhComment) => Number(c.issue_url.slice(c.issue_url.lastIndexOf("/") + 1));
/** "🔨 in progress" -> "in progress" (status labels only). */
export function statusOf(i: GhIssue): string | undefined {
  for (const l of i.labels) {
    const s = (typeof l === "string" ? l : l.name).replace(/^[^\p{L}]+/u, "").trim().toLowerCase();
    if (STATUS.includes(s)) return s;
  }
  return undefined;
}

const SIG = /\*\s*[—-]\s*([^,*\n]+?),\s*[^*\n]*?House Money dev team[^\n]*/g;
/** Who signed a team comment (the last signature line in it). */
export function signer(body: string): Key | undefined {
  let k: Key | undefined;
  for (const m of body.matchAll(SIG)) k = BY_NAME.get(m[1].trim()) ?? k;
  return k;
}

/** Team members named in a text, in the order they appear. */
function named(text: string): Key[] {
  return TEAM.map((m) => [text.indexOf(m.name), m.key] as const).filter(([i]) => i >= 0).sort((a, b) => a[0] - b[0]).map(([, k]) => k);
}
/** "Owner: Lena Fischer, Performance engineer. It is queued..." -> [perf]. */
export function ownersInComment(body: string): Key[] {
  const m = /\bOwners?:\s*([^\n]*)/.exec(body);
  return m ? named(m[1].split(/\.(\s|$)/)[0]) : [];
}

/** The priority table in the roadmap issue's body: | Order | Report | Owner | State |. */
export function parseRoadmap(body: string | null | undefined): Row[] {
  const rows: Row[] = [];
  for (const line of (body ?? "").split("\n")) {
    const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    if (cells.length !== 4 || !line.trim().startsWith("|") || /^-+$/.test(cells[0].replace(/[:\s]/g, "")) || cells[0].toLowerCase() === "order") continue;
    const [order, report, owner, state] = cells;
    const n = /#(\d+)/.exec(report);
    rows.push({ order, report, issue: n ? Number(n[1]) : undefined, owners: named(owner), owner, state });
  }
  return rows;
}

/** A report's name for a screen: the roadmap's wording without "#31", "(part A)" or "follow-up:", else the issue title. */
export function shortTitle(row: Row | undefined, issue: GhIssue | undefined): string {
  let s = row ? row.report.replace(/^#\d+\s*/, "").replace(/^\(part \w+\)\s*/i, "").replace(/^follow-up:\s*/i, "") : (issue?.title ?? "").replace(/^\[[^\]]*\]\s*/, "");
  s = s.trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** A comment as plain words: no signature, status header, checklist, headings, bold, links or leading @mentions. */
export function plain(body: string): string {
  return body.replace(SIG, "").split("\n")
    .filter((l) => !/^\s*[-*]\s*\[[ xX]\]/.test(l) && !/^\s*\*\*Status:/.test(l))
    .map((l) => l.replace(/^#+\s*/, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`/g, "").replace(/^\s*[-*]\s+/, "").replace(/^(@[\w-]+[\s,]*)+/, ""))
    .join(" ").replace(/\{\{\w+\}\}/g, "").replace(/\s+/g, " ").trim();
}

/** Up to n characters, cut at a word, with an ellipsis when cut. */
export function clip(s: string, n: number): string {
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 1), sp = cut.lastIndexOf(" ");
  return (sp > n * 0.5 ? cut.slice(0, sp) : cut).replace(/[\s,.;:]+$/, "") + "…";
}

interface Job { issue: number; title: string; stage: string; rank: number; statusAt: number }

/** GitHub JSON -> what each team member is doing now. */
export function mapActivity(data: GhData, now: number): Activity[] {
  const issues = data.issues.filter((i) => !i.pull_request);
  const byNum = new Map(issues.map((i) => [i.number, i]));
  const rows = parseRoadmap(byNum.get(ROADMAP)?.body ?? data.roadmap);
  const comments = [...data.comments].sort((a, b) => t(b.created_at) - t(a.created_at)); // newest first
  const rank = (n: number) => { const k = rows.findIndex((r) => r.issue === n); return k < 0 ? 1e3 : k; };
  const title = (n: number) => shortTitle(rows.find((r) => r.issue === n && /progress|testing|retest/i.test(r.state)) ?? rows.find((r) => r.issue === n), byNum.get(n));

  // owned work: the roadmap's active rows for the issue (else all its rows) plus the latest status comment's Owner line
  const live = (i: GhIssue) => now - t(i.updated_at) < LIVE_MS;
  const jobs = new Map<Key, Job[]>();
  for (const i of issues) {
    const stage = statusOf(i);
    if ((stage !== "in progress" && stage !== "testing") || !live(i)) continue;
    const mine = rows.filter((r) => r.issue === i.number), active = mine.filter((r) => /progress|testing|retest/i.test(r.state));
    const owners = new Set((active.length ? active : mine).flatMap((r) => r.owners));
    const c = comments.find((c) => numOf(c) === i.number && ownersInComment(c.body).length);
    if (c) for (const k of ownersInComment(c.body)) owners.add(k);
    const statusAt = c ? t(c.updated_at) : 0;
    for (const k of owners) (jobs.get(k) ?? jobs.set(k, []).get(k)!).push({ issue: i.number, title: title(i.number), stage, rank: rank(i.number), statusAt });
  }

  // a meeting is live while Maya's status says so (first line), updated in the last 30 min, until minutes go up on #44
  const minutesAt = Math.max(0, ...data.comments.filter((c) => numOf(c) === ROADMAP).map((c) => t(c.created_at)));
  const meeting = comments.filter((c) => signer(c.body) === "producer" && /team meeting in progress/i.test(c.body.split("\n")[0]) && now - t(c.updated_at) < MEETING_MS && minutesAt <= t(c.updated_at))
    .sort((a, b) => t(b.updated_at) - t(a.updated_at))[0];
  // a report waiting for the panel: a new open issue with no status label yet, or one labelled reviewing
  const waiting = issues.filter((i) => i.number !== ROADMAP && (!statusOf(i) || statusOf(i) === "reviewing")).sort((a, b) => t(b.created_at) - t(a.created_at))[0];
  const decided = comments.find((c) => /^\s*#*\s*Dev team decision/i.test(c.body) && now - t(c.created_at) < REVIEW_MS);
  const review = waiting?.number ?? (decided ? numOf(decided) : undefined);
  const testing = issues.filter((i) => statusOf(i) === "testing" && live(i)).sort((a, b) => rank(a.number) - rank(b.number))[0];

  return TEAM.map(({ key }) => {
    const a: Activity = { key, state: "free" };
    // several jobs: the one in progress before testing, then the most recently updated status, then the roadmap order
    const job = (jobs.get(key) ?? []).sort((p, q) => Number(p.stage === "testing") - Number(q.stage === "testing") || q.statusAt - p.statusAt || p.rank - q.rank)[0];
    // owned work first, then the panel's review, a live meeting (its attendees, Ruth too), Maya's triage, Ruth's own testing
    if (job) Object.assign(a, { state: job.stage === "testing" ? "testing" : "working", issue: job.issue, title: job.title, stage: job.stage });
    else if (review !== undefined && PANEL.includes(key)) Object.assign(a, { state: "reviewing", issue: review, title: title(review), stage: "review" });
    else if (meeting && ATTENDEES.includes(key)) Object.assign(a, { state: "meeting", issue: numOf(meeting), title: title(numOf(meeting)), stage: "meeting" });
    else if (waiting && key === "producer") Object.assign(a, { state: "working", issue: waiting.number, title: title(waiting.number), stage: "triage" });
    else if (testing && key === "qa") Object.assign(a, { state: "testing", issue: testing.number, title: title(testing.number), stage: "testing" });
    const said = comments.find((c) => signer(c.body) === key);
    if (said) Object.assign(a, { lastSaid: clip(plain(said.body), 280), lastAt: t(said.created_at), lastUrl: said.html_url, lastIssue: numOf(said) });
    return a;
  });
}

/** "Working on #40: testing", "Reviewing #45", "In a meeting: #46", "Free". */
export function doingLine(a: Activity): string {
  switch (a.state) {
    case "working": case "testing": return `Working on #${a.issue}: ${a.stage}`;
    case "reviewing": return `Reviewing #${a.issue}`;
    case "meeting": return `In a meeting: #${a.issue}`;
    default: return "Free";
  }
}
