// Sprites drawn over people (speech bubbles, emotes, name tags) are world-sized, so right by the lens they filled
// the screen (a 450 px bubble at 2 m, Q4 R19) and at an edge they were cut off or sat on the HUD (R29). Just before
// each one is drawn this caps its height on screen and slides it inside a safe area. Only the draw matrix changes:
// the next frame's matrixWorld update puts the real one back.

import { Quaternion, Vector2, Vector3, type Camera, type PerspectiveCamera, type Sprite, type WebGLRenderer } from "three";

/** Safe area margins (px): the top strip holds the GPS banner, the cash and the crew debt. */
export const SAFE = { side: 10, top: 100, bottom: 10 };

/** Where a sprite of height h px with anchor (cx, cy) at screen (sx, sy) has to move (px) to sit inside a W x H
 *  screen (screen y grows down; anchor y 0 = the sprite's bottom edge). Pure, for tests. */
export function clampShift(sx: number, sy: number, w: number, h: number, cx: number, cy: number, W: number, H: number): [number, number] {
  const left = sx - cx * w, right = left + w, bottom = sy + cy * h, top = bottom - h;
  const dx = left < SAFE.side ? SAFE.side - left : right > W - SAFE.side ? Math.max(SAFE.side - left, W - SAFE.side - right) : 0;
  const dy = top < SAFE.top ? Math.min(SAFE.top - top, H - SAFE.bottom - bottom) : bottom > H - SAFE.bottom ? H - SAFE.bottom - bottom : 0;
  return [dx, dy];
}

const _p = new Vector3(), _s = new Vector3(), _q = new Quaternion(), _v = new Vector3(), _size = new Vector2();

/** Never taller than maxH px at 720p (scaled with the window height), always inside the safe area. */
export function screenClamp(sprite: Sprite, maxH: number) {
  sprite.onBeforeRender = (renderer: WebGLRenderer, _scene: unknown, camera: Camera) => {
    const cam = camera as PerspectiveCamera;
    if (!cam.isPerspectiveCamera) return;
    sprite.matrixWorld.decompose(_p, _q, _s);
    _v.copy(_p).applyMatrix4(cam.matrixWorldInverse);
    const depth = -_v.z;
    if (depth < 0.05) return;
    renderer.getSize(_size);
    const W = _size.x, H = _size.y, f = H / (2 * Math.tan((cam.fov * Math.PI) / 360));
    let h = (_s.y * f) / depth;
    const cap = (maxH * H) / 720;
    if (h > cap) { _s.multiplyScalar(cap / h); h = cap; }
    const [dx, dy] = clampShift(W / 2 + (_v.x / depth) * f, H / 2 - (_v.y / depth) * f, (h * _s.x) / _s.y, h, sprite.center.x, sprite.center.y, W, H);
    _v.x += (dx * depth) / f;
    _v.y -= (dy * depth) / f;
    _v.applyMatrix4(cam.matrixWorld);
    sprite.matrixWorld.compose(_v, _q, _s);
  };
}
