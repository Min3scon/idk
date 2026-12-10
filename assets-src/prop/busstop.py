# Street-gag bus stop (townlife-gags.ts quads: BUS STOP flag at glTF (1.9, 2.55, 0.33) 0.9 x 0.28 -> plate face y -0.315;
# the timer at (0, 2.0, -0.52) 1.6 x 0.42 -> board face y 0.535 in front of the back glass): posts, roof with a red
# fascia, glazed back and end panel (glass), a plank bench, the flag pole with its concrete foot.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [*[cyl(0.05, 2.45, (sx * 1.4, 0.53, 1.225), "grey", seg=6) for sx in (-1, 1)],
         box((3.1, 1.0, 0.1), (0, 0.2, 2.42), 0x5A6070, bevel=0.0), box((3.12, 0.06, 0.22), (0, -0.3, 2.42), "red", bevel=0.0),
         *[rod((sx * 1.4, 0.53, 2.0), (sx * 1.4, -0.2, 2.38), r=0.03, color="grey", seg=4, over=0.02) for sx in (-1, 1)],
         *[box((2.8, 0.06, 0.06), (0, 0.58, z), "grey", bevel=0.0) for z in (0.4, 2.3)],
         box((1.7, 0.03, 0.5), (0, 0.55, 2.0), "ink", bevel=0.0),
         box((2.4, 0.45, 0.06), (0, 0.25, 0.48), 0x8A5A2A, bevel=0.01), *[box((0.05, 0.4, 0.46), (sx * 1.0, 0.27, 0.23), "grey", bevel=0.0) for sx in (-1, 1)],
         rod((-1.42, -0.25, 0.4), (-1.42, 0.53, 0.4), r=0.03, color="grey", seg=4), rod((-1.42, -0.25, 2.3), (-1.42, 0.53, 2.3), r=0.03, color="grey", seg=4),
         rod((-1.42, -0.25, 0.0), (-1.42, -0.25, 2.4), r=0.03, color="grey", seg=4),
         *[box((0.05, 0.12, 0.08), (sx * 1.0, 0.52, 0.44), "grey", bevel=0.0) for sx in (-1, 1)],
         box((0.36, 0.36, 0.12), (1.9, -0.25, 0.06), 0xB9B2A6, bevel=0.02), cyl(0.04, 2.6, (1.9, -0.25, 1.35), "grey", seg=6),
         box((0.95, 0.03, 0.32), (1.9, -0.3, 2.55), "white", bevel=0.0)]
glass = [box((2.76, 0.03, 1.87), (0, 0.58, 1.35), "glass", "glass", bevel=0.0), box((0.03, 0.76, 1.87), (-1.42, 0.14, 1.35), "glass", "glass", bevel=0.0)]
mend(node("busstop", parts + glass), dissolve=1.0)
result = gate("prop", "busstop", 1200, view=(1.1, -1.3, 0.6))
