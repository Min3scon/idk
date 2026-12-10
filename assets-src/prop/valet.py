# Casino valet podium (collider 1 x 0.8): red lectern on an ink plinth, gold trim and a sloped gold desk with a bell,
# a gold VALET plate on the front (-Y), the key board with keys on its back.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((0.92, 0.72, 0.08), (0, 0, 0.04), "ink", bevel=0.01), box((0.8, 0.6, 1.08), (0, 0, 0.6), "red", bevel=0.03),
         box((0.83, 0.63, 0.06), (0, 0, 0.3), "mustard", bevel=0.0), box((0.96, 0.76, 0.07), (0, 0, 1.17), "mustard", bevel=0.02, rot=(-8, 0, 0)),
         plate(0.62, 0.22, (0, -0.302, 0.82), "mustard"), text("VALET", 0.14, (0, -0.306, 0.82), "ink", depth=0.008),
         lathe([(0.0, 1.17), (0.08, 1.17), (0.07, 1.23), (0.03, 1.27), (0.0, 1.28)], (0.22, 0.05, 0), "mustard", seg=8),
         box((0.62, 0.04, 0.4), (0, 0.315, 0.8), "darkwood", bevel=0.0)]
for i, x in enumerate((-0.22, -0.13, -0.04, 0.05, 0.14, 0.23)):
    parts += [rod((x, 0.33, 0.9), (x, 0.38, 0.9), r=0.01, color="steel", seg=4),
              box((0.035, 0.012, 0.08), (x, 0.37, 0.86 - 0.01 * (i % 2)), ("mustard", "red", "teal")[i % 3], bevel=0.0)]
mend(node("valet", parts), dissolve=1.0)
result = gate("prop", "valet", 760, view=(1.2, -1.3, 0.6))
result["lod"] = lod("prop", "valet", 100)
