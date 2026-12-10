# Bookshelf, 1.2 x 0.4 x 1.9 (living rooms, offices, studies; scaled): wooden case on a plinth, four shelves of
# chunky coloured books (some leaning), a globe and a little trophy. Back at +Y.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

rnd = header(seed=5)
W, D, H = 1.2, 0.4, 1.9
parts = [box((W - 0.06, 0.03, H - 0.06), (0, D / 2 - 0.03, H / 2), "darkwood", bevel=0.0),
         *[box((0.06, D, H), (sx * (W / 2 - 0.03), 0, H / 2), "wood", bevel=0.015) for sx in (-1, 1)],
         box((W + 0.04, D + 0.04, 0.06), (0, 0, H - 0.03), "wood", bevel=0.02),
         box((W, D, 0.12), (0, 0, 0.06), "darkwood", bevel=0.01)]
stock = []  # books are joined, not unioned (cheaper)
cols = ("red", "teal", "mustard", "navy", "pink", "green", "orange", "purple", "paper")
for i, z in enumerate((0.1, 0.55, 1.0, 1.42)):
    if i:
        parts.append(box((W - 0.1, D - 0.04, 0.04), (0, 0, z), "wood", bevel=0.0))
    x, end = -W / 2 + 0.08, (W / 2 - 0.36) if i % 2 else (W / 2 - 0.08)
    while x < end - 0.1:
        t, h = rnd.uniform(0.06, 0.1), rnd.uniform(0.22, 0.34)
        lean = 12 if rnd.random() < 0.15 else 0
        stock.append(box((t, D * 0.75, h), (x + t / 2, -0.02, z + 0.015 + h / 2), rnd.choice(cols), bevel=0.0, rot=(0, lean, 0)))
        x += t + (0.05 if lean else 0.006)
    if i == 1:
        parts += [cyl(0.05, 0.03, (W / 2 - 0.2, 0, z + 0.03), "mustard", seg=8), rod((W / 2 - 0.2, 0, z + 0.04), (W / 2 - 0.2, 0, z + 0.14), r=0.012, color="mustard"),
                  ball(0.11, (W / 2 - 0.2, 0, z + 0.24), "blue", seg=8, rings=5)]
    if i == 3:
        parts += [cyl(0.06, 0.06, (W / 2 - 0.2, 0, z + 0.05), "darkwood", seg=8),
                  lathe([(0.0, z + 0.08), (0.03, z + 0.08), (0.02, z + 0.15), (0.07, z + 0.25), (0.0, z + 0.24)], (W / 2 - 0.2, 0, 0), "mustard", seg=8)]
node("bookshelf", parts, extra=stock)
result = gate("furniture", "bookshelf", 1000)
