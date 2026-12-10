# "Toybox Neon" crew RV: a beat-up 1980s camper (~8.6 m). Front faces -Y (glTF +Z), door + awning on -X.
# Nodes: rv (body), door (pivot on its hinge), awning (pivot where it meets the wall), steering_wheel (pivot at
# the hub; its local Z in three is the column, rv-mesh.ts spins rotation.z), wheel_*, light_*, seat_* empties.
# Gated by lib.gate: nothing floats, nothing pokes through anything it should not.
# Modelled from bevelled primitives: two-tone paint and faded stripes are loop cuts + painted faces,
# wheel arches / windows / door opening / panel lines are boolean cut-ins, everything is unioned into
# one clean shell per node (lib.node).
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
from lib import *

begin()
W = 1.3                                   # half width of the living box
SPLIT, STRIPES = 1.35, ((1.47, 1.565, 0xD9B062), (1.63, 1.68, 0x8A5A3C))  # two-tone line, faded stripes
ARCH_Y = (-3.1, 2.5)


def wall_xf(axis, s, plane, a, z, off):
    """Point on a wall: axis 0 = side wall (x = s*plane, a = y), axis 1 = front/rear wall (y = s*plane, a = x)."""
    return (s * (plane + off), a, z) if axis == 0 else (a, s * (plane + off), z)


def wall_size(axis, thick, length, height):
    return (thick, length, height) if axis == 0 else (length, thick, height)


def wall_plate(axis, s, plane, a, z, length, height, color, off=0.006, depth=0.012, mat="toon"):
    rot = (0, 90 * s, 0) if axis == 0 else (-90 * s, 0, 0)
    w, h = (height, length) if axis == 0 else (length, height)
    return plate(w, h, wall_xf(axis, s, plane, a, z, off), color, rot=rot, mat=mat, depth=depth)


def window(target, axis, s, plane, a, z, length, height, curtain):
    """Framed window: ink frame + both cut by a glowing recess (lit interior), curtains, glass pane."""
    frame = box(wall_size(axis, 0.05, length + 0.14, height + 0.14), wall_xf(axis, s, plane, a, z, 0.005), "ink", bevel=0.0)
    cut([target, frame], box(wall_size(axis, 0.16, length, height), wall_xf(axis, s, plane, a, z, 0.0), "lamp", "glow", bevel=0.0))
    d = -1 if axis == 0 else 1
    return [frame,
            wall_plate(axis, s, plane, a - length * 0.36, z, length * 0.28, height, curtain, -0.06, 0.03),
            wall_plate(axis, s, plane, a + length * 0.36, z, length * 0.28, height, curtain, -0.06, 0.03),
            box(wall_size(axis, 0.012, length, height), wall_xf(axis, s, plane, a, z, -0.03), "glass", "glass", bevel=0.0)]


# --- shell: living box, over-cab bunk, cab, hood
living = box((2 * W, 6.2, 2.6), (0, 0.9, 1.85), "cream", bevel=0.22, seg=2)
overcab = box((2.5, 1.4, 1.05), (0, -2.78, 2.58), "cream", bevel=0.25, seg=2)
cab = box((2.4, 1.35, 1.5), (0, -2.85, 1.3), "cream", bevel=0.16, seg=2)
hood = box((2.2, 0.8, 0.85), (0, -3.78, 0.97), "orange", bevel=0.22, seg=2)
for p in (living, cab):  # loop cuts for the two-tone line and the stripes, then paint between them
    slice(p, 2, [SPLIT] + [v for a, b, _ in STRIPES for v in (a, b)])
    paint(p, "orange", lambda c, n: c.z < SPLIT)
for a, b, col in STRIPES:
    paint(living, col, lambda c, n, a=a, b=b: a < c.z < b and abs(n.z) < 0.5)
for y in ARCH_Y:
    cut([living, cab, hood], cyl(0.56, 3.2, (0, y, 0.45), "ink", seg=14, rot=(0, 90, 0)))
rusty = lambda c, n: abs(n.x) > 0.9 and c.z < 1.3 and math.sin(c.y * 13.0 + c.z * 7.0) > -0.3 and (
    any(math.hypot(c.y - y, c.z - 0.45) < 0.8 for y in ARCH_Y) or c.y > 3.5)
for p in (living, cab, hood):
    paint(p, "rust", rusty)

body = [living, overcab, cab, hood]
body += window(living, 0, 1, W, -1.0, 2.15, 1.2, 0.7, "pink") + window(living, 0, 1, W, 0.9, 2.15, 1.2, 0.7, "teal")
body += window(living, 0, 1, W, 2.9, 2.15, 1.0, 0.7, "mustard") + window(living, 0, -1, W, 0.4, 2.15, 1.0, 0.7, "pink")
body += window(living, 0, -1, W, 2.7, 2.15, 1.2, 0.7, "lilac") + window(living, 1, 1, 4.0, 0.0, 2.3, 1.1, 0.58, "teal")
body += window(overcab, 1, -1, 3.48, 0.0, 2.6, 1.1, 0.32, "salmon")
for sx in (1, -1):
    w = window(cab, 0, sx, 1.2, -2.95, 1.72, 0.85, 0.45, "ink")
    for p in w[1:3]:  # cab windows: no curtains
        bpy.data.objects.remove(p)
    body += [w[0], w[3]]
body += [box((2.06, 0.05, 0.6), (0, -3.53, 1.72), "ink", bevel=0.02)]
cut([cab, body[-1]], box((1.94, 0.16, 0.5), (0, -3.525, 1.72), "ink", bevel=0.0))
body.append(box((1.94, 0.012, 0.5), (0, -3.5, 1.72), "glass", "glass", bevel=0.0))  # windshield
# the cab behind the windscreen and side windows: a real cavity with a dashboard and gauges (driver sits behind it)
cut([cab], box((2.0, 0.6, 0.54), (0, -3.25, 1.72), "charcoal", bevel=0.0))  # no face coplanar with the windscreen cut
body += [box((1.96, 0.26, 0.18), (0, -3.35, 1.53), "charcoal", bevel=0.03),  # dash, behind the glass
         plate(0.16, 0.08, (0.55, -3.219, 1.575), "screen", rot=(-90, 0, 0), mat="glow"),
         plate(0.1, 0.07, (0.2, -3.219, 1.575), "neon_green", rot=(-90, 0, 0), mat="glow"),
         box((0.34, 0.1, 0.04), (-0.5, -3.33, 1.63), "pink", bevel=0.01, rot=(0, 0, 8))]  # a stray magazine
for sx in (1, -1):  # cab door panel lines
    cut([cab], box((0.06, 0.025, 1.3), (sx * 1.2, -2.38, 1.25), "ink", bevel=0.0))
DY0, DY1, DZ0, DZ1 = -1.75, -0.95, 0.62, 2.62
# doorway: a dark entry well behind the door (seen when it swings open) with a tread at floor height
cut([living], box((0.5, DY1 - DY0 + 0.04, DZ1 - DZ0 + 0.04), (-W + 0.21, (DY0 + DY1) / 2, (DZ0 + DZ1) / 2), "charcoal", bevel=0.0))
body.append(box((0.44, 0.78, 0.04), (-1.1, (DY0 + DY1) / 2, DZ0 - 0.02), "steel", bevel=0.005))

# --- front and rear
body += [box((1.2, 0.05, 0.42), (0, -4.17, 0.98), "charcoal", bevel=0.02),               # grille
         box((2.5, 0.22, 0.2), (0, -4.2, 0.62), "chrome", bevel=0.07, seg=2),             # bumpers
         box((2.6, 0.22, 0.2), (0, 4.04, 0.62), "chrome", bevel=0.07, seg=2),
         plate(0.42, 0.2, (0, -4.318, 0.62), "yellow"),
         text("Lucky Rover", 0.32, (W + 0.001, 1.0, 2.75), 0x8A5A3C, rot=(90, 0, 90), depth=0.012)]
for z in (0.9, 1.0, 1.1):
    body.append(box((1.1, 0.03, 0.03), (0, -4.2, z), "chrome", bevel=0.0))
for sx in (1, -1):
    body += [cyl(0.19, 0.04, (sx * 0.82, -4.185, 0.98), "chrome", seg=10, rot=(90, 0, 0)),
             box((0.1, 0.05, 0.1), (sx * 1.02, 4.0, 1.32), "orange", "glow", bevel=0.0),
             box((0.06, 0.05, 0.08), (sx * 1.0, 4.0, 3.0), "red", "glow", bevel=0.0),
             cyl(0.03, 0.4, (sx * 1.38, -3.3, 1.75), "charcoal", seg=5, rot=(0, 90, 0)),     # mirrors
             box((0.08, 0.16, 0.26), (sx * 1.6, -3.3, 1.75), "charcoal", bevel=0.03),
             box((0.04, 0.16, 0.05), (sx * 1.215, -2.6, 1.35), "chrome", bevel=0.0)]        # cab handles
for x in (-0.3, 0.0, 0.3):
    body.append(box((0.12, 0.05, 0.06), (x, -3.47, 3.0), "orange", "glow", bevel=0.0))
for x in (0.62, 1.02):  # ladder
    body += [box((0.05, 0.05, 2.6), (x, 4.16, 2.2), "steel", bevel=0.0),
             box((0.04, 0.16, 0.04), (x, 4.08, 1.2), "steel", bevel=0.0),
             box((0.04, 0.16, 0.04), (x, 4.08, 3.3), "steel", bevel=0.0)]
for i in range(5):
    body.append(box((0.42, 0.04, 0.04), (0.82, 4.16, 1.2 + i * 0.5), "steel", bevel=0.0))
body += [cyl(0.4, 0.26, (-0.55, 4.12, 1.4), "ink", seg=10, bevel=0.06, rot=(90, 0, 0)),   # spare + smiley cover
         cyl(0.37, 0.04, (-0.55, 4.27, 1.4), "mustard", seg=10, rot=(90, 0, 0)),
         plate(0.05, 0.08, (-0.65, 4.296, 1.5), "ink", rot=(-90, 0, 0)),
         plate(0.05, 0.08, (-0.45, 4.296, 1.5), "ink", rot=(-90, 0, 0)),
         plate(0.26, 0.05, (-0.55, 4.296, 1.3), "ink", rot=(-90, 0, 0)),
         plate(0.5, 0.14, (0.55, 4.156, 0.62), "white", rot=(-90, 0, 0)),
         plate(0.42, 0.04, (0.55, 4.16, 0.62), "red", rot=(-90, 0, 0)),
         plate(0.34, 0.3, (-0.9, 4.006, 3.05), "teal", rot=(-90, 0, 12)),
         plate(0.24, 0.24, (0.05, 4.006, 1.6), "pink", rot=(-90, 0, -8))]

# --- roof: rack, puffy striped mattress strapped down, bike on a tray, AC unit, taped-on dish
for x in (-0.95, 0.95):
    body.append(box((0.06, 4.0, 0.06), (x, 1.5, 3.42), "charcoal", bevel=0.0))
    for y in (-0.4, 3.4):
        body.append(box((0.06, 0.06, 0.3), (x, y, 3.27), "charcoal", bevel=0.0))
for y in (-0.4, 0.3, 1.5, 2.6, 3.4):  # cross bars a touch thinner: no coplanar faces where they meet the rails
    body.append(box((1.96, 0.05, 0.05), (0, y, 3.42), "charcoal", bevel=0.0))
mat_ = box((1.5, 2.0, 0.24), (0.1, 2.5, 3.56), "lilac", bevel=0.09, seg=2, rot=(0, 0, 5))
slice(mat_, 0, [-0.45 + 0.3 * i for i in range(5)])
paint(mat_, "white", lambda c, n: int((c.x + 1.05) / 0.3) % 2 == 0 and n.z > -0.5)
body += [mat_,
         box((1.6, 0.06, 0.3), (0.04, 1.9, 3.56), "tan", bevel=0.01, rot=(0, 0, 5)),
         box((1.6, 0.06, 0.3), (0.15, 3.1, 3.56), "tan", bevel=0.01, rot=(0, 0, 5))]
BZ, BX = 3.73, 0.15  # wheels sit in the tray
body.append(box((0.1, 1.8, 0.04), (BX, 0.4, 3.43), "grey", bevel=0.0))
for y in (-0.2, 1.0):
    body += [cyl(0.33, 0.05, (BX, y, BZ), "ink", seg=10, rot=(0, 90, 0)),
             cyl(0.06, 0.07, (BX, y, BZ), "steel", seg=6, rot=(0, 90, 0))]
for (y0, z0), (y1, z1) in (((-0.2, BZ), (0.45, BZ + 0.05)), ((0.45, BZ + 0.05), (1.0, BZ)),
                            ((0.45, BZ + 0.05), (0.55, BZ + 0.4)), ((0.0, BZ + 0.42), (0.55, BZ + 0.4)),
                            ((0.0, BZ + 0.42), (-0.2, BZ)), ((0.0, BZ + 0.42), (0.45, BZ + 0.05))):
    d = Vector((0, y1 - y0, z1 - z0))
    body.append(cyl(0.028, d.length + 0.04, (BX, (y0 + y1) / 2, (z0 + z1) / 2), "red", seg=4,
                    rot=(-math.degrees(math.atan2(d.y, d.z)), 0, 0)))
body += [box((0.08, 0.2, 0.06), (BX, 0.58, BZ + 0.44), "ink", bevel=0.02),
         cyl(0.02, 0.4, (BX, -0.0, BZ + 0.43), "charcoal", seg=5, rot=(0, 90, 0)),
         box((0.9, 0.75, 0.32), (0.35, -1.3, 3.3), "white", bevel=0.08, seg=2),
         plate(0.7, 0.55, (0.35, -1.3, 3.47), "grey", rot=(0, 0, 0))]
DB = Vector((-0.75, -1.45, 3.72))
ax = Euler([math.radians(a) for a in (55, 0, 35)]).to_matrix() @ Vector((0, 0, 1))
body += [cyl(0.035, 0.6, (-0.75, -1.45, 3.45), "grey", seg=6),
         box((0.3, 0.06, 0.02), (-0.75, -1.45, 3.155), "tape", bevel=0.0, rot=(0, 0, 40)),
         box((0.3, 0.06, 0.02), (-0.75, -1.45, 3.16), "tape", bevel=0.0, rot=(0, 0, -40)),
         box((0.09, 0.09, 0.12), (-0.75, -1.45, 3.66), "tape", bevel=0.0),
         lathe([(0, 0.0), (0.18, 0.03), (0.34, 0.12), (0.32, 0.135), (0.17, 0.05), (0, 0.025)], DB, "white",
               seg=6, rot=(55, 0, 35)),
         cyl(0.015, 0.38, DB + ax * 0.19, "grey", seg=4, rot=(55, 0, 35)),
         box((0.07, 0.07, 0.09), DB + ax * 0.38, "charcoal", bevel=0.01, rot=(55, 0, 35))]
# --- door side extras: porch light, fold-out step
body += [box((0.1, 0.14, 0.14), (-1.33, -0.72, 2.5), "chrome", bevel=0.02),
         box((0.04, 0.1, 0.1), (-1.38, -0.72, 2.5), "lamp", "glow", bevel=0.01),
         box((0.36, 0.72, 0.05), (-1.48, -1.35, 0.42), "steel", bevel=0.015),
         box((0.3, 0.72, 0.05), (-1.62, -1.35, 0.22), "steel", bevel=0.015)]
for y in (-1.7, -1.0):  # fold-out step: two side stringers bolted under the floor carry both treads
    body.append(prism([(0, 0.62), (0, 0.5), (-0.3, 0.17), (-0.48, 0.17), (-0.48, 0.27), (-0.2, 0.62)], 0.04,
                      (0, 0, 0), "grey", bevel=0.0))
    body[-1].data.transform(Matrix.Translation((-1.17, y, 0)) @ Matrix.Rotation(math.radians(90), 4, "Z"))
mend(node("rv", body), dissolve=1.0)

# --- the mismatched teal replacement door, hinged on its front edge
DX = -W - 0.005
door = box((0.05, DY1 - DY0, DZ1 - DZ0), (DX, (DY0 + DY1) / 2, (DZ0 + DZ1) / 2), "teal", bevel=0.02)
slice(door, 1, [-1.62, -1.22])
slice(door, 2, [0.85, 1.12])
paint(door, "darkteal", lambda c, n: n.x < -0.5 and -1.62 < c.y < -1.22 and 0.85 < c.z < 1.12)  # dent
dframe = box((0.03, 0.52, 0.58), (DX - 0.02, -1.35, 2.12), "ink", bevel=0.01)
cut([door, dframe], box((0.1, 0.4, 0.46), (DX - 0.05, -1.35, 2.12), "lamp", "glow", bevel=0.0))
dpl = lambda y, z, l, h, c, off: wall_plate(0, -1, W + 0.03, y, z, l, h, c, off)
node("door", [door, dframe, box((0.01, 0.4, 0.46), (DX - 0.012, -1.35, 2.12), "glass", "glass", bevel=0.0),
              box((0.06, 0.16, 0.05), (DX - 0.045, -1.05, 1.5), "chrome", bevel=0.015),
              dpl(-1.35, 1.75, 0.36, 0.14, "white", 0.006), dpl(-1.35, 1.75, 0.3, 0.04, "red", 0.009),
              cyl(0.07, 0.012, (DX - 0.026, -1.15, 1.3), "yellow", seg=10, rot=(0, 90, 0)),
              box((0.05, 0.14, 0.05), (DX + 0.045, -1.05, 1.5), "chrome", bevel=0.015)]  # inside handle
     + [cyl(0.028, 0.18, (DX - 0.03, DY0 - 0.012, z), "steel", seg=6) for z in (0.95, 2.3)],  # hinges
     pivot=(DX, DY0, DZ0))

# --- rolled-out awning: one striped canvas (loop cuts + paint), roller, valance, poles, fairy lights
AY0, AY1, AZ, OX, OZ = -2.0, 1.8, 2.88, -3.4, 2.5
N = 8
L = math.hypot(AZ - OZ, -W - OX)
canvas = box((L, AY1 - AY0, 0.03), ((OX - W) / 2, (AY0 + AY1) / 2, (AZ + OZ) / 2), "white", bevel=0.0,
             rot=(0, -math.degrees(math.atan2(AZ - OZ, -W - OX)), 0))
slice(canvas, 1, [AY0 + i * (AY1 - AY0) / N for i in range(1, N)])
paint(canvas, "teal", lambda c, n: int((c.y - AY0) / ((AY1 - AY0) / N)) % 2 == 1)
awn = [canvas,
       cyl(0.07, AY1 - AY0 + 0.1, (OX, (AY0 + AY1) / 2, OZ), "white", seg=8, rot=(90, 0, 0)),
       box((0.03, AY1 - AY0, 0.24), (OX - 0.02, (AY0 + AY1) / 2, OZ - 0.11), "teal", bevel=0.0),
       cyl(0.07, AY1 - AY0 + 0.15, (-W - 0.05, (AY0 + AY1) / 2, AZ), "grey", seg=8, rot=(90, 0, 0)),
       ]
for y in (AY0 + 0.1, AY1 - 0.1):
    awn.append(cyl(0.03, OZ, (OX + 0.05, y, OZ / 2), "grey", seg=6))
bulbs = ("lamp", "neon_pink", "neon_cyan", "neon_green", "mustard")
# string lights hang from the valance hem: a drooping wire between hooks, one bulb at each low point
hooks = [Vector((OX - 0.02, AY0 + 0.1 + j * (AY1 - AY0 - 0.2) / 7, OZ - 0.225)) for j in range(8)]
for i in range(7):
    low = (hooks[i] + hooks[i + 1]) / 2 - Vector((0, 0, 0.09))
    awn += [rod(hooks[i], low, 0.007, "ink", seg=3, over=0.004), rod(low, hooks[i + 1], 0.007, "ink", seg=3, over=0.004),
            ball(0.045, low - Vector((0, 0, 0.03)), bulbs[i % 5], "glow", seg=5, rings=3)]
node("awning", awn, pivot=(-W, (AY0 + AY1) / 2, AZ))
# --- drivable bits: wheels pivot at their hubs; lights the game switches; seats for the crew.
# Front is -Y, so the vehicle's left is +X (wheel_fl at +X).
for k, sx, y in (("fl", 1, -3.1), ("fr", -1, -3.1), ("rl", 1, 2.5), ("rr", -1, 2.5)):
    node("wheel_" + k, [cyl(0.45, 0.36, (sx * 1.1, y, 0.45), "ink", seg=8, bevel=0.08, rot=(0, 90, 0)),
                        cyl(0.22, 0.04, (sx * 1.28, y, 0.45), "chrome", seg=8, bevel=0.02, rot=(0, 90, 0)),
                        cyl(0.06, 0.04, (sx * 1.3, y, 0.45), "charcoal", seg=6, rot=(0, 90, 0))],
         pivot=(sx * 1.1, y, 0.45))
# steering wheel: modelled flat round its local Y axis (three local Z), tilted 50 deg so the column runs down into
# the dash; rv-mesh.ts turns rotation.z, i.e. about the column
ring = lathe([(0.16 + 0.022 * math.cos(math.radians(a)), 0.022 * math.sin(math.radians(a))) for a in range(45, 360, 90)],
             color="ink", seg=12, loop=True, rot=(90, 0, 0))
sw = [ring, cyl(0.045, 0.06, (0, 0, 0), "chrome", seg=6, rot=(90, 0, 0)), rod((0, 0, 0), (0, -0.2, 0), 0.025, "charcoal", seg=5),
      plate(0.05, 0.05, (0, 0.031, 0), "red", rot=(-90, 0, 0))]
for a in (90, 210, 330):  # three spokes from the hub into the rim
    c, s_ = math.cos(math.radians(a)), math.sin(math.radians(a))
    sw.append(rod((0.03 * c, 0, 0.03 * s_), (0.165 * c, 0, 0.165 * s_), 0.014, "charcoal", seg=4))
wheel = node("steering_wheel", sw)
wheel.location, wheel.rotation_euler = (0.55, -3.12, 1.72), (math.radians(50), 0, 0)
node("light_head", [cyl(0.15, 0.05, (sx * 0.82, -4.19, 0.98), "lamp", "glow", seg=10, rot=(90, 0, 0)) for sx in (1, -1)])
node("light_brake", [box((0.18, 0.05, 0.36), (sx * 1.02, 4.0, 1.05), "red", "glow", bevel=0.0) for sx in (1, -1)])
node("light_reverse", [box((0.12, 0.05, 0.12), (sx * 0.76, 4.0, 1.05), "white", "glow", bevel=0.0) for sx in (1, -1)])
for n, loc in (("seat_driver", (0.55, -2.75, 1.05)), ("seat_1", (-0.55, -2.75, 1.05)),
               ("seat_2", (0.8, -1.72, 1.08)), ("seat_3", (0.8, -0.38, 1.08))):
    empty(n, loc)
ON_BODY = ("door", "awning", "light_head", "light_brake", "light_reverse", "steering_wheel")
result = gate("rv", "rv", 8000, view=(-1.0, -1.15, 0.75), need=("rv", "door", "awning", "steering_wheel", "wheel_fl", "wheel_fr",
              "wheel_rl", "wheel_rr", "light_head", "light_brake", "light_reverse", "seat_driver", "seat_1", "seat_2", "seat_3"),
              attach={n: ("rv",) for n in ON_BODY}, ok=[(n, "rv") for n in ON_BODY], zoom=1.0)
