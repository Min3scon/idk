# Kitchen run, 2.4 x 0.7, worktop 0.95: cream base units with teal doors on an ink plinth, a sunk steel sink with a
# chrome tap, a tiled splashback, pink wall cupboards above, a red kettle. Back at +Y (on the wall).
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
top = box((2.44, 0.7, 0.05), (0, 0, 0.945), "paper", bevel=0.015)
body = box((2.4, 0.64, 0.84), (0, 0.03, 0.51), "cream", bevel=0.02)
cut([top, body], box((0.5, 0.36, 0.25), (0.6, -0.03, 0.97), "steel", bevel=0.0))
splash = box((2.4, 0.04, 0.54), (0, 0.33, 1.2), "white", bevel=0.0)
slice(splash, 2, [1.1, 1.16])
paint(splash, "mint", lambda c, n: 1.1 < c.z < 1.16)
parts = [box((2.3, 0.6, 0.1), (0, 0.03, 0.05), "ink", bevel=0.0),
         body, top, splash,
         rod((0.6, 0.25, 0.96), (0.6, 0.25, 1.2), r=0.02, color="chrome"), rod((0.6, 0.25, 1.2), (0.6, 0.08, 1.2), r=0.02, color="chrome"),
         box((2.4, 0.34, 0.6), (0, 0.18, 1.75), "pink", bevel=0.02),
         lathe([(0.0, 0.97), (0.09, 0.97), (0.1, 1.08), (0.06, 1.15), (0.0, 1.16)], (-0.7, 0.05, 0), "red", seg=8),
         box((0.03, 0.12, 0.03), (-0.6, 0.05, 1.07), "ink", bevel=0.0)]
for k in range(4):
    x = -0.9 + k * 0.6
    parts += [plate(0.56, 0.7, (x, -0.292, 0.5), "teal"), box((0.03, 0.05, 0.18), (x + 0.2, -0.305, 0.72), "ink", bevel=0.0),
              plate(0.56, 0.54, (x, 0.008, 1.75), "salmon", rot=(90, 0, 0)), box((0.18, 0.05, 0.03), (x, -0.012, 1.52), "ink", bevel=0.0)]
node("kitchen", parts)
empty("top", (0, 0, 0.95))
result = gate("furniture", "kitchen", 1000, need=("top",))
