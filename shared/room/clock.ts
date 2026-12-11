// The world clock: one synced day/night cycle. The room only broadcasts { epoch, dayMs }; everyone works
// out the time with timeOfDay(clock, serverNow). Drives night lighting and the shark's 06:00 collection.

import type { RoomState } from "../protocol";
import { num, type RoomApi, type RoomModule } from "./module";

export interface Clock {
  /** Server time of 00:00 on day 1. */
  epoch: number;
  /** Real ms per in-game day. */
  dayMs: number;
}

/** Real minutes per game day: ~19 min of daylight after the opening film, so chapter 1 reaches the city by day (Q3 playtest: 24 felt rushed). */
export const DAY_MINUTES = 40;
export const START_HOUR = 8;

/** night: 0 by day (07-19), 1 at night (21-05), linear at dusk and dawn. */
export function timeOfDay(clock: Clock, now: number): { day: number; hour: number; minute: number; night: number } {
  const t = Math.max(0, now - clock.epoch) / clock.dayMs; // days since 00:00 day 1
  const h = (t - Math.floor(t)) * 24;
  const mins = Math.floor(h * 60 + 1e-6); // float slack: 08:00 must not read 07:59
  const night = h < 5 || h >= 21 ? 1 : h < 7 ? (7 - h) / 2 : h < 19 ? 0 : (h - 19) / 2;
  return { day: Math.floor(t) + 1, hour: Math.floor(mins / 60), minute: mins % 60, night: Math.round(night * 100) / 100 };
}

export class ClockModule implements RoomModule {
  name = "clock";
  private api!: RoomApi;
  clock: Clock = { epoch: 0, dayMs: DAY_MINUTES * 60_000 };

  init(api: RoomApi) {
    this.api = api;
    this.clock.epoch = api.now() - (START_HOUR / 24) * this.clock.dayMs;
  }

  state(): Partial<RoomState> {
    return { clock: { ...this.clock } };
  }

  /** The run starts: set the clock so it reads 07:24 as the opening film hands over (its last hour, 70.0 s in;
   *  src/cutscene/film.ts), so gameplay picks up at the film's dawn. */
  startRun() {
    const h = 7.4 - (70_000 / this.clock.dayMs) * 24;
    this.clock.epoch = this.api.now() - (h / 24) * this.clock.dayMs;
    this.api.sendState();
  }

  /** New day length, same time of day. */
  setDayMs(dayMs: number) {
    const now = this.api.now();
    const f = (now - this.clock.epoch) / this.clock.dayMs;
    this.clock = { epoch: Math.round(now - f * dayMs), dayMs };
  }

  /** Game time so far (the clock stands still while nobody hosts). */
  saveRun() {
    return { elapsed: this.api.now() - this.clock.epoch, dayMs: this.clock.dayMs };
  }

  restoreRun(data: unknown) {
    const d = data as { elapsed?: unknown; dayMs?: unknown } | null;
    if (!d || !num(d.elapsed) || !num(d.dayMs) || d.elapsed < 0 || d.dayMs < 60_000) return;
    this.clock = { epoch: this.api.now() - d.elapsed, dayMs: d.dayMs };
  }
}
