# Dinette, 1.9 x 1.7 footprint: a small wooden table (top 0.75) on a pedestal with a glowing candle, a chair each side.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((0.9, 0.8, 0.06), (0, 0, 0.72), "wood", bevel=0.025, seg=2),
         cyl(0.05, 0.7, (0, 0, 0.35), "darkwood", seg=8), cyl(0.26, 0.04, (0, 0, 0.02), "darkwood", seg=10, bevel=0.01),
         cyl(0.07, 0.03, (0, 0, 0.765), "mustard", seg=8), cyl(0.03, 0.1, (0, 0, 0.82), "paper", seg=6),
         ball(0.025, (0, 0, 0.885), "lamp", "glow", seg=6, rings=4, scale=(1, 1, 1.5))]
node("dinette", parts)
node("chair_n", at(chair("red"), (0, 0.62, 0)))
node("chair_s", at(chair("red"), (0, -0.62, 0), 180))
empty("size", (0.95, -0.85, 0.75))
result = gate("furniture", "dinette", 1000, need=("size",))
