# Roadside billboard: two steel legs (the colliders, x +-4), a 10.4 x 4.4 board (centre z 7.2) whose 10 x 4 faces carry the
# town's sign atlas quads 0.17 m out on both sides, a mustard frame lip that stands 0.21 out around them, a catwalk with a
# railing and three flood lamps on the -Y side, and a ladder up the left leg.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((0.36, 0.36, 5.1), (sx * 4, 0, 2.55), 0x3A3A44, bevel=0.0) for sx in (-1, 1)]
parts += [box((0.8, 0.8, 0.1), (sx * 4, 0, 0.05), "ink", bevel=0.0) for sx in (-1, 1)]
parts += [rod((sx * 4, 0.17, 3.0), (sx * 4, 0.17 + 0.9, 0.1), r=0.06, color=0x3A3A44, seg=4, over=0.03) for sx in (-1, 1)]
parts += [box((10.4, 0.3, 4.4), (0, 0, 7.2), 0x2A2030, bevel=0.0),
          box((10.4, 0.42, 0.2), (0, 0, 9.3), "mustard", bevel=0.0), box((10.4, 0.42, 0.2), (0, 0, 5.1), "mustard", bevel=0.0),
          *[box((0.2, 0.42, 4.4), (sx * 5.1, 0, 7.2), "mustard", bevel=0.0) for sx in (-1, 1)]]
parts += [box((10.0, 0.72, 0.06), (0, -0.55, 5.0), 0x3A3A44, bevel=0.0)]
thin = [rod((x, -0.88, 4.98), (x, -0.88, 5.95), r=0.025, color="ink", seg=4) for x in (-4.9, -2.45, 0.0, 2.45, 4.9)]
thin += [rod((-4.92, -0.88, 5.92), (4.92, -0.88, 5.92), r=0.03, color="ink", seg=4, over=0.02)]
for x in (-3.0, 0.0, 3.0):
    thin += [rod((x, -0.88, 5.9), (x, -1.05, 6.3), r=0.025, color="ink", seg=4, over=0.01),
              box((0.3, 0.22, 0.16), (x, -1.08, 6.36), "charcoal", bevel=0.02, rot=(-30, 0, 0)),
              ball(0.085, (x, -1.0, 6.42), "lamp", "glow", seg=6, rings=4)]
thin += [rod((-4 + dx, -0.42, 0.0), (-4 + dx, -0.42, 5.0), r=0.025, color="ink", seg=4) for dx in (-0.2, 0.2)]
thin += [rod((-4.2, -0.42, z), (-3.8, -0.42, z), r=0.018, color="ink", seg=4, over=0.01) for z in (0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5)]
thin += [rod((-4 + dx, -0.17, z), (-4 + dx, -0.44, z), r=0.02, color="ink", seg=4, over=0.01) for dx in (-0.2, 0.2) for z in (1.2, 3.8)]
mend(node("billboard", parts, extra=thin), dissolve=1.0)
result = gate("prop", "billboard", 1100, view=(1.0, -1.4, 0.6))
result["lod"] = lod("prop", "billboard", 160)
