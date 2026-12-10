# Street-gag busker kit (townlife-gags.ts). The busker is a townsfolk special standing at the spot facing -Y
# (townlife-peds.ts bodyGeo: torso ellipsoid radii 0.36 x 0.3 x 0.44 at z 0.62, hips 0.4 x 0.34 x 0.3 at z 0.42, arms at
# x +-0.4; he keeps his body still and bops his head, so the kit can be static).
# Node "guitar": an acoustic guitar resting on his belly, neck to his left, on a strap that loops over his left shoulder,
# down his back and round his right hip (below the arm) to the end pin. Checked against ellipsoid proxies of his body.
# Node "case": his guitar-shaped case open in front of him (red plush, coins and a button), the lid lying open on the
# ground behind it on two hinges, and a cardboard tent card whose front panel carries the TIPS :) quad
# (result["tips"] = its glTF centre, yaw and tilt for townlife-gags.ts).
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *
import bmesh
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

header()


def width(a, r1, r2, c, neck=0.0, end=0.0, inset=0.0):
    """Half-width of a guitar silhouette at a: lower bout r1 at 0, upper bout r2 at c, a neck strip of half-width neck to end."""
    hw = max(math.sqrt(max(0.0, r1 * r1 - a * a)), math.sqrt(max(0.0, r2 * r2 - (a - c) ** 2)))
    if neck and c <= a <= end:
        hw = max(hw, math.sqrt(max(0.0, neck * neck - max(0.0, a - (end - neck)) ** 2)))
    return hw - inset


def outline(r1, r2, c, neck=0.0, end=0.0, inset=0.0, n=12):
    a0, a1 = -r1 + inset, (end if neck else c + r2) - inset
    st = [a0 + (a1 - a0) * (1 - math.cos(math.pi * i / n)) / 2 for i in range(n + 1)]
    w = [max(0.004, width(a, r1, r2, c, neck, end, inset)) for a in st]
    return [(a, v) for a, v in zip(st, w)] + [(a, -v) for a, v in reversed(list(zip(st, w)))]


def slab(pts, d0, d1, color, plane="xy", mat="toon", bevel=0.0):
    """Outline [(a, b)] extruded from d0 to d1: plane xy = (a, b, d) lying flat, xz = (b, d, a) standing (a up)."""
    P = (lambda a, b, d: (a, b, d)) if plane == "xy" else (lambda a, b, d: (b, d, a))
    bm = bmesh.new()
    lo = [bm.verts.new(P(a, b, d0)) for a, b in pts]
    hi = [bm.verts.new(P(a, b, d1)) for a, b in pts]
    bm.faces.new(lo)
    bm.faces.new(list(reversed(hi)))
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        bm.faces.new((lo[i], hi[i], hi[j], lo[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        lib._bevel(bm, bevel, 1, [e for e in bm.edges if any(len(f.verts) > 4 for f in e.link_faces)])
    return lib._obj(bm, color, mat)


def mirror(ob, n, k):
    """Reflect a part across the vertical plane n . p = k (n a unit XY vector), faces kept outward."""
    nx, ny = n
    ob.data.transform(Matrix(((1 - 2 * nx * nx, -2 * nx * ny, 0, 2 * k * nx), (-2 * nx * ny, 1 - 2 * ny * ny, 0, 2 * k * ny),
                              (0, 0, 1, 0), (0, 0, 0, 1))))
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    bm.to_mesh(ob.data)
    bm.free()
    return ob


# ---- the busker's body (townlife-peds.ts bodyGeo), Blender axes: (centre z, radii x, y, z)
BODY = ((0.62, 0.36, 0.3, 0.44), (0.42, 0.4, 0.34, 0.3))


def surf(x, z, side, proud=0.016):
    """Point `proud` off the body's front (side -1) or back (+1) at (x, z)."""
    d = max(ry * math.sqrt(max(0.0, 1 - (x / rx) ** 2 - ((z - cz) / rz) ** 2)) for cz, rx, ry, rz in BODY)
    return Vector((x, side * (d + proud), z))


def top(x, proud=0.016):
    cz, rx, _, rz = BODY[0]
    return Vector((x, 0, cz + rz * math.sqrt(1 - (x / rx) ** 2) + proud))


# ---- guitar (local: neck up +Z, face -Y, lower bout centre at the origin)
GW, NK = 0xC07A3A, 0x6A4020
gp = [slab(outline(0.15, 0.115, 0.19), -0.04, 0.04, GW, plane="xz", bevel=0.012),
      cyl(0.055, 0.01, (0, -0.04, 0.15), 0xE8C890, seg=14, rot=(90, 0, 0)),
      cyl(0.04, 0.014, (0, -0.041, 0.15), "ink", seg=14, rot=(90, 0, 0)),
      box((0.11, 0.022, 0.026), (0, -0.045, -0.06), "darkwood", bevel=0.004),
      box((0.05, 0.035, 0.36), (0, 0.0, 0.46), NK, bevel=0.008),
      box((0.044, 0.01, 0.33), (0, -0.02, 0.475), "ink", bevel=0.0),
      box((0.075, 0.03, 0.1), (0, 0.004, 0.68), "darkwood", bevel=0.01),
      *[cyl(0.011, 0.03, (s * 0.045, 0.004, 0.65 + 0.03 * k), "chrome", seg=6, rot=(0, 90, 0)) for s in (-1, 1) for k in range(3)]]
# neck 55 deg off vertical towards his left, top leaning 9 deg back onto him; slid back until the flat back
# (local y 0.04) is 4 mm off the nearer of belly and hips (support plane of each ellipsoid along the back normal)
R = Matrix.Rotation(math.radians(-9), 4, "X") @ Matrix.Rotation(math.radians(55), 4, "Y")
u = (R @ Vector((0, 1, 0, 0))).xyz
S = min(u.z * cz - math.sqrt((rx * u.x) ** 2 + (ry * u.y) ** 2 + (rz * u.z) ** 2) for cz, rx, ry, rz in BODY)
gx, gz = -0.1, 0.5
G0 = Vector((gx, (S - 0.004 - 0.04 - u.x * gx - u.z * gz) / u.y, gz))
M = Matrix.Translation(G0) @ R
for p in gp:
    p.data.transform(M)
pin, heel = M @ Vector((0, 0, -0.14)), M @ Vector((0, 0.03, 0.29))
path = [pin, surf(-0.3, 0.35, -1), surf(-0.37, 0.34, -1), Vector((-0.41, 0, 0.34)), surf(-0.37, 0.34, 1), surf(-0.3, 0.36, 1),
        surf(-0.24, 0.43, 1), surf(-0.16, 0.51, 1), surf(-0.08, 0.59, 1), surf(0.0, 0.67, 1), surf(0.08, 0.74, 1),
        surf(0.15, 0.81, 1), surf(0.2, 0.88, 1), surf(0.22, 0.93, 1), top(0.235), surf(0.22, 0.93, -1), surf(0.21, 0.88, -1), surf(0.17, 0.8, -1), heel]


def lift(q, proud=0.016):
    """Push q out radially until it is `proud` off both body ellipsoids (chords between waypoints sag inwards)."""
    for cz, rx, ry, rz in BODY:
        d = q - Vector((0, 0, cz))
        need = d.length / math.sqrt((d.x / rx) ** 2 + (d.y / ry) ** 2 + (d.z / rz) ** 2) + proud
        if d.length < need:
            q = Vector((0, 0, cz)) + d.normalized() * need
    return q


path = path[:1] + [lift(p) for a, b in zip(path, path[1:]) for p in (a.lerp(b, 0.5), b)][:-1] + path[-1:]


def strap(path, w=0.022, t=0.005, color="brown"):
    """Flat band along path: wide across, thin along the body's outward normal (one swept shell, capped ends)."""
    bm = bmesh.new()
    rings = []
    for i, q in enumerate(path):
        cz, rx, ry, rz = BODY[0] if q.z > 0.52 else BODY[1]
        n = Vector((q.x / rx ** 2, q.y / ry ** 2, (q.z - cz) / rz ** 2)).normalized()
        tg = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        b = tg.cross(n).normalized()
        n = b.cross(tg)
        rings.append([bm.verts.new(q + b * sw * w + n * sn * t) for sw, sn in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(4):
            bm.faces.new((r0[k], r0[(k + 1) % 4], r1[(k + 1) % 4], r1[k]))
    bm.faces.new(rings[0])
    bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return lib._obj(bm, color, "toon")


gp.append(strap(path))
guitar = node("guitar", gp)

# ---- case (local: lying flat, neck end +X, the busker's side +Y), placed in front of him
SH, LIN, GOLD = 0x2A1A10, 0x9A2040, 0xF2C230
CO = dict(r1=0.2, r2=0.15, c=0.27, neck=0.08, end=0.78)


def shell(h, floor):
    """Case half of height h with a plush cavity from `floor` up (a cut takes the cutter's lining colour)."""
    sh = slab(outline(**CO), 0, h, SH, bevel=0.012)
    cut([sh], slab(outline(inset=0.025, **CO), floor, h + 0.1, LIN))
    return sh


NX = 0.05 / 0.27; NY = math.sqrt(1 - NX * NX)  # normal of the line tangent to both bouts on +Y (distance r1 from C1)
ang = math.degrees(math.atan2(-NX, NY))
lid = mirror(shell(0.07, 0.035), (NX, NY), 0.202)  # lies open on the ground, 4 mm off the base, joined by the hinges
cp = [shell(0.12, 0.05), lid,
      *[box((0.07, 0.03, 0.03), (cx + d * NX, d * NY, 0.05), "chrome", bevel=0.004, rot=(0, 0, ang))
        for cx, d in ((0.0, 0.202), (0.27, 0.152))],  # hinges on the two tangent points
      *[box((0.02, 0.05, 0.02), (s * 0.05, -0.21, 0.07), "ink", bevel=0.0) for s in (-1, 1)],
      box((0.14, 0.025, 0.025), (0, -0.235, 0.07), "ink", bevel=0.008),
      *[box((0.04, 0.03, 0.04), (a, -0.082, 0.09), "chrome", bevel=0.004) for a in (0.5, 0.64)],
      *[cyl(0.03, 0.01, (x, y, 0.053), GOLD, seg=10) for x, y in ((-0.1, -0.06), (0.05, -0.1), (0.13, -0.04), (-0.05, 0.1), (0.36, 0.0), (0.5, 0.02))],
      cyl(0.03, 0.012, (0.22, -0.06, 0.054), "pink", seg=10)]
TILT, YB, AC = 15, -0.03, 0.02
sn, cs = math.sin(math.radians(TILT)), math.cos(math.radians(TILT))
fc = Vector((AC, YB + 0.09 * sn, 0.05 + 0.09 * cs - 0.004))
cp += [box((0.32, 0.008, 0.18), fc, "tan", bevel=0.0, rot=(-TILT, 0, 0)),
       box((0.32, 0.008, 0.18), (AC, YB + 0.18 * sn * 2 - 0.09 * sn, fc.z), "tan", bevel=0.0, rot=(TILT, 0, 0))]
Mc = Matrix.Translation((0.05, -0.98, 0)) @ Matrix.Rotation(math.radians(-12), 4, "Z")
for p in cp:
    p.data.transform(Mc)
case = node("case", cp)
mend(guitar, dissolve=1.0)
mend(case, dissolve=1.0)
q = Mc @ (fc + Vector((0, -cs, -sn)) * 0.008)  # TIPS quad: 4 mm proud of the front panel
tips = {"pos": [round(q.x, 3), round(q.z, 3), round(-q.y, 3)], "ry": round(math.radians(-12), 4), "rx": round(-math.radians(TILT), 4)}

# the guitar and strap must not cut into the busker (torso, hips, head, arms as ellipsoid proxies)
prox = [ball(1, (0, 0, 0.62), seg=32, rings=16, scale=(0.36, 0.3, 0.44)), ball(1, (0, 0, 0.42), seg=32, rings=16, scale=(0.4, 0.34, 0.3)),
        ball(1, (0, 0, 1.12), seg=24, rings=12, scale=(0.24, 0.24, 0.26)),
        *[ball(1, (s * 0.4, -0.06, 0.55), seg=16, rings=10, scale=(0.08, 0.08, 0.2), rot=(0, -s * math.degrees(0.4), 0)) for s in (-1, 1)]]
tree = lambda o: BVHTree.FromPolygons([o.matrix_world @ v.co for v in o.data.vertices], [p.vertices[:] for p in o.data.polygons])
hit = [len(tree(guitar).overlap(tree(p))) for p in prox]
for p in prox:
    bpy.data.objects.remove(p)
assert not any(hit), "guitar cuts into the busker (torso, hips, head, arms): %s" % hit
result = gate("prop", "busker", 2600, view=(1.2, -1.4, 0.7))
result["tips"] = tips
