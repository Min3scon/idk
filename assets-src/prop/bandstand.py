# Park bandstand (collider r 5 at s = 1): an octagonal cream plinth with plank floor and front steps (-Y), eight posts at
# r 4.4 with a railing round seven sides, a ring beam and a red octagonal roof with a white eave and a gold finial.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
plinth = lathe([(0.0, 0.0), (5.0, 0.0), (5.0, 0.6), (5.12, 0.62), (5.12, 0.8), (0.0, 0.8)], (0, 0, 0), 0xF5F0E6, seg=8, rot=(0, 0, 22.5))
paint(plinth, "wood", lambda c, n: n.z > 0.9 and c.z > 0.7)
parts = [plinth, box((2.2, 0.62, 0.27), (0, -4.8, 0.135), 0xF5F0E6, bevel=0.0), box((2.2, 0.36, 0.54), (0, -4.55, 0.27), 0xF5F0E6, bevel=0.0)]
ang = [math.radians(22.5 + 45 * k) for k in range(8)]
P = [(4.4 * math.cos(a), 4.4 * math.sin(a)) for a in ang]
for x, y in P:
    parts += [box((0.34, 0.34, 0.3), (x, y, 0.92), 0xF5F0E6, bevel=0.02), cyl(0.13, 3.3, (x, y, 2.4), 0xF5F0E6, seg=8),
              box((0.3, 0.3, 0.16), (x, y, 3.98), 0xF5F0E6, bevel=0.0)]
ring = lathe([(4.3, 3.9), (4.55, 3.9), (4.55, 4.12), (4.3, 4.12)], (0, 0, 0), 0xF5F0E6, seg=8, rot=(0, 0, 22.5), loop=True)
roof = lathe([(0.0, 4.05), (5.5, 3.98), (5.6, 4.12), (0.55, 5.9), (0.0, 6.0)], (0, 0, 0), "red", seg=8, rot=(0, 0, 22.5))
paint(roof, "white", lambda c, n: c.z < 4.2)
parts += [ring, roof, lathe([(0.0, 5.85), (0.22, 5.85), (0.12, 6.15), (0.0, 6.2)], (0, 0, 0), "mustard", seg=8),
          ball(0.22, (0, 0, 6.3), "mustard", seg=8, rings=5), cyl(0.04, 0.5, (0, 0, 6.65), "mustard", seg=6, r2=0.0)]
rail = []
for k in range(8):
    a, b = P[k], P[(k + 1) % 8]
    if k == 5:  # the -Y side stays open over the steps
        continue
    for z in (1.15, 1.75):
        rail.append(rod((a[0], a[1], z), (b[0], b[1], z), r=0.04, color=0xF5F0E6, seg=4, over=0.02))
    for t in (0.25, 0.5, 0.75):
        x, y = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
        rail.append(rod((x, y, 0.79), (x, y, 1.77), r=0.03, color=0xF5F0E6, seg=4))
mend(node("bandstand", parts, extra=rail), dissolve=1.0)
result = gate("prop", "bandstand", 1700, view=(1.2, -1.3, 0.7))
result["lod"] = lod("prop", "bandstand", 200)
