# Burlap money sack with a big green dollar, tied neck, coins and a bill poking out. Grip at the knot.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
from lib import *

begin()
bag = soft(lathe([(0, -0.38), (0.12, -0.37), (0.175, -0.31), (0.19, -0.22), (0.16, -0.12), (0.08, -0.06),
           (0.045, -0.04)], color="tan", seg=10, scale=(1.05, 0.95, 1)), 1, 0.5)
parts = [
    bag,
    lathe([(0.04, -0.045), (0.055, -0.045), (0.06, -0.02), (0.055, 0.0), (0.04, 0.0)], color="brown", seg=8, loop=True),  # rope tie
    lathe([(0.04, 0.0), (0.07, 0.04), (0.06, 0.05), (0.0, 0.03)], color="tan", seg=10),  # tuft
    cyl(0.024, 0.006, (0.02, 0.0, 0.055), "mustard", seg=8, rot=(70, 0, 20)),
    cyl(0.024, 0.006, (-0.03, 0.01, 0.05), "yellow", seg=8, rot=(60, 0, -30)),
    plate(0.04, 0.07, (0.0, 0.03, 0.06), "lime", rot=(70, 0, 15)),
]
# stickers follow the bag's curve and are joined, not unioned (booleans of thin curved decals leave open edges)
decals = [conform(text("$", 0.17, (0, -0.19, -0.22), "green", depth=0.02), bag, 0.005),
          conform(box((0.06, 0.02, 0.06), (0.1, -0.2, -0.27), "wood", bevel=0.004), bag, 0.004)]  # patch
node("cashbag", parts, smooth_angle=60, extra=decals)
empty("grip")
result = gate("handheld", "cashbag", 800, need=("grip",), view=(0.5, -1.0, 0.3))
