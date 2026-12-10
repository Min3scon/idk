# Decorative staircase, 3.2 x 1.1 x 2.6: ten chunky two-tone steps rising along +X and a handrail on the open side.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((0.34, 1.1, (k + 1) * 0.26), (-1.6 + (k + 0.5) * 0.32, 0, (k + 1) * 0.13), "wood" if k % 2 else 0xD8A070, bevel=0.015)
         for k in range(10)]
for k in (0, 3, 6, 9):
    x = -1.6 + (k + 0.5) * 0.32
    parts.append(cyl(0.03, 0.92, (x, -0.5, (k + 1) * 0.26 + 0.45), "darkwood", seg=6))
parts.append(rod((-1.44, -0.5, 1.16), (1.44, -0.5, 3.5), r=0.04, color="brown"))
node("stairs", parts)
empty("top", (0, 0, 2.6))
result = gate("furniture", "stairs", 1000, need=("top",))
