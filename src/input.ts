// PC: WASD / arrows move, drag with the mouse to look around (or click to lock the pointer).
// Phone: left half of the screen is a floating move stick, drag on the right half to look.
// Pushing the stick all the way out sprints. The #jump button (touch only) sets a one-shot flag: takeJump().
// Gameplay asks for named actions (down / pressed / axis), never key codes; bindings live in settings.

const RADIUS = 56;

/** Everything gameplay asks the controls for. "move" is the four move* actions, read with axis(). */
export const ACTIONS = [
  "moveForward", "moveBack", "moveLeft", "moveRight", "sprint", "jump", "interact", "enterVehicle", "attack", "aim",
  "reload", "backpack", "emoteWheel", "map", "phone", "horn", "handbrake", "handsUp", "lookBehind", "chat", "pause", "grab", "shove", "sneak", "ping",
] as const;
export type Action = (typeof ACTIONS)[number];
export type Bindings = Record<Action, string[]>;

/** Default bindings: KeyboardEvent.code values, plus "Mouse0" / "Mouse2" for the mouse buttons (pointer locked). */
export const DEFAULT_BINDINGS: Bindings = {
  moveForward: ["KeyW", "ArrowUp"],
  moveBack: ["KeyS", "ArrowDown"],
  moveLeft: ["KeyA", "ArrowLeft"],
  moveRight: ["KeyD", "ArrowRight"],
  sprint: ["ShiftLeft", "ShiftRight"],
  jump: ["Space"],
  interact: ["KeyE"],
  enterVehicle: ["KeyF"],
  attack: ["Mouse0"],
  aim: ["Mouse2"],
  reload: ["KeyR"],
  backpack: ["Tab", "KeyI"],
  emoteWheel: ["KeyB"],
  map: ["KeyM"],
  phone: ["KeyP"], // not ArrowUp: the arrows walk
  horn: ["KeyH"],
  handbrake: ["Space"],
  handsUp: ["KeyX"],
  lookBehind: [], // unused so far; C went to sneak (ROB1)
  chat: ["Enter", "KeyT"],
  pause: ["Escape"],
  grab: ["KeyG"],
  shove: ["KeyV"],
  sneak: ["KeyC"], // ROB1: tiptoe up behind someone to pick their pockets
  ping: ["KeyZ", "Mouse1"], // CO1: mark a spot, a cop, a customer or a car for the crew (middle mouse too)
};

/** Held keys -> actions. DOM-free so it runs under node:test; Input feeds it real events. */
export class ActionMap {
  /** Move direction, length 0..1 (x right, y back: W gives y = -1). Set by update(). */
  x = 0;
  y = 0;
  protected readonly keys = new Set<string>();
  /** Keys that went down since the last update(); they become "pressed" for the next frame. */
  protected pending = new Set<string>();
  private now = new Set<string>();
  private readonly ax: [number, number] = [0, 0];
  constructor(public bindings: Bindings = DEFAULT_BINDINGS) {}

  keyDown(code: string) {
    this.keys.add(code);
    this.pending.add(code);
  }

  keyUp(code: string) {
    this.keys.delete(code);
  }

  /** True while any key bound to the action is held. */
  down(action: Action): boolean {
    for (const c of this.bindings[action]) if (this.keys.has(c)) return true;
    return false;
  }

  /** True for the one frame after a bound key went down (a quick tap between frames still counts). */
  pressed(action: Action): boolean {
    for (const c of this.bindings[action]) if (this.now.has(c)) return true;
    return false;
  }

  /** The move action as a direction (same numbers as x / y). Reused array: copy it to keep it. */
  axis(): readonly [number, number] {
    this.ax[0] = this.x;
    this.ax[1] = this.y;
    return this.ax;
  }

  reset() {
    this.keys.clear();
    this.pending.clear();
    this.now.clear();
    this.x = this.y = 0;
  }

  /** Once per frame, before gameplay reads anything: latch this frame's presses and the move axis. */
  update() {
    const t = this.now;
    t.clear();
    this.now = this.pending;
    this.pending = t;
    const kx = (this.down("moveRight") ? 1 : 0) - (this.down("moveLeft") ? 1 : 0);
    const ky = (this.down("moveBack") ? 1 : 0) - (this.down("moveForward") ? 1 : 0);
    const len = Math.hypot(kx, ky) || 1;
    this.x = kx / len;
    this.y = ky / len;
  }
}

const typing = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement;

export class Input extends ActionMap {
  enabled = false;
  /** Shift held (PC sprint). */
  get sprint() {
    if (!this.enabled) return false;
    if (this.down("sprint")) return true;
    // Phone: stick pushed (nearly) all the way out = sprint.
    return this.pointer !== -1 && Math.hypot(this.jx, this.jy) > 0.92;
  }
  /** Set when the touch jump button is pressed; read and clear it with takeJump(). */
  jumpPressed = false;
  private readonly jumpBtn = document.getElementById("jump");
  /** Key presses this frame; a UI handler that preventDefault()s one (Esc closing a panel) keeps it from gameplay. */
  private readonly events: KeyboardEvent[] = [];
  private pointer = -1;
  private ox = 0;
  private oy = 0;
  private jx = 0;
  private jy = 0;
  /** Accumulated look movement in pixels since the last takeLook(). */
  private lookX = 0;
  private lookY = 0;
  private lookPointer = -1;
  /** The browser refused pointer lock, so mouse buttons on the game count without it. */
  private noLock = false;
  private lx = 0;
  private ly = 0;
  /** Seconds since the player last moved the camera. */
  idleLook = 99;

  constructor(area: HTMLElement, private readonly joy: HTMLElement, private readonly knob: HTMLElement, bindings?: Bindings) {
    super(bindings);
    addEventListener("keydown", (e) => {
      this.keys.add(e.code);
      if (e.repeat || typing(e.target)) return;
      // Esc while the mouse is captured only frees the mouse (the browser does that); the next Esc pauses.
      if (e.code === "Escape" && document.pointerLockElement) return;
      if (e.code === "Space" && this.enabled) {
        e.preventDefault(); // we own Space while playing: don't let it "click" a focused HUD button
        this.pending.add(e.code);
      } else this.events.push(e);
    });
    addEventListener("keyup", (e) => this.keyUp(e.code));
    addEventListener("blur", () => this.reset());
    // Mouse buttons are actions while the pointer is captured (the first click just captures it). Where the
    // browser refuses capture (embedded panes, some laptops), clicks on the game itself still count.
    addEventListener("pointerlockerror", () => { this.noLock = true; });
    addEventListener("pointerlockchange", () => { if (document.pointerLockElement === area) this.noLock = false; });
    addEventListener("mousedown", (e) => {
      if (document.pointerLockElement === area || (this.noLock && e.target === area)) this.keyDown(`Mouse${e.button}`);
    });
    addEventListener("mouseup", (e) => this.keyUp(`Mouse${e.button}`));
    phoneGuards();

    this.jumpBtn?.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (this.enabled) this.jumpPressed = true;
    });

    addEventListener("mousemove", (e) => {
      if (document.pointerLockElement === area) this.addLook(e.movementX, e.movementY);
    });
    area.addEventListener("pointerdown", (e) => {
      if (!this.enabled) return;
      const lookSide = e.pointerType === "mouse" || e.clientX > innerWidth * 0.45;
      // Mouse: click the game to capture the cursor, then just move the mouse to look (Esc frees it).
      if (e.pointerType === "mouse" && e.button === 0 && document.pointerLockElement !== area) {
        try {
          const r = area.requestPointerLock() as unknown as Promise<void> | undefined;
          r?.catch?.(() => { this.noLock = true; });
        } catch {
          this.noLock = true; // not supported: drag-to-look still works
        }
      }
      if (lookSide) {
        if (this.lookPointer !== -1) return;
        this.lookPointer = e.pointerId;
        this.lx = e.clientX;
        this.ly = e.clientY;
        try { area.setPointerCapture(e.pointerId); } catch { /* pointer lock already holds it */ }
        return;
      }
      if (this.pointer !== -1) return;
      this.pointer = e.pointerId;
      this.ox = e.clientX;
      this.oy = e.clientY;
      try { area.setPointerCapture(e.pointerId); } catch { /* pointer lock already holds it */ }
      this.joy.style.transform = `translate(${this.ox - RADIUS}px, ${this.oy - RADIUS}px)`;
      this.joy.classList.add("on");
      this.moveKnob(0, 0);
    });
    area.addEventListener("pointermove", (e) => {
      if (e.pointerId === this.lookPointer) {
        if (document.pointerLockElement !== area) this.addLook(e.clientX - this.lx, e.clientY - this.ly);
        this.lx = e.clientX;
        this.ly = e.clientY;
        return;
      }
      if (e.pointerId !== this.pointer) return;
      let dx = e.clientX - this.ox;
      let dy = e.clientY - this.oy;
      const len = Math.hypot(dx, dy);
      if (len > RADIUS) {
        dx *= RADIUS / len;
        dy *= RADIUS / len;
      }
      this.jx = dx / RADIUS;
      this.jy = dy / RADIUS;
      this.moveKnob(dx, dy);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === this.pointer) this.release();
      if (e.pointerId === this.lookPointer) this.lookPointer = -1;
    };
    area.addEventListener("pointerup", end);
    area.addEventListener("pointercancel", end);
  }

  private addLook(dx: number, dy: number) {
    if (!this.enabled) return;
    this.lookX += dx;
    this.lookY += dy;
    if (dx || dy) this.idleLook = 0;
  }

  /** True once per press of the touch jump button. */
  takeJump(): boolean {
    const j = this.jumpPressed;
    this.jumpPressed = false;
    return j;
  }

  /** Mouse/touch look delta since the last call, in pixels (the "look" action). */
  look(): [number, number] {
    const r: [number, number] = [this.lookX, this.lookY];
    this.lookX = this.lookY = 0;
    return r;
  }

  private moveKnob(dx: number, dy: number) {
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  private release() {
    this.pointer = -1;
    this.jx = this.jy = 0;
    this.joy.classList.remove("on");
  }

  /** Give the cursor back (when a menu or panel opens). */
  releaseMouse() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  reset() {
    super.reset();
    this.events.length = 0;
    this.release();
    this.lookPointer = -1;
    this.lookX = this.lookY = 0;
    this.jumpPressed = false;
  }

  /** Once per frame (the game loop does it first): latches presses, then the move direction, keys or stick. */
  update() {
    for (const e of this.events) if (!e.defaultPrevented) this.pending.add(e.code);
    this.events.length = 0;
    super.update();
    this.jumpBtn?.classList.toggle("on", this.enabled);
    if (this.x === 0 && this.y === 0) {
      // Small dead zone so a resting thumb doesn't drift.
      const mag = Math.hypot(this.jx, this.jy);
      this.x = mag < 0.15 ? 0 : this.jx;
      this.y = mag < 0.15 ? 0 : this.jy;
    }
  }
}

let guarded = false;
/** Phone browser defaults that fight a game: pinch/double-tap zoom, long-press menus, text selection. */
function phoneGuards() {
  if (guarded) return;
  guarded = true;
  const editable = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement;
  // iOS Safari ignores user-scalable=no: block pinch here. Double-tap zoom is off via touch-action in style.css.
  for (const ev of ["gesturestart", "gesturechange", "gestureend"]) addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  addEventListener("touchmove", (e) => { if (e.touches.length > 1 && e.cancelable && !(e.target as Element)?.closest?.(".ll-screen")) e.preventDefault(); }, { passive: false });
  addEventListener("contextmenu", (e) => { if (!editable(e.target)) e.preventDefault(); });
  addEventListener("selectstart", (e) => { if (!editable(e.target)) e.preventDefault(); });
  // Phone: the jobs tracker collapses to its header; tap the header to open/close it.
  addEventListener("click", (e) => {
    const h = (e.target as Element)?.closest?.(".ll-chal h4");
    h?.parentElement?.classList.toggle("ll-open");
  });
}
