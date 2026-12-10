// ?debug=1 frame profiler: main-thread ms per system (registry.ts), per part (profLap) and per host tick (perf.ts).

/** ?debug=1: the last 240 main-thread ms samples per system ("render", "msgs", "room" too); __ll.prof() takes medians. */
export const prof: Map<string, number[]> | null = typeof location !== "undefined" && new URLSearchParams(location.search).has("debug") ? new Map() : null;
export function profAdd(name: string, ms: number): void {
  let a = prof!.get(name);
  if (!a) prof!.set(name, (a = []));
  if (a.push(ms) > 240) a.shift();
}
let lap = 0;
export const profStart = (t: number): void => void (lap = t);
/** ?debug=1: ms since the last lap (or the system's start) into bucket `name`, to split one system into parts. */
export function profLap(name: string): void {
  if (!prof) return;
  const t = performance.now();
  profAdd(name, t - lap);
  lap = t;
}
