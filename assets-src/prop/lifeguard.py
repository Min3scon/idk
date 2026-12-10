# Lifeguard tower (collider 2.4 x 2.4): splayed white legs with braces, a plank deck at 2 m, a mint hut with a window
# (-Y), a red cross, a red sloped roof with a flag, a life ring on its side and a ladder up the back (+Y).
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((2.2, 2.2, 0.14), (0, 0, 2.0), "wood", bevel=0.02), box((1.7, 1.4, 1.3), (0, 0.3, 2.7), 0x8FE0C0, bevel=0.03),
         plate(1.1, 0.5, (0, -0.401, 2.85), 0x3A6A8A), box((1.95, 1.85, 0.1), (0, 0.28, 3.42), "red", bevel=0.02, rot=(-6, 0, 0)),
         plate(0.36, 0.1, (0.851, 0.3, 2.75), "red", rot=(90, 0, 90)), plate(0.1, 0.36, (0.852, 0.3, 2.75), "red", rot=(90, 0, 90)),
         lathe([(0.17, 0.0), (0.27, 0.0), (0.27, 0.07), (0.17, 0.07)], (-0.9, 0.3, 2.68), "orange", seg=10, rot=(0, 90, 0), loop=True),
         box((0.6, 0.02, 0.34), (1.12, 0.9, 4.25), "red", bevel=0.0)]
thin = [rod((sx * 1.05, sy * 1.05, 0.0), (sx * 0.85, sy * 0.85, 1.95), r=0.08, color="white", seg=6, over=0.02) for sx in (-1, 1) for sy in (-1, 1)]
thin += [rod((sx * 1.0, -1.0, 0.3), (sx * 0.88, 0.88, 1.6), r=0.04, color="white", seg=4, over=0.05) for sx in (-1, 1)]
thin += [rod((-1.0, sy * 1.0, 0.3), (0.88, sy * 0.88, 1.6), r=0.04, color="white", seg=4, over=0.05) for sy in (-1, 1)]
thin += [rod((x, -1.05, 2.05), (x, -1.05, 2.95), r=0.035, color="white", seg=4) for x in (-1.05, 1.05)]
thin += [rod((-1.07, -1.05, 2.9), (1.07, -1.05, 2.9), r=0.035, color="white", seg=4)]
thin += [rod((sx * 1.05, -1.07, 2.9), (sx * 0.84, -0.4, 2.9), r=0.035, color="white", seg=4) for sx in (-1, 1)]
thin += [rod((dx, 1.12, 0.0), (dx, 1.12, 2.0), r=0.035, color="white", seg=4) for dx in (-0.3, 0.3)]
thin += [rod((-0.32, 1.12, z), (0.32, 1.12, z), r=0.025, color="white", seg=4) for z in (0.35, 0.7, 1.05, 1.4, 1.75)]
thin += [rod((0.82, 0.9, 3.4), (0.82, 0.9, 4.45), r=0.025, color="white", seg=4)]
node("lifeguard", parts, extra=thin)
result = gate("prop", "lifeguard", 1000, view=(1.2, -1.3, 0.6))
result["lod"] = lod("prop", "lifeguard", 170)
