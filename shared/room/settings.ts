// Room settings: the host's knobs, broadcast in state and saved with the crew's progress.

import type { ClientMsg, RoomState } from "../protocol";
import type { Player, RoomApi, RoomModule } from "./module";
import { DAY_MINUTES, type ClockModule } from "./clock";

export type SharkMode = "off" | "chill" | "normal" | "brutal";
export interface RoomSettings {
  friendlyFire: boolean;
  shark: SharkMode;
  dayMinutes: 20 | 40 | 60;
  /** Pedestrian and traffic density multipliers. */
  crowd: 0.5 | 1 | 1.5;
  traffic: 0.5 | 1 | 1.5;
}

/** Host only; fields left out (or invalid) keep their value. */
export type SettingsClientMsg = { t: "room_settings"; settings: Partial<RoomSettings> };

export const DEFAULT_SETTINGS: RoomSettings = { friendlyFire: true, shark: "normal", dayMinutes: DAY_MINUTES, crowd: 1, traffic: 1 };
const ALLOWED: Record<keyof RoomSettings, readonly unknown[]> = {
  friendlyFire: [true, false],
  shark: ["off", "chill", "normal", "brutal"],
  dayMinutes: [20, 40, 60],
  crowd: [0.5, 1, 1.5],
  traffic: [0.5, 1, 1.5],
};

export class SettingsModule implements RoomModule {
  name = "settings";
  private api!: RoomApi;
  settings: RoomSettings = { ...DEFAULT_SETTINGS };

  init(api: RoomApi) {
    this.api = api;
  }

  state(): Partial<RoomState> {
    return { settings: { ...this.settings } };
  }

  handle(p: Player, msg: ClientMsg): boolean {
    if (msg.t !== "room_settings") return false;
    if (p.id !== this.api.hostId()) this.api.error(p.id, "Only the host can change settings");
    else this.apply(msg.settings);
    return true;
  }

  /** Untrusted (a message or a browser's storage): keep only allowed values. */
  private apply(s: unknown) {
    if (!s || typeof s !== "object") return;
    const next: Record<string, unknown> = { ...this.settings };
    for (const [k, ok] of Object.entries(ALLOWED)) if (ok.includes((s as Record<string, unknown>)[k])) next[k] = (s as Record<string, unknown>)[k];
    this.settings = next as unknown as RoomSettings;
    this.api.mod<ClockModule>("clock").setDayMs(this.settings.dayMinutes * 60_000);
    this.api.sendState();
  }

  saveRun() {
    return { ...this.settings };
  }

  restoreRun(data: unknown) {
    this.apply(data);
  }
}
