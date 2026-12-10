// The outdoor sky: a painted dome (gradient, sun, a big smiley moon, twinkling stars) and slow toy clouds, and
// daylightAt() applied to the town's hemi light, key light (sun/moon) and fog. Two draw calls: the dome is drawn
// last among opaque things at the far plane, so it only shades pixels where nothing else is.

import {
  BackSide, Color, Euler, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshToonMaterial, Quaternion,
  ShaderMaterial, SphereGeometry, Vector3, type Camera, type Scene,
} from "three";
import type { Daylight } from "./daylight";
import { groundY } from "../../shared/terrain";
import { gradientMap } from "./materials";
import { SHADOW_BOX, type Town } from "./town";

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = vec4(p.xy, p.w * 0.999999, p.w); // at the far plane: only fills what nothing else covered
}`;

const FRAG = /* glsl */ `
uniform vec3 uZenith, uHorizon, uFog, uKey, uSun, uMoon;
uniform float uStars, uTime;
varying vec3 vDir;
float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float disc(vec2 q, vec2 c, float r) { return smoothstep(r, r - 0.04, length(q - c)); }
void main() {
  vec3 d = normalize(vDir);
  float y = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(clamp(y, 0.0, 1.0), 0.5));
  col = mix(col, uFog, smoothstep(0.0, -0.08, y)); // under the horizon: haze (mostly hidden by land and sea)
  // sun: wide warm glow tinted by the key light, then a bright disc
  float sv = smoothstep(-0.06, 0.02, uSun.y), s = max(dot(d, uSun), 0.0);
  col += uKey * (pow(s, 8.0) * 0.22 + pow(s, 90.0) * 0.5) * sv;
  col = mix(col, vec3(1.0, 0.97, 0.86), smoothstep(0.99955, 0.99975, s) * sv);
  // stars
  if (uStars > 0.01 && y > 0.0) {
    vec3 p = d * 170.0, c = floor(p);
    float h = hash(c);
    if (h > 0.965) {
      vec3 j = vec3(hash(c + 1.3), hash(c + 2.7), hash(c + 5.1)) - 0.5;
      float r = length(fract(p) - 0.5 - j * 0.5);
      col += vec3(1.0, 0.92, 0.8) * smoothstep(0.2, 0.0, r) * uStars * smoothstep(0.02, 0.25, y) * (0.65 + 0.35 * sin(uTime * 2.3 + h * 500.0));
    }
  }
  // the moon: soft halo, then a big cream disc with a goofy face
  float mv = smoothstep(-0.04, 0.03, uMoon.y), m = dot(d, uMoon);
  col += vec3(0.55, 0.5, 0.75) * pow(max(m, 0.0), 60.0) * 0.35 * mv;
  if (m > 0.99) {
    vec3 rt = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0))), up = cross(rt, uMoon);
    vec2 q = vec2(dot(d, rt), dot(d, up)) / 0.075; // radius ~4.3 degrees
    float face = smoothstep(1.0, 0.96, length(q));
    vec3 mc = vec3(1.0, 0.89, 0.56);
    float crater = max(disc(q, vec2(-0.33, 0.25), 0.16), disc(q, vec2(0.33, 0.28), 0.12));
    float smile = smoothstep(0.08, 0.03, abs(length(q - vec2(0.0, 0.1)) - 0.45)) * step(q.y, -0.05);
    crater = max(crater, max(smile, disc(q, vec2(0.62, -0.35), 0.09)));
    col = mix(col, mix(mc, mc * vec3(0.78, 0.7, 0.5), crater), face * mv);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export function createSky(scene: Scene, quality: "low" | "high", atmos: Town["atmos"]) {
  const high = quality === "high";
  const root = new Group();
  root.name = "sky";
  scene.add(root);

  const u = {
    uZenith: { value: new Color() }, uHorizon: { value: new Color() }, uFog: { value: new Color() }, uKey: { value: new Color() },
    uSun: { value: new Vector3() }, uMoon: { value: new Vector3() }, uStars: { value: 0 }, uTime: { value: 0 },
  };
  const dome = new Mesh(new SphereGeometry(10, 24, 12), new ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG, side: BackSide, depthWrite: false }));
  dome.name = "sky-dome"; dome.frustumCulled = false; dome.renderOrder = 1e6;

  // clouds: a ring of chunky puffs (one instanced mesh) that rides with the camera and turns slowly
  const N = high ? 14 : 8, PUFFS = 5;
  const clouds = new InstancedMesh(new IcosahedronGeometry(1, 1), new MeshToonMaterial({ color: 0xf6f0ff, gradientMap: gradientMap(), fog: false }), N * PUFFS);
  clouds.name = "sky-clouds"; clouds.frustumCulled = false;
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const m4 = new Matrix4(), q = new Quaternion(), e = new Euler(), pos = new Vector3(), scl = new Vector3();
  for (let i = 0, k = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + rnd() * 0.3, r = 150 + rnd() * 70, h = 75 + rnd() * 45, size = 7 + rnd() * 7;
    const cx = Math.cos(a) * r, cz = Math.sin(a) * r, tx = -Math.sin(a), tz = Math.cos(a); // along the ring
    for (let p = 0; p < PUFFS; p++, k++) {
      const off = (p - (PUFFS - 1) / 2) * size * 0.75 + (rnd() - 0.5) * size * 0.3, mid = 1 - Math.abs(p - (PUFFS - 1) / 2) / PUFFS;
      const s = size * (0.55 + 0.5 * mid);
      pos.set(cx + tx * off, h + s * 0.2 * mid, cz + tz * off);
      q.setFromEuler(e.set(0, rnd() * 3, 0)); scl.set(s, s * 0.7, s);
      clouds.setMatrixAt(k, m4.compose(pos, q, scl));
    }
  }
  root.add(dome, clouds);

  const dir = new Vector3(), TEXEL = (SHADOW_BOX * 2) / 1024;
  const cloudDay = new Color(0xf6f0ff), cloudNight = new Color(0x4a3c78); // moonlit clouds stay dusky purple, not white
  return {
    root,
    /** Outdoors, each frame: paint the sky and light the town for this moment of the day. */
    update(d: Daylight, camera: Camera, viewer: { x: number; z: number }, t: number) {
      u.uZenith.value.setHex(d.zenith); u.uHorizon.value.setHex(d.horizon); u.uFog.value.setHex(d.fog); u.uKey.value.setHex(d.key);
      u.uSun.value.fromArray(d.sun); u.uMoon.value.fromArray(d.moon); u.uStars.value = d.stars; u.uTime.value = t;
      atmos.hemi.color.setHex(d.hemiSky); atmos.hemi.groundColor.setHex(d.hemiGround); atmos.hemi.intensity = d.hemiI;
      atmos.fog.color.setHex(d.fog); atmos.bg.setHex(d.fog);
      const key = atmos.sun;
      key.color.setHex(d.key); key.intensity = d.keyI;
      // shadow box centred on the player, snapped to shadow texels so edges don't crawl as you walk
      key.target.position.set(Math.round(viewer.x / TEXEL) * TEXEL, groundY(viewer.x, viewer.z), Math.round(viewer.z / TEXEL) * TEXEL);
      key.position.copy(key.target.position).addScaledVector(dir.fromArray(d.keyDir), 150);
      dome.position.copy(camera.position);
      clouds.position.set(camera.position.x, 0, camera.position.z);
      clouds.rotation.y = t * 0.004;
      (clouds.material as MeshToonMaterial).color.copy(cloudDay).lerp(cloudNight, d.stars);
    },
  };
}
