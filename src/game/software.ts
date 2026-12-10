// Software tier: the browser draws WebGL on the CPU (SwiftShader, llvmpipe). Every cut here is per-pixel or per-draw cost.

import { MeshLambertMaterial, MeshPhongMaterial, MeshStandardMaterial, MeshToonMaterial, PointLight, SpotLight, type Material } from "three";

/** Internal 3D resolution on CPU WebGL (CSS-upscaled; the DOM UI stays native). Measured: see the PS1 report. */
export const SOFT_RATIO = 0.5;

let soft: boolean | undefined;
/** The browser draws WebGL on the CPU (hardware acceleration off, or Chrome gave up on the GPU after a crash). ?q=high skips it. */
export function softwareGpu(): boolean {
  if (soft !== undefined) return soft;
  try {
    if (new URLSearchParams(location.search).get("q") === "high") return (soft = false);
    const gl = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
    if (!gl) return (soft = true);
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return (soft = /swiftshader|llvmpipe|software|basic render/i.test(name));
  } catch {
    return (soft = false);
  }
}

// Lighting per vertex (ambient + sky + sun, the same sum three's toon/lambert shaders make per pixel, minus the toon ramp).
const VERT = `#include <fog_vertex>
{
  vec3 n = normalize( transformedNormal );
  vec3 irr = ambientLightColor;
  #if NUM_HEMI_LIGHTS > 0
  for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) irr += getHemisphereLightIrradiance( hemisphereLights[ i ], n );
  #endif
  #if NUM_DIR_LIGHTS > 0
  for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) irr += directionalLights[ i ].color * max( dot( n, directionalLights[ i ].direction ), 0.0 );
  #endif
  vSoftLight = irr * RECIPROCAL_PI;
}`;
// Pixel side: colour, map, vertex colours, alpha test, emissive (+ map), fog and tone mapping; no lights, no shadows.
const FRAG = `uniform vec3 diffuse;
uniform vec3 emissive;
uniform float opacity;
varying vec3 vSoftLight;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <emissivemap_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
  vec4 diffuseColor = vec4( diffuse, opacity );
  #include <clipping_planes_fragment>
  vec3 totalEmissiveRadiance = emissive;
  #include <logdepthbuf_fragment>
  #include <map_fragment>
  #include <color_fragment>
  #include <alphamap_fragment>
  #include <alphatest_fragment>
  #include <alphahash_fragment>
  #include <emissivemap_fragment>
  vec3 outgoingLight = diffuseColor.rgb * vSoftLight + totalEmissiveRadiance;
  #include <opaque_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
  #include <premultiplied_alpha_fragment>
  #include <dithering_fragment>
}`;

type Hook = Material["onBeforeCompile"];
/** Lit materials draw unlit with per-vertex lighting; point and spot lights never draw. Call before the first render. */
export function cheapRendering(): void {
  const own = new WeakMap<Material, Hook>(); // a material's own onBeforeCompile (town.ts) runs after ours, on our shaders
  for (const M of [MeshToonMaterial, MeshLambertMaterial, MeshPhongMaterial, MeshStandardMaterial]) {
    Object.defineProperty(M.prototype, "onBeforeCompile", {
      configurable: true,
      get(this: Material): Hook {
        return (s, r) => {
          s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n#include <lights_pars_begin>\nvarying vec3 vSoftLight;").replace("#include <fog_vertex>", VERT);
          s.fragmentShader = FRAG;
          own.get(this)?.call(this, s, r);
        };
      },
      set(this: Material, fn: Hook) { own.set(this, fn); },
    });
    M.prototype.customProgramCacheKey = function (this: Material) { return "soft" + (own.get(this)?.toString() ?? ""); };
  }
  // Per-pixel point/spot lights are the priciest thing a CPU can shade: always hidden (also stops recompiles when they toggle).
  for (const L of [PointLight, SpotLight]) Object.defineProperty(L.prototype, "visible", { configurable: true, get: () => false, set() {} });
}
