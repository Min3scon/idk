# The watch seller's folding table (townlife-peds.ts: the seller stands at the origin facing -Y, the table 0.75 m in
# front of him): a dark wooden top on two pairs of crossed folding legs, a purple velvet cloth draped over the front
# with ROLEKS in gold, and six gold watches (strap, case, white face) laid out in two rows.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
TOP, CLOTH, GOLD, Y = 0x4A3A2A, 0x5A2A80, 0xF2C230, -0.75
parts = [box((0.9, 0.5, 0.03), (0, Y, 0.43), TOP, bevel=0.008),
         box((0.92, 0.52, 0.008), (0, Y, 0.449), CLOTH, bevel=0.0),
         box((0.92, 0.008, 0.14), (0, Y - 0.256, 0.383), CLOTH, bevel=0.0),
         text("ROLEKS", 0.06, (0, Y - 0.26, 0.385), GOLD, depth=0.006)]
for sx in (-1, 1):  # crossed folding legs at each end, a hinge pin where they cross
    parts += [rod((sx * 0.38, Y - 0.2, 0.012), (sx * 0.38, Y + 0.2, 0.425), r=0.014, color="ink", seg=6, over=0.012),
              rod((sx * 0.38, Y + 0.2, 0.012), (sx * 0.38, Y - 0.2, 0.425), r=0.014, color="ink", seg=6, over=0.012),
              cyl(0.02, 0.05, (sx * 0.38, Y, 0.2185), "chrome", seg=8, rot=(0, 90, 0))]
for i in range(3):
    for j in range(2):
        x, y = (i - 1) * 0.27, Y + (j - 0.5) * 0.2
        parts += [box((0.03, 0.13, 0.006), (x, y, 0.455), GOLD, bevel=0.0),
                  cyl(0.034, 0.012, (x, y, 0.462), GOLD, seg=12),
                  cyl(0.026, 0.004, (x, y, 0.4685), "white", seg=12)]
mend(node("watchtable", parts), dissolve=1.0)
result = gate("prop", "watchtable", 1600, view=(1.1, -1.3, 0.9))
