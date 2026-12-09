// Floating name tag: a crisp pill "Mia · Lv 3" drawn to a CanvasTexture.

import { CanvasTexture, LinearFilter, SRGBColorSpace, Sprite, SpriteMaterial } from "three";

const PX_H = 64; // canvas height in px (drawn at 2x for crispness)
const WORLD_H = 0.35;

export function createNameplate(name: string, level: number): {
  sprite: Sprite;
  set(name: string, level: number): void;
  setDim(dim: boolean): void;
  dispose(): void;
} {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearFilter;
  tex.generateMipmaps = false;
  const material = new SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true });
  const sprite = new Sprite(material);
  sprite.renderOrder = 998;
  let dim = false;

  function draw(n: string, lv: number) {
    const scale = 2;
    const font = `800 ${22 * scale}px system-ui, "Segoe UI", sans-serif`;
    const lvFont = `700 ${17 * scale}px system-ui, "Segoe UI", sans-serif`;
    const nm = n.slice(0, 16);
    const lvText = ` · Lv ${lv}`;
    ctx.font = font;
    const w1 = ctx.measureText(nm).width;
    ctx.font = lvFont;
    const w2 = ctx.measureText(lvText).width;
    const pad = 16 * scale;
    const h = PX_H * scale / 2 + 8;
    const w = Math.ceil(w1 + w2 + pad * 2);
    canvas.width = w;
    canvas.height = h;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = dim ? "rgba(40,40,50,0.55)" : "rgba(18,16,32,0.82)";
    ctx.strokeStyle = dim ? "rgba(255,255,255,0.25)" : "#ffd24a";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(2, 2, w - 4, h - 4, (h - 4) / 2);
    ctx.fill();
    ctx.stroke();
    ctx.textBaseline = "middle";
    ctx.font = font;
    ctx.fillStyle = dim ? "#9a9aa8" : "#ffffff";
    ctx.fillText(nm, pad, h / 2 + 1);
    ctx.font = lvFont;
    ctx.fillStyle = dim ? "#8a8a96" : "#ffd24a";
    ctx.fillText(lvText, pad + w1, h / 2 + 2);
    tex.dispose(); // canvas size changed: force re-upload
    tex.needsUpdate = true;
    sprite.scale.set((WORLD_H * w) / h, WORLD_H, 1);
  }

  let curName = name;
  let curLevel = level;
  draw(name, level);

  return {
    sprite,
    set(n, lv) {
      if (n === curName && lv === curLevel) return;
      curName = n;
      curLevel = lv;
      draw(n, lv);
    },
    setDim(d) {
      if (d === dim) return;
      dim = d;
      material.opacity = d ? 0.6 : 1;
      draw(curName, curLevel);
    },
    dispose() {
      tex.dispose();
      material.dispose();
      sprite.removeFromParent();
    },
  };
}
