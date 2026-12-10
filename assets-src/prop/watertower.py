# Outskirts water tower (collider r 5 at s = 1): four legs at +-3 on footings with ring ties and X bracing, a riser pipe,
# a steel tank (r 5, z 14..20) with a pink band, a cone roof and finial, a catwalk ring with railing and a ladder (-Y).
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
L = [(sx * 3, sy * 3) for sx, sy in ((1, 1), (-1, 1), (-1, -1), (1, -1))]
parts = [cyl(0.32, 14.4, (x, y, 7.2), 0x8A8F96, seg=8) for x, y in L]
parts += [box((1.0, 1.0, 0.3), (x, y, 0.15), 0xB9B2A6, bevel=0.03) for x, y in L]
parts += [cyl(0.42, 13.8, (0, 0, 6.9), 0x8A8F96, seg=8)]
tank = lathe([(0.0, 13.6), (4.0, 13.6), (5.0, 14.4), (5.0, 16.2), (5.0, 17.8), (5.0, 19.8), (5.35, 19.9), (5.3, 20.1), (0.6, 22.3), (0.0, 22.4)],
             (0, 0, 0), 0xB8C4CC, seg=16)
paint(tank, 0x8A949C, lambda c, n: c.z > 19.85)
paint(tank, 0xFF4FA3, lambda c, n: 16.2 < c.z < 17.8)
parts += [tank, lathe([(0.0, 22.2), (0.25, 22.2), (0.08, 22.9), (0.0, 22.95)], (0, 0, 0), 0x8A949C, seg=6),
          lathe([(4.9, 13.95), (5.75, 13.95), (5.75, 14.1), (4.9, 14.1)], (0, 0, 0), 0x8A8F96, seg=16, loop=True)]
thin = [lathe([(5.62, 14.95), (5.72, 14.95), (5.72, 15.05), (5.62, 15.05)], (0, 0, 0), 0x8A8F96, seg=16, loop=True)]
thin += [rod((5.67 * math.cos(a), 5.67 * math.sin(a), 14.05), (5.67 * math.cos(a), 5.67 * math.sin(a), 15.0), r=0.035, color=0x8A8F96, seg=4)
         for a in [math.radians(22.5 + 45 * k) for k in range(8)]]
for i in range(4):
    (ax, ay), (bx, by) = L[i], L[(i + 1) % 4]
    for z in (5.0, 10.0):
        thin.append(rod((ax, ay, z), (bx, by, z), r=0.1, color=0x8A8F96, seg=4, over=0.25))
    for z0, z1 in ((0.4, 5.0), (5.0, 10.0), (10.0, 13.9)):
        thin += [rod((ax, ay, z0), (bx, by, z1), r=0.06, color=0x8A8F96, seg=4, over=0.25), rod((bx, by, z0), (ax, ay, z1), r=0.06, color=0x8A8F96, seg=4, over=0.25)]
thin += [rod((dx, -5.4, 0.0), (dx, -5.4, 15.0), r=0.04, color="ink", seg=4) for dx in (-0.25, 0.25)]
thin += [rod((-0.27, -5.4, z), (0.27, -5.4, z), r=0.025, color="ink", seg=4) for z in [0.6 + 0.75 * k for k in range(18)]]
thin += [rod((dx, -5.4, z), (dx, -3.0, z), r=0.035, color="ink", seg=4, over=0.05) for dx in (-0.25, 0.25) for z in (5.0, 10.0)]
mend(node("watertower", parts, extra=thin), dissolve=1.0)
result = gate("prop", "watertower", 1900, view=(1.2, -1.3, 0.6))
result["lod"] = lod("prop", "watertower", 800)
