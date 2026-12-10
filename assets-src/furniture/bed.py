# Toy double bed, 1.6 x 2.1, mattress top 0.6 (where sleepers lie): chunky wooden frame on stub feet, squashy
# mattress, striped quilt with a turned-down sheet, two pillows, tall headboard at the back (+Y, on the wall).
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
quilt = box((1.54, 1.25, 0.1), (0, -0.42, 0.55), "pink", bevel=0.045, seg=2)
slice(quilt, 1, [-0.8, -0.68, -0.3, -0.18])
paint(quilt, "salmon", lambda c, n: -0.8 < c.y < -0.68 or -0.3 < c.y < -0.18)
parts = [
    box((1.56, 2.0, 0.24), (0, -0.03, 0.23), "wood", bevel=0.05),
    *legs(1.5, 1.9, 0.13, r=0.065, color="darkwood", inset=0.1, y=-0.03),
    box((1.48, 1.9, 0.2), (0, -0.06, 0.44), "paper", bevel=0.07, seg=2),
    quilt,
    box((1.56, 0.16, 0.11), (0, 0.2, 0.56), "white", bevel=0.04),
    box((0.6, 0.34, 0.15), (-0.37, 0.68, 0.6), "white", bevel=0.065),
    box((0.6, 0.34, 0.15), (0.37, 0.68, 0.6), "white", bevel=0.065),
    box((1.6, 0.1, 1.0), (0, 1.0, 0.55), "wood", bevel=0.04),
    box((1.6, 0.16, 0.08), (0, 0.99, 1.07), "darkwood", bevel=0.03),
    plate(1.2, 0.5, (0, 0.948, 0.74), "mustard"),
    ball(0.06, (-0.62, 0.948, 0.74), "ink", seg=8, rings=4, scale=(1, 0.4, 1)),
    ball(0.06, (0.62, 0.948, 0.74), "ink", seg=8, rings=4, scale=(1, 0.4, 1)),
]
node("bed", parts)
empty("top", (0, 0, 0.6))
result = gate("furniture", "bed", 1000, need=("top",))
