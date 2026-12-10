# Street-gag payphone (townlife-gags.ts: PHONE sign quad at glTF (0, 1.97, 0.38), 0.6 x 0.18 -> the hood face at y -0.37):
# grey post, blue phone with a chrome face, 12 keys, a lit display, coin slot, the handset in its cradle with a coiled
# cord, a phone-book shelf, privacy wings and the hood.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [lathe([(0.0, 0.0), (0.18, 0.0), (0.14, 0.05), (0.07, 0.12), (0.0, 0.12)], (0, 0, 0), 0x777777, seg=8),
         cyl(0.06, 1.95, (0, 0, 0.97), 0x777777, seg=8), box((0.5, 0.25, 0.8), (0, -0.12, 1.5), 0x2A6AD0, bevel=0.03),
         box((0.7, 0.5, 0.3), (0, -0.12, 2.0), 0x2A6AD0, bevel=0.02), *[box((0.04, 0.45, 0.72), (sx * 0.33, -0.15, 1.53), 0x2A6AD0, bevel=0.0) for sx in (-1, 1)],
         plate(0.34, 0.56, (0.06, -0.245, 1.5), "chrome"), plate(0.18, 0.06, (0.08, -0.252, 1.72), "screen", mat="glow"),
         plate(0.06, 0.012, (0.18, -0.252, 1.64), "ink"), box((0.5, 0.2, 0.06), (0, -0.3, 1.08), 0x2A6AD0, bevel=0.0),
         box((0.24, 0.14, 0.05), (0.05, -0.3, 1.135), "yellow", bevel=0.0),
         box((0.08, 0.06, 0.06), (-0.17, -0.27, 1.66), "chrome", bevel=0.0), box((0.07, 0.07, 0.28), (-0.17, -0.3, 1.5), "ink", bevel=0.02),
         *[ball(0.05, (-0.17, -0.32, z), "ink", seg=6, rings=4) for z in (1.38, 1.62)]]
parts += [box((0.04, 0.012, 0.035), (0.03 + 0.055 * i, -0.252, 1.58 - 0.05 * j), "charcoal", bevel=0.0) for i in range(3) for j in range(4)]
cord = [(-0.17, -0.3, 1.36), (-0.22, -0.31, 1.3), (-0.16, -0.31, 1.25), (-0.22, -0.3, 1.2), (-0.21, -0.25, 1.16)]
parts += [rod(a, b, r=0.012, color="ink", seg=4, over=0.008) for a, b in zip(cord, cord[1:])]
mend(node("payphone", parts), dissolve=1.0)
result = gate("prop", "payphone", 900, view=(1.1, -1.3, 0.6))
