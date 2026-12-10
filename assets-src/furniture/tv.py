# TV on a stand, 1.5 x 0.5 x 1.2: wooden cabinet with two doors, a chunky ink TV with a glowing screen and rabbit
# ears, a games console with a pad.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((1.5, 0.5, 0.42), (0, 0, 0.3), "wood", bevel=0.03),
         *legs(1.4, 0.4, 0.1, r=0.035, color="ink", inset=0.06),
         *[plate(0.66, 0.3, (sx * 0.36, -0.252, 0.3), "darkwood") for sx in (-1, 1)],
         *[ball(0.025, (sx * 0.08, -0.262, 0.3), "mustard", seg=6, rings=4) for sx in (-1, 1)],
         box((0.36, 0.2, 0.06), (0, 0.05, 0.54), "ink", bevel=0.0),
         box((1.12, 0.14, 0.64), (0, 0.06, 0.87), "ink", bevel=0.05),
         plate(0.98, 0.52, (0, -0.012, 0.88), "screen", mat="glow"),
         rod((0, 0.06, 1.18), (-0.22, 0.06, 1.42), r=0.008, color="chrome"), rod((0, 0.06, 1.18), (0.2, 0.06, 1.44), r=0.008, color="chrome"),
         ball(0.025, (-0.22, 0.06, 1.42), "red", seg=6, rings=4), ball(0.025, (0.2, 0.06, 1.44), "red", seg=6, rings=4),
         box((0.36, 0.22, 0.06), (0.45, -0.08, 0.54), "purple", bevel=0.015),
         box((0.16, 0.08, 0.03), (-0.45, -0.12, 0.525), "charcoal", bevel=0.0, rot=(0, 0, 20))]
node("tv", parts)
empty("top", (0, 0, 1.2))
result = gate("furniture", "tv", 1000, need=("top",))
