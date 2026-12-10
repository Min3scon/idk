# Floor lamp, 0.5 x 0.5 x 1.6: ink base, thin pole, a glowing drum shade with ink rims and a gold finial.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [cyl(0.2, 0.05, (0, 0, 0.025), "ink", seg=12, bevel=0.015),
         cyl(0.022, 1.3, (0, 0, 0.68), "charcoal", seg=6),
         cyl(0.24, 0.34, (0, 0, 1.38), "lamp", "glow", seg=12, r2=0.16),
         cyl(0.245, 0.03, (0, 0, 1.225), "ink", seg=12), cyl(0.165, 0.03, (0, 0, 1.535), "ink", seg=12),
         ball(0.035, (0, 0, 1.575), "mustard", seg=6, rings=4)]
node("lamp", parts)
empty("size", (0.25, -0.25, 1.6))
result = gate("furniture", "lamp", 1000)
