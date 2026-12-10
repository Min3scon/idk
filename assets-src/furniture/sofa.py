# Sofa, 2.2 x 0.9 x 0.85: fat pink toy couch on ink feet, two squashy seat cushions, rolled arms, a throw pillow.
# Back at +Y.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((2.2, 0.86, 0.3), (0, 0, 0.23), "pink", bevel=0.06),
         box((2.2, 0.28, 0.52), (0, 0.29, 0.59), "pink", bevel=0.1, seg=2),
         *[box((0.26, 0.86, 0.56), (sx * 0.97, 0, 0.36), "salmon", bevel=0.1, seg=2) for sx in (-1, 1)],
         *[box((0.84, 0.64, 0.17), (sx * 0.43, -0.1, 0.45), "pink", bevel=0.07, seg=2) for sx in (-1, 1)],
         box((0.38, 0.14, 0.36), (-0.55, 0.12, 0.66), "mustard", bevel=0.07, rot=(-15, 0, 10)),
         *legs(2.0, 0.7, 0.09, r=0.04, color="ink", inset=0.08)]
node("sofa", parts)
result = gate("furniture", "sofa", 1000)
