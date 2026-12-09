// Chat, emotes and cosmetic casino objects (secret lever, confetti cannon...): relayed to everyone.

import { EMOTES, type ClientMsg } from "../protocol";
import { strip, type Player, type RoomApi, type RoomModule } from "./module";

export type SocialClientMsg =
  | { t: "chat"; text: string }
  | { t: "emote"; emoji: string }
  /** Use a cosmetic casino object (secret lever, confetti cannon, claw machine...). Everyone sees it. */
  | { t: "interact"; id: string };

export type SocialServerMsg =
  | { t: "chat"; id: string; name: string; text: string }
  | { t: "emote"; id: string; emoji: string }
  /** Someone used a cosmetic casino object. */
  | { t: "interact"; by: string; id: string };

const CHAT_MS = 700;

export class SocialModule implements RoomModule {
  name = "social";
  private api!: RoomApi;

  init(api: RoomApi) {
    this.api = api;
  }

  onJoin(p: Player) {
    p.lastChat = 0;
    p.lastInteract = 0;
  }

  handle(p: Player, msg: ClientMsg): boolean {
    const now = this.api.now();
    switch (msg.t) {
      case "chat": {
        const text = strip(msg.text, 140);
        if (!text || now - p.lastChat < CHAT_MS) return true;
        p.lastChat = now;
        this.api.send(null, { t: "chat", id: p.id, name: p.name, text });
        return true;
      }
      case "emote":
        if ((EMOTES as readonly string[]).includes(msg.emoji)) this.api.send(null, { t: "emote", id: p.id, emoji: msg.emoji });
        return true;
      case "interact":
        // Cosmetic only: relay to everyone so the whole room sees the lever pulled / cannon fired.
        if (typeof msg.id !== "string" || !/^[a-z0-9-]{1,32}$/.test(msg.id) || now - p.lastInteract < 400) return true;
        p.lastInteract = now;
        this.api.send(null, { t: "interact", by: p.id, id: msg.id });
        return true;
    }
    return false;
  }
}
