# "Toybox Neon" Rover interior: the crew's cramped, cosy, messy hideout. Same origin and footprint as
# rv.py (front -Y, door on the -X wall at y -1.75..-0.95), so the game can swap it in at the door.
# Nodes: rv_interior (inward-facing shell + furniture), brew_station (glowing vat, pots, tubes),
# empties spawn_1..spawn_8 on the clear aisle (x -0.55..0.45 is kept free for 4 bean people).
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
from lib import *

begin()
IX, Y0, Y1, F, C = 1.22, -3.42, 3.92, 0.65, 3.05   # inner half width, front/rear wall, floor, ceiling


def wpl(sx, y, z, length, height, color, mat="toon"):
    """Panel on the inside of a side wall (sx=+1 for the +X wall), facing into the room."""
    return plate(height, length, (sx * (IX - 0.004), y, z), color, rot=(0, -90 * sx, 0), mat=mat)


def rpl(sy, x, z, length, height, color, mat="toon"):
    """Panel on the inside of the front (sy=-1) or rear (sy=+1) wall."""
    return plate(length, height, (x, sy * (abs(Y1 if sy > 0 else Y0) - 0.004), z), color, rot=(90 * sy, 0, 0), mat=mat)


def window(sx, y, z, length, height, curtain, wall=wpl):
    return [wall(sx, y, z, length, height, "screen", "glow"),
            wall(sx, y - length * 0.36, z, length * 0.28, height + 0.06, curtain),
            wall(sx, y + length * 0.36, z, length * 0.28, height + 0.06, curtain)]


# --- shell: one rounded box turned inside out; 80s wood panelling below, cream above, checker lino
shell = box((2 * IX, Y1 - Y0, C - F), (0, (Y0 + Y1) / 2, (F + C) / 2), "cream", bevel=0.12, seg=2)
slice(shell, 2, [1.45])
slice(shell, 0, [-IX + 0.4 * i for i in range(1, 7)])
slice(shell, 1, [Y0 + 0.4 * i for i in range(1, 19)])
paint(shell, "wood", lambda c, n: c.z < 1.45)
paint(shell, "cream", lambda c, n: c.z < F + 0.02 and int((c.x + 5) / 0.4 + (c.y + 5) / 0.4) % 2 == 0)
paint(shell, "teal", lambda c, n: c.z < F + 0.02 and int((c.x + 5) / 0.4 + (c.y + 5) / 0.4) % 2 == 1)
bm = bmesh.new(); bm.from_mesh(shell.data); bmesh.ops.reverse_faces(bm, faces=bm.faces); bm.to_mesh(shell.data); bm.free()

room = []
# windows where the exterior has them (sky glow + curtains), the door from inside, posters
room += window(1, -1.0, 2.15, 1.2, 0.7, "pink") + window(1, 0.9, 2.15, 1.2, 0.7, "teal") + window(1, 2.9, 2.15, 1.0, 0.7, "mustard")
room += window(-1, 0.4, 2.15, 1.0, 0.7, "pink") + window(-1, 2.7, 2.15, 1.2, 0.7, "lilac")
room += window(1, 0.0, 2.3, 1.1, 0.58, "teal", rpl) + window(-1, 0.0, 2.6, 1.1, 0.32, "salmon", rpl)
room += [rpl(-1, 0.0, 1.72, 1.94, 0.5, "screen", "glow"),
         wpl(1, -2.95, 1.72, 0.85, 0.45, "screen", "glow"), wpl(-1, -2.95, 1.72, 0.85, 0.45, "screen", "glow"),
         wpl(-1, -1.35, 1.62, 0.8, 2.0, "teal"), box((0.06, 0.16, 0.05), (-IX + 0.03, -1.05, 1.5), "chrome", bevel=0.0),
         wpl(-1, -0.25, 2.3, 0.5, 0.7, "pink"), wpl(-1, -0.25, 2.3, 0.3, 0.3, "yellow"),          # posters
         rpl(1, -0.8, 2.2, 0.55, 0.75, "purple"), rpl(1, -0.8, 2.3, 0.35, 0.12, "neon_cyan", "glow"),
         rpl(1, 0.85, 2.25, 0.45, 0.6, "orange"), rpl(1, 0.85, 2.15, 0.3, 0.3, "ink")]

# cab: two seats, dashboard, steering wheel, fuzzy dice; bunk over the cab
for sx in (1, -1):
    room += [box((0.55, 0.55, 0.4), (sx * 0.55, -2.75, F + 0.2), "brown", bevel=0.08, seg=2),
             box((0.55, 0.16, 0.75), (sx * 0.55, -2.42, F + 0.75), "brown", bevel=0.07, seg=2, rot=(-10, 0, 0))]
room += [box((2.4, 0.5, 0.5), (0, -3.2, 1.2), "charcoal", bevel=0.1, seg=2),
         cyl(0.035, 0.4, (0.55, -2.98, 1.45), "ink", seg=5, rot=(60, 0, 0)),
         lathe([(0.2 + 0.03 * math.cos(a), 0.03 * math.sin(a)) for a in (0, 2.1, 4.2)], (0.55, -2.83, 1.55), "ink",
               seg=10, rot=(60, 0, 0), loop=True),
         cyl(0.006, 0.25, (0, -3.2, 1.9), "ink", seg=3),
         box((0.11, 0.11, 0.11), (-0.05, -3.2, 1.75), "pink", bevel=0.03, rot=(20, 10, 0)),
         box((0.11, 0.11, 0.11), (0.07, -3.18, 1.72), "pink", bevel=0.03, rot=(-15, 30, 0)),
         box((2 * IX, 1.45, 0.1), (0, -2.68, 2.04), "wood", bevel=0.03),
         soft(box((2.2, 1.3, 0.2), (0, -2.72, 2.19), "lilac", bevel=0.06), 1, 0.5),
         soft(box((0.5, 0.3, 0.14), (0.6, -3.1, 2.34), "white", bevel=0.05), 1, 0.5),
         soft(box((1.1, 0.9, 0.08), (-0.35, -2.55, 2.3), "teal", bevel=0.03, rot=(0, 0, 12)), 1, 0.5)]
# booth on the +X wall: benches, table, laptop, pizza boxes
for y, back in ((-1.75, -1.97), (-0.35, -0.13)):
    room += [box((0.77, 0.45, 0.42), (0.835, y, F + 0.21), "orange", bevel=0.06, seg=2),
             box((0.77, 0.14, 0.6), (0.835, back, F + 0.7), "orange", bevel=0.05, seg=2)]
room += [box((0.75, 0.84, 0.06), (0.84, -1.05, 1.38), "wood", bevel=0.02),
         cyl(0.04, 0.72, (0.84, -1.05, F + 0.36), "steel", seg=6),
         box((0.22, 0.3, 0.02), (0.8, -1.05, 1.42), "grey", bevel=0.0),
         box((0.02, 0.3, 0.22), (0.92, -1.05, 1.53), "grey", bevel=0.0, rot=(0, -15, 0)),
         plate(0.18, 0.26, (0.905, -1.05, 1.53), "screen", rot=(0, -105, 0), mat="glow", depth=0.008),
         box((0.36, 0.36, 0.05), (1.0, -1.4, 1.435), "tan", bevel=0.0, rot=(0, 0, 10)),
         box((0.36, 0.36, 0.05), (0.98, -1.38, 1.485), "tan", bevel=0.0, rot=(0, 0, -6)),
         box((0.36, 0.36, 0.03), (0.75, -0.72, 1.425), "tan", bevel=0.0),
         box((0.36, 0.02, 0.34), (0.75, -0.55, 1.58), "tan", bevel=0.0, rot=(-12, 0, 0)),
         cyl(0.15, 0.02, (0.75, -0.72, 1.445), "mustard", seg=10)]
for dx, dy in ((0.05, 0.04), (-0.06, 0.02), (0.0, -0.07), (0.07, -0.05)):
    room.append(cyl(0.025, 0.01, (0.75 + dx, -0.72 + dy, 1.455), "red", seg=6))
# sofa bed on the +X wall + cork board with the city map and red string
room += [box((0.75, 1.2, 0.42), (0.84, 0.9, F + 0.21), "teal", bevel=0.08, seg=2),
         soft(box((0.6, 1.1, 0.16), (0.8, 0.9, F + 0.5), "teal", bevel=0.05), 1, 0.5),
         box((0.22, 1.2, 0.62), (1.1, 0.9, F + 0.62), "teal", bevel=0.08, seg=2),
         box((0.75, 0.16, 0.6), (0.84, 0.22, F + 0.32), "darkteal", bevel=0.06),
         box((0.75, 0.16, 0.6), (0.84, 1.58, F + 0.32), "darkteal", bevel=0.06),
         soft(box((0.14, 0.35, 0.3), (0.95, 0.5, F + 0.75), "pink", bevel=0.06, rot=(0, -15, 10)), 1, 0.5),
         box((0.04, 0.75, 0.6), (IX - 0.01, 1.95, 2.2), "tan", bevel=0.015),
         plate(0.5, 0.6, (IX - 0.035, 1.95, 2.2), "paper", rot=(0, -90, 0), depth=0.01)]
for y, z, l, h, c in ((1.8, 2.3, 0.18, 0.14, "green"), (2.1, 2.1, 0.08, 0.45, "blue"), (1.8, 2.05, 0.12, 0.1, "salmon")):
    room.append(plate(h, l, (IX - 0.04, y, z), c, rot=(0, -90, 0), depth=0.01))
pins = [(1.75, 2.38), (2.15, 2.3), (1.85, 2.0), (2.1, 2.05)]
for (y0, z0), (y1, z1) in zip(pins, pins[1:] + pins[:1]):
    d = Vector((0, y1 - y0, z1 - z0))
    room.append(cyl(0.004, d.length, (IX - 0.05, (y0 + y1) / 2, (z0 + z1) / 2), "red", seg=3,
                    rot=(-math.degrees(math.atan2(d.y, d.z)), 0, 0)))
room += [ball(0.015, (IX - 0.05, y, z), "red", seg=5, rings=3) for y, z in pins]
# kitchenette (now the brew station) + fridge with magnets on the -X wall
room += [box((0.6, 1.6, 0.86), (-0.92, 0.2, F + 0.43), "cream", bevel=0.03),
         box((0.64, 1.64, 0.05), (-0.92, 0.2, F + 0.885), "white", bevel=0.02),
         box((0.26, 1.4, 0.04), (-1.09, 0.2, 1.75), "wood", bevel=0.0)]
for i, c in enumerate(("neon_pink", "neon_green", "neon_cyan", "lamp", "neon_green")):
    room.append(cyl(0.035, 0.14, (-1.09, -0.35 + i * 0.27, 1.84), c, "glow", seg=6))
room += [box((0.65, 0.7, 1.7), (-0.88, 1.5, F + 0.85), "mint", bevel=0.06, seg=2),
         box((0.05, 0.05, 0.4), (-0.53, 1.75, 1.6), "chrome", bevel=0.0)]
cut([room[-2]], box((0.04, 0.72, 0.03), (-0.55, 1.5, 1.85), "ink", bevel=0.0))
for y, z, c in ((1.35, 1.95, "red"), (1.5, 2.15, "yellow"), (1.3, 1.5, "blue"), (1.6, 1.3, "pink"), (1.45, 2.3, "lime")):
    room.append(plate(0.07, 0.07, (-0.545, y, z), c, rot=(0, 90, 0), depth=0.01))
# rear: chunky CRT telly on a cabinet, goldfish bowl
room += [box((1.0, 0.45, 0.6), (0.1, 3.65, F + 0.3), "darkwood", bevel=0.03),
         box((0.75, 0.5, 0.55), (0.1, 3.62, F + 0.88), "charcoal", bevel=0.09, seg=2),
         plate(0.56, 0.4, (0.1, 3.36, F + 0.88), "screen", mat="glow"),
         cyl(0.008, 0.4, (-0.05, 3.7, F + 1.3), "steel", seg=3, rot=(0, -25, 0)),
         cyl(0.008, 0.4, (0.25, 3.7, F + 1.3), "steel", seg=3, rot=(0, 25, 0)),
         ball(0.18, (0.75, 3.6, F + 0.76), "glass", "glass", seg=10, rings=6),
         cyl(0.12, 0.03, (0.75, 3.6, F + 0.63), "blue", seg=8),
         ball(0.05, (0.75, 3.6, F + 0.78), "orange", seg=6, rings=4, scale=(1.4, 0.8, 1)),
         prism([(0.0, 0.0), (-0.05, 0.04), (-0.05, -0.04)], 0.012, (0.75 + 0.07, 3.6, F + 0.78), "orange", bevel=0.0,
               rot=(0, 0, 90))]
# fairy lights along both walls, a ceiling lamp
bulbs = ("lamp", "neon_pink", "neon_cyan", "neon_green", "mustard")
for sx in (1, -1):
    room.append(cyl(0.006, 5.9, (sx * (IX - 0.04), 0.9, 2.86), "ink", seg=3, rot=(90, 0, 0)))
    room += [ball(0.035, (sx * (IX - 0.04), -1.9 + i * 0.62, 2.86), bulbs[(i + (sx > 0)) % 5], "glow", seg=5, rings=3)
             for i in range(10)]
room.append(cyl(0.25, 0.05, (0, 1.0, C - 0.01), "lamp", "glow", seg=12))
node("rv_interior", room, extra=[shell])

# the brew station: big glowing vat, purple pot on the hob, tubes into a flask
brew = [lathe([(0, 0), (0.22, 0.0), (0.26, 0.05), (0.26, 0.36), (0.28, 0.4), (0.22, 0.4), (0.22, 0.1), (0, 0.1)],
              (-0.92, 0.55, F + 0.91), "steel", seg=12),
        cyl(0.22, 0.04, (-0.92, 0.55, F + 1.24), "neon_green", "glow", seg=12),
        lathe([(0, 0), (0.14, 0.0), (0.15, 0.18), (0.12, 0.18), (0.12, 0.04), (0, 0.04)], (-0.92, -0.25, F + 0.91), "charcoal",
              seg=10),
        cyl(0.12, 0.03, (-0.92, -0.25, F + 1.06), "purple", "glow", seg=10),
        box((0.08, 0.06, 0.03), (-0.92, -0.42, F + 1.04), "charcoal", bevel=0.0),
        lathe([(0, 0), (0.08, 0.02), (0.09, 0.1), (0.03, 0.18), (0.025, 0.26), (0, 0.26)], (-0.85, -0.65, F + 0.91), "glass",
              "glass", seg=8),
        cyl(0.075, 0.08, (-0.85, -0.65, F + 0.96), "neon_cyan", "glow", seg=8)]
pipe = [(-0.92, 0.55, F + 1.32), (-0.95, 0.55, F + 1.62), (-0.9, -0.1, F + 1.7), (-0.85, -0.65, F + 1.45), (-0.85, -0.65, F + 1.15)]
for a, b in zip(pipe, pipe[1:]):
    d = Vector(b) - Vector(a)
    q = d.to_track_quat("Z", "Y").to_euler()
    brew.append(cyl(0.02, d.length + 0.03, (Vector(a) + Vector(b)) / 2, "lime", seg=5,
                    rot=[math.degrees(v) for v in q]))
brew += [ball(r, (-0.92 + dx, 0.55 + dy, F + 1.27), "mint", "glow", seg=5, rings=3)
         for dx, dy, r in ((0.08, 0.05, 0.05), (-0.1, -0.06, 0.04), (0.02, -0.12, 0.03), (-0.05, 0.11, 0.035))]
node("brew_station", brew)
spawns = [(x, y) for y in (-1.35, -0.35, 0.65, 1.65) for x in (-0.3, 0.2)]
for i, (x, y) in enumerate(spawns):
    empty(f"spawn_{i + 1}", (x, y, F))
result = finish("rv", "rv_interior", view=(0.5, -0.8, 1.4),
                need=["rv_interior", "brew_station"] + [f"spawn_{i}" for i in range(1, 9)])
