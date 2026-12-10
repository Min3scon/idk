# Water cooler, 0.5 x 0.5 x 1.3: white stand with red and blue taps over an ink drip tray, a glowing water bottle on top
# and a cup tube on the side.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((0.4, 0.4, 0.95), (0, 0, 0.475), "white", bevel=0.04),
         lathe([(0.0, 0.92), (0.05, 0.92), (0.05, 1.0), (0.15, 1.04), (0.16, 1.26), (0.12, 1.3), (0.0, 1.3)], (0, 0, 0), "screen", "glow", seg=10),
         box((0.04, 0.05, 0.05), (-0.08, -0.215, 0.75), "red", bevel=0.0), box((0.04, 0.05, 0.05), (0.08, -0.215, 0.75), "blue", bevel=0.0),
         box((0.28, 0.1, 0.03), (0, -0.23, 0.55), "ink", bevel=0.0),
         cyl(0.04, 0.3, (0.225, 0, 0.6), "paper", seg=6)]
node("water", parts)
result = gate("furniture", "water", 1000)
