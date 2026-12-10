# Clothes rack, 2.4 x 0.4 x 2 (scaled; also the gun shop wall rack): chrome rail on two posts with feet and a row of
# hanging shirts and coats in bright colours.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

rnd = header(seed=17)
parts = [rod((-1.15, 0, 0.0), (-1.15, 0, 1.95), r=0.03, color="chrome"), rod((1.15, 0, 0.0), (1.15, 0, 1.95), r=0.03, color="chrome"),
         rod((-1.18, 0, 1.92), (1.18, 0, 1.92), r=0.025, color="chrome"),
         box((0.12, 0.4, 0.05), (-1.15, 0, 0.025), "ink", bevel=0.0), box((0.12, 0.4, 0.05), (1.15, 0, 0.025), "ink", bevel=0.0)]
x = -1.0
while x < 1.0:
    t = rnd.uniform(0.07, 0.11)
    parts.append(box((t, 0.38, rnd.uniform(0.7, 0.95)), (x, 0, 1.94), rnd.choice(("red", "teal", "mustard", "pink", "navy", "lime", "purple")), bevel=0.0))
    parts[-1].data.transform(Matrix.Translation((0, 0, -parts[-1].dimensions.z / 2)))
    x += t + 0.04
node("rack", parts)
result = gate("furniture", "rack", 1000)
