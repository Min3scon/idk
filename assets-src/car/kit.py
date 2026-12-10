"""Car kit (ticket A3): every car is the same recipe fed different numbers, so all 19 share one look.

Recipe: a side silhouette extruded and fat-bevelled (lower body) + a tumblehome greenhouse (tapered, hollowed,
window openings cut through it) + flared wheel arches with dark wheel wells + shared parts (toy wheels, chrome
bezel headlights, bumpers, mirrors, doors, seats inside). Per-model `extra` functions add the character
(light bars, taxi sign, bed, box body, turret...). Everything solid is unioned into one shell per node.

Matching ticket 05: ref.json holds the procedural cars' wheel hubs, seats, lamps and plate spots (three axes:
x left, y up, z forward); the kit places its parts on them, so the sim, seats, plates and glow beams still fit.
Car space here is (x, f, u) = three (x, z, y); Blender is (x, -f, u). Front = Blender -Y = glTF +Z.

Tint mask: pure greyscale vertex colours are paint (0xFFFFFF full, 0xCBCBCB = 0.6 linear = the shaded role);
any other colour is fixed. The preview recolours the mask with a showroom colour after export.
Nodes: body, door_l/door_r (hinge pivots), window_0.. (glass, window_0 = driver's side), wheel_* (hub pivots),
light_head/light_brake/light_reverse (glow), siren_r/siren_b, empties seat_driver, seat_1.., exhaust.
A ~600-tri <name>_lod.glb (one decimated toon mesh) is exported alongside.
"""
import importlib
import json
import math
import os
import sys

import bmesh
import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib  # noqa: E402

importlib.reload(lib)
from mathutils import Matrix, Vector  # noqa: E402
from lib import ROOT, ball, begin, box, check, clean, cut, cyl, empty, export, lathe, mod, node, paint, plate, preview, quantize, slice  # noqa: E402,F401

HERE = os.path.dirname(os.path.abspath(__file__))
REF = json.load(open(os.path.join(HERE, "ref.json")))
P, P2 = 0xFFFFFF, 0xCBCBCB


def B(x, f, u):
    """Car space -> Blender."""
    return (x, -f, u)


# ---------------------------------------------------------------- shapes

def sprism(pts, x0, x1, color=P, bevel=0.1, seg=2, taper=None, mat="toon"):
    """Side silhouette [(f, u)] extruded from x0 to x1, bevelled `seg` times. taper=(u0, u1, k) pulls x towards
    the centre line linearly with height (tumblehome)."""
    bm = bmesh.new()
    a = [bm.verts.new((x0, -f, u)) for f, u in pts]
    b = [bm.verts.new((x1, -f, u)) for f, u in pts]
    bm.faces.new(a)
    bm.faces.new(list(reversed(b)))
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        bm.faces.new((a[i], b[i], b[j], a[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    lib._bevel(bm, bevel, seg)
    if taper:
        u0, u1, k = taper
        for v in bm.verts:
            t = min(1.0, max(0.0, (v.co.z - u0) / (u1 - u0)))
            v.co.x *= 1 - (1 - k) * t
    return lib._obj(bm, color, mat)


def inset(pts, t):
    """Offset a convex polygon inwards by t (negative grows it)."""
    n = len(pts)
    s = 1 if sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n)) > 0 else -1
    lines = []
    for i in range(n):
        (x1, y1), (x2, y2) = pts[i], pts[(i + 1) % n]
        dx, dy = x2 - x1, y2 - y1
        L = math.hypot(dx, dy)
        lines.append(((x1 - dy / L * s * t, y1 + dx / L * s * t), (dx, dy)))
    out = []
    for i in range(n):
        (p, d), (q, e) = lines[i - 1], lines[i]
        den = d[0] * e[1] - d[1] * e[0]
        if abs(den) < 1e-9:
            out.append(q)
            continue
        a = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / den
        out.append((p[0] + a * d[0], p[1] + a * d[1]))
    return out


def clip(pts, axis, value, keep_above):
    """Sutherland-Hodgman: keep the part of the polygon with pts[axis] >= value (or <= when not keep_above)."""
    inside = (lambda p: p[axis] >= value) if keep_above else (lambda p: p[axis] <= value)
    out = []
    for i in range(len(pts)):
        a, b = pts[i - 1], pts[i]
        if inside(b):
            if not inside(a):
                out.append(_cross(a, b, axis, value))
            out.append(b)
        elif inside(a):
            out.append(_cross(a, b, axis, value))
    return out


def _cross(a, b, axis, v):
    t = (v - a[axis]) / (b[axis] - a[axis])
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


def band(A, Bp, u_lo, u_hi, s_out, s_in, centre):
    """Quad along the edge A->Bp between heights u_lo..u_hi, from s_out outside the edge to s_in inside it."""
    d = (Bp[0] - A[0], Bp[1] - A[1])
    L = math.hypot(*d)
    n = (-d[1] / L, d[0] / L)
    if (centre[0] - A[0]) * n[0] + (centre[1] - A[1]) * n[1] < 0:
        n = (-n[0], -n[1])

    def at(s, u):
        p = (A[0] + n[0] * s, A[1] + n[1] * s)
        k = (u - p[1]) / d[1]
        return (p[0] + d[0] * k, u)
    return [at(-s_out, u_lo), at(-s_out, u_hi), at(s_in, u_hi), at(s_in, u_lo)]


# ---------------------------------------------------------------- parts

def wheel(name, x, f, r, w, hub="chrome", accent="pink", tyre="ink", knobby=False, lite=False, whitewall=False, seg=14):
    """One closed lathe (no booleans): nut, hub face, rim lip, sidewall, tread; painted by radius. Two opposite
    accent wedges on the hub face show the spin. Symmetric, so one geometry serves all four corners."""
    ri = r * 0.6
    loc = B(x, f, r)
    if lite:
        seg = 12
        prof = [(0, -0.45 * w), (ri, -0.45 * w), (0.9 * r, -0.5 * w), (r, -0.3 * w), (r, 0.3 * w), (0.9 * r, 0.5 * w),
                (ri, 0.45 * w), (0, 0.45 * w)]
    else:
        side = [(0, 0.38 * w), (ri, 0.38 * w), (1.08 * ri, 0.47 * w), (0.8 * r, 0.5 * w), (0.96 * r, 0.44 * w)]
        tread = [(r, 0.36 * w), (r, 0.12 * w), (0.92 * r, 0.08 * w)] if knobby else [(r, 0.3 * w)]
        half = side + tread
        prof = [(a, -z) for a, z in half] + [(a, z) for a, z in reversed(half)]
    ob = lathe(prof, loc, tyre, seg=seg, rot=(0, 90, 0))
    rad = lambda c: math.hypot(c.y - loc[1], c.z - loc[2])
    paint(ob, hub, lambda c, n: rad(c) < ri * 1.1)
    if not lite:
        paint(ob, "mustard", lambda c, n: rad(c) < ri * 0.33)
        paint(ob, accent, lambda c, n: ri * 0.33 < rad(c) < ri * 0.98 and abs(c.z - loc[2]) < 0.3 * rad(c))
    if whitewall:
        paint(ob, "white", lambda c, n: ri * 1.1 < rad(c) < r * 0.84)
    return node(name, [ob], pivot=loc)


def cabin(m, body):
    """Greenhouse from m['cab'] (convex outline): tapered shell, hollowed (charcoal inside), side windows split
    at m['pillars'], windshield + rear screen cut; returns the glass panes in window order."""
    cab, Wc, belt = m["cab"], m["Wc"], m["belt"]
    t = 0.07
    us = [u for _, u in cab]
    tp = (belt, max(us), m.get("taper", 0.82))
    shell = sprism(cab, -Wc / 2, Wc / 2, m.get("roof", P), bevel=m.get("cbev", 0.09), seg=2, taper=tp)
    body.append(shell)
    cut([shell], sprism(inset(cab, t), -Wc / 2 + t, Wc / 2 - t, "charcoal", bevel=0, seg=0, taper=tp))
    win = clip(inset(cab, 0.1), 1, belt + 0.06, True)
    stops = [99] + list(m.get("pillars", [])) + [-99]
    sides = []
    for a, b in zip(stops, stops[1:]):
        poly = clip(clip(win, 0, a - 0.05, False), 0, b + 0.05, True)
        if len(poly) >= 3:
            sides.append(poly)
            cut([shell], sprism(poly, -Wc / 2 - 0.3, Wc / 2 + 0.3, "charcoal", bevel=0, seg=0))
    panes = []
    for sx in (1, -1):
        for poly in sides:
            x0, x1 = sorted((sx * (Wc / 2 - t / 2 - 0.012), sx * (Wc / 2 - t / 2 + 0.012)))
            panes.append(sprism(inset(poly, -0.03), x0, x1, "glass", bevel=0, seg=0, taper=tp, mat="glass"))
    cen = (sum(f for f, _ in cab) / len(cab), sum(us) / len(cab))
    top = max(us)
    for A, Bp, on in ((cab[0], cab[1], m.get("ws", True)), (cab[-1], cab[-2], m.get("rs", True))):
        if not on:
            continue
        lo, hi = belt + 0.06, top - 0.1
        cut([shell], sprism(band(A, Bp, lo, hi, 0.2, 0.15, cen), -Wc / 2 + 0.1, Wc / 2 - 0.1, "charcoal", bevel=0,
                            seg=0, taper=tp))
        panes.append(sprism(band(A, Bp, lo - 0.03, hi + 0.03, -t / 2 + 0.012, t / 2 + 0.012, cen), -Wc / 2 + 0.06,
                            Wc / 2 - 0.06, "glass", bevel=0, seg=0, taper=tp, mat="glass"))
    return panes


def slim(ob, angle=1.0):
    """Limited dissolve of the flat splits booleans leave behind (colour and material borders kept as seams),
    then the same smoothing node() does."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    col = bm.loops.layers.color.get("Col")
    for e in bm.edges:
        if len(e.link_faces) == 2:
            a, b = e.link_faces
            e.seam = a.material_index != b.material_index or (col and tuple(a.loops[0][col]) != tuple(b.loops[0][col]))
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(angle), use_dissolve_boundaries=False, verts=bm.verts,
                             edges=bm.edges, delimit={"SEAM", "MATERIAL"})
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=12)
    bm.to_mesh(ob.data)
    bm.free()
    clean(ob, recalc=False)
    ob.data.shade_smooth()
    ob.data.set_sharp_from_angle(angle=math.radians(50))
    mod(ob, "WEIGHTED_NORMAL", keep_sharp=True)
    return ob


def rod(p0, p1, r=0.04, col="steel", seg=6, welds=True):
    """Tube between two car-space points, with weld balls at both ends (bars always meet in a joint)."""
    a, b = Vector(B(*p0)), Vector(B(*p1))
    d = b - a
    ob = cyl(r, d.length, (0, 0, 0), col, seg=seg)
    ob.data.transform(Matrix.Translation((a + b) / 2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4())
    return [ob] + ([ball(r * 1.45, a, col, seg=6, rings=4), ball(r * 1.45, b, col, seg=6, rings=4)] if welds else [])


def floating(tol=0.012):
    """Connectivity gate: every mesh island must be reachable from the body through parts that intersect or touch
    (within tol). Returns the islands that are not, as 'node#i at (x, f, u)'."""
    from mathutils.bvhtree import BVHTree
    isl = []
    for o in bpy.data.objects:
        if o.type != "MESH":
            continue
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.transform(o.matrix_world)
        bm.faces.ensure_lookup_table()
        seen = set()
        for f0 in bm.faces:
            if f0.index in seen:
                continue
            comp, stack = [], [f0]
            seen.add(f0.index)
            while stack:
                g = stack.pop()
                comp.append(g)
                for e in g.edges:
                    for h in e.link_faces:
                        if h.index not in seen:
                            seen.add(h.index)
                            stack.append(h)
            vs = list({v for g in comp for v in g.verts})
            ix = {v: i for i, v in enumerate(vs)}
            pts = [v.co.copy() for v in vs]
            isl.append((o.name, BVHTree.FromPolygons(pts, [[ix[v] for v in g.verts] for g in comp]), pts))
        bm.free()
    root = max(range(len(isl)), key=lambda i: len(isl[i][2]) if isl[i][0] == "body" else -1)
    reach, todo = {root}, [root]
    while todo:
        i = todo.pop()
        for j in range(len(isl)):
            if j in reach:
                continue
            a, b = isl[i], isl[j]
            if a[1].overlap(b[1]) or any(a[1].find_nearest(v, tol)[0] is not None for v in b[2][::max(1, len(b[2]) // 60)]):
                reach.add(j)
                todo.append(j)
    out = []
    for j, (n, _, pts) in enumerate(isl):
        if j not in reach:
            c = sum(pts, Vector()) / len(pts)
            out.append("%s at (%.2f, %.2f, %.2f)" % (n, c.x, -c.y, c.z))
    return out


def closeups(name):
    """Four close views for review (front 3/4, rear 3/4, low side, low front) -> previews/_views/car_<name>_cu.png (2x2)."""
    import numpy as np
    pv = os.path.join(ROOT, "assets-src", "previews", "_views")
    sc = bpy.context.scene
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sc.collection.objects.link(sun)
    sun.data.energy = 3.0
    sun.rotation_euler = (math.radians(40), math.radians(10), math.radians(30))
    sc.render.resolution_x = sc.render.resolution_y = 320
    tiles = []
    for k, v in enumerate(((1.0, -1.1, 0.45), (-1.0, 1.2, 0.5), (1.0, 0.05, 0.12), (0.25, -1.0, 0.2))):
        f = os.path.join(pv, "cu_%d.png" % k)
        lib._render(f, v, 1.25)
        img = bpy.data.images.load(f, check_existing=False)
        tiles.append(np.array(img.pixels[:], dtype=np.float32).reshape(320, 320, 4))
        bpy.data.images.remove(img)
    bpy.data.objects.remove(sun)
    sc.render.resolution_x = sc.render.resolution_y = 256
    grid = np.concatenate([np.concatenate(tiles[2:], 1), np.concatenate(tiles[:2], 1)], 0)
    im = bpy.data.images.new("cu", 640, 640, alpha=True)
    im.pixels = grid.ravel()
    im.filepath_raw = os.path.join(pv, "car_%s_cu.png" % name)
    im.file_format = "PNG"
    im.save()
    bpy.data.images.remove(im)


def extent_at(poly, u):
    """(rear-most f, front-most f) of a polygon's outline at height u."""
    fs = [a[0] + (b[0] - a[0]) * (u - a[1]) / (b[1] - a[1]) for a, b in zip(poly[-1:] + poly[:-1], poly)
          if (a[1] - u) * (b[1] - u) <= 0 and a[1] != b[1]]
    return min(fs), max(fs)


def height_at(poly, f):
    """Highest point of a polygon's outline at f."""
    hs = [a[1] + (b[1] - a[1]) * (f - a[0]) / (b[0] - a[0]) for a, b in zip(poly[-1:] + poly[:-1], poly)
          if (a[0] - f) * (b[0] - f) <= 0 and a[0] != b[0]]
    return max(hs) if hs else 0.0


def glass_node(name, parts):
    base = parts[0]
    if len(parts) > 1:
        with bpy.context.temp_override(active_object=base, object=base, selected_objects=parts,
                                       selected_editable_objects=parts):
            bpy.ops.object.join()
    base.name = base.data.name = name
    clean(base)
    return base


def lamp_box(ch, R, key, color, f_out, d=0.07):
    """Glow boxes at the reference lamp spots (both sides) for one light channel."""
    x0, x1, y0, y1, z0, z1 = R["lamps"].get(key) or [v - 0.2 if i < 2 else v for i, v in enumerate(R["lamps"]["tail"])]
    out = []
    for sx in (1, -1):
        out.append(box((x1 - x0 + 0.03, d, y1 - y0 + 0.03), B(sx * (x0 + x1) / 2, f_out, (y0 + y1) / 2), color, "glow",
                       bevel=0.02))
    return out


# ---------------------------------------------------------------- the car

def build(name, m):
    R = REF[name]
    W, belt = m["W"], m["belt"]
    body = []
    lower = sprism(m["body"], -W / 2, W / 2, P, bevel=m.get("bev", 0.13), seg=2)
    if m.get("crease"):
        slice(lower, 2, [m["crease"]])
        paint(lower, P2, lambda c, n: c.z < m["crease"])
    body.append(lower)
    # wheels: flared arches with dark wells, then the wheel nodes
    ws = R["wheels"]
    fmax, fmin = max(w[1] for w in ws), min(w[1] for w in ws)
    for i, (x, f, r, w, _) in enumerate(ws):
        sx = 1 if x > 0 else -1
        if m.get("arches", True) and f not in m.get("noarch", ()):
            fl = None
            if m.get("flares", True):
                fl = cyl(r + 0.15, 0.34, B(sx * (W / 2 - 0.02), f, r), P2 if m.get("crease") else P, seg=10, bevel=0.06,
                         rot=(0, 90, 0))
                cut([fl], box((1.0, 2 * r + 0.6, r + 0.5), B(sx * W / 2, f, r * 0.85 - (r + 0.5) / 2), "ink", bevel=0))
                body.append(fl)
            xin = abs(x) - w / 2 - 0.07
            cut([p for p in (lower, fl) if p], cyl(r + 0.07, W / 2 + 0.4 - xin, B(sx * (xin + W / 2 + 0.4) / 2, f, r), "ink",
                                                    seg=12, rot=(0, 90, 0)))
        if m.get("stubs", True):
            x0, x1 = min(abs(x) - w / 2 - 0.12, W / 2 - 0.12), abs(x) - 0.38 * w + 0.04
            body.append(cy(r * 0.16, x1 - x0, f, r, sx * (x0 + x1) / 2, "charcoal", seg=8))
        side = "l" if x > 0 else "r"
        key = ("f" if f == fmax else "r" if f == fmin else "m%d" % i) + side
        m.setdefault("_wheels", []).append(("wheel_" + key, x, f, r, w))
    # cabin + interior
    panes = cabin(m, body) if m.get("cab") else []
    seats = R["seats"]
    if m.get("cab") and m.get("interior", True):
        rows = sorted({round(s[2], 2) for s in seats}, reverse=True)
        for k, z in enumerate(rows):
            xs = [s[0] for s in seats if round(s[2], 2) == z]
            top = min(belt + 0.5, height_at(inset(m["cab"], 0.07), z - 0.28) - 0.07)
            for x in (xs if k == 0 else [0]):
                wide = 0.42 if k == 0 else min(m["Wc"] - 0.3, 1.3)
                body.append(box((wide, 0.13, top - belt + 0.04), B(x, z - 0.28, (top + belt - 0.04) / 2), m.get("seat", "red"),
                                bevel=0.05))
        d = seats[0]
        (fa, ua), (fb, ub) = m["cab"][0], m["cab"][1]
        df = fa + (fb - fa) * (belt + 0.06 - ua) / (ub - ua) - 0.12
        sf = min(d[2] + 0.42, df - 0.15)
        body += [cyl(0.15, 0.035, B(d[0], sf, belt + 0.2), "ink", seg=12, rot=(-60, 0, 0)),
                 cyl(0.025, 0.34, B(d[0], sf + 0.147, belt + 0.2 - 0.085), "charcoal", seg=6, rot=(-60, 0, 0)),
                 box((m["Wc"] - 0.3, 0.22, 0.12), B(0, df, belt + 0.06), "charcoal", bevel=0.03)]
    # lamps on the reference spots
    hx0, hx1, hy0, hy1, hz0, hz1 = R["lamps"]["head"]
    hr = m.get("head_r", min(hx1 - hx0, hy1 - hy0) / 2)
    hx, hu = m.get("head_x", (hx0 + hx1) / 2), m.get("head_u", (hy0 + hy1) / 2)
    hf = m.get("head_f") or extent_at(m["body"], hu)[1]
    heads = []
    for sx in (1, -1):
        body.append(cyl(hr + 0.04, 0.1, B(sx * hx, hf - 0.03, hu), "chrome", seg=10, bevel=0.025, rot=(90, 0, 0)))
        heads.append(cyl(hr, 0.06, B(sx * hx, hf + 0.005, hu), "lamp", "glow", seg=10, rot=(90, 0, 0)))
    tf = m.get("tail_f") or extent_at(m["body"], (R["lamps"]["tail"][2] + R["lamps"]["tail"][3]) / 2)[0]
    tails = lamp_box(2, R, "tail", "red", tf)
    revs = lamp_box(3, R, "rev", "white", tf)
    # bumpers carry the number plates (the game's canvas plates sit on their faces)
    for py, pz in R["plates"]:
        s = 1 if pz > 0 else -1
        bd, bh = m.get("bump_d", 0.24), m.get("bump_h", 0.24)
        body.append(box((m.get("bump_w", W + 0.04), bd, bh), B(0, pz - s * (0.012 + bd / 2), py), m.get("bumper", "charcoal"),
                        bevel=0.09, seg=m.get("bump_seg", 2)))
    # grille + mirrors
    if m.get("grille", True):
        gf = m.get("grille_f", hf)
        body.append(box((hx * 2 - hr * 2 - 0.12, 0.08, m.get("grille_h", 0.16)), B(0, gf - 0.02, m.get("grille_u", hu - 0.02)), "ink",
                        bevel=0.03))
        for k in range(3):
            body.append(box((hx * 2 - hr * 2 - 0.2, 0.05, 0.025), B(0, gf + 0.01, m.get("grille_u", hu - 0.02) - 0.05 + k * 0.05),
                            "chrome", bevel=0.0))
    if m.get("cab") and m.get("mirrors", True):
        (fa, ua), (fb, ub) = m["cab"][0], m["cab"][1]
        mu = belt + 0.12
        mf = fa + (fb - fa) * (mu - ua) / (ub - ua) - 0.1
        for sx in (1, -1):
            xm = sx * (m["Wc"] / 2 + 0.14)
            body += [box((0.2, 0.06, 0.05), B(sx * (m["Wc"] / 2 + 0.02), mf, mu - 0.03), "charcoal", bevel=0.0),
                     box((0.17, 0.1, 0.13), B(xm, mf, mu), P, bevel=0.04),
                     box((0.13, 0.02, 0.09), B(xm, mf + 0.045, mu), "chrome", bevel=0.0)]
    # exhaust
    ex = m.get("exhaust") or (-0.5, R["plates"][-1][1] + 0.05, min(u for _, u in m["body"]) + 0.05)
    body.append(cyl(0.055, 0.3, B(ex[0], ex[1] + 0.1, ex[2]), "chrome", seg=8, rot=(90, 0, 0)))
    empty("exhaust", B(ex[0], ex[1] - 0.05, ex[2]))
    # doors: pocket cut in the body, a proud painted slab hinged at its front edge
    doors = []
    if m.get("door"):
        f0, f1, u0, u1 = m["door"]
        for sx, nm in ((1, "door_l"), (-1, "door_r")):
            cut([lower], box((0.14, f0 - f1 - 0.03, u1 - u0 - 0.03), B(sx * (W / 2 - 0.05), (f0 + f1) / 2, (u0 + u1) / 2), "ink", bevel=0))
            xd = sx * (W / 2 + 0.006)
            doors.append((nm, [box((0.05, f0 - f1, u1 - u0), B(xd, (f0 + f1) / 2, (u0 + u1) / 2), m.get("door_col", P), bevel=0.025),
                               box((0.04, 0.16, 0.045), B(sx * (W / 2 + 0.035), f1 + 0.2, u1 - 0.12), "chrome", bevel=0.0)]
                          + ([cyl(0.13, 0.04, B(sx * (W / 2 + 0.03), (f0 + f1) / 2, (u0 + u1) / 2 + 0.03), m["badge"], seg=10,
                                  rot=(0, 90, 0))] if m.get("badge") else []),
                          B(xd, f0, (u0 + u1) / 2)))
    if m.get("rear_door"):
        f0, f1, u0, u1 = m["rear_door"]
        for sx in (1, -1):
            body += [box((0.05, f0 - f1, u1 - u0), B(sx * (W / 2 + 0.006), (f0 + f1) / 2, (u0 + u1) / 2), m.get("door_col", P), bevel=0.025),
                     box((0.04, 0.16, 0.045), B(sx * (W / 2 + 0.035), f1 + 0.2, u1 - 0.12), "chrome", bevel=0.0)]
    extra = {}
    if m.get("extra"):
        m["extra"](m, body, extra)
    slim(node("body", body))
    for nm, parts, piv in doors:
        node(nm, parts, pivot=piv)
    for i, p in enumerate(panes):
        glass_node("window_%d" % i, [p])
    for nm, x, f, r, w in m["_wheels"]:
        wheel(nm, x, f, r, w, **m.get("wheel", {}))
    node("light_head", heads + extra.get("head", []))
    node("light_brake", tails + extra.get("brake", []))
    node("light_reverse", revs)
    if "sirA" in R["lamps"] or extra.get("siren"):
        sr, sb = extra.get("siren") or siren_bar(R, *m.get("siren_cols", ("red", "blue")))
        node("siren_r", sr)
        node("siren_b", sb)
    for i, s in enumerate(seats):
        empty("seat_driver" if i == 0 else "seat_%d" % i, B(s[0], s[2], s[1]))


def siren_bar(R, ca="red", cb="blue"):
    x0, x1, y0, y1, z0, z1 = R["lamps"]["sirA"]
    w, fz, u = (x1 - x0) * 2 + 0.04, (z0 + z1) / 2, y0
    sr = [box((w / 2 - 0.05, 0.3, 0.16), B(-(w / 4), fz, u + 0.06), ca, "glow", bevel=0.05, seg=2)]
    sb = [box((w / 2 - 0.05, 0.3, 0.16), B(w / 4, fz, u + 0.06), cb, "glow", bevel=0.05, seg=2)]
    return sr, sb


def lod(name, target=600):
    """One decimated toon-only copy of the whole car -> public/models/car/<name>_lod.glb."""
    src = [o for o in bpy.data.objects if o.type == "MESH"]
    cps = []
    for o in src:
        c = o.copy()
        c.data = o.data.copy()
        bpy.context.scene.collection.objects.link(c)
        cps.append(c)
    with bpy.context.temp_override(active_object=cps[0], object=cps[0], selected_objects=cps, selected_editable_objects=cps):
        bpy.ops.object.join()
    ob = cps[0]
    ob.data.polygons.foreach_set("material_index", [0] * len(ob.data.polygons))
    tris = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    for _ in range(3):
        mod(ob, "DECIMATE", decimate_type="COLLAPSE", ratio=min(1.0, target / tris))
        tris = sum(len(p.vertices) - 2 for p in ob.data.polygons)
        if tris < target * 1.15:
            break
    ob.name = ob.data.name = "lod"
    ob.data.validate()
    for o in bpy.data.objects:
        o.select_set(o == ob)
    path = os.path.join(ROOT, "public", "models", "car", name + "_lod.glb")
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_apply=True,
        export_texcoords=False, export_normals=True, export_tangents=False, export_materials="EXPORT",
        export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_attributes=False,
        export_extras=False, export_cameras=False, export_lights=False, export_animations=False,
        export_skins=False, export_morph=False, export_image_format="NONE")
    quantize(path)
    t = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    bpy.data.objects.remove(ob)
    return t, round(os.path.getsize(path) / 1024, 1)


def show_paint(hexcol):
    """Preview only (after export): tint the greyscale paint mask with a showroom colour."""
    c = lib._lin(hexcol)
    for o in bpy.data.objects:
        if o.type != "MESH" or not o.data.color_attributes:
            continue
        a = o.data.color_attributes[0]
        for d in a.data:
            r, g, b, al = d.color
            if abs(r - g) < 1e-4 and abs(g - b) < 1e-4:
                d.color = (r * c[0], g * c[1], b * c[2], al)


def run(name):
    m = dict(CARS[name])
    begin()
    build(name, m)
    need = ["body", "door_l", "door_r", "wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr", "light_head", "light_brake",
            "light_reverse", "seat_driver", "exhaust"] + (["window_0"] if m.get("cab") else [])
    if name in ("police", "swat", "ambulance"):
        need += ["siren_r", "siren_b"]
    if not m.get("door"):
        need = [n for n in need if not n.startswith("door")]
    rep = check(need)
    rep["floating"] = floating()
    rep["per"] = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == "MESH"}
    path = export("car", name)
    rep.update(name="car/" + name, kb=round(os.path.getsize(path) / 1024, 1), lod=lod(name))
    show_paint(m.get("show", 0x5AD1FF))
    preview("car_" + name, view=(1.0, -1.25, 0.62))
    closeups(name)
    return rep


# ---------------------------------------------------------------- the models (car space: f forward, u up)

def bx(size, f, u, x=0.0, col=P, bev=0.03, seg=1, rot=(0, 0, 0), mat="toon"):
    return box(size, B(x, f, u), col, mat, bevel=bev, seg=seg, rot=rot)


def cy(r, d, f, u, x=0.0, col="charcoal", seg=10, bev=0.0, axis="x", mat="toon"):
    rot = {"x": (0, 90, 0), "y": (90, 0, 0), "z": (0, 0, 0)}[axis]
    return cyl(r, d, B(x, f, u), col, mat, seg=seg, bevel=bev, rot=rot)


def antenna(body, x, f, u0, u1, ball_col="pink"):
    body += [cy(0.012, u1 - u0, f, (u0 + u1) / 2, x, "ink", seg=5, axis="z"), ball(0.05, B(x, f, u1), ball_col, seg=6, rings=4)]


def ex_sedan(m, body, ex):
    antenna(body, -0.5, -1.85, 0.95, 1.5)


def ex_putt(m, body, ex):
    antenna(body, 0.3, -0.35, 1.28, 1.36, "mint")


def ex_taxi(m, body, ex):
    base = bx((0.8, 0.34, 0.1), -0.35, 1.5, col="ink", bev=0.03)
    slice(base, 0, [-0.27, -0.13, 0.0, 0.13, 0.27])
    paint(base, "white", lambda c, n: int((c.x + 0.4) / 0.135) % 2 == 0)
    body.append(base)
    ex["head"] = [bx((0.66, 0.24, 0.13), -0.35, 1.58, col="yellow", bev=0.05, seg=2, mat="glow")]


def ex_pickup(m, body, ex):
    cut([body[0]], bx((m["W"] - 0.2, 2.0, 0.7), -1.35, 1.32 + 0.35 - 0.38, col="charcoal", bev=0))
    body += [cy(0.38, 0.22, -1.6, 1.05, 0.3, "ink", seg=12, axis="z"), cy(0.2, 0.24, -1.6, 1.05, 0.3, "chrome", seg=10, axis="z"),
             bx((m["W"] - 0.1, 0.08, 0.08), -0.3, 2.02, col="charcoal", bev=0.02)]
    for sx in (1, -1):
        body.append(bx((0.08, 0.08, 0.72), -0.3, 1.68, x=sx * (m["W"] / 2 - 0.1), col="charcoal", bev=0.02))


def ex_sports(m, body, ex):
    for sx in (1, -1):
        body.append(bx((0.06, 0.18, 0.3), -1.95, 0.92, x=sx * 0.6, col="charcoal", bev=0.02))
    body.append(bx((1.9, 0.42, 0.06), -2.02, 1.08, col=P2, bev=0.03, seg=2, rot=(-8, 0, 0)))
    for sx in (1, -1):
        body.append(bx((0.3, 0.32, 0.04), 1.45, 0.66, x=sx * 0.4, col="ink", bev=0.015))


def ex_limo(m, body, ex):
    body += [ball(0.06, B(0, 3.5, 1.03), "chrome", seg=8, rings=5), cy(0.02, 0.1, 3.5, 0.98, 0, "chrome", seg=6, axis="z")]
    for sx in (1, -1):
        body.append(bx((0.03, 5.6, 0.05), -0.2, 0.7, x=sx * (m["W"] / 2 + 0.005), col="chrome", bev=0.0))


def ex_monster(m, body, ex):
    body.append(bx((1.3, 3.4, 0.35), 0.15, 1.38, col="charcoal", bev=0.05))
    for f in (1.45, -1.45):
        body.append(cy(0.13, 2.0, f, 0.95, 0, "ink", seg=8))
        for sx in (1, -1):
            body.append(cyl(0.08, 0.85, B(sx * 0.55, f - 0.25, 1.25), "pink", seg=8, rot=(-35 if f > 0 else 35, 0, 0)))
    body.append(bx((1.3, 0.12, 0.1), -0.05, 2.81, col="charcoal", bev=0.03))
    ex["head"] = [cy(0.08, 0.08, 0.02, 2.9, x, "lamp", seg=10, axis="y", mat="glow") for x in (-0.48, -0.16, 0.16, 0.48)]
    body += [bx((0.2, 0.12, 0.17), -0.05, 2.89, x=x, col="chrome", bev=0.03) for x in (-0.48, -0.16, 0.16, 0.48)]


def ex_hatchback(m, body, ex):
    for f in (0.0, -1.0):
        body.append(bx((1.5, 0.07, 0.07), f, 1.82, col="charcoal", bev=0.02))
    board = ball(1.0, B(0.05, -0.45, 1.9), "pink", seg=12, rings=6, scale=(0.3, 1.05, 0.05))
    slice(board, 1, [0.2, 0.32])
    paint(board, "white", lambda c, n: 0.2 < c.y < 0.32)
    body.append(board)
    for sx in (1, -1):
        for f in (0.0, -1.0):
            body.append(bx((0.06, 0.06, 0.28), f, 1.7, x=sx * 0.6, col="charcoal", bev=0.0))


def ex_muscle(m, body, ex):
    body += [bx((0.62, 0.8, 0.2), 1.3, 1.03, col=P2, bev=0.07, seg=2), bx((0.48, 0.06, 0.1), 1.71, 1.05, col="ink", bev=0.02)]
    for sx in (1, -1):
        body.append(bx((0.16, 1.7, 0.04), 1.35, 0.995, x=sx * 0.42, col="white", bev=0.015))
        body.append(cy(0.06, 1.2, -0.3, 0.32, sx * (m["W"] / 2 + 0.06), "chrome", seg=8, axis="y"))
    body.append(bx((1.9, 0.16, 0.08), -2.25, 1.06, col=P2, bev=0.03))


def ex_van(m, body, ex):
    for x in (0.75, 0.35):
        body.append(bx((0.05, 0.05, 1.3), -2.53, 1.55, x=x, col="charcoal", bev=0.0))
    for i in range(4):
        body.append(bx((0.42, 0.04, 0.04), -2.53, 1.05 + i * 0.32, x=0.55, col="charcoal", bev=0.0))
    for f in (1.0, -0.4, -1.8):
        body.append(bx((1.7, 0.07, 0.07), f, 2.2, col="charcoal", bev=0.02))


def ex_police(m, body, ex):
    for sx in (1, -1):
        body.append(bx((0.07, 0.08, 0.6), 2.4, 0.6, x=sx * 0.4, col="charcoal", bev=0.0))
    for u in (0.45, 0.78):
        body.append(bx((0.9, 0.08, 0.07), 2.44, u, col="charcoal", bev=0.0))
    body.append(bx((1.3, 0.34, 0.1), -0.2, 1.54, col="charcoal", bev=0.03))
    antenna(body, -0.55, -1.95, 0.95, 2.28, "red")


def ex_swat(m, body, ex):
    W = m["W"]
    for sx in (1, -1):
        body += [bx((0.09, 0.09, 0.8), 2.78, 0.95, x=sx * 0.55, col="charcoal", bev=0.0),
                 bx((0.07, 3.6, 0.07), -0.6, 2.4, x=sx * 0.95, col="charcoal", bev=0.0),
                 bx((0.26, 1.4, 0.06), -0.3, 0.55, x=sx * (W / 2 + 0.02), col="steel", bev=0.0)]
    for u in (0.7, 1.15):
        body.append(bx((1.3, 0.09, 0.08), 2.8, u, col="charcoal", bev=0.0))
    body.append(bx((1.5, 0.34, 0.08), 0.7, 2.39, col="charcoal", bev=0.03))
    body += [cy(0.42, 0.24, -2.64, 1.45, 0, "ink", seg=16, axis="y"), cy(0.22, 0.26, -2.64, 1.45, 0, "steel", seg=12, axis="y")]


def ex_ambulance(m, body, ex):
    W = m["W"]
    bxb = sprism([(0.95, 1.25), (0.95, 2.62), (-2.95, 2.62), (-2.95, 1.25)], -W / 2 + 0.04, W / 2 - 0.04, P, bevel=0.1, seg=2)
    slice(bxb, 2, [1.62, 1.76])
    paint(bxb, "red", lambda c, n: 1.62 < c.z < 1.76 and abs(n.z) < 0.5)
    body.append(bxb)
    for sx in (1, -1):
        xs = sx * (W / 2 - 0.035)
        body += [plate(0.5, 0.16, B(xs, -1.1, 2.15), "red", rot=(0, 90 * sx, 0), depth=0.03),
                 plate(0.16, 0.5, B(xs, -1.1, 2.15), "red", rot=(0, 90 * sx, 0), depth=0.03)]
    body += [bx((0.04, 0.03, 1.25), -2.96, 1.9, col="ink", bev=0.0), bx((0.9, 0.3, 0.06), 0.95, 2.62, col="charcoal", bev=0.02)]


def ex_bus(m, body, ex):
    slice(body[0], 2, [0.98, 1.08])
    paint(body[0], "ink", lambda c, n: 0.98 < c.z < 1.08 and abs(n.z) < 0.5)
    body += [cy(0.2, 0.04, 3.9, 1.7, m["W"] / 2 + 0.06, "red", seg=8), bx((0.07, 0.08, 0.24), 3.9, 1.5, x=m["W"] / 2 + 0.02, col="charcoal", bev=0)]


def ex_truck(m, body, ex):
    box_ = sprism([(1.38, 1.0), (1.38, 3.46), (-3.38, 3.46), (-3.38, 1.0)], -1.48, 1.48, "white", bevel=0.1, seg=2)
    slice(box_, 2, [1.35, 1.5])
    paint(box_, "teal", lambda c, n: 1.35 < c.z < 1.5 and abs(n.z) < 0.5)
    body += [box_, bx((1.5, 4.8, 0.3), -0.95, 0.85, col="charcoal", bev=0.04)]
    for sx in (1, -1):
        body += [cyl(0.62, 0.04, B(sx * 1.48, -1.0, 2.35), "pink", seg=16, rot=(0, 90, 0)),
                 plate(0.42, 0.42, B(sx * 1.505, -1.0, 2.35), "yellow", rot=(0, 90 * sx, 0), depth=0.03),
                 bx((0.72, 1.3, 0.08), -1.9, 1.08, x=sx * 1.05, col="charcoal", bev=0.03),
                 bx((0.5, 0.04, 0.5), -2.5, 0.8, x=sx * 1.05, col="ink", bev=0.01),
                 bx((0.14, 0.9, 0.24), -1.9, 0.6, x=sx * 0.72, col="charcoal", bev=0.02)]


def ex_armoredVan(m, body, ex):
    W = m["W"]
    bxb = sprism([(0.98, 1.38), (0.98, 2.8), (-2.9, 2.8), (-2.9, 1.38)], -W / 2 + 0.03, W / 2 - 0.03, P, bevel=0.12, seg=2)
    body.append(bxb)
    for sx in (1, -1):
        xs = sx * (W / 2 - 0.03)
        body += [cyl(0.32, 0.04, B(xs, -0.95, 2.1), "mustard", seg=14, rot=(0, 90, 0)),
                 cyl(0.22, 0.05, B(xs, -0.95, 2.1), "yellow", seg=14, rot=(0, 90, 0)),
                 bx((0.04, 1.2, 0.08), 0.0, 2.55, x=xs, col="ink", bev=0.0)]
        for f in (0.7, -2.6):
            for u in (1.6, 2.55):
                body.append(ball(0.035, B(xs, f, u), "steel", seg=6, rings=4))
    body.append(bx((0.5, 0.36, 0.1), -0.75, 2.82, col="charcoal", bev=0.03))


def ex_tank(m, body, ex):
    for sx in (1, -1):
        st = [(2.8 + 0.5 * math.sin(a), 0.55 + 0.5 * math.cos(a)) for a in [i * math.pi / 6 for i in range(7)]]
        st += [(-2.8 - 0.5 * math.sin(a), 0.55 - 0.5 * math.cos(a)) for a in [i * math.pi / 6 for i in range(7)]]
        tread = sprism(st, sx * 0.9, sx * 1.6, "ink", bevel=0.04, seg=1)
        cut([tread], sprism(inset(st, 0.13), -2, 2, "charcoal", bevel=0, seg=0))
        body += [tread, bx((0.84, 6.2, 0.08), 0.0, 1.1, x=sx * 1.25, col=P2, bev=0.03)]
        for i in range(12):
            body.append(bx((0.72, 0.12, 0.05), -2.75 + i * 0.5, 1.06, x=sx * 1.25, col="charcoal", bev=0.0))
        body += [cyl(0.25, 0.03, B(sx * 1.06, -0.4, 1.62), "white", seg=12, rot=(0, 90, 0)),
                 cyl(0.13, 0.04, B(sx * 1.07, -0.4, 1.62), "pink", seg=12, rot=(0, 90, 0))]
    body += [lathe([(1.15, 1.35), (1.1, 1.65), (0.85, 1.9), (0.45, 2.05), (0.0, 2.08)], B(0, -0.4, 0), P, seg=14),
             cy(0.13, 3.2, 1.9, 1.75, 0, P, seg=10, axis="y"), cy(0.22, 0.42, 3.55, 1.75, 0, P2, seg=10, bev=0.04, axis="y"),
             cy(0.3, 0.1, -0.7, 2.08, 0.35, P2, seg=10, bev=0.03, axis="z")]
    antenna(body, -0.5, -1.2, 1.7, 3.15, "pink")
    body.append(bx((0.02, 0.26, 0.15), -1.32, 3.0, x=-0.5, col="pink", bev=0))


def ex_lowrider(m, body, ex):
    body += [cy(0.32, 0.18, -2.72, 0.58, 0, "chrome", seg=12, bev=0.04, axis="y"), cy(0.22, 0.2, -2.72, 0.58, 0, "ink", seg=12, axis="y"),
             cy(0.12, 0.22, -2.72, 0.58, 0, "mustard", seg=10, axis="y")]
    for sx in (1, -1):
        body.append(bx((0.02, 4.4, 0.03), 0.0, 0.8, x=sx * (m["W"] / 2 + 0.002), col="mustard", bev=0.0))


def ex_beachBuggy(m, body, ex):
    W = m["W"]
    cut([body[0]], bx((W - 0.24, 1.55, 0.7), -0.45, 0.95, col="charcoal", bev=0))  # cockpit, floor at 0.6
    for sx in (1, -1):
        x = sx * 0.35
        body += [bx((0.44, 0.46, 0.12), -0.2, 0.66, x=x, col="red", bev=0.05), bx((0.44, 0.12, 0.6), -0.45, 0.95, x=x, col="red", bev=0.05)]
        body += rod((sx * 0.62, -0.85, 0.95), (sx * 0.62, -0.85, 2.0))                 # main hoop legs, sunk in the tub rim
        body += rod((sx * 0.62, -0.85, 2.0), (sx * 0.58, 0.42, 0.98))                  # A-braces down to the cowl
        body += rod((sx * 0.62, -0.85, 1.4), (sx * 0.62, -1.45, 0.98), welds=False)    # rear stays to the engine deck
    body += rod((-0.62, -0.85, 2.0), (0.62, -0.85, 2.0), welds=False)
    body += rod((-0.58, 0.42, 0.98), (0.58, 0.42, 0.98), welds=False)
    d = (0.35, -0.2)
    body += [bx((1.1, 0.18, 0.16), 0.42, 1.04, col="charcoal", bev=0.04),
             cyl(0.15, 0.035, B(d[0], d[1] + 0.42, 1.2), "ink", seg=12, rot=(-60, 0, 0)),
             cyl(0.025, 0.34, B(d[0], d[1] + 0.42 + 0.147, 1.2 - 0.085), "charcoal", seg=6, rot=(-60, 0, 0))]
    body += [bx((0.7, 0.55, 0.34), -1.55, 1.08, col="steel", bev=0.06), cy(0.14, 0.12, -1.5, 1.28, 0, "chrome", seg=12, bev=0.03, axis="z"),
             bx((0.08, 0.5, 0.06), -1.55, 1.25, x=0.25, col="charcoal", bev=0), bx((0.08, 0.5, 0.06), -1.55, 1.25, x=-0.25, col="charcoal", bev=0)]
    for sx in (1, -1):
        body += rod((sx * 0.25, -1.75, 1.0), (sx * 0.3, -2.0, 0.9), r=0.045, col="chrome", welds=False)
    ex["head"] = [cy(0.09, 0.06, -0.78, 1.9, x, "lamp", seg=12, axis="y", mat="glow") for x in (-0.3, 0.3)]
    body += [cy(0.12, 0.1, -0.82, 1.9, x, "chrome", seg=12, bev=0.02, axis="y") for x in (-0.3, 0.3)]
    body += [bx((0.05, 0.05, 0.1), -0.85, 1.97, x=x, col="steel", bev=0) for x in (-0.3, 0.3)]


SED = [(2.02, 0.27), (2.14, 0.38), (2.14, 0.86), (1.98, 0.97), (0.95, 1.0), (-1.55, 1.0), (-2.06, 0.96),
       (-2.14, 0.84), (-2.14, 0.38), (-2.02, 0.27)]


def stretch(pts, k):
    return [(f + (k if f > 0 else -k), u) for f, u in pts]


CARS = {
    "putt": dict(show=0xFF8FB8, W=1.36, belt=0.66, seat="mint", grille=False, mirrors=False, bump_d=0.16, bump_h=0.18,
                 body=[(0.98, 0.16), (1.1, 0.28), (1.1, 0.56), (0.95, 0.68), (-0.95, 0.68), (-1.08, 0.56), (-1.08, 0.28), (-0.98, 0.16)],
                 cab=[(0.78, 0.6), (0.3, 1.33), (-0.55, 1.33), (-0.95, 0.6)], Wc=1.24, taper=0.78, cbev=0.1,
                 head_x=0.24, head_r=0.1, head_u=0.5, door=(0.32, -0.32, 0.22, 0.6), exhaust=(-0.35, -1.06, 0.25), extra=ex_putt),
    "sedan": dict(show=0x5AD1FF, W=1.96, belt=1.0, crease=0.5, seat="tan", body=SED,
                  cab=[(0.9, 0.95), (0.12, 1.5), (-0.92, 1.5), (-1.58, 0.95)], Wc=1.76, pillars=[-0.32],
                  door=(0.76, -0.3, 0.36, 0.9), rear_door=(-0.34, -0.8, 0.36, 0.9), extra=ex_sedan),
    "taxi": dict(show=0xFFC83D, W=1.96, belt=1.0, crease=0.5, seat="ink", body=stretch(SED, 0.1),
                 cab=[(0.95, 0.95), (0.17, 1.5), (-0.97, 1.5), (-1.66, 0.95)], Wc=1.76, pillars=[-0.32],
                 door=(0.86, -0.3, 0.36, 0.9), rear_door=(-0.34, -0.9, 0.36, 0.9), extra=ex_taxi),
    "pickup": dict(show=0xB3123C, W=2.2, belt=1.32, crease=0.75, seat="tan",
                   body=[(2.32, 0.39), (2.45, 0.55), (2.45, 1.2), (2.28, 1.32), (0.95, 1.36), (-2.4, 1.36), (-2.48, 1.26),
                         (-2.48, 0.55), (-2.35, 0.39)],
                   cab=[(0.98, 1.3), (0.5, 2.02), (-0.15, 2.02), (-0.3, 1.3)], Wc=1.96, taper=0.88, rs=True,
                   door=(0.88, -0.22, 0.5, 1.24), extra=ex_pickup),
    "sports": dict(bump_seg=1, show=0xFF3B3B, W=2.2, belt=0.76, seat="ink", head_r=0.09, head_x=0.62, head_u=0.42, grille_u=0.38, grille_h=0.12,
                   body=[(2.05, 0.2), (2.2, 0.3), (2.2, 0.52), (1.1, 0.72), (0.5, 0.78), (-1.85, 0.82), (-2.22, 0.78),
                         (-2.22, 0.34), (-2.08, 0.2)],
                   cab=[(0.55, 0.72), (-0.2, 1.11), (-0.95, 1.11), (-1.75, 0.76)], Wc=1.56, taper=0.72, cbev=0.12,
                   door=(0.88, -0.56, 0.28, 0.68), extra=ex_sports),
    "limo": dict(show=0xF7F3EA, W=2.08, belt=1.0, seat="purple", interior=False, mirrors=False, grille=False, wheel=dict(seg=12), body=stretch(SED, 1.64), bumper="chrome",
                 cab=[(2.3, 0.95), (1.6, 1.5), (-2.4, 1.5), (-3.05, 0.95)], Wc=1.86, pillars=[0.6, -0.9],
                 door=(2.28, 1.15, 0.36, 0.9), extra=ex_limo),
    "monster": dict(bump_seg=1, show=0x7EF0C8, W=2.14, belt=2.15, seat="red", head_x=0.55, head_u=1.85, head_f=2.12, head_r=0.15,
                    body=[(2.0, 1.55), (2.12, 1.66), (2.12, 2.04), (1.98, 2.15), (-1.72, 2.15), (-1.85, 2.04), (-1.85, 1.66), (-1.72, 1.55)],
                    cab=[(0.75, 2.1), (0.3, 2.8), (-0.6, 2.8), (-0.85, 2.1)], Wc=1.8, taper=0.86, rs=True,
                    door=(0.5, -0.45, 1.62, 2.08), exhaust=(-0.5, -1.9, 1.62), wheel=dict(knobby=True, hub="lime", seg=14), flares=False, extra=ex_monster),
    "hatchback": dict(bump_seg=1, show=0x7EF0C8, W=1.86, belt=1.0, crease=0.5, seat="pink",
                      body=[(1.68, 0.27), (1.8, 0.38), (1.8, 0.84), (1.62, 0.96), (0.85, 1.0), (-1.72, 1.0), (-1.8, 0.92),
                            (-1.8, 0.38), (-1.68, 0.27)],
                      cab=[(0.85, 0.95), (0.12, 1.6), (-1.48, 1.6), (-1.74, 0.95)], Wc=1.68, pillars=[-0.42], taper=0.84,
                      door=(0.68, -0.4, 0.36, 0.9), extra=ex_hatchback),
    "muscle": dict(show=0xFF6B00, W=2.24, belt=1.0, crease=0.48, seat="ink", bump_w=2.1, bumper="chrome",
                   body=[(2.2, 0.27), (2.34, 0.4), (2.34, 0.88), (2.2, 0.97), (0.6, 1.0), (-1.7, 1.04), (-2.25, 1.02),
                         (-2.34, 0.9), (-2.34, 0.4), (-2.2, 0.27)],
                   cab=[(0.35, 0.95), (-0.25, 1.4), (-0.95, 1.4), (-2.0, 0.98)], Wc=1.84, taper=0.8,
                   door=(0.95, -0.4, 0.38, 0.92), wheel=dict(accent="mustard"), extra=ex_muscle),
    "van": dict(bump_seg=1, show=0x9B6BFF, W=2.18, belt=1.25, crease=0.66, seat="mustard",
                body=[(2.35, 0.34), (2.48, 0.48), (2.48, 1.1), (2.3, 1.22), (1.9, 1.25), (-2.45, 1.25), (-2.5, 1.15), (-2.5, 0.48), (-2.37, 0.34)],
                cab=[(1.95, 1.2), (1.35, 2.18), (-2.36, 2.18), (-2.46, 1.2)], Wc=2.06, taper=0.92, pillars=[0.75, -0.75],
                door=(1.1, 0.22, 0.48, 1.2), rear_door=(0.1, -1.05, 0.48, 1.2), wheel=dict(seg=14), extra=ex_van),
    "police": dict(show=0x1B0F2E, W=2.04, belt=1.0, seat="ink", grille=False, wheel=dict(seg=14), door_col="white", badge="mustard",
                   body=[(2.16, 0.27), (2.28, 0.38), (2.28, 0.86), (2.12, 0.97), (1.0, 1.0), (-1.6, 1.0), (-2.2, 0.96),
                         (-2.28, 0.84), (-2.28, 0.38), (-2.16, 0.27)],
                   cab=[(0.95, 0.95), (0.2, 1.5), (-0.88, 1.5), (-1.6, 0.95)], Wc=1.78, pillars=[-0.32],
                   door=(0.86, -0.3, 0.36, 0.9), extra=ex_police),
    "swat": dict(bump_seg=1, mirrors=False, show=0x2B3240, W=2.5, belt=1.65, seat="ink", crease=0.9, bumper="charcoal",
                 body=[(2.55, 0.38), (2.68, 0.55), (2.68, 1.5), (2.5, 1.62), (1.6, 1.66), (-2.45, 1.66), (-2.56, 1.55), (-2.56, 0.55), (-2.42, 0.38)],
                 cab=[(2.3, 1.6), (1.8, 2.38), (-2.42, 2.38), (-2.52, 1.6)], Wc=2.3, taper=0.92, pillars=[0.6, -1.0],
                 door=(1.12, 0.2, 0.62, 1.58), wheel=dict(seg=14), extra=ex_swat),
    "ambulance": dict(show=0xF7F3EA, W=2.3, belt=1.35, crease=0.7, seat="teal", interior=False,
                      body=[(2.7, 0.34), (2.84, 0.5), (2.84, 1.15), (2.65, 1.3), (1.9, 1.35), (-2.9, 1.35), (-2.98, 1.25),
                            (-2.98, 0.5), (-2.85, 0.34)],
                      cab=[(1.95, 1.3), (1.45, 2.1), (0.85, 2.1), (0.8, 1.3)], Wc=2.1, taper=0.92, rs=False,
                      door=(1.3, 0.62, 0.5, 1.3), extra=ex_ambulance),
    "bus": dict(show=0xFFC83D, W=2.6, belt=1.42, seat="red", interior=False, head_u=1.05,
                body=[(4.82, 0.42), (4.95, 0.58), (4.95, 1.3), (4.8, 1.42), (-4.8, 1.42), (-4.95, 1.3), (-4.95, 0.58), (-4.82, 0.42)],
                cab=[(4.92, 1.38), (4.7, 2.85), (-4.8, 2.85), (-4.92, 1.38)], Wc=2.5, taper=0.95, cbev=0.14,
                pillars=[3.0, 1.6, 0.2, -1.2, -2.6], door=(4.36, 3.9, 0.55, 1.36), extra=ex_bus),
    "truck": dict(show=0xFF3B3B, W=2.4, belt=1.9, crease=1.2, seat="tan", noarch=(-1.9,), interior=False,
                  body=[(3.3, 0.4), (3.45, 0.55), (3.45, 1.75), (3.3, 1.9), (1.45, 1.9), (1.45, 0.4)],
                  cab=[(3.4, 1.85), (3.2, 2.75), (1.5, 2.75), (1.5, 1.85)], Wc=2.3, taper=0.92, rs=False,
                  door=(3.0, 2.0, 1.12, 1.84), exhaust=(-0.5, -3.3, 0.8), extra=ex_truck),
    "armoredVan": dict(bump_seg=1, show=0x8A96A8, W=2.42, belt=1.45, crease=0.8, seat="ink", interior=False, siren_cols=("orange", "mustard"),
                       body=[(2.85, 0.37), (3.0, 0.52), (3.0, 1.25), (2.8, 1.38), (1.95, 1.45), (-2.85, 1.45), (-2.94, 1.35),
                             (-2.94, 0.52), (-2.8, 0.37)],
                       cab=[(2.0, 1.4), (1.55, 2.3), (1.0, 2.3), (1.0, 1.4)], Wc=2.2, taper=0.92, rs=False,
                       door=(1.26, 0.5, 0.55, 1.4), extra=ex_armoredVan),
    "tank": dict(show=0x6B7A3A, W=2.0, belt=1.4, arches=False, grille=False, head_f=2.86, head_r=0.12,
                 body=[(2.85, 0.75), (3.0, 1.0), (2.72, 1.4), (-2.75, 1.4), (-2.9, 1.2), (-2.85, 0.75)],
                 exhaust=(-0.6, -2.9, 1.2), wheel=dict(lite=True, tyre="charcoal", hub="grey"), tail_f=-2.88, stubs=False, extra=ex_tank),
    "lowrider": dict(show=0x9B6BFF, W=1.98, belt=0.84, seat="white", bumper="chrome",
                     body=[(2.45, 0.23), (2.58, 0.32), (2.58, 0.72), (2.4, 0.82), (1.0, 0.85), (-2.0, 0.87), (-2.5, 0.86),
                           (-2.6, 0.74), (-2.6, 0.32), (-2.45, 0.23)],
                     cab=[(0.75, 0.8), (0.05, 1.27), (-1.1, 1.27), (-1.7, 0.8)], Wc=1.8, pillars=[-0.55], taper=0.85,
                     door=(1.15, -0.55, 0.3, 0.76), wheel=dict(hub="mustard", accent="mustard", whitewall=True), extra=ex_lowrider),
    "beachBuggy": dict(show=0xFFC83D, W=1.66, belt=1.0, flares=False, grille=False, head_x=0.44, head_u=0.72, head_r=0.11,
                       body=[(1.75, 0.33), (1.92, 0.55), (1.6, 0.85), (0.55, 0.92), (0.35, 1.0), (-1.3, 1.0), (-1.75, 0.9),
                             (-1.97, 0.55), (-1.82, 0.33)],
                       wheel=dict(knobby=True, accent="orange", seg=14), tail_f=-1.81, extra=ex_beachBuggy),
}
