// Potion trips (ticket F1): what each potion effect does to YOUR screen, controls and ears while it lasts.
// tripAt() is pure (tested); renderTrip() draws the frame through one fullscreen pass only while a trip is on
// (on low quality it falls back to a free CSS roll/zoom of the canvas). Goofy and cartoony, never anything else.
import { Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3, WebGLRenderTarget, HalfFloatType, type Camera, type WebGLRenderer } from "three";
import type { EffectId, SideId } from "../../shared/potions";

export interface Trip {
  /** UV jelly-wave amplitude */ wobble: number;
  /** screen roll, radians */ roll: number;
  /** hue rotation, radians */ hue: number;
  /** saturation x */ sat: number;
  /** colour multiply */ tint: [number, number, number];
  /** centre bulge 0..1 */ fisheye: number;
  /** second image offset (UV) */ double: number;
  /** speed lines 0..1 */ lines: number;
  /** your own time scale (1 = normal) */ slow: number;
  /** move input turned by this many radians (pi = backwards) */ steer: number;
  /** world sound playback rate */ pitch: number;
}
export const SOBER: Trip = { wobble: 0, roll: 0, hue: 0, sat: 1, tint: [1, 1, 1], fisheye: 0, double: 0, lines: 0, slow: 1, steer: 0, pitch: 1 };

/** The trip for `fx` at clock `t` (s), `age` s after drinking with `left` s to go: fades in over 1 s, out over the last 2.
 *  EMP2 side effects: Spin Cycle sways the screen (gently), Noodle Legs drift your steps, the brute sees red. */
export function tripAt(fx: readonly EffectId[], t: number, age: number, left: number, side: readonly SideId[] = []): Trip {
  const k = Math.max(0, Math.min(1, age, left / 2));
  if (!fx.length || k === 0) return SOBER;
  const r = { ...SOBER, tint: [1, 1, 1] as [number, number, number] };
  const tint = (a: number, b: number, c: number) => { r.tint[0] *= a; r.tint[1] *= b; r.tint[2] *= c; };
  const has = (e: EffectId) => fx.includes(e);
  if (has("bouncy")) r.wobble += 0.02 * Math.abs(Math.sin(t * 6)) + 0.005; // jelly screen on every boing
  if (has("glowing")) { r.sat *= 1.4; tint(1.35, 1.3, 0.95); r.double += 0.004; }
  if (has("giggly")) r.roll += 0.09 * Math.sin(t * 9) * Math.abs(Math.sin(t * 1.3)); // giggle fits
  if (has("squeaky")) { r.pitch *= 1.5; r.fisheye += 0.2; }
  if (has("hiccups")) r.fisheye += 0.6 * Math.max(0, 1 - ((t * 1000) % 2400) / 250); // a bulge on each hic
  if (has("burps")) r.hue += 1.2 * Math.max(0, Math.sin(t * 1.4)) ** 3; // fizzy colour bursts
  if (has("moonwalk")) { r.steer += Math.PI; r.roll += 0.03 * Math.sin(t * 2); }
  if (has("zoomies")) { r.lines += 0.8; r.fisheye += 0.3; }
  if (has("cold_feet")) { r.steer += 0.7 * Math.sin(t * 0.9); tint(0.7, 0.92, 1.45); r.sat *= 0.8; } // skating on ice
  if (has("toast")) { tint(1.3, 1.0, 0.6); r.sat *= 0.7; r.double += 0.008; } // a warm toasty haze
  if (has("rainbow")) { r.hue += t * 1.6; r.sat *= 1.4; }
  if (has("floaty")) { r.slow *= 0.55; r.pitch *= 0.72; r.wobble += 0.008; r.double += 0.006; }
  if (has("dragon")) { tint(1.45, 0.75, 0.5); r.wobble += 0.01; } // heat haze
  if (has("grumpy")) { r.sat *= 0.25; r.pitch *= 0.88; }
  if (has("sneezy")) { r.double += 0.012 + 0.02 * Math.max(0, 1 - ((t * 1000) % 2400) / 400); r.roll += 0.02 * Math.sin(t * 3); }
  const sd = (s: SideId) => side.includes(s);
  if (sd("dizzy")) { r.roll += 0.06 * Math.sin(t * 0.8); r.wobble += 0.006; r.double += 0.008; } // a slow, gentle sway
  if (sd("noodle")) r.steer += 0.28 * Math.sin(t * 0.7) * Math.sin(t * 1.9); // your legs wander off course
  if (sd("jitters")) r.wobble += 0.004;
  if (sd("brute")) { tint(1.3, 0.82, 0.82); r.sat *= 1.25; r.fisheye += 0.25; r.pitch *= 0.8; } // seeing red, everything sounds lower
  const lerp = (a: number, b: number) => a + (b - a) * k;
  return {
    wobble: r.wobble * k, roll: r.roll * k, hue: r.hue * k, sat: lerp(1, r.sat), tint: [lerp(1, r.tint[0]), lerp(1, r.tint[1]), lerp(1, r.tint[2])],
    fisheye: Math.min(1, r.fisheye) * k, double: Math.min(0.04, r.double) * k, lines: Math.min(1, r.lines) * k,
    slow: lerp(1, r.slow), steer: r.steer * k, pitch: lerp(1, r.pitch),
  };
}

/** EMP2: the comedown after a strong potion (k = 0.6 headache, 0.7 crash, 1 the brute's big crash): grey, dim, slow,
 *  everything sounds sleepy. Same fades as tripAt. */
export function crashTripAt(t: number, age: number, left: number, k: number): Trip {
  const f = Math.max(0, Math.min(1, age, left / 2)) * k;
  if (f === 0) return SOBER;
  const dim = 1 - 0.22 * f;
  return { ...SOBER, sat: 1 - 0.6 * f, tint: [dim, dim, dim + 0.05 * f], wobble: 0.003 * f, roll: 0.025 * f * Math.sin(t * 0.6), double: 0.006 * f, slow: 1 - 0.35 * f, pitch: 1 - 0.15 * f };
}

// ---------------------------------------------------------------- drawing

const FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uTime, uAspect, uWobble, uRoll, uHue, uSat, uFish, uDouble, uLines;
uniform vec3 uTint;
varying vec2 vUv;
vec3 hueRot(vec3 c, float a) { const vec3 k = vec3(0.57735); float ca = cos(a); return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca); }
void main() {
  vec2 p = vUv - 0.5; p.x *= uAspect;
  float cr = cos(uRoll), sr = sin(uRoll);
  vec2 s = mat2(cr, -sr, sr, cr) * p;
  s *= 1.0 - uFish * (0.4 - dot(s, s) * 0.8);
  s += uWobble * vec2(sin(s.y * 14.0 + uTime * 5.0), sin(s.x * 12.0 + uTime * 4.3));
  s.x /= uAspect;
  vec2 uv = clamp(s + 0.5, 0.001, 0.999);
  vec3 col = texture2D(tDiffuse, uv).rgb;
  if (uDouble > 0.0) col = mix(col, texture2D(tDiffuse, clamp(uv + uDouble * vec2(sin(uTime * 1.7), 0.4 * cos(uTime * 1.3)), 0.001, 0.999)).rgb, 0.45);
  col = hueRot(col, uHue);
  col = max(mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, uSat), 0.0) * uTint;
  if (uLines > 0.0) {
    float id = floor((atan(p.y, p.x) + 3.1416) * 11.14), h = fract(sin(id * 12.9898) * 43758.5453);
    float on = step(0.7, fract(h + uTime * (1.5 + h * 2.0)));
    col = mix(col, vec3(1.0), uLines * on * smoothstep(0.3, 0.75, length(p)) * 0.6);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

let trip: Trip = SOBER, lite = false, calmSetting = false, rt: WebGLRenderTarget | null = null, quad: Mesh<PlaneGeometry, ShaderMaterial> | null = null, css = "", warmNext = false;
const quadScene = new Scene(), quadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1), size = new Vector2();
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Set this frame's trip (SOBER = off). `low` = low quality: only the free CSS roll/zoom. `calm` = the game's Reduce
 *  motion setting (the OS setting counts too). */
export function setTrip(t: Trip, low: boolean, calm = false) {
  trip = t;
  lite = low;
  calmSetting = calm;
}

function targets(renderer: WebGLRenderer): [WebGLRenderTarget, Mesh<PlaneGeometry, ShaderMaterial>] {
  renderer.getDrawingBufferSize(size);
  if (!rt || rt.width !== size.x || rt.height !== size.y) {
    rt?.dispose();
    rt = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, samples: renderer.getContext().getContextAttributes()?.antialias ? 4 : 0 });
  }
  if (!quad) {
    quad = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAspect: { value: 1 }, uWobble: { value: 0 }, uRoll: { value: 0 }, uHue: { value: 0 }, uSat: { value: 1 }, uFish: { value: 0 }, uDouble: { value: 0 }, uLines: { value: 0 }, uTint: { value: new Vector3(1, 1, 1) } },
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: FRAG, depthTest: false, depthWrite: false,
    }));
    quad.frustumCulled = false;
    quadScene.add(quad);
  }
  return [rt, quad];
}

/** Compile the scene's render-target shader variants (no tone mapping, linear output) and the trip pass ahead of the
 *  first drink: done on the drink itself it froze one frame for ~650 ms (Q4 R13). */
function warm(renderer: WebGLRenderer, scene: Scene, camera: Camera) {
  const [t] = targets(renderer);
  renderer.setRenderTarget(t);
  void renderer.compileAsync(scene, camera).catch(() => {}); // the programs are created now, with this target's settings
  renderer.setRenderTarget(null);
  void renderer.compileAsync(quadScene, quadCam).catch(() => {});
  t.dispose();
  rt = null;
}

/** Ask for a warm-up on the next sober frame (the potions system calls it when you first hold a potion). */
export const warmTrip = () => { warmNext = true; };

/** Draw the frame: straight to the screen when sober, else through the trip pass (or the CSS fallback). */
export function renderTrip(renderer: WebGLRenderer, scene: Scene, camera: Camera) {
  const on = trip !== SOBER;
  const calm = calmSetting || reduced() ? 0.3 : 1; // reduced motion: keep the colours, tone down the movement
  const canvas = renderer.domElement;
  const want = on && lite ? `rotate(${(trip.roll * calm).toFixed(4)}rad) scale(${(1 + trip.fisheye * 0.12 * calm + Math.abs(trip.roll)).toFixed(4)})` : "";
  if (want !== css) canvas.style.transform = css = want;
  if (!on || lite) {
    if (rt) { rt.dispose(); rt = null; }
    // shortcut: warms the scene as it is when you first hold a potion; parts streamed in later still compile on the drink
    if (warmNext) { warmNext = false; warm(renderer, scene, camera); }
    return renderer.render(scene, camera);
  }
  const [t, q] = targets(renderer);
  const u = q.material.uniforms;
  u.tDiffuse.value = t.texture;
  u.uTime.value = performance.now() / 1000;
  u.uAspect.value = size.x / Math.max(1, size.y);
  u.uWobble.value = trip.wobble * calm; u.uRoll.value = trip.roll * calm; u.uFish.value = trip.fisheye * calm; u.uDouble.value = trip.double * calm;
  u.uHue.value = trip.hue; u.uSat.value = trip.sat; u.uLines.value = trip.lines * calm;
  (u.uTint.value as Vector3).set(...trip.tint);
  // the perf line counts the scene pass too, not just the last (overlay) draw (Q4 R13: "1 draws 0k tris")
  renderer.info.autoReset = false;
  renderer.info.reset();
  renderer.setRenderTarget(t);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.render(quadScene, quadCam);
  renderer.info.autoReset = true;
}
