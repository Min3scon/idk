# Palm: a ringed trunk leaning towards -Y (town.ts turns it), six drooping fronds and three coconuts.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = []
for k in range(4):
    z0, z1 = k * 1.35, (k + 1) * 1.35 + 0.05
    parts.append(cyl(0.22 - k * 0.015, z1 - z0, (0, -0.18 * (z0 + z1) / 2, (z0 + z1) / 2), 0x8A6A42 if k % 2 else 0xA0804F, seg=7, rot=(10, 0, 0), r2=0.2 - k * 0.015))
top = (0, -1.0, 5.35)
fronds = []  # joined, not unioned: booleans of crossing fronds cost ~400 triangles
for k in range(6):
    a = math.radians(k * 60 + 15)
    fronds.append(box((0.45, 2.4, 0.06), (top[0] + math.cos(a) * 1.0, top[1] + math.sin(a) * 1.0, top[2] - 0.25), "green" if k % 2 else 0x3FB05A,
                     bevel=0.0, rot=(-22, 0, math.degrees(a) - 90)))
parts.append(ball(0.32, top, 0x6A4A2A, seg=6, rings=4))
fronds += [ball(0.13, (top[0] + 0.22 * math.cos(math.radians(a)), top[1] + 0.22 * math.sin(math.radians(a)), top[2] - 0.28), "brown", seg=6, rings=4) for a in (30, 150, 270)]
node("palm", parts, extra=fronds)
result = gate("prop", "palm", 600)
result["lod"] = lod("prop", "palm", 150)
