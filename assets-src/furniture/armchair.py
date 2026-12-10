# Armchair, 0.9 x 0.9 x 0.85: the sofa's teal little brother, one squashy cushion. Back at +Y.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((0.9, 0.86, 0.3), (0, 0, 0.23), "teal", bevel=0.06),
         box((0.9, 0.28, 0.52), (0, 0.29, 0.59), "teal", bevel=0.1, seg=2),
         *[box((0.2, 0.86, 0.56), (sx * 0.35, 0, 0.36), "darkteal", bevel=0.08, seg=2) for sx in (-1, 1)],
         box((0.52, 0.64, 0.17), (0, -0.1, 0.45), "mint", bevel=0.07, seg=2),
         *legs(0.76, 0.7, 0.09, r=0.04, color="ink", inset=0.06)]
node("armchair", parts)
result = gate("furniture", "armchair", 1000)
