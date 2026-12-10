# Jewel case, 1.6 x 0.6 x 1: navy cabinet with a gold band, a glass top over purple velvet, glowing gems on stands.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((1.6, 0.6, 0.78), (0, 0, 0.39), "navy", bevel=0.03),
         plate(1.5, 0.05, (0, -0.302, 0.62), "mustard"), box((1.6, 0.6, 0.1), (0, 0, 0.05), "ink", bevel=0.01),
         box((1.5, 0.5, 0.03), (0, 0, 0.785), "purple", bevel=0.0)]
for sx in (-1, 1):
    for sy in (-1, 1):
        parts.append(box((0.03, 0.03, 0.24), (sx * 0.768, sy * 0.268, 0.9), "mustard", bevel=0.0))
for k, (x, c) in enumerate(((-0.52, "neon_cyan"), (-0.17, "yellow"), (0.17, "neon_pink"), (0.52, "neon_green"))):
    parts.append(cyl(0.045, 0.06 + 0.03 * (k % 2), (x, 0, 0.83 + 0.015 * (k % 2)), "ink", seg=6))
    parts.append(ball(0.05, (x, 0, 0.88 + 0.03 * (k % 2)), c, "glow", seg=6, rings=4, scale=(1, 1, 0.8)))
node("display", parts + [box((1.5, 0.5, 0.215), (0, 0, 0.9125), "glass", "glass", bevel=0.0)])
result = gate("furniture", "display", 1000)
