# Casino-strip neon pylon (collider r 0.9 at s = 1): gold plinth, tapering plum tower with pink (z 5) and cyan (z 8) neon
# bands and gold diamonds, a gold crown holding the glowing yellow ball (centre z 10.8).
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((1.9, 1.9, 0.4), (0, 0, 0.2), "mustard", bevel=0.04),
         lathe([(0.0, 0.35), (1.1, 0.35), (0.95, 9.6), (0.0, 9.6)], (0, 0, 0), 0x2A1240, seg=4, rot=(0, 0, 45)),
         lathe([(0.0, 4.92), (1.09, 4.92), (1.09, 5.08), (0.0, 5.08)], (0, 0, 0), "neon_pink", "glow", seg=4, rot=(0, 0, 45)),
         lathe([(0.0, 7.92), (1.04, 7.92), (1.04, 8.08), (0.0, 8.08)], (0, 0, 0), "neon_cyan", "glow", seg=4, rot=(0, 0, 45)),
         lathe([(0.0, 9.5), (0.9, 9.5), (1.2, 9.9), (1.05, 10.0), (0.0, 10.0)], (0, 0, 0), "mustard", seg=8),
         ball(1.1, (0, 0, 10.8), 0xFFF35C, "glow", seg=10, rings=6)]
f = 0.754
parts += [box((0.42, 0.1, 0.42), (x, y, 2.5), "mustard", bevel=0.0, rot=(0, 45, 0) if y else (45, 0, 0)) for x, y in ((0, -f), (0, f), (-f, 0), (f, 0))]
mend(node("pylon", parts), dissolve=1.0)
result = gate("prop", "pylon", 600, view=(1.2, -1.3, 0.6))
result["lod"] = lod("prop", "pylon", 110)
