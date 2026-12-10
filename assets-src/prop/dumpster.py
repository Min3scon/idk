# Dumpster, 2 x 1.2 x 1.4: green bin with ribs, two black lids (one ajar), side pockets and ink castors.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((2.0, 1.2, 1.2), (0, 0, 0.72), 0x2F6A3A, bevel=0.05),
         *[box((0.08, 1.24, 1.1), (x, 0, 0.7), 0x245A30, bevel=0.0) for x in (-0.6, 0.0, 0.6)],
         box((1.0, 1.28, 0.08), (-0.5, 0.0, 1.355), "ink", bevel=0.02),
         box((1.0, 1.28, 0.08), (0.5, 0.06, 1.42), "ink", bevel=0.02, rot=(10, 0, 0)),
         *[box((0.08, 0.16, 0.06), (sx * 1.02, 0, 1.1), "charcoal", bevel=0.0) for sx in (-1, 1)],
         *[cyl(0.1, 0.08, (sx * 0.8, sy * 0.45, 0.1), "ink", seg=8, rot=(0, 90, 0)) for sx in (-1, 1) for sy in (-1, 1)],
         plate(0.5, 0.2, (0, -0.622, 0.9), "mustard")]
node("dumpster", parts)
result = gate("prop", "dumpster", 600)
result["lod"] = lod("prop", "dumpster", 120)
