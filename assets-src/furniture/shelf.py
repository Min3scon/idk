# Shop shelving, 2.4 x 0.6 x 1.9 (shops, stock rooms, bars; scaled): teal uprights, cream back, four white shelves with
# yellow price strips, a header board, rows of toy boxes and cans. Back at +Y (on the wall).
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

rnd = header(seed=3)
W, D, H = 2.4, 0.6, 1.9
parts = [box((W - 0.04, 0.04, H - 0.04), (0, D / 2 - 0.03, H / 2), "cream", bevel=0.0),
         *[box((0.06, D, H), (sx * (W / 2 - 0.03), 0, H / 2), "teal", bevel=0.012) for sx in (-1, 1)],
         box((W, 0.08, 0.2), (0, -D / 2 + 0.06, H - 0.1), "teal", bevel=0.015),
         plate(W - 0.4, 0.12, (0, -D / 2 + 0.018, H - 0.1), "yellow")]
stock = []  # goods are joined, not unioned: booleans would split every shelf face around them
for z in (0.1, 0.55, 1.0, 1.42):
    parts.append(box((W - 0.08, D - 0.06, 0.04), (0, -0.01, z), "white", bevel=0.0))
    parts.append(plate(W - 0.14, 0.035, (0, -D / 2 + 0.018, z), "yellow", depth=0.02))
    if z < 1.4:
        stock += goods(rnd, -W / 2 + 0.1, W / 2 - 0.1, -0.03, z + 0.02, 0.4, wmin=0.14, wmax=0.26, hmax=0.34, cans=0.2)
node("shelf", parts, extra=stock)
result = gate("furniture", "shelf", 1000)
