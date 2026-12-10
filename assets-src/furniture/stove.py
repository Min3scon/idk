# Cooker, 0.8 x 0.7 x 0.95: white range on ink feet, black hob with four glowing rings, a backguard with knobs, an oven
# door with a window and a chrome bar.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((0.8, 0.66, 0.88), (0, 0.02, 0.48), "white", bevel=0.03), *legs(0.7, 0.56, 0.05, r=0.03, color="ink", inset=0.05, y=0.02),
         box((0.8, 0.68, 0.04), (0, 0.01, 0.935), "ink", bevel=0.01),
         box((0.8, 0.06, 0.2), (0, 0.32, 1.04), "white", bevel=0.02),
         plate(0.66, 0.5, (0, -0.312, 0.4), "steel"), plate(0.44, 0.24, (0, -0.316, 0.44), "charcoal", depth=0.016),
         box((0.5, 0.05, 0.035), (0, -0.333, 0.7), "chrome", bevel=0.0),
         *[cyl(0.03, 0.04, (x, 0.28, 1.06), "ink", seg=6, rot=(90, 0, 0)) for x in (-0.28, -0.14, 0.0, 0.14, 0.28)]]
for sx in (-1, 1):
    for sy in (-1, 1):
        parts.append(cyl(0.11, 0.012, (sx * 0.18, 0.01 + sy * 0.15, 0.957), 0xFF6A20, "glow", seg=10))
node("stove", parts)
empty("top", (0, 0, 0.95))
result = gate("furniture", "stove", 1000, need=("top",))
