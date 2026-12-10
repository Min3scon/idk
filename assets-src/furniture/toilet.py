# Toilet, 0.5 x 0.7 x 0.8: white pedestal and bowl, a pink seat ring, a tank on the wall side (+Y) with a chrome lever.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [cyl(0.13, 0.32, (0, -0.02, 0.16), "white", seg=10, r2=0.17),
         ball(0.22, (0, -0.06, 0.37), "white", seg=12, rings=6, scale=(0.95, 1.15, 0.6)),
         lathe([(0.13, -0.02), (0.21, -0.02), (0.21, 0.02), (0.13, 0.02)], (0, -0.06, 0.48), "pink", seg=12, scale=(0.95, 1.15, 1), loop=True),
         box((0.46, 0.2, 0.44), (0, 0.24, 0.6), "white", bevel=0.04), box((0.5, 0.22, 0.04), (0, 0.24, 0.83), "white", bevel=0.015),
         box((0.08, 0.04, 0.02), (-0.15, 0.13, 0.74), "chrome", bevel=0.0)]
node("toilet", parts)
result = gate("furniture", "toilet", 1000)
