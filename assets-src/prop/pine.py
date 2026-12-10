# Pine: short trunk and three stacked chunky cones in two greens.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [cyl(0.2, 1.6, (0, 0, 0.8), "darkwood", seg=6),
         cyl(1.65, 1.6, (0, 0, 2.0), 0x1F5A3A, seg=8, r2=0.7), cyl(1.3, 1.5, (0, 0, 3.0), 0x2A6A44, seg=8, r2=0.5),
         cyl(0.95, 1.6, (0, 0, 4.0), 0x1F5A3A, seg=8, r2=0.0)]
node("pine", parts)
result = gate("prop", "pine", 600)
result["lod"] = lod("prop", "pine", 40)
