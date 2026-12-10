# Pot plant, 0.6 x 0.6 x 1.3 (scaled 1.3-1.6): terracotta pot with a rim, soil, a stem with big toy leaves.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [lathe([(0.0, 0.0), (0.17, 0.0), (0.22, 0.38), (0.25, 0.39), (0.25, 0.46), (0.0, 0.46)], (0, 0, 0), "orange", seg=10),
         cyl(0.21, 0.02, (0, 0, 0.455), "darkwood", seg=10),
         cyl(0.02, 0.7, (0, 0, 0.8), "olive", seg=6)]
for k in range(7):
    a = k * 137.5
    z = 0.62 + k * 0.085
    r = math.radians(a)
    parts.append(ball(0.22, (math.cos(r) * 0.17, math.sin(r) * 0.17, z), "green" if k % 2 else "lime", seg=8, rings=5,
                      scale=(1, 0.42, 0.16), rot=(0, -30, a)))
parts.append(ball(0.12, (0, 0, 1.18), "lime", seg=8, rings=5, scale=(1, 1, 1.2)))
node("plant", parts)
empty("size", (0.3, -0.3, 1.3))
result = gate("furniture", "plant", 1000)
