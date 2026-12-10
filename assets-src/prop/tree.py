# Street tree: tapered trunk with a root flare and a branch stub, a big three-blob toy canopy.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [lathe([(0.0, 0.0), (0.38, 0.0), (0.24, 0.25), (0.2, 1.4), (0.16, 3.2), (0.0, 3.2)], (0, 0, 0), "brown", seg=7),
         rod((0, 0, 2.2), (0.6, -0.2, 2.9), r=0.08, color="brown", seg=5),
         ball(1.65, (0, 0, 3.55), "green", seg=10, rings=6, scale=(1, 1, 0.82)),
         ball(1.05, (0.6, -0.45, 4.35), "lime", seg=9, rings=5),
         ball(0.95, (-0.85, 0.5, 3.15), "olive", seg=9, rings=5)]
node("tree", parts)
result = gate("prop", "tree", 600)
result["lod"] = lod("prop", "tree", 150)
