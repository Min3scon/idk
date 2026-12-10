# Parking meter (collider r 0.12): grey post on a collar, a steel head with a domed top, a window showing the red
# EXPIRED flag, coin slot and twist knob, facing -Y (the pavement).
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [lathe([(0.0, 0.0), (0.09, 0.0), (0.07, 0.05), (0.045, 0.12), (0.0, 0.12)], (0, 0, 0), "grey", seg=6),
         cyl(0.04, 1.0, (0, 0, 0.58), "grey", seg=6), box((0.2, 0.16, 0.26), (0, 0, 1.2), "steel", bevel=0.03),
         lathe([(0.0, 1.31), (0.1, 1.31), (0.085, 1.38), (0.05, 1.42), (0.0, 1.43)], (0, 0, 0), "steel", seg=8, scale=(1, 0.8, 1)),
         plate(0.14, 0.09, (0, -0.081, 1.26), "paper"), plate(0.09, 0.03, (0, -0.085, 1.25), "red"),
         plate(0.06, 0.012, (0, -0.082, 1.15), "ink"), cyl(0.028, 0.04, (0.055, -0.085, 1.12), "chrome", seg=6, rot=(90, 0, 0))]
mend(node("meter", parts), dissolve=1.0)
result = gate("prop", "meter", 300, view=(1.2, -1.3, 0.6))
result["lod"] = lod("prop", "meter", 50)
