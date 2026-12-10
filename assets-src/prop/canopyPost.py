# Gas-station canopy post (only drawn when the kit canopy, which has its own posts, is missing): white post on an orange
# kick collar with a cap plate.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [lathe([(0.0, 0.0), (0.4, 0.0), (0.4, 0.06), (0.32, 0.12), (0.32, 0.5), (0.0, 0.5)], (0, 0, 0), 0xFF6B00, seg=8),
         cyl(0.26, 4.6, (0, 0, 2.7), 0xF5F0E6, seg=8), cyl(0.34, 0.1, (0, 0, 4.98), 0xF5F0E6, seg=8)]
node("canopyPost", parts)
result = gate("prop", "canopyPost", 160, view=(1.4, -1.2, 0.6))
result["lod"] = lod("prop", "canopyPost", 30)
