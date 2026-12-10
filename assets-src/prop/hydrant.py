# Fire hydrant: red toy hydrant on a flange, gold side caps, a big front nozzle, an ink nut on the dome.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [cyl(0.2, 0.07, (0, 0, 0.035), "red", seg=10, bevel=0.015),
         lathe([(0.0, 0.05), (0.16, 0.05), (0.15, 0.55), (0.19, 0.58), (0.19, 0.64), (0.0, 0.64)], (0, 0, 0), "red", seg=10),
         ball(0.16, (0, 0, 0.64), "red", seg=10, rings=5, scale=(1, 1, 0.7)),
         cyl(0.05, 0.08, (0, 0, 0.78), "ink", seg=5),
         cyl(0.06, 0.48, (0, 0, 0.42), "mustard", seg=8, rot=(0, 90, 0)),
         cyl(0.075, 0.04, (-0.25, 0, 0.42), "mustard", seg=8, rot=(0, 90, 0)), cyl(0.075, 0.04, (0.25, 0, 0.42), "mustard", seg=8, rot=(0, 90, 0)),
         cyl(0.09, 0.16, (0, -0.17, 0.32), "red", seg=8, rot=(90, 0, 0)), cyl(0.1, 0.04, (0, -0.26, 0.32), "ink", seg=8, rot=(90, 0, 0))]
node("hydrant", parts)
result = gate("prop", "hydrant", 600)
result["lod"] = lod("prop", "hydrant", 40)
