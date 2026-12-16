// Live data: the public GitHub REST API, no login. One request every 120 s while the tab is visible (the open
// issues, which carry #44's roadmap body too); the comments only when an issue changed (a new comment bumps its
// updated_at) or every 10 min; #44 itself only if it ever drops out of that list. ETags make an unchanged answer a
// 304. Unauthenticated callers get 60 requests an hour, shared with the game's Updates board, so this stays near 36.
// Errors, 403/429 and offline keep the last good data and show "Live data paused". The last good data lives in
// localStorage so the page fills instantly.
import { REPO, ROADMAP, type GhComment, type GhData, type GhIssue } from "./activity";

const API = `https://api.github.com/repos/${REPO}`;
const URLS = {
  issues: `${API}/issues?state=open&per_page=50`,
  comments: `${API}/issues/comments?sort=updated&direction=desc&per_page=50`,
  roadmap: `${API}/issues/${ROADMAP}`,
};
type Feed = keyof typeof URLS;
const POLL_MS = 120_000, COMMENTS_MS = 600_000, STORE = "hm-studio-data-v1";

/** Long bodies keep their head (status, Owner line) and tail (signature): enough for activity.ts, small to store. */
const cut = (s: string | null | undefined) => (s && s.length > 1400 ? s.slice(0, 1000) + "\n…\n" + s.slice(-360) : s ?? "");
export const slimIssue = (i: GhIssue): GhIssue => ({
  number: i.number, title: i.title, labels: i.labels.map((l) => (typeof l === "string" ? l : { name: l.name })),
  body: i.number === ROADMAP ? i.body : cut(i.body).slice(0, 300), created_at: i.created_at, updated_at: i.updated_at, html_url: i.html_url,
  ...(i.pull_request ? { pull_request: true } : {}),
});
export const slimComment = (c: GhComment): GhComment => ({ issue_url: c.issue_url, body: cut(c.body), created_at: c.created_at, updated_at: c.updated_at, html_url: c.html_url });

interface Stored extends GhData { etags: Partial<Record<Feed, string>>; at: number; commentsAt: number }

export interface FeedStatus { paused: boolean; /** last good data, ms */ at: number }

export function startFeed(onData: (d: GhData) => void, onStatus: (s: FeedStatus) => void): void {
  let st: Stored = { issues: [], comments: [], roadmap: null, etags: {}, at: 0, commentsAt: 0 };
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) { st = { ...st, ...JSON.parse(raw) }; onData(st); }
  } catch { /* no storage or bad JSON: start empty */ }
  let paused = false, holdUntil = 0, last = 0, timer = 0;
  const status = (p: boolean) => { paused = p; onStatus({ paused, at: st.at }); };

  /** The JSON, null for 304 (unchanged); throws on errors. */
  async function get(feed: Feed): Promise<unknown | null> {
    const etag = st.etags[feed];
    const res = await fetch(URLS[feed], { cache: "no-store", headers: { Accept: "application/vnd.github+json", ...(etag ? { "If-None-Match": etag } : {}) } });
    if (res.status === 304) return null;
    if (!res.ok) {
      const reset = Number(res.headers.get("x-ratelimit-reset"));
      if ((res.status === 403 || res.status === 429) && reset) holdUntil = reset * 1000;
      throw new Error(`GitHub ${res.status}`);
    }
    const json = await res.json();
    const tag = res.headers.get("etag");
    if (tag) st.etags[feed] = tag;
    return json;
  }

  async function tick() {
    last = Date.now();
    if (!navigator.onLine || Date.now() < holdUntil) return status(true);
    try {
      let changed = false;
      const issues = (await get("issues")) as GhIssue[] | null;
      if (issues) { st.issues = issues.map(slimIssue); changed = true; }
      if (changed || !st.commentsAt || Date.now() - st.commentsAt > COMMENTS_MS) {
        const cs = (await get("comments")) as GhComment[] | null;
        st.commentsAt = Date.now();
        if (cs) { st.comments = cs.map(slimComment); changed = true; }
      }
      if (!st.issues.some((i) => i.number === ROADMAP) && (changed || !st.roadmap)) {
        const r = (await get("roadmap")) as GhIssue | null;
        if (r) { st.roadmap = r.body ?? ""; changed = true; }
      }
      st.at = Date.now();
      try { localStorage.setItem(STORE, JSON.stringify(st)); } catch { /* full or blocked: fine */ }
      if (changed) onData(st);
      status(false);
    } catch {
      status(true);
    }
  }

  const schedule = () => { clearTimeout(timer); timer = window.setTimeout(run, POLL_MS); };
  const run = () => { if (document.hidden) return; void tick().finally(schedule); };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearTimeout(timer);
    else if (Date.now() - last >= POLL_MS) run();
    else { clearTimeout(timer); timer = window.setTimeout(run, POLL_MS - (Date.now() - last)); }
  });
  window.addEventListener("online", () => { if (!document.hidden && paused) run(); });
  run();
}
