# Street-gag newspaper box (townlife-gags.ts: DAILY NONSENSE quad at glTF (0, 1.0, 0.24) 0.5 x 0.18 -> front face y -0.225):
# red box on a charcoal stand, ink lid, a window with today's paper behind it, a chrome pull handle and a coin box.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((0.5, 0.45, 0.04), (0, 0, 0.02), "ink", bevel=0.01), box((0.3, 0.3, 0.36), (0, 0, 0.21), "charcoal", bevel=0.0),
         box((0.55, 0.45, 0.78), (0, 0, 0.73), "red", bevel=0.03), box((0.6, 0.5, 0.05), (0, 0, 1.14), "ink", bevel=0.015),
         plate(0.44, 0.3, (0, -0.232, 0.66), "charcoal", depth=0.02), plate(0.36, 0.24, (0, -0.236, 0.65), "paper"),
         plate(0.28, 0.035, (0, -0.239, 0.73), "ink"), *[plate(0.13, 0.012, (x, -0.239, z), "grey") for x in (-0.08, 0.08) for z in (0.66, 0.62, 0.58)],
         rod((-0.15, -0.262, 0.5), (0.15, -0.262, 0.5), r=0.014, color="chrome", seg=4, over=0.01),
         *[rod((x, -0.22, 0.5), (x, -0.265, 0.5), r=0.012, color="chrome", seg=4) for x in (-0.14, 0.14)],
         box((0.14, 0.12, 0.12), (0.15, 0.06, 1.21), "steel", bevel=0.02), plate(0.05, 0.01, (0.15, 0.0, 1.24), "ink")]
mend(node("news", parts), dissolve=1.0)
result = gate("prop", "news", 600, view=(1.1, -1.3, 0.6))
