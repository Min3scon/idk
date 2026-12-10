# Street sign (collider r 0.1): grey pole with two crossed green name blades (white border) on top and a yellow
# DUCKS CROSSING diamond with an ink duck facing -Y.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [lathe([(0.0, 0.0), (0.1, 0.0), (0.07, 0.06), (0.05, 0.14), (0.0, 0.14)], (0, 0, 0), "grey", seg=6),
         cyl(0.045, 3.1, (0, 0, 1.6), "grey", seg=6), ball(0.06, (0, 0, 3.15), "grey", seg=6, rings=4),
         box((0.92, 0.035, 0.22), (0, 0, 2.98), "white", bevel=0.0), box((0.86, 0.05, 0.16), (0, 0, 2.98), 0x2E7D32, bevel=0.0),
         box((0.035, 0.92, 0.22), (0, 0, 2.72), "white", bevel=0.0), box((0.05, 0.86, 0.16), (0, 0, 2.72), 0x2E7D32, bevel=0.0),
         box((0.56, 0.02, 0.56), (0, -0.055, 2.05), "ink", bevel=0.0, rot=(0, 45, 0)), box((0.5, 0.03, 0.5), (0, -0.06, 2.05), "yellow", bevel=0.0, rot=(0, 45, 0)),
         ball(0.1, (-0.02, -0.075, 2.0), "ink", seg=6, rings=4, scale=(1.3, 0.12, 0.75)), ball(0.06, (0.1, -0.075, 2.1), "ink", seg=6, rings=4, scale=(1, 0.12, 1)),
         box((0.06, 0.03, 0.025), (0.17, -0.075, 2.1), "ink", bevel=0.0), box((0.12, 0.05, 0.05), (0, -0.03, 2.05), "grey", bevel=0.0)]
mend(node("sign", parts), dissolve=1.0)
result = gate("prop", "sign", 500, view=(1.2, -1.3, 0.6))
result["lod"] = lod("prop", "sign", 60)
