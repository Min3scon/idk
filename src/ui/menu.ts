// Front-end shell: title screen, settings, pause menu, credits. DOM only, overlaid on the live 3D scene.
import "./menu.css";
import { ACTIONS, type Action } from "../input";
import { loadSettings, onSettingsChange, saveSettings, type Settings } from "./settings";
import { PRESETS, conflicts, keyLabel, rebind, resetBindings } from "./settings-logic";

type Close = () => void;

// Only the top-most open screen reacts to keys (settings over title, etc).
const stack: HTMLElement[] = [];

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}

function mount(root: HTMLElement, el: HTMLElement): Close {
  if (loadSettings().reduceMotion) el.classList.add("lm-still");
  root.appendChild(el);
  stack.push(el);
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    const i = stack.indexOf(el);
    if (i >= 0) stack.splice(i, 1);
    el.remove();
  };
}
const isTop = (el: HTMLElement) => stack[stack.length - 1] === el;

/** Arrow-key focus movement among an element's `.lm-nav` items. Returns the keydown handler result. */
function navKeys(scope: HTMLElement, e: KeyboardEvent, axis: "y" | "x" = "y"): boolean {
  const prev = axis === "y" ? "ArrowUp" : "ArrowLeft";
  const next = axis === "y" ? "ArrowDown" : "ArrowRight";
  if (e.key !== prev && e.key !== next) return false;
  const items = [...scope.querySelectorAll<HTMLElement>(".lm-nav")].filter((b) => b.offsetParent !== null);
  if (!items.length) return false;
  const at = items.indexOf(document.activeElement as HTMLElement);
  const step = e.key === next ? 1 : -1;
  const to = at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length;
  items[to].focus();
  e.preventDefault();
  return true;
}

function button(label: string, cls: string, onClick: () => void, onHover?: () => void): HTMLButtonElement {
  const b = h("button", "lm-btn lm-nav " + cls, label);
  b.type = "button";
  b.addEventListener("click", onClick);
  if (onHover) {
    b.addEventListener("pointerenter", () => onHover());
    b.addEventListener("focus", () => onHover());
  }
  return b;
}

/* ------------------------------------------------------------------ title */

export interface TitleOpts {
  onPlay(room: string | null): void;
  onCustomize(): void;
  onAchievements(): void;
  onSettings(): void;
  onCredits?(): void;
  onHover?(): void;
  version: string;
  /** Show a "press any key" splash first. Default true. */
  splash?: boolean;
}

const TAGLINES = [
  "The house always wins. The house has never met you.",
  "Fictional money. Real bad decisions.",
  "Bring friends. Lose together.",
  "Now with 40% more chickens.",
];

export function openTitleScreen(root: HTMLElement, opts: TitleOpts): Close {
  const el = h("div", "lm-screen lm-title");
  const logo = h("div", "lm-logo");
  logo.append(h("div", "lm-logo-top", "LUCKY"), h("div", "lm-logo-bot", "LOBBY"));
  const tag = h("div", "lm-tagline", TAGLINES[Math.floor(Math.random() * TAGLINES.length)]);
  const head = h("div", "lm-title-head");
  head.append(logo, tag);

  const menu = h("div", "lm-menu");
  const press = h("button", "lm-press", "PRESS ANY KEY");
  press.type = "button";

  const join = h("form", "lm-join");
  const input = h("input", "lm-input lm-nav");
  input.maxLength = 8;
  input.placeholder = "ROOM CODE";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.setAttribute("aria-label", "Room code, 4 to 8 letters or numbers");
  const go = button("GO", "lm-go", () => undefined, opts.onHover);
  go.type = "submit";
  const err = h("div", "lm-err");
  join.append(input, go, err);
  input.addEventListener("input", () => {
    input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    err.textContent = "";
  });
  join.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!/^[A-Z0-9]{4,8}$/.test(input.value)) {
      err.textContent = "Codes are 4 to 8 letters or numbers.";
      join.classList.remove("lm-shake");
      void join.offsetWidth;
      join.classList.add("lm-shake");
      input.focus();
      return;
    }
    opts.onPlay(input.value);
  });

  const play = button("PLAY", "lm-primary", () => opts.onPlay(null), opts.onHover);
  const sub = h("span", "lm-btn-sub", "new casino, invite friends");
  play.appendChild(sub);
  const joinBtn = button("JOIN WITH CODE", "", () => {
    join.classList.toggle("on");
    if (join.classList.contains("on")) input.focus();
  }, opts.onHover);
  menu.append(
    play,
    joinBtn,
    join,
    button("CHARACTER", "", () => opts.onCustomize(), opts.onHover),
    button("ACHIEVEMENTS", "", () => opts.onAchievements(), opts.onHover),
    button("SETTINGS", "", () => opts.onSettings(), opts.onHover),
    button("CREDITS", "", () => (opts.onCredits ? opts.onCredits() : openCredits(root, () => undefined)), opts.onHover),
  );

  const foot = h("div", "lm-foot");
  foot.append(h("span", "", opts.version), h("span", "lm-foot-note", "Fictional money only. No real gambling."));

  el.append(head, press, menu, foot);
  const close = mount(root, el);

  let revealed = false;
  const reveal = () => {
    if (revealed) return;
    revealed = true;
    el.classList.add("lm-revealed");
    play.focus();
  };
  if (opts.splash === false) reveal();
  press.addEventListener("click", reveal);
  el.addEventListener("pointerdown", (e) => {
    if (!revealed) {
      e.preventDefault();
      reveal();
    }
  });

  const onKey = (e: KeyboardEvent) => {
    if (!isTop(el)) return;
    if (!revealed) {
      if (e.key.length === 1 || e.key === "Enter" || e.key === "Escape" || e.key.startsWith("Arrow")) {
        e.preventDefault();
        reveal();
      }
      return;
    }
    if (e.key === "Escape" && join.classList.contains("on")) {
      join.classList.remove("on");
      joinBtn.focus();
      return;
    }
    if (document.activeElement === input && (e.key === "ArrowLeft" || e.key === "ArrowRight")) return;
    navKeys(menu, e);
  };
  addEventListener("keydown", onKey);
  return () => {
    removeEventListener("keydown", onKey);
    close();
  };
}

/* --------------------------------------------------------------- settings */

type Tab = "controls" | "mouse" | "camera" | "graphics" | "audio" | "gameplay";
const TABS: [Tab, string][] = [["controls", "CONTROLS"], ["mouse", "MOUSE"], ["camera", "CAMERA"], ["graphics", "GRAPHICS"], ["audio", "AUDIO"], ["gameplay", "GAMEPLAY"]];
type NumKey = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings];
type BoolKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

const ACTION_LABELS: Record<Action, string> = {
  moveForward: "Move forward", moveBack: "Move back", moveLeft: "Move left", moveRight: "Move right", sprint: "Sprint", jump: "Jump",
  interact: "Interact", enterVehicle: "Enter / exit vehicle", attack: "Attack", aim: "Aim", reload: "Reload", weaponWheel: "Weapon wheel",
  emoteWheel: "Emote wheel", map: "Map", phone: "Phone", horn: "Horn", handbrake: "Handbrake", handsUp: "Hands up", lookBehind: "Look behind",
  chat: "Chat", pause: "Pause", grab: "Pick up / throw",
};

export function openSettings(root: HTMLElement, opts: { onClose(): void }): Close {
  let s: Settings = loadSettings();
  const setMany = (p: Partial<Settings>) => {
    s = { ...s, ...p };
    saveSettings(s);
  };
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setMany({ [k]: v });

  const el = h("div", "lm-screen lm-dim");
  const card = h("div", "lm-card lm-settings");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "Settings");
  const title = h("div", "lm-card-title", "SETTINGS");
  const tabs = h("div", "lm-tabs");
  tabs.setAttribute("role", "tablist");
  const body = h("div", "lm-tab-body");
  const done = button("DONE", "lm-primary lm-done", () => opts.onClose());
  card.append(title, tabs, body, done);
  el.appendChild(card);
  el.addEventListener("pointerdown", (e) => {
    if (e.target === el) opts.onClose();
  });

  const row = (label: string, ctl: HTMLElement, hint = "") => {
    const r = h("label", "lm-row");
    const l = h("span", "lm-row-label", label);
    if (hint) l.appendChild(h("small", "", hint));
    r.append(l, ctl);
    return r;
  };
  const slider = (k: NumKey, min: number, max: number, step: number, fmt: (v: number) => string) => {
    const wrap = h("span", "lm-slider");
    const r = h("input", "lm-nav");
    r.type = "range";
    r.min = String(min);
    r.max = String(max);
    r.step = String(step);
    r.value = String(s[k]);
    const out = h("output", "", fmt(s[k]));
    const paint = () => r.style.setProperty("--fill", ((Number(r.value) - min) / (max - min)) * 100 + "%");
    paint();
    r.addEventListener("input", () => {
      const v = Number(r.value);
      out.textContent = fmt(v);
      paint();
      set(k, v as never);
    });
    wrap.append(r, out);
    return wrap;
  };
  const toggle = (k: BoolKey) => {
    const b = h("button", "lm-toggle lm-nav");
    b.type = "button";
    b.setAttribute("role", "switch");
    const paint = () => {
      b.setAttribute("aria-checked", String(s[k]));
      b.textContent = s[k] ? "ON" : "OFF";
    };
    paint();
    b.addEventListener("click", () => {
      set(k, !s[k] as never);
      paint();
      if (k === "reduceMotion") document.querySelectorAll(".lm-screen").forEach((x) => x.classList.toggle("lm-still", s.reduceMotion));
    });
    return b;
  };
  /** A row of chunky buttons; `pick` replaces the plain set (presets re-render the tab). */
  const choice = <V extends string | number | boolean>(k: keyof Settings, items: [V, string][], pick?: (v: V) => void) => {
    const g = h("span", "lm-seg");
    for (const [v, label] of items) {
      const b = h("button", "lm-seg-btn lm-nav", label);
      b.type = "button";
      b.setAttribute("aria-pressed", String(s[k] === v));
      b.addEventListener("click", () => {
        if (pick) pick(v);
        else set(k, v as never);
        g.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      });
      g.appendChild(b);
    }
    return g;
  };
  const pct = (v: number) => Math.round(v * 100) + "%";
  const x = (v: number) => v.toFixed(1) + "x";

  let capturing = false;
  /** Modal: "Press a key for Sprint..." Esc cancels; middle/right/side mouse buttons bind too. */
  const capture = (action: Action, slot: 0 | 1) => {
    capturing = true;
    const m = h("div", "lm-capture");
    m.setAttribute("role", "alertdialog");
    m.append(h("b", "", `Press a key for ${ACTION_LABELS[action]}...`), h("small", "", "(Esc to cancel)"));
    el.appendChild(m);
    const end = (code?: string) => {
      removeEventListener("keydown", kd, true);
      removeEventListener("mousedown", md, true);
      m.remove();
      setTimeout(() => (capturing = false));
      if (!code) return;
      const clash = conflicts(s.bindings, action, code);
      setMany({ bindings: rebind(s.bindings, action, slot, code) });
      render("controls");
      const n = body.querySelector<HTMLElement>(".lm-note");
      if (n && clash.length) n.textContent = `${keyLabel(code)} is also used by ${clash.map((a) => ACTION_LABELS[a]).join(", ")}.`;
    };
    const kd = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      end(e.code === "Escape" ? undefined : e.code);
    };
    const md = (e: MouseEvent) => {
      if (e.button === 0) return; // a left click is how you pick a slot; leave it alone
      e.preventDefault();
      e.stopImmediatePropagation();
      end("Mouse" + e.button);
    };
    addEventListener("keydown", kd, true);
    addEventListener("mousedown", md, true);
  };

  const keysTab = () => {
    const note = h("div", "lm-note");
    note.setAttribute("aria-live", "polite");
    const reset = button("RESET TO DEFAULTS", "lm-reset", () => {
      setMany({ bindings: resetBindings() });
      render("controls");
    });
    const grid = h("div", "lm-binds");
    for (const a of ACTIONS) {
      const r = h("div", "lm-bind");
      r.append(h("span", "", ACTION_LABELS[a]));
      for (const slot of [0, 1] as const) {
        const b = h("button", "lm-key lm-nav", keyLabel(s.bindings[a][slot]));
        b.type = "button";
        if (!s.bindings[a][slot]) b.classList.add("lm-unbound");
        b.addEventListener("click", () => capture(a, slot));
        r.appendChild(b);
      }
      grid.appendChild(r);
    }
    body.append(note, grid, reset);
  };

  const autoPreset = () => (matchMedia("(pointer: coarse)").matches || navigator.hardwareConcurrency <= 4 ? "low" : "high");
  const render = (t: Tab) => {
    tab = t;
    body.replaceChildren();
    tabs.querySelectorAll("button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === t)));
    if (t === "controls") keysTab();
    else if (t === "mouse") {
      body.append(
        row("Look sensitivity", slider("lookSensitivity", 0.3, 3, 0.1, x)),
        row("Aim sensitivity", slider("aimSensitivity", 0.2, 2, 0.1, x), "Multiplier while aiming"),
        row("Invert Y", toggle("invertY")),
        row("Mouse look", choice("mouseSmooth", [[false, "RAW"], [true, "SMOOTH"]] as [boolean, string][])),
      );
    } else if (t === "camera") {
      body.append(
        row("Field of view", slider("fov", 60, 100, 1, (v) => v + "°")),
        row("Camera distance", slider("camDistance", 2.5, 8, 0.1, (v) => v.toFixed(1) + " m")),
        row("Camera shake", toggle("cameraShake")),
        row("Head bob", toggle("headBob"), "Off by default"),
      );
    } else if (t === "graphics") {
      const preset = (v: Settings["quality"]) => {
        setMany({ quality: v, ...PRESETS[v === "auto" ? autoPreset() : v] });
        render("graphics");
      };
      body.append(
        row("Preset", choice("quality", [["auto", "AUTO"], ["low", "LOW"], ["medium", "MEDIUM"], ["high", "HIGH"]] as [Settings["quality"], string][], preset), "Low is safe on a school PC"),
        row("Render scale", slider("renderScale", 0.5, 1, 0.05, pct)),
        row("Draw distance", choice("drawDistance", [["auto", "AUTO"], [250, "250 m"], [400, "400 m"], [600, "600 m"]] as [Settings["drawDistance"], string][])),
        row("Shadows", choice("shadows", [["off", "OFF"], ["low", "LOW"], ["high", "HIGH"]] as [string, string][])),
        row("Crowd density", choice("crowdDensity", [[0.5, "LOW"], [1, "MED"], [1.5, "HIGH"]] as [number, string][]), "Applies on reload"),
        row("Traffic density", choice("trafficDensity", [[0.5, "LOW"], [1, "MED"], [1.5, "HIGH"]] as [number, string][]), "Applies on reload"),
        row("Max FPS", choice("maxFps", [[30, "30"], [60, "60"], [0, "UNCAPPED"]] as [number, string][])),
        row("Show FPS", toggle("showFps")),
        row("Show draw calls", toggle("showDrawCalls")),
      );
    } else if (t === "audio") {
      body.append(
        row("Master", slider("masterVolume", 0, 1, 0.05, pct)),
        row("Music", slider("musicVolume", 0, 1, 0.05, pct), "Lounge jazz, mostly"),
        row("Effects", slider("sfxVolume", 0, 1, 0.05, pct)),
        row("Radio", slider("radioVolume", 0, 1, 0.05, pct)),
        row("Voices", slider("voiceVolume", 0, 1, 0.05, pct)),
      );
    } else {
      body.append(
        row("Subtitles", toggle("subtitles")),
        row("Big win / loss screens", toggle("winScreens")),
        row("Reduce motion", toggle("reduceMotion"), "Fewer wobbles and screen shakes"),
        row("Crosshair", choice("crosshair", [["none", "NONE"], ["dot", "DOT"], ["cross", "CROSS"]] as [string, string][])),
      );
    }
  };
  let tab: Tab = "controls";
  for (const [t, label] of TABS) {
    const b = h("button", "lm-tab", label);
    b.type = "button";
    b.dataset.tab = t;
    b.setAttribute("role", "tab");
    b.addEventListener("click", () => render(t));
    tabs.appendChild(b);
  }
  render(tab);

  const close = mount(root, el);
  (tabs.firstElementChild as HTMLElement).focus();
  const step = (dir: number) => render(TABS[(TABS.findIndex(([t]) => t === tab) + dir + TABS.length) % TABS.length][0]);
  const onKey = (e: KeyboardEvent) => {
    if (!isTop(el) || capturing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      opts.onClose();
      return;
    }
    if (e.key === "Tab" && e.shiftKey === false && (e.target as HTMLElement).classList.contains("lm-tab")) return;
    if ((e.key === "q" || e.key === "e" || e.key === "[" || e.key === "]") && !(e.target instanceof HTMLInputElement && e.target.type !== "range")) {
      step(e.key === "q" || e.key === "[" ? -1 : 1);
      return;
    }
    const t = e.target as HTMLElement;
    if (t instanceof HTMLInputElement && t.type === "range" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) return;
    if (t.classList.contains("lm-tab") && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      step(e.key === "ArrowLeft" ? -1 : 1);
      (tabs.querySelector(`[data-tab="${tab}"]`) as HTMLElement).focus();
      e.preventDefault();
      return;
    }
    navKeys(card, e);
  };
  addEventListener("keydown", onKey, true);
  return () => {
    removeEventListener("keydown", onKey, true);
    close();
  };
}

/* ------------------------------------------------------------------ pause */

export interface PauseOpts {
  onResume(): void;
  onSettings(): void;
  onAchievements(): void;
  onInvite(): void;
  onLeave(): void;
  onHover?(): void;
  roomCode: string;
}

export function openPauseMenu(root: HTMLElement, opts: PauseOpts): Close {
  const el = h("div", "lm-screen lm-dim lm-pause-wrap");
  const card = h("div", "lm-card lm-pause");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "Menu");
  const title = h("div", "lm-card-title", "TAKING A BREATHER");
  const joke = h("div", "lm-joke", "The casino doesn't stop for you. Your friends are still playing.");
  const code = h("div", "lm-code");
  code.append(h("span", "", "ROOM"), h("b", "", opts.roomCode));
  const list = h("div", "lm-menu lm-menu-tight");
  let leaveArmed = false;
  const leave = button("LEAVE CASINO", "lm-danger", () => {
    if (!leaveArmed) {
      leaveArmed = true;
      leave.textContent = "REALLY LEAVE?";
      return;
    }
    opts.onLeave();
  }, opts.onHover);
  list.append(
    button("RESUME", "lm-primary", () => opts.onResume(), opts.onHover),
    button("INVITE FRIENDS", "", () => opts.onInvite(), opts.onHover),
    button("SETTINGS", "", () => opts.onSettings(), opts.onHover),
    button("ACHIEVEMENTS", "", () => opts.onAchievements(), opts.onHover),
    leave,
  );
  card.append(title, joke, code, list);
  el.appendChild(card);
  el.addEventListener("pointerdown", (e) => {
    if (e.target === el) opts.onResume();
  });
  const close = mount(root, el);
  (list.firstElementChild as HTMLElement).focus();
  const onKey = (e: KeyboardEvent) => {
    if (!isTop(el)) return;
    navKeys(list, e);
  };
  addEventListener("keydown", onKey);
  return () => {
    removeEventListener("keydown", onKey);
    close();
  };
}

/* ---------------------------------------------------------------- credits */

export function openCredits(root: HTMLElement, onClose: () => void): Close {
  const el = h("div", "lm-screen lm-dim");
  const card = h("div", "lm-card lm-credits");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "Credits");
  card.appendChild(h("div", "lm-card-title", "CREDITS"));
  const lines: [string, string][] = [
    ["Made by", "The Lucky Lobby team"],
    ["Display font", "Bowlby One (SIL Open Font License)"],
    ["Body font", "Nunito (SIL Open Font License)"],
    ["3D engine", "three.js (MIT License)"],
    ["Chickens", "Unpaid, furious"],
  ];
  const dl = h("dl", "lm-credit-list");
  for (const [k, v] of lines) dl.append(h("dt", "", k), h("dd", "", v));
  card.append(dl, h("div", "lm-joke", "No real money was won or lost in the making of this game."));
  let close: Close = () => undefined;
  const done = () => {
    close();
    onClose();
  };
  card.appendChild(button("BACK", "lm-primary lm-done", done));
  el.appendChild(card);
  el.addEventListener("pointerdown", (e) => {
    if (e.target === el) done();
  });
  const unmount = mount(root, el);
  (card.querySelector(".lm-done") as HTMLElement).focus();
  const onKey = (e: KeyboardEvent) => {
    if (!isTop(el) || e.key !== "Escape") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    done();
  };
  addEventListener("keydown", onKey, true);
  close = () => {
    removeEventListener("keydown", onKey, true);
    unmount();
  };
  return close;
}

export { onSettingsChange };
