# Bush: three squashed toy blobs in two greens.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [ball(0.85, (0, 0, 0.45), "green", seg=9, rings=5, scale=(1, 1, 0.7)), ball(0.55, (0.45, -0.3, 0.55), "lime", seg=8, rings=5),
         ball(0.5, (-0.45, 0.25, 0.5), "olive", seg=8, rings=5)]
node("bush", parts)
result = gate("prop", "bush", 600)
result["lod"] = lod("prop", "bush", 24)
