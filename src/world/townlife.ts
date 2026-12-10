// Town life: ambient traffic, townsfolk, special characters and street gags for the open town outside the casino.
// Pure client-side decoration (cosmetic only, no money). Deterministic from a seed, so it looks similar for everyone.
// Draw calls at low quality: traffic 1 per car model in view + townsfolk 5 + statics 2 + signs 1 + fountain drops 1 + speech bubble 1 = 14.
// update() allocates nothing; everything is culled / recycled by distance from the viewer.
import { CanvasTexture, Group, Mesh, Scene, Sprite, SpriteMaterial } from "three";
import { overlaps, type Collider } from "../../shared/colliders";
import { CASINO_EXIT, ROADS, isIndoors, townCollidersNear } from "../../shared/town";
import { glow, toon } from "./materials";
import { buildRoadGraph, merged, rng, roadClearance, type Parts } from "./townlife-geo";
import { createGags, type GagKind, type Interactable } from "./townlife-gags";
import { createPeds, type Peds, type SpecialKind, type Spot } from "./townlife-peds";
import { createTraffic, type Traffic } from "./townlife-traffic";

export type { Interactable } from "./townlife-gags";

export interface TownLife {
  root: Group;
  update(t: number, dt: number, viewer: { x: number; z: number }): void;
  interactables: Interactable[];
  /** Ambient pedestrians: find / hide one to promote it into a networked NPC, panic. */
  peds: Peds;
  /** Ambient traffic and parked cars: find / hold / release one to steal it (car_promote), panic, lights. */
  traffic: Traffic;
  /** Solid circles (traffic cars, street gags) near (x, z). The returned array and its objects are reused: don't keep them. */
  solids(x: number, z: number, r: number): { x: number; z: number; r: number }[];
  /** The solid street gags as colliders, so a driven car hits the fountain too (walkers use solids()). */
  gagColliders: Collider[];
}

const SPECIAL_LINES: Record<SpecialKind, string[]> = {
  preacher: ["Repent! Your luck is NEAR!", "The dice see ALL. Except under the table.", "Blessed are the broke, for they have nothing to lose!", "I have seen the jackpot, brothers and sisters! It was a dream!", "Rub a lucky penny! Rub it HARDER!"],
  watches: ["Psst. Genuine watch? Very real. Ticks sometimes.", "Rolex? No. ROLLS-ish. Totally different.", "Waterproof! Don't check.", "Two for one! The second one is the first one again.", "This one tells the time. Not the correct time, but A time."],
  mime: ["...", "(pushes on an invisible wall, sadly)", "(pretends to pull a rope. You feel pulled.)", "(mimes asking for a tip, very loudly)", "(is trapped in a box. Has been for years.)"],
  dog: ["Who's a good human? You are! Yes you are!", "Heel. HEEL. Good boy.", "Sorry, he's friendly. He just wants to say hi.", "We're going to the park. He loves the park.", "Don't feed him off the table, it encourages him."],
  pigeons: ["coo. this is our turf.", "coo coo. nice crumbs you got there. shame if somethin' happened to 'em.", "COO. (the big one cracks his neck)", "coo. we don't like tourists.", "coo. keep walkin', pal."],
  vendor: ["Hot dogs! Get your hot dogs! Probably dogs!", "Best dogs on the block! Only dogs on the block!", "Mustard? Ketchup? Mystery sauce?"],
  busker: ["♪ La la laaa ♪", "♪ This one's an original. They're all originals. ♪", "♪ (aggressive kazoo solo) ♪"],
};

/** Sidewalk spots for props, sorted by preference, away from roads, buildings and each other. */
function makePlacer(graph: ReturnType<typeof buildRoadGraph>, blocked: (x: number, z: number, r: number) => boolean) {
  const cands: Spot[] = [];
  const { nodes, edges } = graph;
  for (const E of edges) {
    const A = nodes[E.a], Bn = nodes[E.b], lo = E.width / 2 + 3, hi = E.len - (E.width / 2 + 3);
    void Bn;
    for (let s = lo; s <= hi; s += 3) for (const side of [-1, 1]) {
      const off = E.width / 2 + 0.9;
      const x = A.x + E.dx * s - E.dz * off * side, z = A.z + E.dz * s + E.dx * off * side;
      // face away from the road (towards the sidewalk)
      cands.push({ x, z, ry: Math.atan2(-E.dz * side, E.dx * side) });
    }
  }
  const taken: Spot[] = [];
  return (tx: number, tz: number, minD: number, r: number): Spot | null => {
    let best: Spot | null = null, bd = Infinity;
    for (const c of cands) {
      const d = Math.hypot(c.x - tx, c.z - tz);
      if (d < minD || d >= bd) continue;
      if (taken.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 6)) continue;
      if (blocked(c.x, c.z, r) || roadClearance(ROADS, c.x, c.z) < 0.2) continue;
      best = c; bd = d;
    }
    if (best) taken.push(best);
    return best;
  };
}

function makeBubble(parent: Group) {
  const canvas = document.createElement("canvas"); canvas.width = 512; canvas.height = 192;
  const g = canvas.getContext("2d")!;
  const tex = new CanvasTexture(canvas);
  const sprite = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false }));
  sprite.visible = false; sprite.renderOrder = 10; sprite.scale.set(2.6, 2.6 * 192 / 512, 1);
  parent.add(sprite);
  return {
    sprite,
    draw(text: string) {
      g.clearRect(0, 0, 512, 192);
      g.font = "bold 34px system-ui, sans-serif";
      const words = text.split(" "), out: string[] = [];
      let line = "";
      for (const w of words) { const tryL = line ? line + " " + w : w; if (g.measureText(tryL).width > 450 && line) { out.push(line); line = w; } else line = tryL; }
      if (line) out.push(line);
      const lines = out.slice(0, 3);
      let w = 0; for (const l of lines) w = Math.max(w, g.measureText(l).width);
      const bw = Math.min(500, w + 44), bh = lines.length * 38 + 26, x = (512 - bw) / 2, y = 192 - bh - 26;
      g.fillStyle = "#ffffff"; g.strokeStyle = "#1a1a2a"; g.lineWidth = 6;
      g.beginPath(); g.roundRect(x, y, bw, bh, 24); g.moveTo(256 - 18, y + bh); g.lineTo(256, 188); g.lineTo(256 + 18, y + bh);
      g.fill(); g.stroke(); g.fillRect(256 - 15, y + bh - 6, 30, 8);
      g.fillStyle = "#1a1a2a"; g.textAlign = "center"; g.textBaseline = "middle";
      lines.forEach((l, i) => g.fillText(l, 256, y + 13 + 19 + i * 38));
      tex.needsUpdate = true;
    },
  };
}

/** density scales the ambient cars and walkers (0.5 / 1 / 1.5); both recycle around the viewer, so any map size works. */
export function createTownLife(scene: Scene, quality: "low" | "high", seed = 7, density = 1): TownLife {
  const hi = quality === "high";
  const root = new Group(); root.name = "townlife"; scene.add(root);
  const graph = buildRoadGraph(ROADS);
  const home = { x: CASINO_EXIT.x, z: CASINO_EXIT.z };
  const blocked = (x: number, z: number, r: number) => {
    if (isIndoors(x, z)) return true;
    for (const c of townCollidersNear(x, z, r)) if (overlaps(c, x, z, r)) return true;
    return false;
  };

  // ---- where things go: gags + specials by the casino exit and "downtown" (the Strip's first big junction)
  const place = makePlacer(graph, blocked);
  let down = { x: 0, z: 160 }, bd = Infinity;
  for (const n of graph.nodes) { // most connected junction at least 80 m from the exit
    const d = Math.hypot(n.x - home.x, n.z - home.z);
    const score = d - n.edges.length * 40;
    if (d > 80 && score < bd) { bd = score; down = { x: n.x, z: n.z }; }
  }
  const gagSpots: Partial<Record<GagKind, Spot>> = {};
  const spot = (k: GagKind, near: { x: number; z: number }, minD: number, r = 1.6) => { const s = place(near.x, near.z, minD, r); if (s) gagSpots[k] = s; return s; };
  spot("hotdog", home, 6); spot("atm", home, 8); spot("busstop", home, 12, 2); spot("fortune", home, 10);
  spot("fountain", down, 12, 3.2); spot("payphone", down, 6); spot("busker", down, 8); spot("news", home, 14, 1);
  const specials: { kind: SpecialKind; spot: Spot }[] = [];
  const sp = (kind: SpecialKind, near: { x: number; z: number }, minD: number) => { const s = place(near.x, near.z, minD, 1.2); if (s) specials.push({ kind, spot: s }); };
  sp("preacher", home, 16); sp("watches", home, 20); sp("mime", down, 10); sp("dog", home, 24);
  if (gagSpots.fountain) { const f = gagSpots.fountain; specials.push({ kind: "pigeons", spot: { x: f.x + Math.sin(f.ry) * 4.2, z: f.z + Math.cos(f.ry) * 4.2, ry: 0 } }); }
  else sp("pigeons", down, 6);
  // the vendor stands behind his cart; the busker in front of his case
  if (gagSpots.hotdog) { const h = gagSpots.hotdog; specials.push({ kind: "vendor", spot: { x: h.x - Math.sin(h.ry) * 0.9, z: h.z - Math.cos(h.ry) * 0.9, ry: h.ry } }); }
  if (gagSpots.busker) specials.push({ kind: "busker", spot: gagSpots.busker });
  const groups: Spot[] = [];
  for (const [near, minD] of [[home, 30], [down, 20], [home, 45]] as const) { if (groups.length >= (hi ? 3 : 2)) break; const s = place(near.x, near.z, minD, 1.6); if (s) groups.push(s); }

  // ---- build
  const stat: Parts = [], glowP: Parts = [];
  const r = rng(seed);
  const traffic = createTraffic(graph, Math.round((hi ? 20 : 12) * density), rng(seed * 31 + 1), hi, home, quality);
  const peds = createPeds({
    // No local walkers any more: the street crowd is real networked people from the host (ADR 0011); the gag
    // characters (preacher, vendor, busker...) stay here.
    graph, roads: ROADS, count: 0, rand: rng(seed * 17 + 3), castShadow: hi, home,
    blocked: (x, z) => blocked(x, z, 0.4), specials, groups, stat,
  });
  const gags = createGags(gagSpots, stat, glowP);
  void r;
  root.add(traffic.group, peds.group, gags.group);
  if (stat.length) { const m = new Mesh(merged(stat), toon(0xffffff, { vertexColors: true })); m.castShadow = hi; m.receiveShadow = hi; root.add(m); }
  if (glowP.length) root.add(new Mesh(merged(glowP), glow(0xffffff, { vertexColors: true })));

  // ---- speech bubble for the nearest special character
  const bubble = makeBubble(root);
  const at = { x: 0, y: 0, z: 0 };
  let talker: SpecialKind | null = null, nextLine = 0;
  const lineIdx: Record<string, number> = {};

  const out: { x: number; z: number; r: number }[] = [];
  // the street gags (hot dog cart, bus shelter, fountain...) are solid; the busker spot is a person, not a prop
  const GAG_R: Partial<Record<GagKind, number>> = { hotdog: 1.0, fortune: 0.7, payphone: 0.5, atm: 0.6, fountain: 2.6, busstop: 1.2, news: 0.6 };
  const gagSolids = (Object.keys(gagSpots) as GagKind[]).filter((k) => GAG_R[k]).map((k) => ({ x: gagSpots[k]!.x, z: gagSpots[k]!.z, r: GAG_R[k]! }));
  const gagColliders: Collider[] = gagSolids.map((g) => ({ kind: "circle", x: g.x, z: g.z, r: g.r }));
  return {
    root,
    gagColliders,
    peds,
    traffic,
    interactables: gags.interactables,
    update(t, dt, viewer) {
      traffic.update(t, dt, viewer.x, viewer.z, peds.blockers, peds.nBlockers());
      peds.update(t, dt, viewer.x, viewer.z);
      gags.update(t, dt, viewer.x, viewer.z);
      const k = peds.nearestSpecial(viewer.x, viewer.z, 7, at);
      if (k !== talker || (k && t >= nextLine)) {
        talker = k;
        if (k) {
          const L = SPECIAL_LINES[k], i = lineIdx[k] = ((lineIdx[k] ?? -1) + 1) % L.length;
          bubble.draw(L[i]); nextLine = t + 4.5;
        }
      }
      bubble.sprite.visible = !!k;
      if (k) bubble.sprite.position.set(at.x, at.y + Math.sin(t * 6) * 0.04, at.z);
    },
    solids(x, z, rr) {
      out.length = 0; traffic.solids(x, z, rr, out);
      for (const g of gagSolids) if (Math.abs(g.x - x) < rr + g.r && Math.abs(g.z - z) < rr + g.r) out.push(g);
      return out;
    },
  };
}
