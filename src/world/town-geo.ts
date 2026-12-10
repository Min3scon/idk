// Geometry accumulator for the town: everything static is appended into a few big vertex-coloured buffers
// (one draw call per material) instead of thousands of meshes.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Euler, IcosahedronGeometry,
  Matrix3, Matrix4, Quaternion, SphereGeometry, Vector3, CircleGeometry, TorusGeometry,
} from "three";

const _m = new Matrix4(), _n = new Matrix3(), _q = new Quaternion(), _e = new Euler(), _s = new Vector3(), _p = new Vector3(), _v = new Vector3(), _c = new Color();

/** Non-indexed unit primitives (no uv). Sizes: box 1x1x1, cylinders radius 1 height 1, spheres radius 1. */
const flat = (g: BufferGeometry) => { const f = g.index ? g.toNonIndexed() : g; f.deleteAttribute("uv"); return f; };
export const P = {
  box: flat(new BoxGeometry(1, 1, 1)),
  cyl6: flat(new CylinderGeometry(1, 1, 1, 6)),
  cyl10: flat(new CylinderGeometry(1, 1, 1, 10)),
  cone6: flat(new ConeGeometry(1, 1, 6)),
  cone4: flat(new ConeGeometry(1, 1, 4)),
  ico: flat(new IcosahedronGeometry(1, 0)),
  ico1: flat(new IcosahedronGeometry(1, 1)),
  sph: flat(new SphereGeometry(1, 8, 6)),
  disc: flat(new CircleGeometry(1, 24)),
  torus: flat(new TorusGeometry(1, 0.08, 6, 24)),
};

export class VB {
  pos: number[] = []; nor: number[] = []; col: number[] = []; uv: number[] = []; litA: number[] = [];
  /** Value written to the per-vertex `aLit` attribute (only when withLit): the town uses it for per-building lit windows. */
  lit = 0;
  /** UV written for geometry that brings none (town kit texture: 0.01 is its grey floor band, 0.98 up is pure white). */
  defU = 0.01; defV = 0.01;
  constructor(readonly withUv = false, readonly withLit = false) {}

  /** Append a transformed, coloured copy of a non-indexed primitive. A Blender model's own vertex colours are kept and
   *  multiplied by color (only on its aTint = 1 vertices when it has that attribute, like the kit material). */
  add(g: BufferGeometry, color: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
    _n.getNormalMatrix(_m);
    _c.setHex(color).convertSRGBToLinear();
    const pa = g.getAttribute("position"), na = g.getAttribute("normal"), ca = g.getAttribute("color"), ta = g.getAttribute("aTint");
    for (let i = 0; i < pa.count; i++) {
      _v.fromBufferAttribute(pa, i).applyMatrix4(_m); this.pos.push(_v.x, _v.y, _v.z);
      _v.fromBufferAttribute(na, i).applyMatrix3(_n).normalize(); this.nor.push(_v.x, _v.y, _v.z);
      if (!ca) this.col.push(_c.r, _c.g, _c.b);
      else { const k = ta ? ta.getX(i) : 1; this.col.push(ca.getX(i) * (1 - k + k * _c.r), ca.getY(i) * (1 - k + k * _c.g), ca.getZ(i) * (1 - k + k * _c.b)); }
      if (this.withUv) this.uv.push(this.defU, this.defV);
      if (this.withLit) this.litA.push(this.lit);
    }
  }
  /** Axis-aligned box from min/max corners. */
  boxMM(color: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    this.add(P.box, color, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, 0, 0, 0, x1 - x0, y1 - y0, z1 - z0);
  }
  /** One quad (two triangles) from 4 corners in CCW order seen from the front, with optional uvs. */
  quad(color: number, c: number[][], uv?: number[][]) {
    const [a, b, cc, d] = c;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    _v.set(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx).normalize();
    _c.setHex(color).convertSRGBToLinear();
    for (const k of [0, 1, 2, 0, 2, 3]) {
      this.pos.push(c[k][0], c[k][1], c[k][2]); this.nor.push(_v.x, _v.y, _v.z); this.col.push(_c.r, _c.g, _c.b);
      if (this.withUv) this.uv.push(uv ? uv[k][0] : this.defU, uv ? uv[k][1] : this.defV);
      if (this.withLit) this.litA.push(this.lit);
    }
    void cc;
  }
  /** Flat horizontal rect at height y (facing up). */
  rect(color: number, x0: number, z0: number, x1: number, z1: number, y: number) {
    this.quad(color, [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]]);
  }
  /** Flat strip along a segment, `w` wide, at height y, extended by `ext` past both ends. */
  strip(color: number, ax: number, az: number, bx: number, bz: number, w: number, y: number, ext = 0) {
    const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len, nx = -uz * w / 2, nz = ux * w / 2;
    ax -= ux * ext; az -= uz * ext; bx += ux * ext; bz += uz * ext;
    // CCW from above: a-n, b-n, b+n, a+n with n = left normal... choose order so the normal points up
    const c = [[ax + nx, y, az + nz], [bx + nx, y, bz + nz], [bx - nx, y, bz - nz], [ax - nx, y, az - nz]];
    const ux2 = c[1][0] - c[0][0], uz2 = c[1][2] - c[0][2], vx2 = c[3][0] - c[0][0], vz2 = c[3][2] - c[0][2];
    if (uz2 * vx2 - ux2 * vz2 < 0) c.reverse();
    this.quad(color, c);
  }
  get empty() { return this.pos.length === 0; }
  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(this.col), 3));
    if (this.withUv) g.setAttribute("uv", new BufferAttribute(new Float32Array(this.uv), 2));
    if (this.withLit) g.setAttribute("aLit", new BufferAttribute(new Float32Array(this.litA), 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}
