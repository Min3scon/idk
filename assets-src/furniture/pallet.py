# Warehouse pallet racking, 4 x 1.3 x 3.2: orange uprights, blue beams, three decks of cardboard boxes and crates.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

rnd = header(seed=19)
parts = [box((0.1, 0.1, 3.2), (sx * 1.95, sy * 0.6, 1.6), "orange", bevel=0.0) for sx in (-1, 1) for sy in (-1, 1)]
stock = []
for z in (0.08, 1.12, 2.16):
    parts += [box((4.0, 0.1, 0.12), (0, sy * 0.6, z), "blue", bevel=0.0) for sy in (-1, 1)]
    parts.append(box((3.8, 1.2, 0.04), (0, 0, z + 0.06), "grey", bevel=0.0))
    stock += goods(rnd, -1.8, 1.8, 0, z + 0.08, 1.1, ("tan", "tan", "wood", "brown", "red"), hmin=0.5, hmax=0.85, wmin=0.6, wmax=1.0, cans=0)
node("pallet", parts, extra=stock)
result = gate("furniture", "pallet", 1000)
