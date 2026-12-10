# Building kit (ticket A5): every town building is assembled at load from these pieces (src/world/town-kit.ts).
# Conventions (lib.py): metres, Blender Z up, a piece's outside faces -Y (glTF +Z).
#  - Facade pieces are one storey module, 3 m wide x 3.3 m tall: outer wall face on y = 0 spanning x -1.5..1.5, z 0..3.3,
#    the wall body 0.3 deep behind it (y 0..0.3). The game stretches them a little to fit each face and storey.
#  - Material "tint" = toon whose vertex colour is a shade; the game multiplies it by the building's colour per instance,
#    so one piece serves every building. "glass" panes are the windows the game lights at night (colour per window).
#  - Roofs (gable, hip) are unit footprints (walls at +-0.5) with a 1 m rise, scaled per building.
# Run inside Blender (through the MCP), all pieces or some:
#   g = {"__file__": r"D:/<repo>/assets-src/building/kit.py", "ONLY": ["win", "door"]}; exec(open(g["__file__"]).read(), g)
#   result = g["result"]
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
from lib import *

W, H, D = 3.0, 3.3, 0.3
BODY, BAND, REVEAL, LINTEL, KICK, SHUT, CORNER = 0xFFFFFF, 0xD6D6D6, 0x9E9E9E, 0xC4C4C4, 0x8C8C8C, 0x8A8A8A, 0xCFCFCF
BRICK, DOOR, GOLD = 0xA8483A, 0x6E3B22, 0xF2C230
WHITE = "white"


def tint(size, loc, shade=BODY):
    return box(size, loc, shade, "tint", bevel=0.0)


def wall(w=W, h=H, band=True):
    """Storey wall body; band = the proud string course at the top of the storey."""
    parts = [tint((w, D, h), (0, D / 2, h / 2))]
    if band:
        parts.append(tint((w, 0.09, 0.18), (0, -0.025, h - 0.09), BAND))
    return parts


def hole(ob, w, h, z0, depth, shade=REVEAL):
    """Cut a recessed opening into the wall body (reveal faces take a darker shade)."""
    cut([ob], box((w, depth + 0.1, h), (0, (depth - 0.1) / 2, z0 + h / 2), shade, "tint", bevel=0.0))


def glass(w, h, z0, y):
    """A window pane 5 mm in front of the recess back (y = recess depth)."""
    return box((w, 0.02, h), (0, y - 0.015, z0 + h / 2), 0xFFFFFF, "glass", bevel=0.0)


def matpaint(ob, mat, color, where):
    """Material + colour for the faces whose world centre passes where(c)."""
    idx, mw = MATS.index(mat), ob.matrix_world
    for p in ob.data.polygons:
        if where(mw @ p.center):
            p.material_index = idx
    paint(ob, color, lambda c, n: where(c))
    return ob


def hull(points, color, mat="toon"):
    bm = bmesh.new()
    for p in points:
        bm.verts.new(p)
    bmesh.ops.convex_hull(bm, input=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return lib._obj(bm, color, mat)


# ---------------------------------------------------------------- facade storeys
def p_win():
    s = wall()
    hole(s[0], 1.4, 1.7, 0.85, 0.16)
    return s + [glass(1.4, 1.7, 0.85, 0.16),
                box((0.08, 0.07, 1.74), (0, 0.115, 1.7), WHITE, bevel=0.0),       # mullion
                box((1.44, 0.07, 0.07), (0, 0.115, 2.15), WHITE, bevel=0.0),      # transom
                prism([(-0.04, 0.74), (0.14, 0.74), (0.18, 0.79), (0.18, 0.82), (0.0, 0.88), (-0.04, 0.88)], 1.75,
                      color=WHITE, bevel=0.0),                                      # chunky sloped sill
                tint((1.8, 0.11, 0.22), (0, -0.025, 2.66), LINTEL)]                # lintel


def p_win_house():
    s = wall(band=False)
    hole(s[0], 1.2, 1.4, 0.9, 0.12)
    flowers = [box((0.34, 0.16, 0.16), (x, -0.12, 0.97), c, bevel=0.0) for x, c in ((-0.42, "pink"), (0.0, "yellow"), (0.42, "lime"))]
    return s + [glass(1.2, 1.4, 0.9, 0.12),
                box((0.07, 0.06, 1.44), (0, 0.075, 1.6), WHITE, bevel=0.0),
                box((1.24, 0.06, 0.07), (0, 0.075, 1.65), WHITE, bevel=0.0),
                *[tint((0.42, 0.08, 1.4), (sx * 0.86, -0.02, 1.6), SHUT) for sx in (-1, 1)],
                box((1.5, 0.12, 0.14), (0, -0.03, 2.37), WHITE, bevel=0.0),        # head trim
                box((1.4, 0.26, 0.22), (0, -0.11, 0.79), "wood", bevel=0.0),       # flower box (the sill)
                *flowers]


def door_core(frame=True):
    s = wall(band=frame)
    hole(s[0], 1.3, 2.55, -0.05, 0.14)
    parts = s + [box((1.29, 0.05, 2.49), (0, 0.113, 1.245), DOOR, bevel=0.0),
                 *[plate(0.42, 0.8, (sx * 0.27, 0.08, z), 0x5A3020, depth=0.03) for sx in (-1, 1) for z in (0.75, 1.75)],
                 cyl(0.06, 0.1, (0.47, 0.06, 1.1), GOLD, seg=6, rot=(90, 0, 0)),
                 *[box((0.16, 0.08, 2.6), (sx * 0.73, -0.02, 1.3), WHITE, bevel=0.0) for sx in (-1, 1)],
                 box((1.62, 0.1, 0.18), (0, -0.03, 2.62), WHITE, bevel=0.0)]
    return parts


def p_door():
    return door_core() + [
        prism([(-0.02, 2.75), (0.62, 2.72), (0.62, 2.82), (-0.02, 2.98)], 1.9, color="charcoal", bevel=0.0),  # hood
        *[prism([(-0.02, 2.4), (0.5, 2.74), (-0.02, 2.74)], 0.06, loc=(sx * 0.85, 0, 0), color=WHITE, bevel=0.0) for sx in (-1, 1)],
        box((0.2, 0.06, 0.3), (1.05, -0.01, 2.0), "ink", bevel=0.0),
        box((0.16, 0.14, 0.22), (1.05, -0.09, 2.0), "lamp", "glow", bevel=0.0),
        box((1.9, 0.5, 0.16), (0, -0.23, 0.08), "grey", bevel=0.0)]                # step


def p_door_house():
    return door_core(frame=False)


def shopfront(door):
    s = wall(band=False)
    body = s[0]
    hole(body, 2.5, 2.0, 0.6, 0.12)
    if door:
        hole(body, 1.2, 2.45, -0.05, 0.12)
    ring = box((2.62, 0.06, 2.12), (0, -0.01, 1.6), "ink", bevel=0.0)
    cut([ring], box((2.5, 0.3, 2.0), (0, 0, 1.6), "ink", bevel=0.0))
    if door:
        cut([ring], box((1.2, 0.3, 2.5), (0, 0, 1.2), "ink", bevel=0.0))
    parts = s + [ring, tint((3.0, 0.12, 0.55), (0, -0.04, 3.025), LINTEL)]        # fascia (the sign band)
    if door:
        parts += [box((1.12, 0.02, 2.3), (0, 0.105, 1.15), 0xFFFFFF, "glass", bevel=0.0),
                  *[box((0.08, 0.05, 2.4), (sx * 0.56, 0.07, 1.2), "ink", bevel=0.0) for sx in (-1, 1)],
                  box((1.04, 0.04, 0.1), (0, 0.07, 2.35), "ink", bevel=0.0),
                  box((0.9, 0.05, 0.06), (0, 0.06, 1.05), GOLD, bevel=0.0),
                  *[box((0.65, 0.02, 2.0), (sx * 0.925, 0.105, 1.6), 0xFFFFFF, "glass", bevel=0.0) for sx in (-1, 1)],
                  *[tint((0.66, 0.06, 0.5), (sx * 0.97, -0.01, 0.3), KICK) for sx in (-1, 1)]]
    else:
        parts += [glass(2.5, 2.0, 0.6, 0.12),
                  box((0.07, 0.05, 2.04), (0, 0.075, 1.6), "ink", bevel=0.0),
                  tint((2.7, 0.06, 0.5), (0, -0.01, 0.3), KICK)]
    return parts


def p_shop():
    return shopfront(False)


def p_shopdoor():
    return shopfront(True)


def p_blank():
    return wall() + [tint((3.0, 0.07, 0.4), (0, -0.015, 0.2), KICK)]


def p_garage():
    s = wall()
    hole(s[0], 2.6, 2.4, -0.05, 0.1)
    return s + [*[box((2.6, 0.04, 0.565), (0, 0.08, 0.2875 + 0.5875 * i), WHITE, bevel=0.0) for i in range(4)],
                box((0.5, 0.05, 0.06), (0, 0.04, 0.6), "ink", bevel=0.0),
                *[box((0.14, 0.08, 2.45), (sx * 1.37, -0.02, 1.225), WHITE, bevel=0.0) for sx in (-1, 1)],
                box((2.88, 0.08, 0.14), (0, -0.02, 2.42), WHITE, bevel=0.0)]


def p_corner():
    """Pilaster on a building corner (origin on the corner line), one storey."""
    return [tint((0.5, 0.5, 3.3), (0, 0, 1.65), CORNER), tint((0.6, 0.6, 0.16), (0, 0, 3.22), BAND)]


def p_parapet_cap():
    """Corner block over the parapet."""
    return [tint((0.56, 0.56, 1.0), (0, 0, 0.5), CORNER), box((0.68, 0.68, 0.14), (0, 0, 1.07), WHITE, bevel=0.0)]


def p_parapet():
    return [tint((3.0, 0.3, 0.95), (0, 0.15, 0.475), 0xE0E0E0),
            prism([(-0.04, 0.0), (0.1, 0.0), (0.24, 0.12), (0.24, 0.26), (-0.04, 0.26)], 3.0, color=0xC4C4C4, mat="tint", bevel=0.0),
            box((3.0, 0.42, 0.12), (0, 0.15, 1.01), WHITE, bevel=0.0)]


# ---------------------------------------------------------------- attachments, roofs, roof gear
def p_awning():
    canvas = prism([(-0.03, 2.98), (1.35, 2.48), (1.35, 2.22), (1.29, 2.22), (1.29, 2.44), (-0.03, 2.9)], 3.0,
                   color=BODY, mat="tint", bevel=0.0)
    slice(canvas, 0, [-1.0, -0.5, 0.0, 0.5, 1.0])
    matpaint(canvas, "toon", "paper", lambda c: int((c.x + 1.5) // 0.5) % 2 == 1)
    rods = [rod((sx * 1.35, 0.0, 2.3), (sx * 1.35, -1.25, 2.47), r=0.025, color="ink", seg=4, over=0.02) for sx in (-1, 1)]
    return [canvas, *rods]


def p_porch():
    return [box((3.4, 1.7, 0.32), (0, -0.82, 0.16), "wood", bevel=0.0),
            box((1.5, 0.44, 0.16), (0, -1.86, 0.08), "grey", bevel=0.0),
            *[box((0.18, 0.18, 2.36), (sx * 1.52, -1.5, 1.5), WHITE, bevel=0.0) for sx in (-1, 1)],
            prism([(-0.03, 3.0), (1.85, 2.62), (1.85, 2.5), (-0.03, 2.88)], 3.6, color=BODY, mat="tint", bevel=0.0),
            *[box((0.07, 1.45, 0.07), (sx * 1.52, -0.75, z), WHITE, bevel=0.0) for sx in (-1, 1) for z in (0.55, 1.2)],
            *[box((0.05, 0.05, 0.62), (sx * 1.52, y, 0.87), WHITE, bevel=0.0) for sx in (-1, 1) for y in (-0.4, -0.75, -1.1)],
            box((0.22, 0.22, 0.16), (0, -0.9, 2.63), "lamp", "glow", bevel=0.0)]


def p_gable():
    """Unit gable roof: walls at +-0.5, eaves at -0.115 overhanging to +-0.56, ridge (along X) at 1."""
    return [prism([(0.5, 0.0), (0.0, 0.98), (-0.5, 0.0)], 1.0, color=WHITE, bevel=0.0),
            prism([(0.56, -0.115), (0.56, -0.055), (0.0, 1.02), (-0.56, -0.055), (-0.56, -0.115), (0.0, 0.96)], 1.12,
                  color=BODY, mat="tint", bevel=0.0),
            box((1.14, 0.1, 0.07), (0, 0, 1.01), "ink", bevel=0.0),
            *[box((1.12, 0.02, 0.07), (0, sy * 0.565, -0.09), WHITE, bevel=0.0) for sy in (-1, 1)]]


def p_hip():
    return [hull([(sx * 0.56, sy * 0.56, -0.1) for sx in (-1, 1) for sy in (-1, 1)] + [(sx * 0.22, 0, 1.0) for sx in (-1, 1)],
                 BODY, "tint"),
            box((0.48, 0.08, 0.07), (0, 0, 1.0), "ink", bevel=0.0)]


def p_chimney():
    return [box((0.8, 0.8, 3.4), (0, 0, 1.7), BRICK, bevel=0.0),
            box((0.95, 0.95, 0.16), (0, 0, 3.3), "charcoal", bevel=0.0),
            *[cyl(0.12, 0.4, (sx * 0.2, 0, 3.55), 0xC0582F, seg=6) for sx in (-1, 1)]]


def p_ac():
    return [*[box((1.5, 0.14, 0.1), (0, sy * 0.35, 0.05), "charcoal", bevel=0.0) for sy in (-1, 1)],
            box((1.3, 0.95, 0.85), (0, 0, 0.525), "steel", bevel=0.03),
            cyl(0.3, 0.05, (0.25, 0, 0.965), "ink", seg=10),
            cyl(0.08, 0.05, (0.25, 0, 1.0), "grey", seg=6),
            plate(0.5, 0.45, (-0.3, -0.48, 0.5), "charcoal", depth=0.02)]


def p_tank():
    return [*[box((0.14, 0.14, 1.92), (sx * 0.75, sy * 0.75, 0.96), "steel", bevel=0.0) for sx in (-1, 1) for sy in (-1, 1)],
            box((2.0, 2.0, 0.14), (0, 0, 1.97), "darkwood", bevel=0.0),
            cyl(0.95, 2.0, (0, 0, 3.04), "wood", seg=12),
            *[cyl(0.98, 0.08, (0, 0, z), "charcoal", seg=12) for z in (2.5, 3.55)],
            cyl(1.05, 0.7, (0, 0, 4.39), "darkwood", seg=12, r2=0.06)]


def p_fire_escape():
    """One storey of fire escape: platform at z 0 sticking out 1 m, stairs down to the platform a storey below."""
    treads = [box((0.22, 0.5, 0.03), (1.25 - 1.7 * t, -0.5, -3.23 * t), "ink", bevel=0.0) for t in (0.12, 0.24, 0.36, 0.48, 0.6, 0.72, 0.84)]
    return [box((2.6, 1.04, 0.07), (0, -0.5, 0.035), "ink", bevel=0.0),
            box((2.6, 0.05, 0.05), (0, -0.995, 1.0), "ink", bevel=0.0),
            *[box((0.05, 1.0, 0.05), (sx * 1.275, -0.52, 1.0), "ink", bevel=0.0) for sx in (-1, 1)],
            *[box((0.04, 0.04, 0.95), (x, -0.995, 0.54), "ink", bevel=0.0) for x in (-1.275, -0.64, 0.0, 0.64, 1.275)],
            *[rod((1.3, y, 0.02), (-0.45, y, -3.23), r=0.03, color="ink", seg=4, over=0.02) for y in (-0.25, -0.75)],
            rod((1.275, -0.8, 1.0), (-0.45, -0.8, -2.33), r=0.025, color="ink", seg=4),
            *treads,
            *[rod((sx * 1.1, 0.02, -0.7), (sx * 1.1, -0.9, 0.01), r=0.03, color="ink", seg=4, over=0.01) for sx in (-1, 1)]]


def p_fire_escape_lod():
    """Far LOD of fire_escape (town.ts draws it past ~50 m, also on the far box buildings): the platform, a rail bar on two
    posts and one sloped stair slab down to the platform below."""
    run, ang = math.hypot(1.75, 3.23) + 0.06, math.degrees(math.atan2(3.23, 1.75))
    return [box((2.6, 1.04, 0.07), (0, -0.5, 0.035), "ink", bevel=0.0),
            box((2.6, 0.05, 0.1), (0, -0.995, 0.97), "ink", bevel=0.0),
            *[box((0.05, 0.05, 0.98), (x, -0.995, 0.5), "ink", bevel=0.0) for x in (-1.275, 1.275)],
            box((run, 0.5, 0.05), (0.425, -0.5, -1.6), "ink", bevel=0.0, rot=(0, -ang, 0))]


def p_balcony():
    return [box((2.4, 0.97, 0.14), (0, -0.465, 0.07), WHITE, bevel=0.0),
            box((2.4, 0.05, 0.05), (0, -0.91, 1.0), "ink", bevel=0.0),
            *[box((0.05, 0.93, 0.05), (sx * 1.175, -0.46, 1.0), "ink", bevel=0.0) for sx in (-1, 1)],
            *[box((0.035, 0.035, 0.86), (x, -0.91, 0.57), "ink", bevel=0.0) for x in (-1.175, -0.78, -0.39, 0.0, 0.39, 0.78, 1.175)]]


def p_column():
    """Porch / bank column, 5.2 m (bank colliders r 0.35; mansions scale it to r 0.3)."""
    return [box((0.95, 0.95, 0.24), (0, 0, 0.12), "paper", bevel=0.0),
            cyl(0.44, 0.16, (0, 0, 0.32), "paper", seg=12),
            cyl(0.35, 4.3, (0, 0, 2.55), "paper", seg=12, r2=0.3),
            cyl(0.38, 0.14, (0, 0, 4.77), "paper", seg=12),
            box((0.9, 0.9, 0.36), (0, 0, 5.02), "paper", bevel=0.0)]


def p_portico():
    """Beam + pediment over a row of columns: x -0.5..0.5 (scaled to the porch width), y -1..0 (out from the wall)."""
    return [box((1.0, 1.02, 0.6), (0, -0.49, 0.3), "paper", bevel=0.0),
            box((1.02, 1.04, 0.12), (0, -0.5, 0.66), 0xE6DCC8, bevel=0.0),
            prism([(-0.5, 0.72), (0.5, 0.72), (0.0, 1.3)], 1.0, loc=(0, -0.5, 0), color="paper", bevel=0.0, rot=(0, 0, 90))]


# ---------------------------------------------------------------- special buildings
def p_rollup():
    """Warehouse loading door, 6 m wide x 6 m tall (two modules)."""
    s = [tint((6.0, D, 6.0), (0, D / 2, 3.0))]
    hole(s[0], 4.6, 4.55, -0.05, 0.14)
    return s + [box((4.58, 0.04, 4.48), (0, 0.118, 2.24), "steel", bevel=0.0),
                *[box((4.6, 0.03, 0.06), (0, 0.085, 0.3 + 0.55 * i), "grey", bevel=0.0) for i in range(8)],
                box((4.9, 0.3, 0.45), (0, -0.13, 4.72), "charcoal", bevel=0.0),
                *[box((0.2, 0.1, 4.5), (sx * 2.4, -0.03, 2.25), "yellow", bevel=0.0) for sx in (-1, 1)],
                box((5.96, 0.51, 0.06), (0, -0.245, 0.03), "grey", bevel=0.0),
                *[cyl(0.14, 0.9, (sx * 2.75, -0.3, 0.5), "yellow", seg=8) for sx in (-1, 1)],
                *[cyl(0.145, 0.12, (sx * 2.75, -0.3, 0.75), "ink", seg=8) for sx in (-1, 1)]]


def p_steeple():
    tower = box((3.0, 3.0, 8.0), (0, 0, 4.0), WHITE, bevel=0.0)
    cut([tower], box((1.2, 3.4, 1.8), (0, 0, 5.6), "charcoal", bevel=0.0))
    cut([tower], box((3.4, 1.2, 1.8), (0, 0, 5.6), "charcoal", bevel=0.0))
    heart = []
    for i in range(16):
        t = 2 * math.pi * i / 16
        x = 16 * math.sin(t) ** 3
        y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        heart.append((x * 0.05, y * 0.05 + 0.85))
    return [tower, box((3.3, 3.3, 0.3), (0, 0, 7.9), WHITE, bevel=0.0),
            box((3.3, 3.3, 0.3), (0, 0, 4.55), WHITE, bevel=0.0),
            cyl(2.26, 5.0, (0, 0, 10.5), BODY, "tint", seg=4, r2=0.05, rot=(0, 0, 45)),
            rod((0, 0, 12.85), (0, 0, 13.62), r=0.05, color=GOLD, seg=6),
            prism(heart, 0.16, loc=(0, 0, 13.58), color="neon_pink", mat="glow", bevel=0.0, rot=(0, 0, 90))]


def p_canopy():
    """Gas station canopy over four posts at (+-10, +-6) (the canopyPost colliders), 23 x 15, roof at 5.8 m."""
    return [box((23.0, 15.0, 0.8), (0, 0, 5.4), WHITE, bevel=0.0),
            box((23.2, 15.2, 0.3), (0, 0, 5.15), 0xFF6B00, "glow", bevel=0.0),
            *[box((8.0, 4.0, 0.04), (sx * 5.5, 0, 4.99), "lamp", "glow", bevel=0.0) for sx in (-1, 1)],
            *[cyl(0.3, 5.02, (sx * 10, sy * 6, 2.51), WHITE, seg=10) for sx in (-1, 1) for sy in (-1, 1)],
            *[box((0.9, 0.9, 0.2), (sx * 10, sy * 6, 0.1), "grey", bevel=0.0) for sx in (-1, 1) for sy in (-1, 1)]]


def p_trailer():
    """Trailer home on a 13 x 5 footprint: long side (door) faces -Y, a second door on the -X end."""
    win = lambda x, y: [box((1.36, 0.04, 0.96), (x, y, 2.2), WHITE, bevel=0.0),
                        box((1.2, 0.05, 0.8), (x, y + math.copysign(0.02, y), 2.2), 0xFFFFFF, "glass", bevel=0.0)]
    return [box((13.0, 4.6, 2.55), (0, 0, 1.825), BODY, "tint", bevel=0.35, seg=2),
            box((13.06, 4.66, 0.28), (0, 0, 1.5), "paper", bevel=0.0),
            box((12.9, 4.3, 0.56), (0, 0, 0.28), "charcoal", bevel=0.0),
            *win(-3.6, -2.31), *win(3.6, -2.31), *win(-3.0, 2.31), *win(3.0, 2.31),
            box((0.95, 0.06, 2.05), (0, -2.32, 1.625), WHITE, bevel=0.0),
            box((0.5, 0.05, 0.5), (0, -2.355, 2.15), 0xFFFFFF, "glass", bevel=0.0),
            cyl(0.05, 0.08, (0.32, -2.37, 1.5), GOLD, seg=6, rot=(90, 0, 0)),
            box((1.2, 0.8, 0.28), (0, -2.5, 0.32), "grey", bevel=0.0), box((1.2, 0.4, 0.18), (0, -2.8, 0.09), "grey", bevel=0.0),
            box((0.06, 0.95, 2.05), (-6.52, 0, 1.625), WHITE, bevel=0.0),
            box((0.8, 1.1, 0.18), (-6.75, 0, 0.37), "grey", bevel=0.0),
            *[box((12.4, 0.12, 0.08), (0, y, 3.12), "steel", bevel=0.0) for y in (-1.2, 0.0, 1.2)],
            box((1.0, 0.8, 0.45), (3.0, 0.6, 3.3), "steel", bevel=0.0),
            *[cyl(0.3, 1.0, (6.75, sy * 0.6, 0.95), WHITE, seg=8) for sy in (-1, 1)],
            box((1.7, 0.14, 0.12), (6.85, 0, 0.5), "ink", bevel=0.0)]


def p_cross():
    """Hospital lightbox, origin on the wall face at its centre."""
    return [box((3.0, 0.3, 3.0), (0, -0.25, 0), WHITE, bevel=0.06),
            box((2.2, 0.08, 0.7), (0, -0.42, 0), 0xE0203A, "glow", bevel=0.0),
            box((0.7, 0.08, 2.2), (0, -0.42, 0), 0xE0203A, "glow", bevel=0.0),
            *[rod((sx * 1.0, 0.03, 0), (sx * 1.0, -0.13, 0), r=0.06, color="charcoal", seg=6) for sx in (-1, 1)]]


def p_lightbar():
    return [*[box((0.12, 0.4, 0.42), (sx * 1.0, 0, 0.21), "charcoal", bevel=0.0) for sx in (-1, 1)],
            box((2.6, 0.5, 0.18), (0, 0, 0.5), "ink", bevel=0.0),
            box((1.0, 0.44, 0.3), (-0.65, 0, 0.74), 0xFF2040, "glow", bevel=0.06),
            box((1.0, 0.44, 0.3), (0.65, 0, 0.74), 0x2060FF, "glow", bevel=0.06)]


def p_forsale():
    """FOR SALE yard sign by a listed home (H1): the game hides it once the home is owned. Post at the origin."""
    return [box((0.1, 0.1, 1.7), (0, 0, 0.85), WHITE, bevel=0.0),
            box((0.95, 0.08, 0.08), (0.42, 0, 1.6), WHITE, bevel=0.0),
            *[rod((x, 0, 1.56), (x, 0, 1.4), r=0.012, color="steel", seg=4, over=0.01) for x in (0.2, 0.7)],
            box((0.8, 0.04, 0.56), (0.45, 0, 1.12), WHITE, bevel=0.0),
            box((0.8, 0.045, 0.12), (0.45, 0, 1.34), "red", bevel=0.0),
            text("FOR SALE", 0.15, (0.45, -0.025, 1.12), "red", depth=0.012)]


PIECES = {  # name: (builder, triangle budget)
    "win": (p_win, 160), "win_house": (p_win_house, 200), "door": (p_door, 320), "door_house": (p_door_house, 240),
    "shop": (p_shop, 160), "shopdoor": (p_shopdoor, 260), "blank": (p_blank, 60), "garage": (p_garage, 200),
    "corner": (p_corner, 40), "parapet_cap": (p_parapet_cap, 40), "parapet": (p_parapet, 60),
    "awning": (p_awning, 160), "porch": (p_porch, 400), "gable": (p_gable, 100), "hip": (p_hip, 40),
    "chimney": (p_chimney, 110), "ac": (p_ac, 220), "tank": (p_tank, 400), "fire_escape": (p_fire_escape, 700), "fire_escape_lod": (p_fire_escape_lod, 100),
    "balcony": (p_balcony, 220), "column": (p_column, 200), "portico": (p_portico, 60),
    "rollup": (p_rollup, 400), "steeple": (p_steeple, 300), "canopy": (p_canopy, 400), "trailer": (p_trailer, 1000),
    "cross": (p_cross, 160), "lightbar": (p_lightbar, 160), "forsale": (p_forsale, 700),
}


# Facade storeys are instanced thousands of times: their trims are joined to the wall body as touching shells instead
# of unioned into it, so the wall face stays one plain quad around the opening (half the triangles).
FACADE = {"win", "win_house", "door", "door_house", "shop", "shopdoor", "blank", "garage", "parapet", "rollup"}


def build(name):
    begin()
    fn, budget = PIECES[name]
    parts = fn()
    if name in FACADE:
        node(name, parts[:1], extra=parts[1:])
    else:
        mend(node(name, parts), dissolve=1.0)  # merge the flat splits the unions leave
    try:
        return gate("building", name, budget)
    except AssertionError as e:
        return {"name": name, "fails": str(e)}


ONLY = globals().get("ONLY") or list(PIECES)
result = [build(n) for n in ONLY]
if globals().get("SHEET"):
    sheet(list(PIECES), "A5_kit", per_row=4)
