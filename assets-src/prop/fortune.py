# Street-gag Fortune-O-Tron (townlife-gags.ts: sign quad at glTF (0, 0.9, 0.41) 0.9 x 0.24 -> front face y -0.4): purple
# cabinet on a gold base, a glazed booth (glass) with the turbaned teller and his glowing crystal ball, a gold crest with a
# glowing star, coin and card slots.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
torso = lathe([(0.0, 1.2), (0.26, 1.2), (0.22, 1.45), (0.12, 1.62), (0.0, 1.64)], (0, 0.02, 0), 0xA02040, seg=8)
parts = [box((1.08, 0.88, 0.1), (0, 0, 0.05), "mustard", bevel=0.02), box((1.0, 0.8, 1.15), (0, 0, 0.66), "purple", bevel=0.03),
         box((1.02, 0.82, 0.06), (0, 0, 1.2), "mustard", bevel=0.0), box((1.0, 0.25, 0.85), (0, 0.275, 1.62), 0x2A1240, bevel=0.0),
         *[box((0.12, 0.8, 0.85), (sx * 0.44, 0, 1.62), "purple", bevel=0.02) for sx in (-1, 1)],
         box((1.1, 0.9, 0.12), (0, 0, 2.08), "mustard", bevel=0.02), cyl(0.36, 0.1, (0, -0.3, 2.14), "mustard", seg=12, rot=(90, 0, 0)),
         ball(0.08, (0, -0.3, 2.52), 0xFFF35C, "glow", seg=6, rings=4), torso, ball(0.16, (0, 0.02, 1.76), "skin", seg=10, rings=6),
         ball(0.17, (0, 0.02, 1.9), "red", seg=10, rings=6, scale=(1, 1, 0.7)), ball(0.035, (0, -0.15, 1.9), 0x7DFF5C, "glow", seg=6, rings=4),
         *[ball(0.022, (sx * 0.055, -0.13, 1.79), "ink", seg=6, rings=4) for sx in (-1, 1)],
         box((0.13, 0.03, 0.03), (0, -0.145, 1.72), "ink", bevel=0.0),
         *[rod((sx * 0.2, 0.0, 1.52), (sx * 0.13, -0.2, 1.42), r=0.045, color=0xA02040, seg=6, over=0.02) for sx in (-1, 1)],
         *[ball(0.05, (sx * 0.13, -0.2, 1.42), "skin", seg=6, rings=4) for sx in (-1, 1)],
         lathe([(0.0, 1.22), (0.09, 1.22), (0.05, 1.27), (0.07, 1.3), (0.0, 1.3)], (0, -0.2, 0), "mustard", seg=8),
         ball(0.13, (0, -0.2, 1.38), 0x9AD8FF, "glow", seg=10, rings=6),
         plate(0.1, 0.16, (0.36, -0.401, 0.45), "mustard"), plate(0.02, 0.1, (0.36, -0.404, 0.45), "ink"), plate(0.3, 0.05, (0, -0.402, 0.5), "ink")]
glass = [box((0.76, 0.02, 0.8), (0, -0.37, 1.63), "glass", "glass", bevel=0.0)]
mend(node("fortune", parts + glass), dissolve=1.0)
result = gate("prop", "fortune", 1600, view=(1.1, -1.3, 0.6))
