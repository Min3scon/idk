// Keyboard (WASD / arrows) on PC, and a floating joystick for touch or mouse drag.
// Touch anywhere and drag: the joystick appears under your thumb.

const RADIUS = 56;

export class Input {
  x = 0;
  y = 0;
  enabled = false;
  private readonly keys = new Set<string>();
  private pointer = -1;
  private ox = 0;
  private oy = 0;
  private jx = 0;
  private jy = 0;

  constructor(area: HTMLElement, private readonly joy: HTMLElement, private readonly knob: HTMLElement) {
    addEventListener("keydown", (e) => this.keys.add(e.code));
    addEventListener("keyup", (e) => this.keys.delete(e.code));
    addEventListener("blur", () => this.reset());

    area.addEventListener("pointerdown", (e) => {
      if (!this.enabled || this.pointer !== -1) return;
      this.pointer = e.pointerId;
      this.ox = e.clientX;
      this.oy = e.clientY;
      area.setPointerCapture(e.pointerId);
      this.joy.style.transform = `translate(${this.ox - RADIUS}px, ${this.oy - RADIUS}px)`;
      this.joy.classList.add("on");
      this.moveKnob(0, 0);
    });
    area.addEventListener("pointermove", (e) => {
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
    };
    area.addEventListener("pointerup", end);
    area.addEventListener("pointercancel", end);
  }

  private moveKnob(dx: number, dy: number) {
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  private release() {
    this.pointer = -1;
    this.jx = this.jy = 0;
    this.joy.classList.remove("on");
  }

  reset() {
    this.keys.clear();
    this.release();
    this.x = this.y = 0;
  }

  /** Read once per simulation step. Gives a direction with length 0..1. */
  update() {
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
