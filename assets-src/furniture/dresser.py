# Bedroom dresser, 1.2 x 0.5 x 0.9: wooden chest on bun feet with three drawer nodes drawer_1..3 (gold knobs),
# a lace runner and a pink vase with a daisy on top.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
body = box((1.2, 0.5, 0.78), (0, 0, 0.47), "wood", bevel=0.03)
nodes = drawers(body, -0.25, 0, 1.04, 0.1, 0.84, 3, "brown", knob="mustard", depth=0.32, handle="knob")
parts = [body, box((1.26, 0.56, 0.05), (0, 0, 0.875), "darkwood", bevel=0.02),
         *[ball(0.06, (sx * 0.5, sy * 0.18, 0.06), "darkwood", seg=6, rings=4) for sx in (-1, 1) for sy in (-1, 1)],
         box((0.8, 0.3, 0.012), (0, 0, 0.9), "paper", bevel=0.0),
         lathe([(0.0, 0.89), (0.07, 0.895), (0.09, 0.95), (0.06, 1.05), (0.04, 1.08), (0.05, 1.1), (0.0, 1.1)], (0.35, 0, 0), "pink", seg=10),
         rod((0.35, 0, 1.08), (0.37, 0, 1.25), r=0.008, color="green"),
         cyl(0.05, 0.02, (0.37, -0.01, 1.26), "white", seg=8, rot=(90, 0, 0)),
         ball(0.022, (0.37, -0.025, 1.26), "yellow", seg=6, rings=4)]
mend(node("dresser", parts), 2)
empty("top", (0, 0, 0.9))
result = gate("furniture", "dresser", 1000, need=("top", "drawer_1", "drawer_2", "drawer_3"),
              attach={n.name: ("dresser",) for n in nodes})
