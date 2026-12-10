# Plaza fountain (r 4.2 at s = 1): a stone basin with a fat rim, glowing water, a column with a bowl and a glowing spout.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [lathe([(0.0, 0.0), (4.2, 0.0), (4.25, 0.55), (4.1, 0.7), (3.85, 0.7), (3.85, 0.55), (0.0, 0.55)], (0, 0, 0), 0xD8D0C0, seg=14),
         cyl(3.86, 0.1, (0, 0, 0.59), 0x2A8AD8, "glow", seg=14),
         lathe([(0.0, 0.5), (0.7, 0.5), (0.45, 0.8), (0.32, 1.5), (0.0, 1.5)], (0, 0, 0), 0xD8D0C0, seg=8),
         lathe([(0.0, 1.45), (0.3, 1.45), (1.2, 1.8), (1.25, 1.95), (1.1, 1.95), (0.0, 1.85)], (0, 0, 0), 0xD8D0C0, seg=10),
         cyl(1.12, 0.1, (0, 0, 1.89), "neon_cyan", "glow", seg=10),
         cyl(0.12, 0.6, (0, 0, 2.2), 0xD8D0C0, seg=8),
         ball(0.55, (0, 0, 2.75), 0x7FE8FF, "glow", seg=8, rings=5, scale=(1, 1, 1.4))]
node("fountain", parts)
result = gate("prop", "fountain", 600)
result["lod"] = lod("prop", "fountain", 100)
