# Traffic cone, 0.72 m: orange cone with two white bands on a black square foot.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
r = lambda z: 0.17 - 0.19 * (z - 0.02) / 0.7
cone = lathe([(0.0, 0.02), *[(r(z), z) for z in (0.02, 0.3, 0.4, 0.48, 0.56)], (0.045, 0.72), (0.0, 0.72)], (0, 0, 0), "orange", seg=8)
paint(cone, "white", lambda c, n: 0.3 < c.z < 0.4 or 0.48 < c.z < 0.56)
node("cone", [box((0.42, 0.42, 0.045), (0, 0, 0.0225), "ink", bevel=0.012), cone])
result = gate("prop", "cone", 160, view=(1.4, -1.2, 0.6))
result["lod"] = lod("prop", "cone", 30)
