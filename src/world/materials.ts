import {
  CanvasTexture, Color, DataTexture, MeshBasicMaterial, MeshToonMaterial, NearestFilter, RedFormat,
  RepeatWrapping, SRGBColorSpace, Texture, Material,
} from "three";

/** Goofy-casino palette. */
export const PALETTE = {
  purple: 0x5b2a86, deepPurple: 0x2a1240, teal: 0x1fb5a8, darkTeal: 0x0e5c57,
  felt: 0x1e8a3c, feltDark: 0x14612a, gold: 0xf2c230, wood: 0x7a3e1d, darkWood: 0x4a230f,
  red: 0xd7263d, black: 0x1a1a1a, white: 0xf5f0e6, cream: 0xffe9b0, pink: 0xff4fa3,
  yellow: 0xffd23f, orange: 0xff8c1a, skin: 0xf1b98a, cactus: 0x3f9b3a, terracotta: 0xc0582f,
  neonPink: 0xff3fbf, neonCyan: 0x3ff6ff, neonYellow: 0xfff35c, neonGreen: 0x7dff5c,
} as const;

let gradient: DataTexture | null = null;
/** 4-band toon gradient (nearest filtered): a deep core shadow, a mid band, a lit band and a small hot highlight. */
export function gradientMap(): DataTexture {
  if (!gradient) {
    gradient = new DataTexture(new Uint8Array([78, 150, 210, 255]), 4, 1, RedFormat);
    gradient.minFilter = NearestFilter;
    gradient.magFilter = NearestFilter;
    gradient.generateMipmaps = false;
    gradient.needsUpdate = true;
  }
  return gradient;
}

export interface ToonOpts { map?: Texture; vertexColors?: boolean; emissive?: number; transparent?: boolean; opacity?: number; key?: string }

const cache = new Map<string, Material>();

/** Cached toon material. Pass `key` when using a map so it can be cached. */
export function toon(color: number, opts: ToonOpts = {}): MeshToonMaterial {
  const k = `toon:${color}:${opts.key ?? (opts.map ? opts.map.uuid : "")}:${opts.vertexColors ? 1 : 0}:${opts.emissive ?? 0}:${opts.opacity ?? 1}`;
  let m = cache.get(k) as MeshToonMaterial | undefined;
  if (!m) {
    m = new MeshToonMaterial({
      color, gradientMap: gradientMap(), map: opts.map ?? null, vertexColors: !!opts.vertexColors,
      emissive: new Color(opts.emissive ?? 0), transparent: !!opts.transparent || (opts.opacity ?? 1) < 1, opacity: opts.opacity ?? 1,
    });
    cache.set(k, m);
  }
  return m;
}

/** Cached unlit glowing material (neon). */
export function glow(color: number, opts: { vertexColors?: boolean; opacity?: number; map?: Texture } = {}): MeshBasicMaterial {
  const k = `glow:${color}:${opts.vertexColors ? 1 : 0}:${opts.opacity ?? 1}:${opts.map ? opts.map.uuid : ""}`;
  let m = cache.get(k) as MeshBasicMaterial | undefined;
  if (!m) {
    m = new MeshBasicMaterial({
      color, vertexColors: !!opts.vertexColors, map: opts.map ?? null, toneMapped: false,
      transparent: (opts.opacity ?? 1) < 1 || !!opts.map, opacity: opts.opacity ?? 1, depthWrite: (opts.opacity ?? 1) >= 1 && !opts.map,
    });
    cache.set(k, m);
  }
  return m;
}

/** Procedural canvas texture (≤ 512 px). */
export function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = Math.min(512, w);
  c.height = Math.min(512, h);
  const g = c.getContext("2d")!;
  draw(g);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
