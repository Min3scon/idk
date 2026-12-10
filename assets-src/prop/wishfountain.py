# Street-gag wishing fountain (townlife-gags.ts: drops arc from the statue's head at z 2.9 and die below the water at 0.55;
# the plaque quad sits at glTF (0, 0.35, 2.42) 2.4 x 0.3 -> plaque face y -2.41): stone basin with a lipped rim and
# coins on it, glowing water, a pedestal, and the Unknown Gambler in gold - shrugging, pockets turned out, fedora on.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
S = 0xB8B0A0
basin = lathe([(0.0, 0.0), (2.42, 0.0), (2.42, 0.48), (2.5, 0.55), (2.48, 0.66), (2.2, 0.66), (2.2, 0.56), (0.0, 0.56)], (0, 0, 0), S, seg=16)
paint(basin, 0xD0C8B8, lambda c, n: c.z > 0.6)
G = "mustard"
parts = [basin, cyl(2.22, 0.06, (0, 0, 0.56), 0x3AA8D8, "glow", seg=16), box((2.5, 0.42, 0.36), (0, -2.2, 0.35), "paper", bevel=0.02),
         lathe([(0.0, 0.5), (0.45, 0.5), (0.45, 0.7), (0.3, 0.8), (0.26, 1.55), (0.4, 1.62), (0.4, 1.72), (0.0, 1.72)], (0, 0, 0), S, seg=8),
         ball(0.35, (0, 0, 2.05), G, seg=10, rings=6, scale=(1, 0.86, 1.43)), ball(0.22, (0, 0, 2.72), G, seg=10, rings=6),
         cyl(0.3, 0.04, (0, 0, 2.86), G, seg=12), cyl(0.17, 0.2, (0, 0, 2.96), G, seg=10), cyl(0.175, 0.05, (0, 0, 2.9), "ink", seg=10),
         *[box((0.14, 0.05, 0.18), (sx * 0.33, -0.05, 1.85), "white", bevel=0.01) for sx in (-1, 1)],
         *[ball(0.075, (sx * 0.62, 0, 2.47), G, seg=6, rings=4) for sx in (-1, 1)],
         *[cyl(0.06, 0.02, (2.32 * math.cos(a), 2.32 * math.sin(a), 0.665), G, seg=8) for a in (0.4, 1.3, 2.6, 4.0, 5.5)]]
parts += [rod((sx * 0.26, 0, 2.3), (sx * 0.5, 0, 2.13), r=0.07, color=G, seg=6, over=0.04) for sx in (-1, 1)]
parts += [rod((sx * 0.5, 0, 2.13), (sx * 0.62, 0, 2.45), r=0.06, color=G, seg=6, over=0.04) for sx in (-1, 1)]
parts += [ball(0.075, (sx * 0.5, 0, 2.13), G, seg=6, rings=4) for sx in (-1, 1)]
mend(node("wishfountain", parts), dissolve=1.0)
result = gate("prop", "wishfountain", 1800, view=(1.1, -1.3, 0.7))
