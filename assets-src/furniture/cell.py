# Police cell, 2.6 x 2 x 2.4: a front of steel bars between top and bottom rails with a lock box, and a grey bunk with a
# thin mattress at the back (its own node).
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((2.6, 0.1, 0.1), (0, -0.95, 0.05), "charcoal", bevel=0.0), box((2.6, 0.1, 0.1), (0, -0.95, 2.35), "charcoal", bevel=0.0),
         box((0.16, 0.14, 0.24), (0.42, -0.95, 1.1), "ink", bevel=0.02), box((2.6, 0.08, 0.06), (0, -0.95, 1.4), "charcoal", bevel=0.0)]
for k in range(14):
    parts.append(cyl(0.025, 2.3, (-1.25 + k * 0.1923, -0.95, 1.2), "steel", seg=6))
node("cell", parts)
node("bunk", [box((2.2, 0.6, 0.4), (0, 0.65, 0.2), "grey", bevel=0.02), box((2.1, 0.54, 0.08), (0, 0.65, 0.43), "tape", bevel=0.03)])
empty("size", (1.3, -1.0, 2.4))
result = gate("furniture", "cell", 1000, need=("bunk",))
