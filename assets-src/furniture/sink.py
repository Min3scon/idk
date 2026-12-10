# Bathroom sink, 0.6 x 0.5, basin top 0.9: white pedestal basin with a sunk bowl, chrome tap, a splashback and a
# pink-framed glowing mirror above (on the wall, +Y).
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
basin = box((0.6, 0.46, 0.18), (0, 0, 0.81), "white", bevel=0.06, seg=2)
cut([basin], box((0.42, 0.28, 0.14), (0, -0.03, 0.9), 0x9FD8E8, bevel=0.0))
parts = [cyl(0.1, 0.74, (0, 0.02, 0.37), "white", seg=10, r2=0.07), basin,
         box((0.5, 0.03, 0.5), (0, 0.235, 1.1), "white", bevel=0.0),
         rod((0, 0.2, 0.89), (0, 0.2, 1.0), r=0.018, color="chrome"), rod((0, 0.2, 1.0), (0, 0.08, 1.0), r=0.018, color="chrome"),
         box((0.56, 0.04, 0.66), (0, 0.23, 1.5), "pink", bevel=0.02),
         plate(0.46, 0.56, (0, 0.208, 1.5), 0xBFE6F2, mat="glow")]
node("sink", parts)
empty("top", (0, 0, 0.9))
result = gate("furniture", "sink", 1000, need=("top",))
