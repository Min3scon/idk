# Shop / bar / bank till counter, 4 x 0.8 x 1.05 (customers at -Y, clerk at +Y): teal body, cream top, ink kick
# plate and a pink stripe; a register with a glowing customer display and a cash drawer node (drawer_1, slides out
# towards the clerk), a glass candy jar and a service bell.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
base = box((0.46, 0.4, 0.17), (-1.0, 0.05, 1.12), "charcoal", bevel=0.02)
nodes = drawers(base, 0.25, -1.0, 0.38, 1.06, 1.18, 1, "grey", knob="ink", depth=0.3, gap=0.015, out=1)
parts = [box((3.94, 0.74, 0.99), (0, 0, 0.495), "teal", bevel=0.03),
         box((4.0, 0.8, 0.07), (0, 0, 1.015), "cream", bevel=0.025),
         plate(3.9, 0.12, (0, -0.372, 0.08), "ink"), plate(3.9, 0.08, (0, -0.372, 0.74), "pink"),
         *[plate(0.5, 0.5, (x, -0.372, 0.42), "darkteal") for x in (-1.4, -0.47, 0.47, 1.4)],
         base,
         box((0.36, 0.2, 0.08), (-1.0, 0.13, 1.25), "grey", bevel=0.02, rot=(-18, 0, 0)),
         plate(0.28, 0.13, (-1.0, 0.13, 1.295), "paper", rot=(-18, 0, 0)),
         cyl(0.025, 0.2, (-1.0, -0.05, 1.28), "ink", seg=6),
         box((0.34, 0.06, 0.16), (-1.0, -0.07, 1.42), "ink", bevel=0.02, rot=(10, 0, 0)),
         plate(0.28, 0.1, (-1.0, -0.104, 1.426), "neon_green", rot=(100, 0, 0), mat="glow"),
         cyl(0.11, 0.03, (1.0, 0.05, 1.06), "mustard", seg=10),
         cyl(0.03, 0.012, (1.5, 0.1, 1.055), "ink", seg=8),
         lathe([(0.06, 1.05), (0.06, 1.07), (0.03, 1.1), (0.0, 1.13)], (1.5, 0.1, 0), "mustard", seg=8)]
node("counter", parts + [cyl(0.105, 0.03, (1.0, 0.05, 1.29), "pink", seg=10), ball(0.03, (1.0, 0.05, 1.32), "pink", seg=6, rings=4),
                        cyl(0.1, 0.2, (1.0, 0.05, 1.175), "glass", "glass", seg=10)])
empty("top", (0, 0, 1.05))
result = gate("furniture", "counter", 1000, need=("top", "drawer_1"), attach={"drawer_1": ("counter",)})
