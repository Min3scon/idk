# Dock gantry crane (four legs at x +-4, y +-5 = the colliders, r 0.6): portal frame with bracing and rail bogies, twin box
# girders 30 m long out over the water (-Y = glTF +Z), an A-frame with stays, the machinery house, the trolley + cab and a
# spreader on its ropes, a red warning light on the boom tip.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
O = 0xF2A01A
parts = [box((0.8, 0.8, 18.0), (sx * 4, sy * 5, 9.0), O, bevel=0.0) for sx in (-1, 1) for sy in (-1, 1)]
parts += [box((1.0, 1.4, 0.55), (sx * 4, sy * 5, 0.3), "ink", bevel=0.03) for sx in (-1, 1) for sy in (-1, 1)]
parts += [cyl(0.24, 0.2, (sx * 4 + dx, sy * 5 + dy, 0.24), "charcoal", seg=8, rot=(0, 90, 0)) for sx in (-1, 1) for sy in (-1, 1) for dx in (-0.55, 0.55) for dy in (-0.42, 0.42)]
parts += [box((0.9, 11.0, 0.9), (sx * 4, 0, 18.0), O, bevel=0.0) for sx in (-1, 1)]
parts += [box((8.8, 0.86, 0.86), (0, sy * 5, 18.0), O, bevel=0.0) for sy in (-1, 1)]
parts += [box((8.0, 0.5, 0.5), (0, sy * 5, 6.0), O, bevel=0.0) for sy in (-1, 1)]
parts += [box((0.9, 30.0, 1.2), (sx * 3.6, -8.0, 19.0), O, bevel=0.0) for sx in (-1, 1)]
parts += [box((8.0, 0.4, 0.4), (0, y, 19.0), O, bevel=0.0) for y in (6.5, 1.5, -3.5, -8.5, -13.5, -18.5, -22.5)]
parts += [box((8.0, 3.2, 0.2), (0, 4.6, 19.45), O, bevel=0.0), box((4.0, 3.0, 2.4), (0, 4.6, 20.6), "white", bevel=0.05), box((4.1, 3.1, 0.25), (0, 4.6, 21.85), "red", bevel=0.0)]
parts += [box((2.6, 2.0, 0.65), (0, -3.0, 18.52), "charcoal", bevel=0.03), box((2.4, 2.4, 2.15), (0, -3.0, 17.17), "white", bevel=0.05),
          plate(1.9, 0.9, (0, -4.205, 17.45), "screen"), plate(1.7, 0.8, (1.205, -3.0, 17.45), "screen", rot=(90, 0, 90)),
          plate(1.7, 0.8, (-1.205, -3.0, 17.45), "screen", rot=(90, 0, -90)), box((6.0, 1.2, 0.45), (0, -3.0, 7.8), "mustard", bevel=0.03),
          ball(0.35, (0, -22.5, 19.5), 0xFF2040, "glow", seg=8, rings=5)]
thin = [rod((sx * 4, -5, 1.0), (sx * 4, 5, 17.4), r=0.16, color=O, seg=6, over=0.1) for sx in (-1, 1)]
thin += [rod((sx * 4, 5, 6.3), (sx * 4, -5, 17.4), r=0.16, color=O, seg=6, over=0.1) for sx in (-1, 1)]
thin += [rod((sx * 3.6, 2.0, 19.5), (0, 2.0, 26.0), r=0.3, color=O, seg=6, over=0.1) for sx in (-1, 1)]
thin += [rod((0, 2.0, 26.0), (sx * 3.6, -22.0, 19.55), r=0.07, color="ink", seg=4, over=0.05) for sx in (-1, 1)]
thin += [rod((0, 2.0, 26.0), (sx * 3.6, 6.5, 19.55), r=0.07, color="ink", seg=4, over=0.05) for sx in (-1, 1)]
thin += [rod((dx, -3.0 + dy, 8.0), (dx, -3.0 + dy, 16.15), r=0.05, color="ink", seg=4, over=0.03) for dx in (-0.9, 0.9) for dy in (-0.3, 0.3)]
mend(node("crane", parts, extra=thin), dissolve=1.0)
result = gate("prop", "crane", 2400, view=(1.2, -1.0, 0.6))
result["lod"] = lod("prop", "crane", 260)
