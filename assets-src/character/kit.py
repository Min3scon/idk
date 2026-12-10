"""Character kit (ticket A2, DECISIONS 0007): the egg-bean body and everything worn on it.

One smooth body is built from a lathed bean cage (subdivided, deformed, decimated to budget) and split at
the neck into torso + head; the head gets a shallow INSET face plate (boolean puck) so eyes and mouth sit
inside the silhouette. Clothes, shoes, hats and hair are shells grown from that same body (copy the part,
push it out along its normals, loop-cut it with planes, fill the cut) plus a few modelled extras (tie,
brims, pompoms, spikes), so every piece fits every pose by construction: each piece is split into the same
nodes as the body and moves with it.

Tint mask: pure greyscale vertex colours (r == g == b) are multiplied by the look's slot colour in game
(skin / top / bottom / hair); any other colour is fixed. Pivots match src/avatar/avatar.ts.
Blender axes: Z up, front -Y (three: x, z, -y).
"""
import importlib
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib  # noqa: E402

importlib.reload(lib)
from lib import ball, box, check, clean, cut, cyl, empty, export, lathe, mod, node, paint, preview, slice, soft  # noqa: E402,F401

T, T2, T3 = 0xFFFFFF, 0xD0D0D0, 0x9A9A9A  # tint mask: full, shaded, deep
HIP_Z = 0.25
PIV = {"torso": (0, 0, HIP_Z), "leg_l": (-0.11, 0, HIP_Z), "leg_r": (0.11, 0, HIP_Z),
       "arm_l": (-0.27, 0, 0.60), "arm_r": (0.27, 0, 0.60), "head": (0, 0, 0.63)}
NECK = 0.655                    # torso top cut; the head shell reaches down to 0.60 inside it
FACE_Y = -0.292                 # face plate floor (flat)
FACE_Z = 1.0                    # plate centre height
FACE_W, FACE_H = 0.215, 0.18    # plate half extents
EYE_X, EYE_Z, MOUTH_Z = 0.112, 1.05, 0.915
HAT_Z = 1.245                   # hats / hair tops stay above this line; plate top is FACE_Z + FACE_H
KEEP = (FACE_W + 0.02, FACE_Z - FACE_H - 0.03, FACE_Z + FACE_H + 0.035, -0.17)  # hair window: |x|, z0, z1, y <
BEAN = [(0, 0.165), (0.10, 0.17), (0.178, 0.198), (0.236, 0.25), (0.262, 0.33), (0.266, 0.42), (0.252, 0.52),
        (0.232, 0.60), (0.228, 0.66), (0.262, 0.72), (0.338, 0.80), (0.408, 0.90), (0.446, 1.00), (0.456, 1.08),
        (0.447, 1.17), (0.412, 1.27), (0.35, 1.37), (0.25, 1.45), (0.13, 1.497), (0, 1.512)]


def sstep(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def tris(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def budget(ob, n):
    """Collapse-decimate to about n triangles."""
    t = tris(ob)
    if t > n:
        mod(ob, "DECIMATE", decimate_type="COLLAPSE", ratio=n / t)
    return ob


def deform(ob, fn):
    for v in ob.data.vertices:
        v.co = fn(v.co.copy())
    ob.data.update()
    return ob


def dup(ob):
    c = bpy.data.objects.new("part", ob.data.copy())
    bpy.context.scene.collection.objects.link(c)
    c["mat"] = ob.get("mat", "toon")
    return c


def fuse(parts):
    """Boolean-union parts into the first (one clean shell), like lib.node without the normals pass."""
    parts = [p for p in parts if p is not None]
    base = parts[0]
    if len(parts) > 1:
        coll = bpy.data.collections.new("ops")
        bpy.context.scene.collection.children.link(coll)
        for p in parts[1:]:
            coll.objects.link(p)
        mod(base, "BOOLEAN", operation="UNION", solver="EXACT", operand_type="COLLECTION", collection=coll,
            use_hole_tolerant=True)
        for p in parts[1:]:
            bpy.data.objects.remove(p)
        bpy.data.collections.remove(coll)
    return mend(base)


def mend(ob):
    """Make a union result watertight: dissolve slivers, weld near-doubles, fill any open seam."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges[:], dist=2e-4)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-4)
    _fill(bm)
    for _ in range(4):  # fins where 3+ faces meet on an edge: drop them and re-fill the hole
        fins = {f for e in bm.edges if len(e.link_faces) > 2 for f in e.link_faces}
        if not fins:
            break
        bmesh.ops.delete(bm, geom=list(fins), context="FACES")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        _fill(bm)
    bm.to_mesh(ob.data)
    bm.free()
    return clean(ob)


def _fill(bm):
    new = bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)["faces"]
    if new:
        bmesh.ops.triangulate(bm, faces=new)


def cutaway(ob, cuts, fill=True):
    """Loop-cut with planes (co, normal) and delete the side each normal points to; fill the open loops."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    for co, no in cuts:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-6,
                               plane_co=Vector(co), plane_no=Vector(no).normalized(), clear_outer=True)
    if fill:
        _fill(bm)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def score(ob, planes):
    """Loop cuts along arbitrary planes (nothing deleted): crisp edges for painted panels."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    for co, no in planes:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-6,
                               plane_co=Vector(co), plane_no=Vector(no).normalized())
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def below(z):
    return ((0, 0, z), (0, 0, -1))  # cut away everything below z


def above(z):
    return ((0, 0, z), (0, 0, 1))


def shell(src, d, cuts=(), hem=0.0, hem_w=0.035, color=T, push=None, floor=None):
    """Clothing grown from a body part: copy it, push every vertex out along its normal by d (push(co, d)
    may vary it), loop-cut with planes, roll the cut edges out by hem, flatten under floor, fill -> closed."""
    ob = dup(src)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.normal_update()
    moved = [v.co + v.normal * (push(v.co, d) if push else d) for v in bm.verts]
    for v, c in zip(bm.verts, moved):
        v.co = c
    for co, no in cuts:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-6,
                               plane_co=Vector(co), plane_no=Vector(no).normalized(), clear_outer=True)
    if hem and cuts:
        bm.normal_update()
        planes = [(Vector(co), Vector(no).normalized()) for co, no in cuts]
        for v in bm.verts:
            dist = min(abs((v.co - co).dot(no)) for co, no in planes)
            if dist < hem_w:
                v.co += v.normal * hem * (1 - dist / hem_w) ** 0.7
    if floor is not None:
        for v in bm.verts:
            v.co.z = max(v.co.z, floor)
    _fill(bm)
    bm.to_mesh(ob.data)
    bm.free()
    return paint(ob, color)


def hit(ob, origin, direction):
    bpy.context.view_layer.update()
    ok, loc, _, _ = ob.ray_cast(Vector(origin), Vector(direction))
    return loc if ok else None


def front(ob, x, z):
    """y of ob's front surface at (x, z) (ray from the front)."""
    h = hit(ob, (x, -3.0, z), (0, 1, 0))
    return h.y if h else None


def slab(pts, y0, y1, color, mat="toon", bevel=0.0):
    """Outline [(x, z), ...] extruded along Y from y0 to y1: a closed sticker / panel."""
    bm = bmesh.new()
    a = [bm.verts.new((x, y0, z)) for x, z in pts]
    b = [bm.verts.new((x, y1, z)) for x, z in pts]
    bm.faces.new(a)
    bm.faces.new(list(reversed(b)))
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[i], b[i], b[j], a[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        lib._bevel(bm, bevel, 1)
    return lib._obj(bm, color, mat)


def tube(pts, r, color=T, seg=6, mat="toon", flat=1.0):
    """Closed tube swept along a polyline; r may be a function of t in 0..1 (tapers)."""
    bm = bmesh.new()
    pts = [Vector(p) for p in pts]
    rings = []
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        up = Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((0, 0, 1))
        a = t.cross(up).normalized()
        b = a.cross(t).normalized()
        rr = r(i / (len(pts) - 1)) if callable(r) else r
        rings.append([bm.verts.new(p + rr * (math.cos(2 * math.pi * k / seg) * a + flat * math.sin(2 * math.pi * k / seg) * b))
                      for k in range(seg)])
    for A, B in zip(rings, rings[1:]):
        for k in range(seg):
            j = (k + 1) % seg
            bm.faces.new((A[k], A[j], B[j], B[k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return lib._obj(bm, color, mat)


def arc(cx, cz, r, a0, a1, n=9, y=FACE_Y - 0.002):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / (n - 1))), y,
             cz + r * math.sin(math.radians(a0 + (a1 - a0) * i / (n - 1)))) for i in range(n)]


def ell(rx, rz, n=12, cx=0.0, cz=0.0, rot=0.0):
    c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    out = []
    for i in range(n):
        a = 2 * math.pi * i / n
        x, z = rx * math.cos(a), rz * math.sin(a)
        out.append((cx + x * c - z * s, cz + x * s + z * c))
    return out


def sticker(pts, h, color, mat="toon"):
    """Face element on the plate floor: sunk 4 mm into it, standing h proud of it."""
    return slab(pts, FACE_Y - h, FACE_Y + 0.002 + h * 0.3, color, mat)  # staggered backs: no coplanar booleans


def lumps(amp, f=12.0):
    return lambda co, d: d + amp * (0.5 + 0.5 * math.sin(f * co.x + 1.3) * math.sin(f * 0.9 * co.y + 2.1) * math.sin(f * 1.1 * co.z + 0.4))


def remove(objs):
    for o in objs:
        if o and o.name in bpy.data.objects:
            bpy.data.objects.remove(o)


# ---------------------------------------------------------------- body

def body(face=True):
    """World-space smooth shells {torso, head, arm_l, arm_r, leg_l, leg_r} (skin = tint T)."""
    bean = lathe(BEAN, color=T, seg=16)
    soft(bean, 1)

    def bean_fn(co):
        k = sstep(0.62, 0.84, co.z)
        co.y *= 0.9 - 0.04 * k                                   # flatter face than belly
        if co.y < 0:
            co.y -= 0.036 * math.exp(-((co.z - 0.37) / 0.11) ** 2) * min(1.0, -co.y / 0.2)  # soft belly
        return co
    deform(bean, bean_fn)
    head = cutaway(dup(bean), [below(0.60)])
    torso = cutaway(bean, [above(NECK)])

    def neck_fn(co):  # the head's neck tucks inside the torso so a nod never opens a gap
        k = 0.9 + 0.1 * sstep(0.60, 0.672, co.z)
        co.x *= k
        co.y *= k
        return co
    deform(head, neck_fn)
    budget(torso, 290)
    budget(head, 360)
    if face:
        puck = cyl(FACE_W, 0.5, loc=(0, FACE_Y - 0.25, FACE_Z), color=T, seg=22, bevel=0.03, bseg=1, rot=(90, 0, 0))
        puck.data.transform(Matrix.Translation((0, 0, FACE_Z)) @ Matrix.Diagonal((1, 1, FACE_H / FACE_W, 1))
                            @ Matrix.Translation((0, 0, -FACE_Z)))
        cut([head], puck)
        head = fuse([head] + [sticker(ell(0.036, 0.022, 10, s * 0.168, 0.958), 0.002, 0xF59AA0) for s in (-1, 1)])  # blush
    out = {"torso": torso, "head": head}
    for s, side in ((-1, "l"), (1, "r")):
        px, _, pz = PIV["arm_" + side]
        arm = fuse([lathe([(0, 0.06), (0.058, 0.052), (0.076, 0.01), (0.072, -0.1), (0.066, -0.2), (0.05, -0.245), (0, -0.255)],
                          loc=(px, 0, pz), color=T, seg=12),
                    ball(0.09, loc=(px, -0.006, pz - 0.305), color=T, seg=14, rings=8, scale=(0.95, 0.85, 1.05)),
                    ball(0.034, loc=(px - s * 0.072, -0.04, pz - 0.282), color=T, seg=10, rings=6, scale=(1, 1, 1.35))])
        out["arm_" + side] = budget(soft(arm, 1), 130)
        lx, _, lz = PIV["leg_" + side]
        leg = fuse([lathe([(0, 0.07), (0.066, 0.06), (0.084, 0.01), (0.08, -0.1), (0.074, -0.16), (0, -0.19)],
                          loc=(lx, 0, lz), color=T, seg=12),
                    ball(1, loc=(lx, -0.045, 0.056), color=T, seg=14, rings=8, scale=(0.092, 0.135, 0.06))])
        out["leg_" + side] = budget(soft(leg, 1), 140)
    return out


def make_body():
    lib.begin()
    for k, ob in body().items():
        node(k, [ob], pivot=PIV[k], smooth_angle=70)
    empty("hips", PIV["torso"])
    empty("hat", (0, 0, BEAN[-1][1] - 0.01))
    empty("hand_r", (PIV["arm_r"][0], 0, PIV["arm_r"][2] - 0.31))
    f = empty("face", (0, FACE_Y - 0.1, FACE_Z))
    f.scale = (FACE_W, 0.12, FACE_H)
    return finish("character", "body", need=tuple(PIV) + ("hips", "hat", "hand_r", "face"), view=(0.9, -1.6, 0.5))


# ---------------------------------------------------------------- face (eyes, mouths)

def _pair(fn):
    return [p for s in (-1, 1) for p in fn(s * EYE_X, s)]


EYES = {
    "dot": lambda x, s: [sticker(ell(0.036, 0.05, 12, x, EYE_Z), 0.008, "ink"),
                         sticker(ell(0.011, 0.013, 6, x + 0.012, EYE_Z + 0.02), 0.011, "white")],
    "shiny": lambda x, s: [sticker(ell(0.07, 0.082, 12, x, EYE_Z), 0.006, "white"),
                           sticker(ell(0.05, 0.062, 9, x + s * 0.008, EYE_Z - 0.008), 0.01, "ink"),
                           sticker(ell(0.018, 0.02, 6, x + s * 0.008 + 0.018, EYE_Z + 0.022), 0.013, "white"),
                           sticker(ell(0.009, 0.009, 6, x + s * 0.008 - 0.016, EYE_Z - 0.03), 0.013, "white")],
    "sleepy": lambda x, s: [sticker([(x + 0.062 * math.cos(math.radians(a)), EYE_Z - 0.004 + 0.05 * math.sin(math.radians(a)))
                                     for a in range(180, 361, 20)], 0.006, "white"),
                            sticker(ell(0.03, 0.026, 10, x, EYE_Z - 0.022), 0.009, "ink"),
                            sticker(ell(0.075, 0.014, 10, x, EYE_Z - 0.002, rot=-s * 6), 0.011, "charcoal")],
    "angry": lambda x, s: [sticker(ell(0.06, 0.062, 10, x, EYE_Z - 0.01), 0.006, "white"),
                           sticker(ell(0.032, 0.036, 10, x - s * 0.01, EYE_Z - 0.016), 0.01, "ink"),
                           sticker(ell(0.075, 0.018, 10, x - s * 0.005, EYE_Z + 0.062, rot=s * 18), 0.011, "ink")],
    "wide": lambda x, s: [sticker(ell(0.078, 0.088, 12, x, EYE_Z), 0.006, "white"),
                          sticker(ell(0.02, 0.022, 8, x, EYE_Z - 0.004), 0.01, "ink"),
                          sticker(ell(0.008, 0.008, 6, x + 0.01, EYE_Z + 0.006), 0.012, "white")],
    "star": lambda x, s: [sticker([(x + (0.075 if i % 2 == 0 else 0.034) * math.cos(math.radians(90 + 36 * i)),
                                    EYE_Z + (0.075 if i % 2 == 0 else 0.034) * math.sin(math.radians(90 + 36 * i))) for i in range(10)],
                                  0.008, "yellow"),
                          sticker(ell(0.013, 0.013, 6, x + 0.018, EYE_Z + 0.02), 0.011, "white")],
}

MZ, DARK, TONGUE = MOUTH_Z, 0x5A1F2E, 0xF27C8F


def _dgrin(w, h, teeth=None):
    pts = [(w * math.cos(math.radians(a)), MZ + 0.02 + h * math.sin(math.radians(a))) for a in range(180, 361, 15)]
    parts = [sticker(pts, 0.006, DARK), sticker(ell(w * 0.45, h * 0.3, 10, 0, MZ + 0.02 - h * 0.62), 0.008, TONGUE)]
    for x0, x1 in teeth or [(-w * 0.62, w * 0.62)]:
        parts.append(sticker([(x0, MZ), (x1, MZ), (x1, MZ + 0.017), (x0, MZ + 0.017)], 0.009, "paper"))
    return parts


MOUTHS = {
    "smile": lambda: [tube(arc(0, MZ + 0.07, 0.085, 235, 305), 0.012, "ink", flat=0.5)],
    "grin": lambda: _dgrin(0.085, 0.06),
    "flat": lambda: [tube([(-0.05, FACE_Y - 0.002, MZ), (0.05, FACE_Y - 0.002, MZ)], 0.012, "ink", flat=0.5)],
    "open": lambda: [sticker(ell(0.045, 0.052, 14, 0, MZ - 0.005), 0.006, DARK),
                     sticker(ell(0.028, 0.017, 10, 0, MZ - 0.036), 0.008, TONGUE)],
    "smirk": lambda: [tube(arc(0.02, MZ + 0.075, 0.08, 245, 318), 0.012, "ink", flat=0.5),
                      tube(arc(0.083, MZ + 0.032, 0.02, 200, 290, 4), 0.01, "ink", flat=0.5)],
    "gap": lambda: _dgrin(0.08, 0.056, [(-0.05, -0.008), (0.008, 0.05)]),
    "o": lambda: [sticker(ell(0.032, 0.04, 12, 0, MZ), 0.006, DARK)],
    "frown": lambda: [tube(arc(0, MZ - 0.075, 0.075, 60, 120), 0.012, "ink", flat=0.5)],
}


def make_face(kind):
    lib.begin()
    table, piv = (EYES, (0, FACE_Y, EYE_Z)) if kind == "eyes" else (MOUTHS, (0, FACE_Y, MZ))
    obs = []
    for name, fn in table.items():
        parts = _pair(fn) if kind == "eyes" else fn()
        obs.append(node(("eyes_" if kind == "eyes" else "mouth_") + name, parts, pivot=piv, smooth_angle=30))
    return finish("character", kind, spread=obs, view=(0, -1, 0.05))


# ---------------------------------------------------------------- shared derived pieces

def strap(s, y_front=-0.205, y_back=0.2, r=0.022):
    x = s * 0.125
    return tube([(x, y_front, 0.56), (x, -0.12, 0.645), (x, 0, 0.675), (x, 0.11, 0.645), (x, y_back, 0.56)], r, flat=0.55)


def band_top(b, d, z0, z1, color):
    return [shell(b["torso"], d, [below(z0)], hem=0.006, color=color)]


def legs(b, d, z_cuff, hem=0.008, color=T, **kw):
    return {k: [shell(b[k], d, [below(z_cuff)], hem=hem, color=color, **kw)] for k in ("leg_l", "leg_r")}


def sleeves(b, d, z_cuff, hem=0.008, color=T, **kw):
    return {k: [shell(b[k], d, [below(z_cuff)], hem=hem, color=color, **kw)] for k in ("arm_l", "arm_r")}


def pinch(zs, amt):
    return lambda co, d: d - amt * max(math.exp(-((co.z - z) / 0.016) ** 2) for z in zs)


def tie(t, z_top=0.625, z_bot=0.37, color="red"):
    y = lambda z: (front(t, 0, z) or -0.25) - 0.002  # noqa: E731
    knot = slab([(-0.03, z_top), (0.03, z_top), (0.022, z_top - 0.045), (-0.022, z_top - 0.045)], y(z_top - 0.02) - 0.014, y(z_top - 0.02) + 0.02, color, bevel=0.003)
    zs = [z_top - 0.045, z_top - 0.12, z_bot + 0.04, z_bot]
    blade = tube([(0, y(z) - 0.004, z) for z in zs], lambda u: 0.02 + 0.022 * min(1, u * 1.6) - (0.03 if u > 0.99 else 0), color, seg=4, flat=0.3)
    return [knot, blade]


# ---------------------------------------------------------------- tops, bottoms, shoes, underwear

def top_tee(b):
    t = shell(b["torso"], 0.024, [below(0.31)], hem=0.008)
    return {"torso": [t], **sleeves(b, 0.022, 0.47)}


def top_hoodie(b):
    t = shell(b["torso"], 0.034, [below(0.26)], hem=0.014, hem_w=0.05)
    score(t, [((0, 0, 0.3), (0, 0, 1)), ((0, 0, 0.43), (0, 0, 1)), ((-0.14, 0, 0), (1, 0, 0)), ((0.14, 0, 0), (1, 0, 0))])
    paint(t, T2, where=lambda c, n: c.y < 0 and 0.3 < c.z < 0.43 and abs(c.x) < 0.14)  # kangaroo pouch
    hood = tube([(0.235 * math.cos(math.radians(a)), 0.215 * math.sin(math.radians(a)) + 0.02, 0.655 + 0.02 * math.sin(math.radians(a)))
                 for a in range(-25, 206, 23)], 0.062, T2, seg=8, flat=0.8)
    strings = [tube([(s * x, (front(t, s * x, z) or -0.26) + 0.001, z) for x, z in ((0.06, 0.62), (0.064, 0.54), (0.066, 0.47))],
                    0.009, "paper") for s in (-1, 1)]
    return {"torso": [t, hood] + strings, **sleeves(b, 0.03, 0.392, hem=0.008)}


def top_shirt(b):
    t = shell(b["torso"], 0.022, [below(0.3)], hem=0.006)
    y = front(t, 0, 0.62) or -0.22
    collar = [slab([(s * 0.015, 0.655), (s * 0.115, 0.655), (s * 0.06, 0.585)], y - 0.012, y + 0.03, T, bevel=0.004) for s in (-1, 1)]
    return {"torso": [t] + collar + tie(t), **sleeves(b, 0.02, 0.395, hem=0.01)}


def top_tank(b):
    parts = band_top(b, 0.02, 0.31, 0.59, T)
    slice(parts[0], 2, [0.36, 0.41, 0.46, 0.51, 0.56, 0.61])
    paint(parts[0], T2, where=lambda c, n: int((c.z - 0.31) / 0.05) % 2 == 1)
    return {"torso": parts}


def top_puffer(b):
    t = shell(b["torso"], 0.058, [below(0.25)], hem=0.006, push=pinch((0.34, 0.44, 0.54), 0.03))
    collar = lathe([(0.25 + 0.05 * math.cos(math.radians(a)), 0.64 + 0.05 * math.sin(math.radians(a))) for a in range(0, 360, 36)],
                   color=T2, seg=16, loop=True)
    deform(collar, lambda co: Vector((co.x, co.y * 0.9, co.z)))
    y = lambda z: (front(t, 0, z) or -0.3)  # noqa: E731
    zip_ = tube([(0, y(z) - 0.002, z) for z in (0.62, 0.52, 0.42, 0.32, 0.26)], 0.009, "charcoal", seg=5, flat=0.6)
    return {"torso": [t, collar, zip_], **sleeves(b, 0.048, 0.39, hem=0.01, push=pinch((0.45, 0.53), 0.024))}


def top_suit(b):
    t = shell(b["torso"], 0.03, [below(0.25)], hem=0.006)
    score(t, [((0, 0, 0.42), (1, 0, -0.42)), ((0, 0, 0.42), (-1, 0, -0.42)), ((0, 0, 0.4), (1, 0, -0.55)), ((0, 0, 0.4), (-1, 0, -0.55))])
    paint(t, T2, where=lambda c, n: c.y < 0 and c.z > 0.4 and abs(c.x) < (c.z - 0.4) * 0.55 + 0.012)   # lapels
    paint(t, "paper", where=lambda c, n: c.y < 0 and c.z > 0.42 and abs(c.x) < (c.z - 0.42) * 0.42)   # shirt V
    btn = [ball(0.014, loc=(0, (front(t, 0, z) or -0.3) + 0.004, z), color="ink", seg=8, rings=4, scale=(1, 0.5, 1)) for z in (0.36, 0.3)]
    return {"torso": [t] + tie(t, z_top=0.64, z_bot=0.45) + btn, **sleeves(b, 0.028, 0.39, hem=0.01)}


def bottom_jeans(b):
    t = shell(b["torso"], 0.016, [above(0.35)], hem=0.006)
    paint(t, "brown", where=lambda c, n: c.z > 0.325)
    y = front(t, 0, 0.337) or -0.28
    buckle = slab([(-0.025, 0.322), (0.025, 0.322), (0.025, 0.352), (-0.025, 0.352)], y - 0.008, y + 0.01, "mustard", bevel=0.003)
    return {"torso": [t, buckle], **legs(b, 0.016, 0.065)}


def bottom_shorts(b):
    t = shell(b["torso"], 0.016, [above(0.35)], hem=0.008)
    paint(t, T2, where=lambda c, n: c.z > 0.33)
    return {"torso": [t], **legs(b, 0.018, 0.16, hem=0.01)}


def bottom_trackies(b):
    t = shell(b["torso"], 0.02, [above(0.35)], hem=0.012, hem_w=0.03)
    y = front(t, 0, 0.33) or -0.28
    strings = [tube([(s * 0.03, y - 0.004, 0.335), (s * 0.034, y - 0.012, 0.29), (s * 0.03, y - 0.016, 0.26)], 0.008, "paper") for s in (-1, 1)]
    lg = legs(b, 0.02, 0.06, hem=0.014, hem_w=0.03)
    for k, s in (("leg_l", -1), ("leg_r", 1)):
        ob = lg[k][0]
        px = PIV[k][0]
        score(ob, [((px + s * 0.055, 0, 0), (1, 0, 0)), ((px + s * 0.075, 0, 0), (1, 0, 0))])
        paint(ob, "paper", where=lambda c, n, px=px, s=s: 0.055 < (c.x - px) * s < 0.075 + 0.02 and c.z > 0.08)
    return {"torso": [t] + strings, **lg}


def bottom_skirt(b):
    t = shell(b["torso"], 0.016, [above(0.33)], hem=0.006)
    sk = lathe([(0.268, 0.34), (0.282, 0.34), (0.37, 0.12), (0.35, 0.12)], color=T, seg=24, loop=True)
    deform(sk, lambda co: Vector((co.x * (1 + 0.05 * sstep(0.3, 0.12, co.z) * math.cos(12 * math.atan2(co.y, co.x))),
                                  co.y * 0.95 * (1 + 0.05 * sstep(0.3, 0.12, co.z) * math.cos(12 * math.atan2(co.y, co.x))) - 0.012, co.z)))
    paint(sk, T2, where=lambda c, n: c.z < 0.15)
    return {"torso": [t, sk]}


def bottom_suit(b):
    t = shell(b["torso"], 0.016, [above(0.35)], hem=0.006)
    paint(t, "charcoal", where=lambda c, n: c.z > 0.325)
    lg = legs(b, 0.017, 0.065, hem=0.004)
    for k in lg:
        px = PIV[k][0]
        score(lg[k][0], [((px - 0.006, 0, 0), (1, 0, 0)), ((px + 0.006, 0, 0), (1, 0, 0))])
        paint(lg[k][0], T2, where=lambda c, n, px=px: abs(c.x - px) < 0.006 and c.y < 0)
    return {"torso": [t], **lg}


def shoes(b, d, z_top, color, sole, sole_z=0.03, hem=0.008, extra=None):
    out = {}
    for k in ("leg_l", "leg_r"):
        s = shell(b[k], d, [above(z_top)], hem=hem, color=color, floor=0.0)
        slice(s, 2, [sole_z])
        paint(s, sole, where=lambda c, n: c.z < sole_z)
        out[k] = [s] + (extra(s, PIV[k][0]) if extra else [])
    return out


def shoes_sneakers(b):
    def laces(s, px):
        out = []
        for y in (-0.06, -0.105):
            z = (hit(s, (px, y, 1.0), (0, 0, -1)) or Vector((0, 0, 0.12))).z
            out.append(tube([(px - 0.045, y + 0.01, z - 0.012), (px, y, z + 0.002), (px + 0.045, y + 0.01, z - 0.012)], 0.009, "paper", seg=5))
        return out
    out = shoes(b, 0.024, 0.1, "red", "paper", sole_z=0.032, extra=laces)
    for k in out:
        paint(out[k][0], "paper", where=lambda c, n: c.y < -0.15 and c.z < 0.06)
    return out


def shoes_boots(b):
    out = shoes(b, 0.03, 0.17, "brown", "darkwood", sole_z=0.036, hem=0.014)
    for k in out:
        paint(out[k][0], "tan", where=lambda c, n: c.z > 0.15)
    return out


def shoes_flipflops(b):
    out = {}
    for k in ("leg_l", "leg_r"):
        px = PIV[k][0]
        sole = shell(b[k], 0.012, [above(0.022)], color="teal", floor=0.0)
        strap_ = tube([(px - 0.07, -0.02, 0.03), (px - 0.04, -0.09, 0.085), (px, -0.15, 0.06), (px + 0.04, -0.09, 0.085), (px + 0.07, -0.02, 0.03)],
                      0.011, "pink", seg=5)
        out[k] = [sole, strap_]
    return out


def shoes_dress(b):
    return shoes(b, 0.017, 0.075, "ink", "darkwood", sole_z=0.024, hem=0.004)


def under_vest(b):
    return {"torso": band_top(b, 0.012, 0.3, 0.6, "paper")}


def under_boxers(b):
    t = shell(b["torso"], 0.012, [above(0.345)], hem=0.006, color=0x7EC8F0)
    lg = legs(b, 0.013, 0.16, hem=0.006, color=0x7EC8F0)
    stripe = lambda c, n: int(math.floor((c.x + 1) / 0.06)) % 2 == 0  # noqa: E731
    for ob in [t, lg["leg_l"][0], lg["leg_r"][0]]:
        score(ob, [((x * 0.06 - 1, 0, 0), (1, 0, 0)) for x in range(10, 24)])
        paint(ob, "pink", where=stripe)
    paint(t, "paper", where=lambda c, n: c.z > 0.325)
    return {"torso": [t], **lg}


CLOTHES = {"top_tee": top_tee, "top_hoodie": top_hoodie, "top_shirt": top_shirt, "top_tank": top_tank,
           "top_puffer": top_puffer, "top_suit": top_suit,
           "bottom_jeans": bottom_jeans, "bottom_shorts": bottom_shorts, "bottom_trackies": bottom_trackies,
           "bottom_skirt": bottom_skirt, "bottom_suit": bottom_suit,
           "shoes_sneakers": shoes_sneakers, "shoes_boots": shoes_boots, "shoes_flipflops": shoes_flipflops,
           "shoes_dress": shoes_dress, "under_vest": under_vest, "under_boxers": under_boxers}


# ---------------------------------------------------------------- hats, hair, glasses (head node)

def window():
    """Cutter that keeps hair out of the face plate: an oval tube through the face, a little bigger than the
    test's keep-out box, open downwards so nothing hangs over the chin."""
    w, z0, z1, y = KEEP
    zc = z1 - 0.13
    pts = [(1.18 * w * math.cos(a), zc + 0.13 * math.sin(a) ** 0.4 if math.sin(a) > 0 else zc - 0.8 * (-math.sin(a)) ** 0.5)
           for a in (2 * math.pi * i / 24 for i in range(24))]
    return slab(pts, y - 1.0, y, T)


def scalp(h, d, nape, push=None, color=T, line=True):
    cuts = [below(nape)] + ([((0, -0.05, 1.2), (0, -1, -1.3))] if line else [])
    s = shell(h, d, cuts, color=color, push=push, hem=0.006)
    cut([s], window())
    return s


def hat_cap(h):
    dome = shell(h, 0.03, [below(HAT_Z - 0.005)], hem=0.008, color="red")
    slice(dome, 2, [HAT_Z + 0.03])
    paint(dome, "paper", where=lambda c, n: c.z < HAT_Z + 0.03)
    bill = ball(1, loc=(0, -0.33, HAT_Z + 0.02), color="red", seg=18, rings=6, scale=(0.25, 0.23, 0.02), rot=(4, 0, 0))
    button = ball(0.03, loc=(0, 0, 1.535), color="red", seg=8, rings=4, scale=(1, 1, 0.6))
    return [dome, bill, button]


def hat_beanie(h):
    dome = shell(h, 0.036, [below(HAT_Z - 0.01)], hem=0.022, hem_w=0.06, color="mustard",
                 push=lambda co, d: d + 0.012 * sstep(1.38, 1.5, co.z))
    slice(dome, 2, [HAT_Z + 0.06])
    paint(dome, "orange", where=lambda c, n: c.z < HAT_Z + 0.06)
    pom = ball(0.075, loc=(0, 0, 1.575), color="orange", seg=10, rings=6)
    return [dome, soft(pom, 1, 0.5)]


def hat_party(h):
    cone = lathe([(0, 0), (0.17, 0), (0.168, 0.02), (0.09, 0.22), (0.012, 0.415), (0, 0.42)], color="pink", seg=14,
                 rot=(0, 10, 0), loc=(0.03, 0, 1.39))
    slice(cone, 2, [1.47, 1.56, 1.65, 1.73])
    paint(cone, "yellow", where=lambda c, n: int((c.z - 1.38) / 0.09) % 2 == 1)
    pom = ball(0.045, loc=(0.03 + 0.42 * math.sin(math.radians(10)), 0, 1.39 + 0.42 * math.cos(math.radians(10))), color="teal", seg=8, rings=5)
    return [cone, pom]


def hat_tophat(h):
    crown = lathe([(0, 1.3), (0.23, 1.3), (0.235, 1.42), (0.245, 1.76), (0.255, 1.785), (0, 1.79)], color="ink", seg=20)
    brim = lathe([(0.2, 1.395), (0.4, 1.395), (0.415, 1.41), (0.4, 1.425), (0.2, 1.425)], color="ink", seg=24, loop=True)
    band = lathe([(0.236, 1.43), (0.245, 1.43), (0.249, 1.5), (0.24, 1.5)], color="red", seg=20, loop=True)
    return [crown, brim, band]


def hat_cowboy(h):
    crown = lathe([(0, 1.3), (0.27, 1.3), (0.29, 1.45), (0.27, 1.6), (0.2, 1.66), (0, 1.62)], color="tan", seg=18)
    brim = lathe([(0.2, 1.335), (0.56, 1.335), (0.58, 1.35), (0.56, 1.365), (0.2, 1.365)], color="tan", seg=28, loop=True)
    deform(brim, lambda co: Vector((co.x, co.y * 0.9, co.z + 0.55 * max(0.0, abs(co.x) - 0.3) ** 2 * 3)))
    band = lathe([(0.272, 1.36), (0.285, 1.36), (0.29, 1.42), (0.277, 1.42)], color="darkwood", seg=18, loop=True)
    return [crown, brim, band]


def hat_visor(h):
    band = shell(h, 0.024, [below(HAT_Z + 0.01), above(HAT_Z + 0.075)], hem=0.004, color="ink")
    brim = ball(1, loc=(0, -0.37, HAT_Z + 0.04), color=0x3FBF6A, seg=18, rings=6, scale=(0.25, 0.2, 0.012), rot=(8, 0, 0))
    return [band, brim]


def hat_crown(h):
    ring = lathe([(0.262, 1.43), (0.29, 1.43), (0.3, 1.52), (0.27, 1.52)], color="yellow", seg=20, loop=True)
    pts = [cyl(0.05, 0.13, loc=(0.28 * math.cos(a), 0.26 * math.sin(a), 1.575), color="yellow", seg=6, r2=0.004)
           for a in (math.radians(90 + 72 * i) for i in range(5))]
    gems = [ball(0.026, loc=(0.29 * math.cos(a), 0.27 * math.sin(a), 1.475), color=c, seg=8, rings=4)
            for a, c in ((math.radians(-90), "red"), (math.radians(-130), "blue"), (math.radians(-50), "blue"))]
    return [ring] + pts + gems


HATS = {"cap": hat_cap, "beanie": hat_beanie, "party": hat_party, "tophat": hat_tophat, "cowboy": hat_cowboy,
        "visor": hat_visor, "crown": hat_crown}


def hair_buzz(h):
    s = scalp(h, 0.013, 0.95, color=T2)
    return [s]


def hair_messy(h):
    s = scalp(h, 0.03, 0.93, push=lumps(0.035, 14))
    tufts = [cyl(0.05, 0.13, loc=(x, y, z), color=T, seg=6, r2=0.004, rot=(rx, ry, 0))
             for x, y, z, rx, ry in ((0.1, -0.05, 1.53, -20, 25), (-0.12, 0.02, 1.52, 10, -30), (0.02, 0.18, 1.48, 40, 5),
                                     (-0.05, -0.2, 1.47, -45, -10), (0.2, 0.1, 1.44, 25, 45))]
    return [soft(fuse([s] + tufts), 1, 0.45)]


def hair_quiff(h):
    s = scalp(h, 0.016, 0.94)
    q = soft(ball(1, loc=(0, -0.17, 1.44), color=T, seg=12, rings=8, scale=(0.21, 0.2, 0.12), rot=(-28, 0, 0)), 1, 0.5)
    return [s, q]


def hair_bob(h):
    return [scalp(h, 0.04, 0.84, line=False, push=lambda co, d: d + 0.03 * sstep(1.02, 0.84, co.z) + 0.008 * sstep(1.3, 1.5, co.z)
                  - 0.025 * sstep(-0.1, -0.3, co.y) * sstep(1.25, 1.1, co.z))]


def hair_ponytail(h):
    s = scalp(h, 0.02, 0.93)
    tail = lathe([(0, 0.02), (0.06, 0.0), (0.095, -0.08), (0.1, -0.19), (0.07, -0.3), (0, -0.35)], color=T, seg=10,
                 loc=(0, 0.42, 1.27), rot=(-35, 0, 0))
    tie_ = lathe([(0.05, 0.0), (0.07, 0.0), (0.07, 0.035), (0.05, 0.035)], color="pink", seg=10, loop=True,
                 loc=(0, 0.425, 1.27), rot=(-35, 0, 0))
    return [s, soft(tail, 1, 0.45), tie_]


def hair_afro(h):
    a = ball(1, loc=(0, 0.05, 1.23), color=T, seg=16, rings=10, scale=(0.57, 0.53, 0.5))
    deform(a, lambda co: co + (co - Vector((0, 0.05, 1.23))) * 0.07 * math.sin(9 * co.x + 1) * math.sin(8 * co.y) * math.sin(9 * co.z + 2))
    soft(a, 1)
    cutaway(a, [below(0.86)])
    cut([a], window())
    return [budget(a, 520)]


def hair_mohawk(h):
    s = scalp(h, 0.012, 0.95, color=T3)
    spikes = []
    for i, ang in enumerate((-55, -30, -5, 20, 45)):
        a = math.radians(ang)
        n = Vector((0, math.sin(a), math.cos(a)))
        base = Vector((0, 0, 1.06)) + Vector((0, 0.42 * math.sin(a), 0.45 * math.cos(a)))
        sp = cyl(0.075, 0.2, loc=base + n * 0.07, color=T, seg=6, r2=0.004)
        sp.data.transform(Matrix.Translation(base + n * 0.07) @ n.to_track_quat("Z", "Y").to_matrix().to_4x4()
                          @ Matrix.Diagonal((0.45, 1, 1, 1)) @ Matrix.Translation(-(base + n * 0.07)))
        spikes.append(sp)
    return [s] + spikes


HAIR = {"buzz": hair_buzz, "messy": hair_messy, "quiff": hair_quiff, "bob": hair_bob, "ponytail": hair_ponytail,
        "afro": hair_afro, "mohawk": hair_mohawk}


def _temple_arm(s, color, r=0.011, x0=None, y0=-0.355):
    """Arm from the hinge on the frame's outer edge (x0) back along the side of the head to the ear."""
    pts = [(s * 0.46 * math.sin(math.radians(a)), -0.40 * math.cos(math.radians(a)), 1.07) for a in range(28, 90, 12)]
    return tube(([(s * x0, y0, 1.065)] if x0 else []) + pts, r, color, seg=5)


def glasses_shades(h):
    y = -0.352
    lens = [slab(ell(0.085, 0.058, 12, s * 0.112, 1.058), y - 0.014, y, "ink", bevel=0.004) for s in (-1, 1)]
    bridge = tube([(-0.035, y - 0.006, 1.075), (0, y - 0.01, 1.082), (0.035, y - 0.006, 1.075)], 0.01, "ink", seg=5)
    return lens + [bridge] + [_temple_arm(s, "ink", x0=0.19, y0=y - 0.007) for s in (-1, 1)]


def glasses_round(h):
    y = -0.35
    rims = [lathe([(0.06, -0.006), (0.072, -0.006), (0.072, 0.006), (0.06, 0.006)], color="mustard", seg=16, loop=True,
                  loc=(s * 0.112, y - 0.006, 1.055), rot=(90, 0, 0)) for s in (-1, 1)]
    bridge = tube([(-0.042, y - 0.006, 1.07), (0, y - 0.012, 1.08), (0.042, y - 0.006, 1.07)], 0.008, "mustard", seg=5)
    return rims + [bridge] + [_temple_arm(s, "mustard", 0.009, x0=0.178, y0=y - 0.006) for s in (-1, 1)]


def glasses_visor(h):
    pts = [(-0.27, 1.02), (0.27, 1.02), (0.25, 1.1), (-0.25, 1.1)]
    v = slab(pts, -0.39, -0.365, "neon_cyan", bevel=0.006)
    score(v, [((x, 0, 0), (1, 0, 0)) for x in (-0.2, -0.13, -0.065, 0, 0.065, 0.13, 0.2)])
    deform(v, lambda co: Vector((co.x, co.y + 1.1 * co.x ** 2, co.z)))
    return [v] + [_temple_arm(s, "charcoal", 0.013) for s in (-1, 1)]


GLASSES = {"shades": glasses_shades, "round": glasses_round, "visor": glasses_visor}


# ---------------------------------------------------------------- build + finish

def on_plate(o):
    """Face stickers: every island reaches back to the face plate floor (it sits on the face, never hovers)."""
    return ["%s island %s..%s off the face plate" % (o.name, [round(min(p[k] for p in pts), 3) for k in range(3)],
                                                    [round(max(p[k] for p in pts), 3) for k in range(3)])
            for _, pts in lib._islands(o) if max(p.y for p in pts) < FACE_Y - 1e-4]


def finish(cat, name, need=(), view=(0.9, -1.4, 0.8), zoom=1.0, spread=()):
    """lib.finish, but variant sets (eyes, mouths) are spread out for the preview after export."""
    rep = check(need)
    rep["tris_per_node"] = {o.name: tris(o) for o in bpy.data.objects if o.type == "MESH"}
    # production gate (lib.gate's checks; nodes of one piece overlap at the joints by design, so no overlap test)
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    floats = [s for o in meshes for s in on_plate(o)] if spread else ["floating: " + s for s in lib.floating()]  # eye pairs: per sticker
    rep["fails"] = (floats + ["missing " + n for n in rep["missing"]]
                    + ["open shell: %s (%d)" % (n, c) for n, c in rep["nonmanifold"].items() if c])
    if rep["fails"] and STRICT:
        raise AssertionError("%s/%s failed the gate:\n  %s" % (cat, name, "\n  ".join(rep["fails"])))
    path = export(cat, name)
    for i, o in enumerate(spread):
        o.location.x += (i - (len(spread) - 1) / 2) * 0.42
    preview(name, view, zoom)
    rep.update(name=f"{cat}/{name}", kb=round(os.path.getsize(path) / 1024, 1))
    return rep


STRICT = True  # False: report gate failures without stopping (audits)
CAPS = {"top": 560, "bottom": 480, "shoes": 300, "under": 420, "glasses": 260, "hat": 420, "hair": 360}


def crumbs(ob):
    """Drop islands the HAT_Z cut leaves behind that no longer touch the main piece (the tip of a mohawk spike
    below the line would float in front of a hat brim); the rest of that part lives in head_top."""
    isl = lib._islands(ob)
    main = max(range(len(isl)), key=lambda i: len(isl[i][1]))
    lone = [i for i in range(len(isl)) if i != main and not lib._touch(isl[i], isl[main], 0.004)]
    if lone:
        keep = {tuple(round(c, 5) for c in p) for i in lone for p in isl[i][1]}
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(tuple(round(c, 5) for c in v.co) in keep for v in f.verts)], context="FACES")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        bm.to_mesh(ob.data)
        bm.free()
    return ob


def make_piece(cat, name, fn, kind="head"):
    lib.begin()
    b = body(face=False)
    built = fn(b) if kind == "clothes" else fn(b["head"])
    remove(b.values())
    cap = CAPS.get(name.split("_")[0] if cat == "clothing" else cat, 500)
    if kind == "clothes":
        fused = {k: fuse(parts) for k, parts in built.items()}
        ratio = min(1.0, cap / sum(tris(o) for o in fused.values()))
        for k, ob in fused.items():
            node(k, [mend(budget(ob, int(tris(ob) * ratio)))], pivot=PIV[k])
    elif kind == "hair":  # hair: what a hat covers goes to head_top so the game can drop it under a hat
        h = mend(budget(fuse(built), cap))
        top = cutaway(dup(h), [below(HAT_Z)])
        cutaway(h, [above(HAT_Z)])
        crumbs(h)
        node("head", [h], pivot=PIV["head"])
        if top.data.polygons:
            node("head_top", [top], pivot=PIV["head"])
        else:
            remove([top])
    else:
        node("head", [mend(budget(fuse(built), cap))], pivot=PIV["head"])
    return finish(cat, name, need=("head",) if kind != "clothes" else ())


def run(group):
    if group == "body":
        return [make_body()]
    if group == "face":
        return [make_face("eyes"), make_face("mouths")]
    if group == "clothes":
        return [make_piece("clothing", n, f, "clothes") for n, f in CLOTHES.items()]
    if group == "hats":
        return [make_piece("hat", n, f) for n, f in HATS.items()]
    if group == "hair":
        return [make_piece("hair", n, f, "hair") for n, f in HAIR.items()]
    if group == "glasses":
        return [make_piece("clothing", "glasses_" + n, f) for n, f in GLASSES.items()]
    raise ValueError(group)
