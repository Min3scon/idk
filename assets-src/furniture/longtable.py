# Long dining table, 3.2 x 1.9 footprint: a wooden table (top 0.78) with a runner and a glowing candelabra, two chairs
# down each side (chair_1..4).
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((3.0, 0.9, 0.07), (0, 0, 0.745), "wood", bevel=0.03),
         *[box((0.1, 0.1, 0.72), (sx * 1.38, sy * 0.36, 0.36), "darkwood", bevel=0.0) for sx in (-1, 1) for sy in (-1, 1)],
         box((2.6, 0.3, 0.012), (0, 0, 0.785), "red", bevel=0.0),
         cyl(0.1, 0.03, (0, 0, 0.795), "mustard", seg=6), cyl(0.025, 0.2, (0, 0, 0.9), "mustard", seg=6),
         box((0.4, 0.03, 0.03), (0, 0, 0.99), "mustard", bevel=0.0),
         *[ball(0.025, (x, 0, 1.04), "lamp", "glow", seg=6, rings=4, scale=(1, 1, 1.6)) for x in (-0.18, 0, 0.18)],
         ]
node("longtable", parts)
k = 0
for sy in (-1, 1):
    for x in (-0.8, 0.8):
        k += 1
        ch = [box((0.44, 0.42, 0.07), (0, 0, 0.415), "red", bevel=0.025), box((0.42, 0.06, 0.44), (0, 0.19, 0.64), "darkwood", bevel=0.0),
              *[box((0.04, 0.04, 0.4), (a * 0.18, b * 0.17, 0.2), "darkwood", bevel=0.0) for a in (-1, 1) for b in (-1, 1)]]
        node("chair_%d" % k, at(ch, (x, sy * 0.72, 0), 0 if sy > 0 else 180))
empty("size", (1.6, -0.95, 0.78))
result = gate("furniture", "longtable", 1000)
