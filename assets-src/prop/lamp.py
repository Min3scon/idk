# Street lamp (instanced along every road): fluted base, navy pole with a gold collar, an arm reaching out along -Y
# (glTF +Z, turned towards the road in town.ts) to a hood over the glowing head town.ts draws at (0, 5, 1.5).
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [lathe([(0.0, 0.0), (0.22, 0.0), (0.22, 0.08), (0.15, 0.2), (0.12, 0.55), (0.0, 0.55)], (0, 0, 0), "navy", seg=8),
         cyl(0.075, 4.7, (0, 0, 2.85), "navy", seg=6), cyl(0.11, 0.12, (0, 0, 2.4), "mustard", seg=8),
         ball(0.12, (0, 0, 5.22), "mustard", seg=6, rings=4),
         rod((0, 0.05, 5.12), (0, -1.5, 5.12), r=0.05, color="navy", seg=6),
         rod((0, -0.02, 4.7), (0, -0.6, 5.1), r=0.03, color="navy", seg=6),
         lathe([(0.36, 0.0), (0.34, 0.05), (0.2, 0.15), (0.0, 0.18)], (0, -1.5, 5.08), "navy", seg=10)]
node("lamp", parts)
result = gate("prop", "lamp", 600, view=(1.4, -0.6, 0.5))
result["lod"] = lod("prop", "lamp", 140)
