# Shop gondola, 3 x 0.9 x 1.5: double-sided island shelving (cream spine, teal end caps) stocked on both sides.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

rnd = header(seed=13)
parts = [box((3.0, 0.9, 0.12), (0, 0, 0.06), "cream", bevel=0.02), box((2.94, 0.06, 1.5), (0, 0, 0.75), "white", bevel=0.0),
         *[box((0.06, 0.9, 1.5), (sx * 1.47, 0, 0.75), "teal", bevel=0.015) for sx in (-1, 1)]]
stock = []
for s in (-1, 1):
    for z in (0.48, 0.96):
        parts.append(box((2.9, 0.4, 0.03), (0, s * 0.22, z), "white", bevel=0.0))
    for z in (0.12, 0.495):
        stock += goods(rnd, -1.4, 1.4, s * 0.22, z, 0.32, wmin=0.18, wmax=0.3, hmax=0.32, cans=0.2)
node("gondola", parts, extra=stock)
result = gate("furniture", "gondola", 1000)
