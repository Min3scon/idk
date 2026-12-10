# Upright piano, 1.6 x 0.7 x 1.2: glossy ink body, keybed with white keys and raised black keys, a music stand with a
# page, gold pedals.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((1.6, 0.5, 1.2), (0, 0.1, 0.6), "ink", bevel=0.03), box((1.64, 0.54, 0.04), (0, 0.1, 1.2), "charcoal", bevel=0.015),
         box((1.5, 0.27, 0.1), (0, -0.25, 0.73), "ink", bevel=0.015),
         plate(1.4, 0.2, (0, -0.26, 0.785), "white", rot=(0, 0, 0)),
         *[cyl(0.035, 0.7, (sx * 0.7, -0.3, 0.35), "ink", seg=6) for sx in (-1, 1)],
         box((0.8, 0.04, 0.24), (0, -0.16, 0.98), "darkwood", bevel=0.0, rot=(-12, 0, 0)),
         plate(0.24, 0.18, (0, -0.184, 0.99), "paper", rot=(78, 0, 0)),
         *[box((0.05, 0.08, 0.02), (x, -0.17, 0.05), "mustard", bevel=0.0) for x in (-0.08, 0.08)]]
for k in range(14):
    if k % 7 not in (2, 6):
        parts.append(box((0.04, 0.11, 0.03), (-0.65 + k * 0.1, -0.2, 0.79), "ink", bevel=0.0))
node("piano", parts)
result = gate("furniture", "piano", 1000)
