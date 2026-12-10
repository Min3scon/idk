# Boss's executive desk, 2 x 1.7 footprint, top 0.8: dark wood slab on two pedestals with a gold trim, a pull-out
# drawer node (drawer_1, slides out towards the chair at +Y), green banker's lamp, phone, cigar box; leather chair node.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
Y = -0.375
peds = [box((0.5, 0.85, 0.72), (sx * 0.7, Y, 0.37), "darkwood", bevel=0.025) for sx in (-1, 1)]
drawer = drawers(peds[1], 0.05, 0.7, 0.4, 0.46, 0.7, 1, "brown", knob="mustard", depth=0.4, out=1)
parts = peds + [
    box((2.0, 0.95, 0.08), (0, Y, 0.76), "darkwood", bevel=0.03),
    box((2.02, 0.97, 0.025), (0, Y, 0.725), "mustard", bevel=0.008),
    box((0.9, 0.05, 0.6), (0, -0.78, 0.42), "brown", bevel=0.015),
    plate(0.7, 0.4, (0, -0.806, 0.44), "darkwood"),
    *[plate(0.38, 0.5, (sx * 0.7, -0.801, 0.38), "brown") for sx in (-1, 1)],
    box((0.3, 0.2, 0.03), (-0.65, -0.55, 0.81), "darkwood", bevel=0.0),
    cyl(0.025, 0.3, (-0.65, -0.6, 0.95), "mustard", seg=6),
    box((0.36, 0.14, 0.09), (-0.6, -0.6, 1.12), "green", "toon", bevel=0.035),
    box((0.3, 0.1, 0.02), (-0.6, -0.6, 1.07), "lamp", "glow", bevel=0.0),
    box((0.24, 0.18, 0.06), (0.55, -0.45, 0.82), "red", bevel=0.02),
    box((0.2, 0.05, 0.05), (0.55, -0.45, 0.875), "ink", bevel=0.0),
    box((0.2, 0.14, 0.06), (0.1, -0.6, 0.82), "brown", bevel=0.0),
    box((0.3, 0.22, 0.015), (0.0, -0.2, 0.805), "paper", bevel=0.0, rot=(0, 0, -8)),
]
mend(node("bigdesk", parts), 2)
ch = [box((0.62, 0.56, 0.14), (0, 0, 0.42), "red", bevel=0.05),
      box((0.6, 0.14, 0.72), (0, 0.24, 0.82), "red", bevel=0.06),
      box((0.1, 0.46, 0.18), (-0.33, 0.02, 0.56), "brown", bevel=0.04), box((0.1, 0.46, 0.18), (0.33, 0.02, 0.56), "brown", bevel=0.04),
      cyl(0.05, 0.32, (0, 0, 0.2), "chrome", seg=6), cyl(0.28, 0.05, (0, 0, 0.03), "ink", seg=10)]
node("chair", at(ch, (0, 0.5, 0)))
empty("top", (0, 0, 0.8))
result = gate("furniture", "bigdesk", 1000, need=("top", "chair", "drawer_1"), attach={"drawer_1": ("bigdesk",)})
