"""Shared bits for furniture/ and prop/ build scripts (ticket A4): legs, chairs, drawers, goods on shelves.
Same conventions as lib.py: metres, Blender Z up, front faces -Y (glTF +Z, the side that faces into the room),
origin at the ground centre of the piece's footprint. Interior pieces are scaled in game to their w x d footprint
(or a "size" empty at (w/2, -d/2, h)) and to h through a "top" empty when h is not the model's full height), so build them at the recipe's size."""
import math
import random

from mathutils import Matrix

from lib import *


def header(**kw):
    """Begin a model: empty scene; returns a seeded random for goods."""
    begin()
    return random.Random(kw.get("seed", 7))


def at(parts, loc=(0, 0, 0), rz=0.0):
    """Turn already-built parts about Z (degrees), then move them (their mesh data: primitives sit at the origin)."""
    m = Matrix.Translation(loc) @ Matrix.Rotation(math.radians(rz), 4, "Z")
    for p in parts:
        p.data.transform(m)
    return parts


def legs(w, d, z1, r=0.035, color="ink", inset=0.08, z0=0.0, seg=6, foot=None, y=0.0):
    """Four round legs under a w x d top from z0 up to z1 (+1 cm into the top); foot = bottom radius (tapered)."""
    return [cyl(foot or r, z1 - z0 + 0.01, (sx * (w / 2 - inset), y + sy * (d / 2 - inset), (z0 + z1 + 0.01) / 2), color,
                seg=seg, r2=r) for sx in (-1, 1) for sy in (-1, 1)]


def chair(color="teal", seat=0.45, wood="darkwood", width=0.44):
    """Toy dining chair at the origin facing -Y (its back at +Y), seat top at `seat`."""
    return [box((width, 0.42, 0.07), (0, 0, seat - 0.035), color, bevel=0.025),
            box((width - 0.02, 0.06, 0.44), (0, 0.19, seat + 0.19), color, bevel=0.025),
            *legs(width - 0.02, 0.4, seat - 0.06, r=0.022, color=wood, inset=0.04)]


def office_chair(color="navy", seat=0.47):
    """Swivel chair facing -Y: star feet, gas stem, padded seat and back."""
    p = [cyl(0.035, seat - 0.06, (0, 0, (seat - 0.06) / 2 + 0.03), "charcoal", seg=6),
         box((0.46, 0.44, 0.09), (0, 0, seat - 0.045), color, bevel=0.035),
         box((0.42, 0.08, 0.46), (0, 0.21, seat + 0.26), color, bevel=0.035),
         box((0.06, 0.05, 0.2), (0, 0.2, seat + 0.02), "charcoal", bevel=0.01)]
    for k in range(5):
        a = math.radians(90 + k * 72)
        p.append(box((0.05, 0.28, 0.04), (math.cos(a) * 0.12, math.sin(a) * 0.12, 0.035), "charcoal", bevel=0.0,
                     rot=(0, 0, k * 72)))
    return p


def drawers(body, front_y, x, w, z0, z1, n, color, knob="ink", depth=0.3, gap=0.03, out=-1, first=1, handle="bar"):
    """Cut n stacked drawer holes (top one first) into body's face at y = front_y (out = -1: the face looks at -Y)
    and make a drawer node per hole (box in the hole, a front plate 3 mm off the face, a handle), named
    drawer_<first..>, origin at its front centre: the drawer slides out along the face normal. Returns the nodes."""
    s = -out  # into the body
    h = (z1 - z0 - gap * (n + 1)) / n
    nodes = []
    for i in range(n):
        zc = z1 - gap - h / 2 - i * (h + gap)
        cut([body], box((w, depth + 0.02, h), (x, front_y + s * (depth / 2 - 0.01), zc), "ink", bevel=0.0))
        tray = box((w - 0.008, depth, h - 0.008), (x, front_y + s * (depth / 2 - 0.006), zc), "darkwood", bevel=0.0)
        plate = box((w + 0.03, 0.025, h + 0.024), (x, front_y - s * 0.0155, zc), color, bevel=0.008)
        if handle == "bar":
            grip = box((min(0.26, w * 0.4), 0.05, 0.035), (x, front_y - s * 0.045, zc), knob, bevel=0.012)
        else:
            grip = ball(0.032, (x, front_y - s * 0.045, zc), knob, seg=8, rings=5)
        nodes.append(node("drawer_%d" % (first + i), [tray, plate, grip], pivot=(x, front_y, zc)))
    return nodes


def goods(rnd, x0, x1, y, z, depth, colors=("red", "yellow", "teal", "pink", "blue", "lime", "orange", "paper"),
          hmin=0.14, hmax=0.3, wmin=0.08, wmax=0.17, cans=0.3):
    """A row of boxes and cans standing on a shelf top at height z (sunk 5 mm in), centred on y, from x0 to x1."""
    out, x = [], x0
    while True:
        w = rnd.uniform(wmin, wmax)
        if x + w > x1:
            return out
        h, c = rnd.uniform(hmin, hmax), rnd.choice(colors)
        if rnd.random() < cans:
            out.append(cyl(w / 2, h, (x + w / 2, y, z + h / 2 - 0.005), c, seg=6))
        else:
            out.append(box((w - 0.01, depth * rnd.uniform(0.6, 0.9), h), (x + w / 2, y, z + h / 2 - 0.005), c, bevel=0.0))
        x += w + rnd.uniform(0.005, 0.03)
