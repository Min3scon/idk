# Hospital bed, 1 x 2.1, mattress top 0.75 (patients lie there): steel deck on castors, mint mattress, rails,
# head and foot boards, a chart on the foot, an IV pole with a glowing drip bag at the head (+Y).
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [
    box((0.9, 1.96, 0.1), (0, 0, 0.5), "steel", bevel=0.02),
    box((0.86, 1.86, 0.17), (0, -0.02, 0.63), "mint", bevel=0.06),
    box((0.88, 0.95, 0.06), (0, -0.45, 0.71), "teal", bevel=0.0),
    box((0.56, 0.32, 0.12), (0, 0.7, 0.75), "white", bevel=0.05),
    box((0.96, 0.06, 0.6), (0, 1.0, 0.75), "white", bevel=0.025),
    box((0.96, 0.06, 0.36), (0, -1.0, 0.63), "white", bevel=0.025),
    plate(0.3, 0.2, (0, -1.032, 0.66), "paper"),
    cyl(0.018, 1.32, (0.44, 0.92, 1.15), "chrome", seg=6),
    box((0.18, 0.02, 0.02), (0.37, 0.92, 1.79), "chrome", bevel=0.0),
    box((0.12, 0.05, 0.24), (0.34, 0.92, 1.665), "screen", "glow", bevel=0.02),
]
for sx in (-1, 1):
    parts.append(box((0.04, 0.8, 0.05), (sx * 0.455, 0.25, 0.86), "chrome", bevel=0.01))
    for y in (-0.05, 0.55):
        parts.append(rod((sx * 0.455, y, 0.5), (sx * 0.455, y, 0.86), r=0.015, color="chrome"))
    for sy in (-1, 1):
        parts.append(cyl(0.03, 0.44, (sx * 0.4, sy * 0.88, 0.3), "chrome", seg=6))
        parts.append(cyl(0.065, 0.05, (sx * 0.4, sy * 0.88, 0.065), "ink", seg=6, rot=(0, 90, 0)))
mend(node("hbed", parts), 2)
empty("top", (0, 0, 0.75))
result = gate("furniture", "hbed", 1000, need=("top",))
