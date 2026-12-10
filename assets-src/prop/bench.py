# Park bench (street furniture): three wooden seat slats (seat 0.45) and two back slats on chunky iron ends with
# armrests. Back at +Y.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
slats = [box((1.7, 0.15, 0.05), (0, y, 0.45), "wood", bevel=0.015) for y in (-0.2, -0.03, 0.14)]  # joined onto the ends
parts = []
slats += [box((1.7, 0.05, 0.14), (0, 0.26, z), "wood", bevel=0.0, rot=(-10, 0, 0)) for z in (0.62, 0.82)]
for sx in (-1, 1):
    parts.append(prism([(-0.26, 0.0), (-0.18, 0.0), (-0.16, 0.4), (0.18, 0.4), (0.2, 0.0), (0.28, 0.0), (0.27, 0.43), (0.33, 0.95),
                        (0.25, 0.95), (0.19, 0.47), (-0.24, 0.47)], 0.07, (sx * 0.78, 0, 0), "charcoal", bevel=0.0, rot=(0, 0, 180)))
    parts.append(box((0.08, 0.5, 0.05), (sx * 0.8, 0.0, 0.66), "charcoal", bevel=0.015))
    parts.append(box((0.05, 0.05, 0.2), (sx * 0.8, -0.22, 0.55), "charcoal", bevel=0.0))
node("bench", parts, extra=slats)
result = gate("prop", "bench", 600)
result["lod"] = lod("prop", "bench", 100)
