# Wardrobe, 1.4 x 0.65 x 2.1: tall wooden cupboard on bun feet, a crown moulding, two panelled doors, gold knobs.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((1.4, 0.62, 1.96), (0, 0.015, 1.06), "wood", bevel=0.03),
         box((1.46, 0.68, 0.08), (0, 0.015, 2.06), "darkwood", bevel=0.025),
         *[ball(0.07, (sx * 0.6, sy * 0.24, 0.07), "darkwood", seg=6, rings=4) for sx in (-1, 1) for sy in (-1, 1)],
         plate(0.012, 1.8, (0, -0.297, 1.06), "ink", depth=0.02)]
for sx in (-1, 1):
    parts += [plate(0.66, 1.8, (sx * 0.34, -0.297, 1.06), "brown"),
              plate(0.44, 0.7, (sx * 0.34, -0.305, 1.45), "wood"), plate(0.44, 0.7, (sx * 0.34, -0.305, 0.62), "wood"),
              ball(0.03, (sx * 0.08, -0.31, 1.06), "mustard", seg=6, rings=4)]
node("wardrobe", parts)
result = gate("furniture", "wardrobe", 1000)
