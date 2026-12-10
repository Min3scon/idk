# Diner booth, 1.4 x 1.9: two red padded benches (seat 0.45) facing across a cream table with chrome edging, ketchup,
# mustard and a napkin box. Benches are their own nodes (seat_n, seat_s).
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((1.2, 0.8, 0.06), (0, 0, 0.75), "cream", bevel=0.02), box((1.22, 0.82, 0.03), (0, 0, 0.715), "chrome", bevel=0.0),
         cyl(0.05, 0.72, (0, 0, 0.36), "chrome", seg=8), cyl(0.24, 0.04, (0, 0, 0.02), "ink", seg=10),
         cyl(0.035, 0.16, (0.3, 0.1, 0.86), "red", seg=6), cyl(0.035, 0.16, (0.38, 0.1, 0.86), "yellow", seg=6),
         box((0.14, 0.08, 0.12), (-0.35, 0.1, 0.84), "chrome", bevel=0.0)]
node("booth", parts)
for name, s in (("seat_n", 1), ("seat_s", -1)):
    b = [box((1.4, 0.42, 0.32), (0, s * 0.7, 0.16), "rust", bevel=0.02),
         box((1.4, 0.48, 0.14), (0, s * 0.7, 0.38), "red", bevel=0.05, seg=2),
         box((1.4, 0.16, 0.62), (0, s * 0.87, 0.7), "red", bevel=0.06, seg=2),
         box((1.4, 0.18, 0.05), (0, s * 0.87, 1.02), "white", bevel=0.02)]
    node(name, b)
empty("size", (0.7, -0.95, 1.0))
result = gate("furniture", "booth", 1000, need=("seat_n", "seat_s"))
