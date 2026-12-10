# Barber chair, 0.9 x 1.1 x 1: chrome pump base, red padded seat, back and headrest, chrome arms and footrest; a
# pink-framed glowing mirror on the wall behind (+Y, its own node).
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [cyl(0.3, 0.06, (0, 0, 0.03), "chrome", seg=12, bevel=0.015), cyl(0.08, 0.36, (0, 0, 0.23), "chrome", seg=8),
         box((0.6, 0.6, 0.16), (0, 0, 0.48), "red", bevel=0.05), box((0.56, 0.14, 0.62), (0, 0.26, 0.85), "red", bevel=0.05),
         box((0.3, 0.1, 0.16), (0, 0.27, 1.22), "red", bevel=0.04), cyl(0.02, 0.1, (0, 0.27, 1.12), "chrome", seg=6),
         box((0.4, 0.2, 0.04), (0, -0.42, 0.18), "chrome", bevel=0.0), rod((0, -0.3, 0.45), (0, -0.4, 0.18), r=0.02, color="chrome")]
for sx in (-1, 1):
    parts += [box((0.08, 0.5, 0.08), (sx * 0.33, 0.0, 0.72), "chrome", bevel=0.02), rod((sx * 0.3, -0.15, 0.5), (sx * 0.3, -0.15, 0.7), r=0.015, color="chrome")]
node("barberchair", parts)
node("mirror", [box((0.9, 0.04, 0.9), (0, 0.53, 1.55), "pink", bevel=0.03), plate(0.78, 0.78, (0, 0.508, 1.55), 0xBFE6F2, mat="glow")])
empty("top", (0, 0, 1.0))
result = gate("furniture", "barberchair", 1000, need=("top", "mirror"))
