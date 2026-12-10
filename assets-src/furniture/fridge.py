# Kitchen fridge, 0.9 x 0.75 x 1.9: rounded retro mint body on ink feet, freezer and main doors split by a groove,
# chunky chrome handles, a badge, fridge magnets and a kid's drawing.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
body = box((0.9, 0.7, 1.84), (0, 0, 0.98), "mint", bevel=0.09, seg=2)
cut([body], box((1.0, 0.04, 0.025), (0, -0.35, 1.32), "ink", bevel=0.0))
parts = [body, *legs(0.8, 0.6, 0.07, r=0.04, color="ink", inset=0.1),
         *[box((0.05, 0.06, l), (0.34, -0.375, z), "chrome", bevel=0.015) for z, l in ((1.58, 0.36), (0.98, 0.46))],
         plate(0.16, 0.05, (-0.25, -0.352, 1.7), "chrome"),
         plate(0.26, 0.2, (-0.12, -0.352, 0.95), "paper"), plate(0.18, 0.1, (-0.12, -0.354, 0.95), "yellow", depth=0.016),
         ball(0.035, (-0.12, -0.352, 1.06), "red", seg=6, rings=4, scale=(1, 0.5, 1)),
         ball(0.035, (0.05, -0.352, 1.5), "teal", seg=6, rings=4, scale=(1, 0.5, 1)),
         ball(0.035, (-0.2, -0.352, 1.48), "pink", seg=6, rings=4, scale=(1, 0.5, 1))]
node("fridge", parts)
result = gate("furniture", "fridge", 1000)
