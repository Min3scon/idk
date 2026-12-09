// PC: WASD / arrows move, drag with the mouse to look around (or click to lock the pointer).
// Phone: left half of the screen is a floating move stick, drag on the right half to look.
// Pushing the stick all the way out sprints. The #jump button (touch only) sets a one-shot flag: takeJump().

const RADIUS = 56;

export class Input {
  x = 0;
  y = 0;
  enabled = false;
  private readonly keys = new Set<string>();
  /** Shift held (PC sprint). */
  get sprint() {
    if (!this.enabled) return false;
    if (this.keys.has("ShiftLeft") || this.keys.has("ShiftRight")) return true;
    // Phone: stick pushed (nearly) all the way out = sprint.
    return this.pointer !== -1 && Math.hypot(this.jx, this.jy) > 0.92;
  }
  /** Set when the touch jump button is pressed; read and clear it with takeJump(). */
  jumpPressed = false;
  private readonly jumpBtn = document.getElementById("jump");
  private pointer = -1;
  private ox = 0;
  private oy = 0;
  private jx = 0;
  private jy = 0;
  /** Accumulated look movement in pixels since the last takeLook(). */
  private lookX = 0;
  private lookY = 0;
  private lookPointer = -1;
  private lx = 0;
  private ly = 0;
  /** Seconds since the player last moved the camera. */
  idleLook = 99;

  constructor(area: HTMLElement, private readonly joy: HTMLElement, private readonly knob: HTMLElement) {
    addEventListener("keydown", (e) => this.keys.add(e.code));
    addEventListener("keyup", (e) => this.keys.delete(e.code));
    addEventListener("blur", () => this.reset());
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
          r?.catch?.(() => {});
        } catch {
          /* not supported: drag-to-look still works */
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

  /** Look movement since the last call, in pixels. */
  takeLook(): [number, number] {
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
    this.keys.clear();
    this.release();
    this.lookPointer = -1;
    this.lookX = this.lookY = 0;
    this.x = this.y = 0;
    this.jumpPressed = false;
  }

  /** Read once per simulation step. Gives a direction with length 0..1. */
  update() {
    this.jumpBtn?.classList.toggle("on", this.enabled);
    const k = this.keys;
    const kx = (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0);
    const ky = (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0) - (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0);
    if (kx !== 0 || ky !== 0) {
      const len = Math.hypot(kx, ky);
      this.x = kx / len;
      this.y = ky / len;
    } else {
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
