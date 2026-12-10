# Shop drinks cooler, 1.8 x 0.8 x 2: white cabinet with a red header and a glowing COLD sign, lit back wall, three
# shelves of cans and cartons behind two glass doors with chrome handles.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

rnd = header(seed=11)
body = box((1.8, 0.8, 1.96), (0, 0, 0.98), "white", bevel=0.04)
cut([body], box((1.62, 0.66, 1.56), (0, -0.13, 1.0), "charcoal", bevel=0.0))
parts = [body, box((1.82, 0.82, 0.3), (0, 0, 1.86), "red", bevel=0.04),
         text("COLD", 0.2, (0, -0.413, 1.86), "neon_cyan", depth=0.03, mat="glow"),
         plate(1.56, 1.5, (0, 0.198, 1.0), "lamp", mat="glow"),
         box((1.8, 0.82, 0.1), (0, 0, 0.05), "ink", bevel=0.01)]
stock = []  # goods are joined, not unioned
for z in (0.22, 0.62, 1.02, 1.42):
    if z > 0.3:
        parts.append(box((1.64, 0.55, 0.03), (0, -0.07, z), "steel", bevel=0.0))
    if z < 1.4:
        stock += goods(rnd, -0.72, 0.72, -0.08, z + 0.015, 0.3, ("red", "lime", "orange", "blue", "pink", "yellow"),
                       hmin=0.18, hmax=0.27, wmin=0.12, wmax=0.2, cans=0.6)
for sx in (-1, 1):
    parts.append(box((0.04, 0.05, 0.5), (sx * 0.08, -0.45, 1.0), "chrome", bevel=0.012))
glass = [box((0.8, 0.02, 1.48), (sx * 0.41, -0.413, 0.96), "glass", "glass", bevel=0.0) for sx in (-1, 1)]
node("fridge_shop", parts + glass, extra=stock)
result = gate("furniture", "fridge_shop", 1000)
