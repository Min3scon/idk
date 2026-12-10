# "Toybox Neon" Rover interior (ticket A1b, for R2's room: drawn 1.35x, painted backdrop behind the glass).
# Same origin and footprint as rv.py: front -Y, side door on the -X wall at y -1.75..-0.95, floor F = RV_FLOOR.
# Every prop is its own node standing G off the floor/walls (touching, never through: lib.gate checks it), so the
# room camera can fade them one by one. Aisle x -0.7..0.6 is kept clear for 8 crew (gate `clear`), matching
# RV_ROOM / RV_ROOM_SOLIDS in shared/rv.ts.
# Nodes: rv_interior (walls, windows with frames/glass/blinds, posters, lamp), cab, steering_wheel (pivot at the hub,
# three local Z = column), bunk, booth, sofa, dresser, chalkboard, bed, tv, kitchen, brew_station, fridge, cabinet,
# cubby, door_inner, rug, string_lights; empties spawn_1..spawn_8 on the aisle.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
from lib import *

begin()
F, C = 0.62, 3.05                      # floor (= RV_FLOOR), ceiling
IX, Y0, Y1, T = 1.22, -3.42, 3.92, 0.08  # inner half width, front and rear wall, wall thickness
YM, ZM = (Y0 + Y1) / 2, (F + C) / 2
G = 0.003                              # gap between a prop and the floor/wall it stands on
WOOD_Z = 1.45                          # wood panelling below, cream above
AISLE = ((-0.7, -2.45, F + 0.02), (0.6, 3.3, F + 1.3))


def wx(sx, depth):
    """x centre of something `depth` deep standing against the sx (+1/-1) side wall."""
    return sx * (IX - G - depth / 2)


def floor_box(size, x, y, color, **kw):
    return box(size, (x, y, F + G + size[2] / 2), color, **kw)


def wall_pt(axis, s, a, z, off=0.0):
    """Point on the inner face of a wall (axis 0: side wall x = s*IX, a = y; axis 1: front/rear, a = x), off > 0
    into the wall, off < 0 into the room."""
    return (s * (IX + off), a, z) if axis == 0 else (a, (Y1 if s > 0 else Y0) + s * off, z)


def wsize(axis, thick, length, height):
    return (thick, length, height) if axis == 0 else (length, thick, height)


def face(axis, s):
    """plate() rotation so it faces into the room from that wall."""
    return (0, -90 * s, 0) if axis == 0 else (90 * s, 0, 0)


def inside(objs, lo, hi, what):
    for o in objs:
        for v in o.data.vertices:
            assert all(lo[k] - 1e-6 <= v.co[k] <= hi[k] + 1e-6 for k in range(3)), f"{what}: {o.name} pokes out at {tuple(v.co)}"
    return objs


# ---------------------------------------------------------------- shell: hollow walls, painted, windows cut through
shell = box((2 * (IX + T), Y1 - Y0 + 2 * T, C - F + 2 * T), (0, YM, ZM), "charcoal", bevel=0.0)
cut([shell], box((2 * IX, Y1 - Y0, C - F), (0, YM, ZM), "cream", bevel=0.0))  # crisp corners: furniture fits flush
slice(shell, 2, [WOOD_Z])
paint(shell, "wood", lambda c, n: F + 0.01 < c.z < WOOD_Z)
# checker lino: its own slab 1 mm over the floor (joined, not unioned) so the grid cuts don't run up the walls
lino = box((2 * IX - 0.002, Y1 - Y0 - 0.002, 0.02), (0, YM, F - 0.009), "cream", bevel=0.0)
slice(lino, 0, [-IX + 0.4 * i for i in range(1, 7)])
slice(lino, 1, [Y0 + 0.4 * i for i in range(1, 19)])
paint(lino, "teal", lambda c, n: int((c.x + 5) / 0.4 + (c.y + 5) / 0.4) % 2 == 1)

parts = []


def window(axis, s, a, z, L, H, blind=None, fcol="wood"):
    """Framed hole through the wall: frame ring proud of the wall, glass sheet in the middle of the frame, and
    optionally a roller blind pulled a third of the way down under a wooden pelmet."""
    fr = box(wsize(axis, 0.05, L + 0.12, H + 0.12), wall_pt(axis, s, a, z, -0.015), fcol, bevel=0.0)
    cut([shell, fr], box(wsize(axis, 3 * T, L, H), wall_pt(axis, s, a, z, T / 2), fcol, bevel=0.0))
    parts.extend([fr, box(wsize(axis, 0.008, L + 0.01, H + 0.01), wall_pt(axis, s, a, z, -0.015), "glass", "glass", bevel=0.0)])
    if blind:
        top, drop = z + H / 2, H * 0.3
        parts.extend([
            box(wsize(axis, 0.08, L + 0.16, 0.09), wall_pt(axis, s, a, top + 0.08, -0.02), "wood", bevel=0.0),
            box(wsize(axis, 0.015, L + 0.04, drop + 0.05), wall_pt(axis, s, a, top + 0.05 - (drop + 0.05) / 2, -0.05), blind, bevel=0.0)])
        p0 = Vector(wall_pt(axis, s, a + L * 0.35, top - drop + 0.01, -0.05))
        parts.extend([rod(p0, p0 - Vector((0, 0, 0.13)), 0.004, "ink", seg=3), ball(0.016, p0 - Vector((0, 0, 0.14)), blind, seg=5, rings=3)])


for a, L, col in ((-1.0, 1.2, "pink"), (0.9, 1.2, "teal"), (2.9, 1.0, "mustard")):
    window(0, 1, a, 2.15, L, 0.7, col)
for a, L, col in ((0.4, 1.0, "pink"), (2.7, 1.2, "lilac")):
    window(0, -1, a, 2.15, L, 0.7, col)
window(1, 1, 0.0, 2.3, 1.1, 0.58, "teal")          # rear
window(1, -1, 0.0, 2.6, 1.1, 0.32, "salmon")       # over the cab bunk
for s in (1, -1):
    window(0, s, -2.95, 1.72, 0.85, 0.45, fcol="ink")  # cab side windows
window(1, -1, 0.0, 1.72, 1.94, 0.5, fcol="ink")    # windscreen: the cab's closed front wall with real glass
# side door window: hole + glass here, its frame is on door_inner
DOOR_Y, DOOR_W, DOOR_WIN = -1.35, 0.8, (2.12, 0.4, 0.46)
cut([shell], box(wsize(0, 3 * T, DOOR_WIN[1], DOOR_WIN[2]), wall_pt(0, -1, DOOR_Y, DOOR_WIN[0], T / 2), "teal", bevel=0.0))
parts.append(box(wsize(0, 0.008, DOOR_WIN[1] + 0.01, DOOR_WIN[2] + 0.01), wall_pt(0, -1, DOOR_Y, DOOR_WIN[0], 0.01), "glass", "glass", bevel=0.0))
# posters (sunk into the wall), ceiling lamp, light switch
for axis, s, a, z, w, h, c1, c2 in ((1, 1, 0.92, 2.15, 0.3, 0.42, "purple", "neon_cyan"), (0, -1, -2.15, 2.15, 0.4, 0.5, "orange", "ink"),
                                    (1, 1, -0.92, 2.2, 0.32, 0.4, "pink", "yellow")):
    parts += [plate(h, w, wall_pt(axis, s, a, z, -0.004), c1, rot=face(axis, s)) if axis == 0 else
              plate(w, h, wall_pt(axis, s, a, z, -0.004), c1, rot=face(axis, s)),
              plate(h * 0.3, w * 0.6, wall_pt(axis, s, a, z + h * 0.15, -0.008), c2, rot=face(axis, s), mat="glow" if c2 == "neon_cyan" else "toon")
              if axis == 0 else plate(w * 0.6, h * 0.3, wall_pt(axis, s, a, z + h * 0.15, -0.008), c2, rot=face(axis, s),
                                       mat="glow" if c2 == "neon_cyan" else "toon")]
parts += [cyl(0.22, 0.05, (0, 0.6, C - 0.01), "lamp", "glow", seg=12), cyl(0.25, 0.03, (0, 0.6, C - 0.005), "chrome", seg=12),
          plate(0.1, 0.07, wall_pt(0, -1, -0.8, 1.75, -0.004), "white", rot=face(0, -1))]
room = node("rv_interior", [shell] + parts, extra=[lino])
# the room is only ever seen from inside: drop the outside of the walls (half the faces, and the dollhouse previews work)
bm = bmesh.new()
bm.from_mesh(room.data)
e = 0.012
bmesh.ops.delete(bm, geom=[f for f in bm.faces if not (-IX - e < f.calc_center_median().x < IX + e and Y0 - e < f.calc_center_median().y < Y1 + e
                                                     and F - e < f.calc_center_median().z < C + e)], context="FACES")
bm.to_mesh(room.data)
bm.free()
clean(room, recalc=False)

# ---------------------------------------------------------------- cab: dashboard, two seats, bobblehead; the wheel
DASH_TOP, DASH_BACK = 1.40, Y0 + G + 0.24
cab = [box((2 * (IX - G), 0.24, DASH_TOP - F - G), (0, Y0 + G + 0.12, (F + G + DASH_TOP) / 2), "charcoal", bevel=0.03),
       plate(0.16, 0.1, (0.55, DASH_BACK + 0.001, 1.28), "screen", rot=(-90, 0, 0), mat="glow"),
       plate(0.07, 0.07, (0.3, DASH_BACK + 0.001, 1.28), "neon_green", rot=(-90, 0, 0), mat="glow"),
       plate(0.36, 0.14, (-0.5, DASH_BACK + 0.001, 1.22), "steel", rot=(-90, 0, 0)),         # glovebox
       cyl(0.03, 0.06, (-0.3, Y0 + 0.12, DASH_TOP + 0.025), "yellow", seg=6),                  # bobblehead
       ball(0.045, (-0.3, Y0 + 0.12, DASH_TOP + 0.09), "pink", seg=6, rings=4)]
for sx in (1, -1):
    x = sx * 0.55
    cab += [floor_box((0.28, 0.28, 0.22), x, -2.88, "charcoal", bevel=0.0),
            box((0.5, 0.48, 0.2), (x, -2.88, F + G + 0.3), "brown", bevel=0.06),
            box((0.5, 0.13, 0.7), (x, -2.64, F + G + 0.72), "brown", bevel=0.06, seg=2, rot=(-10, 0, 0)),
            box((0.3, 0.1, 0.16), (x, -2.6, F + G + 1.14), "brown", bevel=0.04, rot=(-10, 0, 0))]
node("cab", cab)
ring = lathe([(0.17 + 0.022 * math.cos(math.radians(a)), 0.022 * math.sin(math.radians(a))) for a in range(45, 360, 90)],
             color="ink", seg=12, loop=True, rot=(90, 0, 0))
sw = [ring, cyl(0.05, 0.06, (0, 0, 0), "chrome", seg=6, rot=(90, 0, 0)), rod((0, 0, 0), (0, -0.28, 0), 0.026, "charcoal", seg=5),
      plate(0.05, 0.05, (0, 0.031, 0), "red", rot=(-90, 0, 0))]
for a in (90, 210, 330):
    c_, s_ = math.cos(math.radians(a)), math.sin(math.radians(a))
    sw.append(rod((0.03 * c_, 0, 0.03 * s_), (0.175 * c_, 0, 0.175 * s_), 0.015, "charcoal", seg=5))
wheel = node("steering_wheel", sw)
wheel.location, wheel.rotation_euler = (0.55, -3.03, 1.58), (math.radians(50), 0, 0)

# ---------------------------------------------------------------- over-cab bunk with mattress, pillow, duvet, teddy, dice
BY1 = -2.5
bunk = [box((2 * (IX - G), BY1 - Y0 - G, 0.1), (0, (Y0 + G + BY1) / 2, 2.11), "wood", bevel=0.02),
        box((1.6, 0.04, 0.16), (0.2, BY1 - 0.02, 2.2), "darkwood", bevel=0.01),
        box((2.3, 0.84, 0.16), (0, -2.955, 2.235), "lilac", bevel=0.05),
        box((0.45, 0.32, 0.12), (0.8, -3.0, 2.37), "white", bevel=0.05),
        box((1.2, 0.76, 0.06), (-0.35, -2.95, 2.33), "teal", bevel=0.025, rot=(0, 0, 4)),
        ball(0.09, (-0.95, -3.15, 2.4), "tan", seg=6, rings=4), ball(0.065, (-0.95, -3.15, 2.53), "tan", seg=6, rings=4),
        ball(0.025, (-1.0, -3.15, 2.585), "brown", seg=5, rings=3), ball(0.025, (-0.9, -3.15, 2.585), "brown", seg=5, rings=3),
        rod((0.35, -2.56, 2.065), (0.35, -2.56, 1.98), 0.004, "ink", seg=3),
        box((0.07, 0.07, 0.07), (0.33, -2.56, 1.95), "pink", bevel=0.0, rot=(15, 10, 0)),
        box((0.07, 0.07, 0.07), (0.38, -2.565, 1.94), "pink", bevel=0.0, rot=(-10, 30, 0))]
node("bunk", bunk)

# ---------------------------------------------------------------- +X: booth, sofa, dresser + chalkboard, bed
booth = []
for y0, y1, yb in ((-2.35, -1.93, -2.29), (-0.75, -0.33, -0.39)):
    xb = wx(1, 0.58)
    booth += [floor_box((0.58, y1 - y0, 0.42), xb, (y0 + y1) / 2, "orange", bevel=0.05),
              box((0.5, y1 - y0 - 0.06, 0.08), (xb, (y0 + y1) / 2, F + G + 0.44), "mustard", bevel=0.03),
              box((0.58, 0.12, 0.55), (xb, yb, F + G + 0.42 + 0.27), "orange", bevel=0.04)]
TX, TY, TZ = wx(1, 0.56), -1.34, F + 0.75
booth += [box((0.56, 0.86, 0.05), (TX, TY, TZ), "wood", bevel=0.015), cyl(0.04, TZ - F - G, (TX - 0.05, TY, (F + G + TZ) / 2), "steel", seg=6),
          cyl(0.16, 0.02, (TX - 0.05, TY, F + G + 0.01), "steel", seg=8)]
top = TZ + 0.025
items = [box((0.24, 0.32, 0.02), (TX - 0.02, TY + 0.12, top + 0.008), "grey", bevel=0.0),                  # laptop
         box((0.02, 0.32, 0.22), (TX + 0.1, TY + 0.12, top + 0.11), "grey", bevel=0.0, rot=(0, -15, 0)),
         plate(0.17, 0.27, (TX + 0.083, TY + 0.12, top + 0.115), "screen", rot=(0, -105, 0), mat="glow", depth=0.006),
         box((0.34, 0.34, 0.05), (TX + 0.0, TY - 0.2, top + 0.022), "tan", bevel=0.0, rot=(0, 0, 8)),        # pizza boxes
         box((0.32, 0.32, 0.04), (TX - 0.01, TY - 0.21, top + 0.064), "tan", bevel=0.0, rot=(0, 0, -5)),
         cyl(0.04, 0.09, (TX - 0.18, TY + 0.33, top + 0.042), "red", seg=8),                                     # mug
         lathe([(0.02, -0.006), (0.032, -0.006), (0.032, 0.006), (0.02, 0.006)], (TX - 0.18, TY + 0.37, top + 0.045), "red",
               seg=6, loop=True, rot=(90, 0, 90))]
booth += inside(items, (TX - 0.28, TY - 0.43, top - 0.01), (TX + 0.28, TY + 0.43, top + 0.3), "table")
node("booth", booth)
SX = wx(1, 0.58)
sofa = [floor_box((0.58, 1.62, 0.34), SX, 0.64, "teal", bevel=0.06),
        box((0.18, 1.62, 0.5), (IX - G - 0.09, 0.64, F + G + 0.34 + 0.24), "teal", bevel=0.06)]
for y in (0.24, 1.04):
    sofa.append(box((0.42, 0.78, 0.12), (SX - 0.07, y, F + G + 0.39), "darkteal", bevel=0.04))
for y in (-0.11, 1.39):
    sofa.append(floor_box((0.58, 0.12, 0.56), SX, y, "darkteal", bevel=0.05))
sofa += [box((0.12, 0.3, 0.28), (IX - G - 0.25, 0.4, F + G + 0.6), "pink", bevel=0.05, rot=(0, -12, 8)),
         box((0.4, 0.5, 0.04), (SX - 0.04, 1.08, F + G + 0.465), "mustard", bevel=0.015, rot=(0, 0, -10))]
node("sofa", sofa)
DXC = wx(1, 0.45)
dresser = [floor_box((0.45, 0.7, 0.78), DXC, 1.96, "darkwood", bevel=0.03)]
slice(dresser[0], 2, [F + 0.28, F + 0.53])
paint(dresser[0], "wood", lambda c, n: n.x < -0.5 and (F + 0.3 < c.z < F + 0.51 or F + 0.55 < c.z < F + 0.76 or F + 0.05 < c.z < F + 0.26))
for z in (F + 0.15, F + 0.4, F + 0.65):
    dresser.append(ball(0.025, (DXC - 0.225, 1.96, z), "mustard", seg=6, rings=4))
DT = F + G + 0.78
bowl = lathe([(0.0, 0.0), (0.09, 0.0), (0.14, 0.08), (0.13, 0.19), (0.09, 0.22), (0.085, 0.215), (0.125, 0.185), (0.13, 0.08),
              (0.085, 0.01), (0.0, 0.01)], (DXC - 0.02, 1.85, DT + G), "glass", "glass", seg=10)
water = lathe([(0, 0.0), (0.085, 0.0), (0.122, 0.08), (0.118, 0.14), (0, 0.14)], (DXC - 0.02, 1.85, DT + G + 0.011), "blue", seg=10)
fish = [ball(0.04, (DXC - 0.02, 1.85, DT + 0.17), "orange", seg=8, rings=5, scale=(1.4, 0.8, 1), rot=(0, -25, 0)),
        prism([(0.0, 0.0), (-0.05, 0.035), (-0.05, -0.035)], 0.01, (DXC + 0.035, 1.85, DT + 0.15), "orange", bevel=0.0, rot=(0, -25, 90))]
dresser += [bowl, water] + fish + [cyl(0.05, 0.12, (DXC + 0.05, 2.15, DT + 0.06), "pink", seg=8), ball(0.08, (DXC + 0.05, 2.15, DT + 0.19), "lamp", "glow", seg=6, rings=4)]
node("dresser", dresser)
# the heist board: chalk map of town with the target (THE HOUSE), polaroids pinned up, red string between the pins
CB_Y, CB_Z, CB_W, CB_H = 1.95, 2.15, 0.72, 0.8
CB_FACE = IX - G - 0.045
board = [box((0.04, CB_W, CB_H), (IX - G - 0.02, CB_Y, CB_Z), "darkwood", bevel=0.012),
         box((0.042, CB_W - 0.08, CB_H - 0.08), (IX - G - 0.024, CB_Y, CB_Z), 0x2E4A3A, bevel=0.0),
         box((0.07, CB_W - 0.04, 0.025), (IX - G - 0.035, CB_Y, CB_Z - CB_H / 2 + 0.02), "darkwood", bevel=0.006)]
pp = lambda y, z, w, h, c, d=0.006, m="toon": plate(h, w, (CB_FACE - d + 0.004, y, z), c, rot=(0, -90, 0), mat=m, depth=d)  # noqa: E731
deco = [pp(1.82, 2.27, 0.3, 0.3, "paper"), pp(1.78, 2.3, 0.05, 0.08, "teal", 0.009), pp(1.88, 2.2, 0.1, 0.05, "salmon", 0.009),
        pp(1.75, 2.18, 0.04, 0.12, "lilac", 0.009), pp(1.9, 2.33, 0.03, 0.03, "red", 0.011),
        box((0.01, 0.09, 0.012), (CB_FACE - 0.003, 1.86, 2.27), "white", bevel=0.0, rot=(45, 0, 0)),     # chalk X marks the target
        box((0.01, 0.09, 0.012), (CB_FACE - 0.003, 1.86, 2.27), "white", bevel=0.0, rot=(-45, 0, 0)),
        pp(2.12, 2.25, 0.13, 0.15, "white"), pp(2.12, 2.26, 0.1, 0.1, "purple", 0.009),
        pp(2.14, 1.98, 0.13, 0.15, "white"), pp(2.14, 1.99, 0.1, 0.1, "mustard", 0.009),
        pp(1.8, 1.96, 0.13, 0.15, "white"), pp(1.8, 1.97, 0.1, 0.1, "green", 0.009),
        pp(1.98, 1.86, 0.08, 0.08, "blue", 0.009)]                                     # Jack's blue note: on the board
pins = [(1.9, 2.33), (2.12, 2.31), (2.14, 2.04), (1.8, 2.02)]
for (y0, z0), (y1, z1) in zip(pins, pins[1:] + pins[:1]):
    deco.append(rod((CB_FACE - 0.008, y0, z0), (CB_FACE - 0.008, y1, z1), 0.003, "red", seg=3))
deco += [ball(0.012, (CB_FACE - 0.008, y, z), "red", seg=5, rings=3) for y, z in pins]
deco += [box((0.012, 0.06, 0.012), (IX - G - 0.05, CB_Y + dy, CB_Z - CB_H / 2 + 0.04), c, bevel=0.0) for dy, c in ((-0.1, "white"), (0.05, "pink"))]
board += inside(deco, (CB_FACE - 0.03, CB_Y - CB_W / 2 + 0.03, CB_Z - CB_H / 2 + 0.02), (IX, CB_Y + CB_W / 2 - 0.03, CB_Z + CB_H / 2 - 0.03), "chalkboard")
node("chalkboard", board)
BDX = wx(1, 0.6)
bed = [floor_box((0.6, 1.42, 0.32), BDX, Y1 - G - 0.71, "darkwood", bevel=0.03),
       box((0.56, 1.36, 0.15), (BDX, Y1 - G - 0.71, F + G + 0.39), "white", bevel=0.05),
       box((0.44, 0.3, 0.11), (BDX, Y1 - 0.24, F + G + 0.5), "paper", bevel=0.04),
       box((0.54, 0.8, 0.05), (BDX + 0.01, Y1 - 1.0, F + G + 0.47), "salmon", bevel=0.02, rot=(0, 0, 2))]
node("bed", bed)

# ---------------------------------------------------------------- rear: telly on a cabinet, tapes
TVY = Y1 - G - 0.21
tv = [floor_box((0.9, 0.42, 0.55), 0, TVY, "darkwood", bevel=0.03),
      box((0.62, 0.42, 0.48), (-0.08, TVY, F + G + 0.55 + 0.235), "charcoal", bevel=0.08),
      plate(0.48, 0.34, (-0.08, TVY - 0.211, F + G + 0.8), "screen", mat="glow"),
      rod((-0.12, TVY + 0.05, F + G + 1.02), (-0.3, TVY + 0.1, F + G + 1.26), 0.007, "steel", seg=4),
      rod((-0.04, TVY + 0.05, F + G + 1.02), (0.14, TVY + 0.1, F + G + 1.26), 0.007, "steel", seg=4)]
tv += [box((0.1, 0.2, 0.035), (0.34, TVY - 0.02, F + G + 0.55 + 0.016 + 0.035 * i), c, bevel=0.0, rot=(0, 0, 4 * i))
       for i, c in enumerate(("ink", "red", "ink"))]
node("tv", tv)

# ---------------------------------------------------------------- -X: kitchen counter + the brew station (hero), fridge, cabinet, cubby
KX = wx(-1, 0.5)
kitchen = [floor_box((0.5, 1.8, 0.88), KX, 0.05, "cream", bevel=0.02),
           box((0.51, 1.84, 0.05), (wx(-1, 0.51), 0.05, F + G + 0.9), "white", bevel=0.015)]
for y in (-0.55, 0.05, 0.65):
    kitchen += [plate(0.7, 0.54, (KX + 0.252, y, F + G + 0.43), "mustard", rot=(0, 90, 0), depth=0.008),
                box((0.016, 0.12, 0.025), (KX + 0.256, y, F + G + 0.7), "chrome", bevel=0.0)]
SHZ = 2.08
kitchen += [box((0.18, 0.55, 0.035), (wx(-1, 0.18), -0.53, SHZ), "wood", bevel=0.008)]
for y in (-0.72, -0.34):
    kitchen.append(prism([(0.0, 0.0), (0.0, -0.12), (-0.12, 0.0)], 0.03, (0, 0, 0), "wood", bevel=0.0))
    kitchen[-1].data.transform(Matrix.Translation((-IX + G, y, SHZ - 0.017)) @ Matrix.Rotation(math.radians(-90), 4, "Z"))
for i, (y, c) in enumerate(((-0.7, "lime"), (-0.58, "neon_pink"), (-0.46, "mustard"), (-0.34, "neon_cyan"))):
    kitchen += [cyl(0.04, 0.11, (wx(-1, 0.18), y, SHZ + 0.0175 + 0.057), c, "glow" if "neon" in c else "toon", seg=6),
                cyl(0.044, 0.02, (wx(-1, 0.18), y, SHZ + 0.0175 + 0.12), "wood", seg=6)]
node("kitchen", kitchen)
WT = F + G + 0.925                        # worktop
BX = -0.97
brew = [lathe([(0, 0), (0.18, 0.0), (0.2, 0.04), (0.2, 0.36), (0.22, 0.4), (0.18, 0.4), (0.18, 0.31), (0, 0.31)],  # brew fills it: no hidden pocket
              (BX, 0.5, WT + G), "steel", seg=10),
        cyl(0.185, 0.04, (BX, 0.5, WT + G + 0.32), "neon_green", "glow", seg=10),
        box((0.3, 0.3, 0.02), (BX, -0.3, WT + G + 0.01), "charcoal", bevel=0.004),
        lathe([(0, 0), (0.13, 0.0), (0.14, 0.16), (0.11, 0.16), (0.11, 0.12), (0, 0.12)], (BX, -0.3, WT + G + 0.019), "charcoal", seg=10),
        cyl(0.115, 0.03, (BX, -0.3, WT + G + 0.15), "purple", "glow", seg=10),
        box((0.06, 0.12, 0.025), (BX, -0.47, WT + G + 0.135), "charcoal", bevel=0.0),
        lathe([(0, 0), (0.08, 0.02), (0.09, 0.1), (0.03, 0.18), (0.025, 0.26), (0, 0.26)], (BX + 0.05, -0.72, WT + G), "glass", "glass", seg=8),
        cyl(0.075, 0.06, (BX + 0.05, -0.72, WT + G + 0.04), "neon_cyan", "glow", seg=8)]
pipe = [(BX, 0.5, WT + 0.36), (BX + 0.05, 0.5, WT + 0.55), (BX + 0.05, -0.1, WT + 0.6), (BX + 0.05, -0.72, WT + 0.42), (BX + 0.05, -0.72, WT + 0.22)]
for a, b in zip(pipe, pipe[1:]):
    brew += [rod(a, b, 0.02, "lime", seg=5), ball(0.026, b, "lime", seg=5, rings=3)]
brew += [ball(r, (BX + dx, 0.5 + dy, WT + G + 0.37), "mint", "glow", seg=5, rings=3)
         for dx, dy, r in ((0.08, 0.05, 0.045), (-0.09, -0.06, 0.035), (0.02, -0.11, 0.03), (-0.05, 0.1, 0.03))]
node("brew_station", brew[:8], extra=brew[8:], smooth_angle=75)  # pipes, joints, bubbles joined onto the unioned vat/pot/flask
FX = wx(-1, 0.48)
fridge = floor_box((0.48, 0.64, 1.72), FX, 1.45, "mint", bevel=0.06)
cut([fridge], box((0.04, 0.7, 0.02), (FX + 0.24, 1.45, F + 1.2), "ink", bevel=0.0))
fr = [fridge, box((0.03, 0.05, 0.4), (FX + 0.245, 1.7, F + 1.45), "chrome", bevel=0.0), box((0.03, 0.05, 0.25), (FX + 0.245, 1.7, F + 0.95), "chrome", bevel=0.0)]
for y, z, c in ((1.3, 1.95, "red"), (1.45, 2.15, "yellow"), (1.25, 1.55, "blue"), (1.55, 1.35, "pink"), (1.4, 2.25, "lime")):
    fr.append(plate(0.06, 0.06, (FX + 0.244, y, z), c, rot=(0, 90, 0), depth=0.01))
fr.append(plate(0.16, 0.12, (FX + 0.242, 1.33, 1.8), "paper", rot=(0, 90, 4), depth=0.006))
node("fridge", fr)
CX = wx(-1, 0.48)
cabinet = [floor_box((0.48, 1.5, 0.95), CX, 2.65, "wood", bevel=0.025)]
for y in (2.27, 3.03):
    cabinet += [plate(0.82, 0.7, (CX + 0.242, y, F + G + 0.475), "darkwood", rot=(0, 90, 0), depth=0.01),
                ball(0.022, (CX + 0.25, y + (0.28 if y < 2.6 else -0.28), F + G + 0.55), "mustard", seg=6, rings=4)]
CT = F + G + 0.95
cabinet += [lathe([(0, 0), (0.07, 0), (0.09, 0.14), (0, 0.14)], (CX, 3.1, CT + G), "rust", seg=8),
            soft(ball(0.1, (CX, 3.1, CT + 0.2), "green", seg=8, rings=5, scale=(1, 1, 0.8)), 1, 0.5),
            cyl(0.04, 0.09, (CX + 0.05, 2.5, CT + G + 0.045), "teal", seg=8), cyl(0.04, 0.09, (CX - 0.06, 2.4, CT + G + 0.045), "yellow", seg=8)]
node("cabinet", cabinet)
UX = wx(-1, 0.35)
cubby = [floor_box((0.35, 0.56, 0.5), UX, -2.14, "darkwood", bevel=0.02)]
cut([cubby[0]], box((0.3, 0.48, 0.18), (UX + 0.06, -2.14, F + G + 0.15), "ink", bevel=0.0))
cubby += [box((0.22, 0.1, 0.08), (UX + 0.02, -2.25, F + G + 0.5 + 0.04 - 0.005), "red", bevel=0.03),
          box((0.22, 0.1, 0.08), (UX + 0.02, -2.08, F + G + 0.5 + 0.04 - 0.005), "red", bevel=0.03),
          plate(0.14, 0.4, wall_pt(0, -1, -2.14, 1.42, -0.009), "wood", rot=face(0, -1), depth=0.006)]
for y in (-2.26, -2.14, -2.02):
    cubby.append(rod((-IX + 0.007, y, 1.42), (-IX + 0.06, y, 1.45), 0.008, "chrome", seg=4))
cubby += [box((0.01, 0.04, 0.07), (-IX + 0.055, -2.14, 1.4), "mustard", bevel=0.0)]
node("cubby", cubby)

# ---------------------------------------------------------------- the side door from inside (matches rv.py's teal door)
DXI = -IX + G + 0.02
door = box((0.04, DOOR_W, 2.0 - G), (DXI, DOOR_Y, F + G + (2.0 - G) / 2), "teal", bevel=0.01)
wfr = box((0.05, DOOR_WIN[1] + 0.1, DOOR_WIN[2] + 0.1), (DXI + 0.01, DOOR_Y, DOOR_WIN[0]), "chrome", bevel=0.01)
cut([door, wfr], box((0.2, DOOR_WIN[1], DOOR_WIN[2]), (DXI, DOOR_Y, DOOR_WIN[0]), "teal", bevel=0.0))
slice(door, 2, [F + 0.25, F + 0.75])
paint(door, "darkteal", lambda c, n: F + 0.25 < c.z < F + 0.75 and n.x > 0.5)  # kick panel
dpart = [door, wfr,
         box((0.05, 0.06, 2.06), (DXI + 0.005, DOOR_Y - DOOR_W / 2 - 0.025, F + G + 1.03), "darkteal", bevel=0.01),
         box((0.05, 0.06, 2.06), (DXI + 0.005, DOOR_Y + DOOR_W / 2 + 0.025, F + G + 1.03), "darkteal", bevel=0.01),
         box((0.05, DOOR_W + 0.11, 0.06), (DXI + 0.005, DOOR_Y, F + G + 2.0 + 0.02), "darkteal", bevel=0.01),
         cyl(0.04, 0.03, (DXI + 0.03, -1.05, 1.5), "chrome", seg=8, rot=(0, 90, 0)),
         box((0.04, 0.03, 0.14), (DXI + 0.055, -1.05, 1.45), "chrome", bevel=0.0),
         cyl(0.07, 0.01, (DXI + 0.022, -1.5, 1.75), "yellow", seg=10, rot=(0, 90, 0))]
node("door_inner", dpart)

# ---------------------------------------------------------------- rug + door mat, string lights along the ceiling
rug = box((1.0, 2.8, 0.012), (-0.05, 0.75, F + G + 0.006), "salmon", bevel=0.0)
slice(rug, 1, [-0.65 + 0.2 * i for i in range(1, 14)])
paint(rug, "mustard", lambda c, n: int((c.y + 0.65) / 0.2) % 3 == 1)
paint(rug, "purple", lambda c, n: int((c.y + 0.65) / 0.2) % 3 == 2)
node("rug", [rug, box((0.36, 0.66, 0.012), (-0.93, DOOR_Y, F + G + 0.006), "brown", bevel=0.0)])
bulbs = ("lamp", "neon_pink", "neon_cyan", "neon_green", "mustard")
lights = []
for sx in (1, -1):
    x = sx * (IX - 0.07)
    hooks = [Vector((x, -2.2 + 0.83 * j, C - 0.05)) for j in range(8)]
    for j, h in enumerate(hooks):
        lights.append(rod(h, (x, h.y, C - G), 0.006, "ink", seg=3))
        if j < len(hooks) - 1:
            low = (h + hooks[j + 1]) / 2 - Vector((0, 0, 0.08))
            lights += [rod(h, low, 0.005, "ink", seg=3, over=0.003), rod(low, hooks[j + 1], 0.005, "ink", seg=3, over=0.003),
                       ball(0.035, low - Vector((0, 0, 0.03)), bulbs[(j + (sx > 0)) % 5], "glow", seg=5, rings=3)]
node("string_lights", lights[:1], extra=lights[1:], smooth_angle=180)  # joined: unions of thin wire and bulbs only add slivers

spawns = [(x, y) for y in (-1.35, -0.35, 0.65, 1.65) for x in (-0.3, 0.2)]
for i, (x, y) in enumerate(spawns):
    empty(f"spawn_{i + 1}", (x, y, F))
PROPS = ("cab", "bunk", "booth", "sofa", "dresser", "chalkboard", "bed", "tv", "kitchen", "fridge", "cabinet", "cubby",
         "door_inner", "rug", "string_lights")
VIEW = dict(cams=[((0.0, 3.55, 2.55), (0.0, -2.0, 1.3), 15), ((0.1, -2.35, 2.35), (0.0, 3.0, 1.1), 15),
                  ((-0.65, 0.3, 2.0), (1.2, 1.5, 1.75), 18), ((-0.35, -1.9, 1.95), (0.45, -3.3, 1.35), 18)])
result = gate("rv", "rv_interior", 10000, view=(0.5, -0.8, 1.4), cu=VIEW, open_ok=("rv_interior",), clear=[AISLE],
              need=("rv_interior", "brew_station", "steering_wheel") + PROPS + tuple(f"spawn_{i}" for i in range(1, 9)),
              attach={**{p: ("rv_interior",) for p in PROPS}, "brew_station": ("kitchen",), "steering_wheel": ("cab",)},
              ok=[("steering_wheel", "cab")])
