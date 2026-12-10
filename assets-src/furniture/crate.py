# Wooden crate, 1 x 1 x 0.9 (scaled): pale planks with dark corner posts and bands, a red FRAGILE-ish label.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((0.94, 0.94, 0.86), (0, 0, 0.45), "tan", bevel=0.01)]
for sx in (-1, 1):
    for sy in (-1, 1):
        parts.append(box((0.1, 0.1, 0.9), (sx * 0.45, sy * 0.45, 0.45), "brown", bevel=0.015))
for z in (0.2, 0.68):
    parts.append(box((1.0, 0.96, 0.08), (0, 0, z), "brown", bevel=0.0))
    parts.append(box((0.96, 1.0, 0.08), (0, 0, z), "brown", bevel=0.0))
parts += [plate(0.36, 0.16, (0, -0.472, 0.44), "red"), box((0.98, 0.12, 0.04), (0, 0, 0.89), "brown", bevel=0.0)]
node("crate", parts)
result = gate("furniture", "crate", 1000)
