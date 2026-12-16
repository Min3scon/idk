// The House Money dev team (D:/.tmp/ll/team.json, README "Meet the dev team"): 14 AI agents. Each look is copied
// slot for slot from tools/team-portraits.py (TEAM plus its B defaults: jeans #4a6a9a and sneakers), so the 3D people
// match their portraits in public/team/<key>.png.
import type { Look } from "../../shared/protocol";

export type Key =
  | "producer" | "director" | "techlead" | "safety" | "advocate" | "vehicles" | "ai" | "combat" | "world" | "network"
  | "art" | "perf" | "qa" | "release";

export interface Member { key: Key; name: string; first: string; job: string; look: Look }

type Slots = Pick<Look, "body" | "eyes" | "mouth" | "hair" | "top" | "glasses"> & { hat?: Look["hat"]; skin: string; topC: string; hairC: string; hatC?: string };
const m = (key: Key, name: string, job: string, s: Slots): Member => ({
  key, name, first: name.split(" ")[0], job,
  look: {
    color: s.skin, hat: s.hat ?? "none", outfit: "tee", accessory: "none",
    body: s.body, eyes: s.eyes, mouth: s.mouth, hair: s.hair, top: s.top, bottom: "jeans", shoes: "sneakers", glasses: s.glasses ?? "none",
    colors: { skin: s.skin, top: s.topC, bottom: "#4a6a9a", hair: s.hairC, ...(s.hatC ? { hat: s.hatC } : {}) },
  },
});

export const TEAM: Member[] = [
  m("producer", "Maya Okafor", "Producer", { body: "bean", eyes: "shiny", mouth: "smile", hair: "afro", hairC: "#1d1a22", top: "shirt", topC: "#2fa79b", skin: "#8d5a3b" }),
  m("director", "Leo Marchetti", "Game director", { body: "tall", eyes: "dot", mouth: "smirk", hair: "quiff", hairC: "#3b2418", hat: "tophat", top: "suit", topC: "#d7263d", skin: "#f1b98a" }),
  m("techlead", "Priya Raman", "Technical lead", { body: "bean", eyes: "dot", mouth: "smile", hair: "messy", hairC: "#1d1a22", glasses: "round", top: "shirt", topC: "#26346b", skin: "#c98a5e" }),
  m("safety", "Daniel Cho", "Trust and safety", { body: "round", eyes: "shiny", mouth: "smile", hair: "quiff", hairC: "#3b2418", top: "puffer", topC: "#e0772b", skin: "#ffd8b8" }),
  m("advocate", "Ellie Brooks", "Community manager", { body: "bean", eyes: "shiny", mouth: "grin", hair: "bob", hairC: "#c9762e", hat: "beanie", hatC: "#2fa79b", top: "tee", topC: "#ff6b8b", skin: "#f1b98a" }),
  m("vehicles", "Sam Novak", "Gameplay engineer (vehicles and physics)", { body: "round", eyes: "wide", mouth: "grin", hair: "messy", hairC: "#6b3b22", hat: "cap", hatC: "#d7263d", top: "tee", topC: "#ffd23f", skin: "#e0a47a" }),
  m("ai", "Kai Morgan", "Gameplay engineer (police and NPCs)", { body: "tall", eyes: "dot", mouth: "smirk", hair: "buzz", hairC: "#1d1a22", hat: "cap", hatC: "#26346b", glasses: "shades", top: "shirt", topC: "#3b7dd8", skin: "#6e4530" }),
  m("combat", "Ines Duarte", "Gameplay engineer (combat and controls)", { body: "bean", eyes: "angry", mouth: "smirk", hair: "mohawk", hairC: "#ff6fb0", glasses: "visor", top: "tank", topC: "#3a3742", skin: "#b07850" }),
  m("world", "Tomás Reyes", "Gameplay engineer (world and systems)", { body: "bean", eyes: "wide", mouth: "open", hair: "messy", hairC: "#1d1a22", hat: "cowboy", top: "tee", topC: "#6b3fa0", skin: "#a86e48" }),
  m("network", "Jonas Weber", "Network engineer", { body: "tall", eyes: "sleepy", mouth: "flat", hair: "messy", hairC: "#f2d27a", hat: "beanie", hatC: "#e6b43c", top: "hoodie", topC: "#26346b", skin: "#ffd8b8" }),
  m("art", "Hana Sato", "Technical artist", { body: "bean", eyes: "star", mouth: "smile", hair: "bob", hairC: "#1d1a22", top: "hoodie", topC: "#8fe0c0", skin: "#f3cfa8" }),
  m("perf", "Lena Fischer", "Performance engineer", { body: "bean", eyes: "shiny", mouth: "gap", hair: "ponytail", hairC: "#f2d27a", hat: "visor", hatC: "#2fa79b", top: "tank", topC: "#ff6b8b", skin: "#f1b98a" }),
  m("qa", "Ruth Adeyemi", "QA lead", { body: "round", eyes: "wide", mouth: "smile", hair: "afro", hairC: "#e8e2d0", glasses: "round", top: "shirt", topC: "#6b3fa0", skin: "#5e3a26" }),
  m("release", "Omar Haddad", "Release manager", { body: "bean", eyes: "star", mouth: "grin", hair: "quiff", hairC: "#1d1a22", hat: "party", top: "puffer", topC: "#d7263d", skin: "#b98058" }),
];

export const BY_KEY = new Map(TEAM.map((t) => [t.key, t]));
/** Full name -> key, for signatures and roadmap owners. */
export const BY_NAME = new Map(TEAM.map((t) => [t.name, t.key]));
/** The review panel: votes on every new report. */
export const PANEL: Key[] = ["safety", "director", "techlead", "advocate"];
/** Who sits in on the team meetings (pinned roadmap issue #44). */
export const ATTENDEES: Key[] = ["producer", "director", "techlead", "safety", "advocate", "qa"];
