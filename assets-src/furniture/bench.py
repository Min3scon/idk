# Pew / bench, 3 x 0.6, seat 0.5 (chapel rows, halls, lobbies, cells; scaled to length): wooden seat and back,
# chunky dark end panels, a pink cushion and a kick rail. Back at +Y.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [
    box((2.94, 0.46, 0.08), (0, -0.05, 0.45), "wood", bevel=0.03),
    box((2.84, 0.4, 0.06), (0, -0.07, 0.5), "pink", bevel=0.025, seg=2),
    box((2.94, 0.07, 0.5), (0, 0.2, 0.71), "wood", bevel=0.03),
    box((2.94, 0.1, 0.06), (0, 0.2, 0.97), "darkwood", bevel=0.02),
    box((2.88, 0.04, 0.1), (0, 0.1, 0.14), "darkwood", bevel=0.0),
]
for sx in (-1, 1):
    parts.append(box((0.08, 0.58, 0.92), (sx * 1.46, 0.0, 0.46), "darkwood", bevel=0.035, seg=2))
    parts.append(ball(0.07, (sx * 1.46, 0.0, 0.92), "darkwood", seg=8, rings=5, scale=(0.7, 1, 0.7)))
node("bench", parts)
empty("top", (0, 0, 0.5))
result = gate("furniture", "bench", 1000, need=("top",))
