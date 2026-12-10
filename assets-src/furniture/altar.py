# Chapel altar, 3 x 0.9 x 1: white cloth-draped table with a pink runner and a gold band, two candlesticks with glowing
# flames, a vase of pink and white flowers and a big pink heart (Chapel of Questionable Vows).
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((3.0, 0.9, 1.0), (0, 0, 0.5), "white", bevel=0.03), box((0.6, 0.94, 0.012), (0, 0, 1.0), "pink", bevel=0.0),
         plate(0.6, 0.85, (0, -0.452, 0.55), "pink"), plate(2.9, 0.06, (0, -0.452, 0.9), "mustard")]
for sx in (-1, 1):
    parts += [cyl(0.07, 0.03, (sx * 1.1, 0.1, 1.01), "mustard", seg=8), cyl(0.025, 0.25, (sx * 1.1, 0.1, 1.14), "mustard", seg=6),
              cyl(0.03, 0.18, (sx * 1.1, 0.1, 1.35), "paper", seg=6), ball(0.025, (sx * 1.1, 0.1, 1.47), "lamp", "glow", seg=6, rings=4, scale=(1, 1, 1.6))]
parts += [lathe([(0.0, 0.99), (0.06, 0.99), (0.09, 1.08), (0.05, 1.2), (0.0, 1.2)], (0.45, 0.1, 0), "lilac", seg=8),
          *[ball(0.06, (0.45 + dx, 0.1, 1.24 + dz), c, seg=6, rings=4) for dx, dz, c in ((-0.05, 0, "pink"), (0.05, 0.02, "white"), (0, 0.07, "pink"))],
          ball(0.14, (-0.08, 0.25, 1.22), "pink", seg=8, rings=5, scale=(1, 0.4, 1)), ball(0.14, (0.08, 0.25, 1.22), "pink", seg=8, rings=5, scale=(1, 0.4, 1)),
          box((0.2, 0.05, 0.2), (0, 0.25, 1.13), "pink", bevel=0.0, rot=(0, 45, 0)),
          box((0.06, 0.06, 0.12), (0, 0.25, 1.03), "mustard", bevel=0.0)]
node("altar", parts)
empty("top", (0, 0, 1.0))
result = gate("furniture", "altar", 1000, need=("top",))
