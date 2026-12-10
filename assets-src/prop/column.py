# Casino-plaza column (r 0.7, 9 m at s = 1; town.ts scales x/z by s): plum plinth with gold trim, gold shaft with painted
# flutes, capital and abacus, a giant lucky coin standing on top.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
shaft = lathe([(0.0, 0.7), (0.72, 0.7), (0.7, 1.0), (0.62, 7.9), (0.0, 7.9)], (0, 0, 0), 0xF2C230, seg=12)
stripes(shaft, 12, 0xD9A61E)
parts = [box((1.8, 1.8, 0.4), (0, 0, 0.2), 0x3A1A4A, bevel=0.03), box((1.86, 1.86, 0.08), (0, 0, 0.36), "mustard", bevel=0.0),
         lathe([(0.0, 0.38), (0.82, 0.38), (0.82, 0.55), (0.72, 0.72), (0.0, 0.72)], (0, 0, 0), 0xF2C230, seg=12), shaft,
         lathe([(0.0, 7.85), (0.62, 7.85), (0.85, 8.5), (0.0, 8.5)], (0, 0, 0), 0xF2C230, seg=12),
         box((1.75, 1.75, 0.26), (0, 0, 8.6), 0x3A1A4A, bevel=0.03),
         cyl(0.62, 0.16, (0, 0, 9.33), "mustard", seg=14, rot=(90, 0, 0)), cyl(0.47, 0.2, (0, 0, 9.33), 0xFFD23F, seg=14, rot=(90, 0, 0)),
         box((0.5, 0.3, 0.12), (0, 0, 8.76), 0x3A1A4A, bevel=0.0)]
mend(node("column", parts), dissolve=1.0)
result = gate("prop", "column", 520, view=(1.2, -1.3, 0.6))
result["lod"] = lod("prop", "column", 100)
