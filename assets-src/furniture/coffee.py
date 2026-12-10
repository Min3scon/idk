# Coffee table, 1.1 x 0.6 x 0.42: rounded wooden top on tapered legs, a lower shelf with magazines, a mug.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((1.1, 0.6, 0.07), (0, 0, 0.385), "wood", bevel=0.03, seg=2),
         box((0.96, 0.46, 0.03), (0, 0, 0.13), "darkwood", bevel=0.0),
         *legs(1.0, 0.5, 0.36, r=0.035, color="darkwood", inset=0.05, foot=0.022),
         box((0.3, 0.22, 0.02), (0.2, 0.02, 0.15), "red", bevel=0.0, rot=(0, 0, 10)),
         box((0.28, 0.2, 0.02), (0.22, 0.0, 0.165), "teal", bevel=0.0, rot=(0, 0, -5)),
         cyl(0.045, 0.1, (-0.3, 0.05, 0.465), "white", seg=8), box((0.03, 0.06, 0.05), (-0.355, 0.05, 0.47), "white", bevel=0.0),
         box((0.18, 0.06, 0.025), (0.25, -0.1, 0.43), "ink", bevel=0.0, rot=(0, 0, -20))]
node("coffee", parts)
result = gate("furniture", "coffee", 1000)
