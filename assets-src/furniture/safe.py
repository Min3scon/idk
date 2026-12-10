# Office / vault safe, 0.8 x 0.8 x 1 (scaled up for vaults): heavy body with a recessed front on ink feet, a door
# node hinged on its left edge (door: rotation.y swings it) with a spoked handle, and a gold dial node (dial: spins
# about its local +Z, the door normal; interior.ts parents it to the door).
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
body = box((0.8, 0.8, 0.92), (0, 0, 0.54), "charcoal", bevel=0.06, seg=2)
cut([body], box((0.64, 0.1, 0.74), (0, -0.4, 0.54), "ink", bevel=0.0))
parts = [body, *legs(0.8, 0.8, 0.09, r=0.06, color="ink", inset=0.1),
         plate(0.3, 0.06, (0, -0.4, 0.95), "mustard", depth=0.02),
         box((0.76, 0.76, 0.03), (0, 0, 1.0), "grey", bevel=0.012)]
node("safe", parts)
YD = -0.352  # back of the door, 2 mm off the recess floor (-0.35)
door = [box((0.6, 0.068, 0.7), (0, YD - 0.034, 0.54), "steel", bevel=0.02),
        plate(0.5, 0.6, (0, YD - 0.07, 0.54), "grey", depth=0.01),
        cyl(0.045, 0.06, (0.12, YD - 0.09, 0.36), "chrome", seg=8, rot=(90, 0, 0)),
        *[rod((0.12, YD - 0.1, 0.36), (0.12 + 0.11 * math.cos(a), YD - 0.1, 0.36 + 0.11 * math.sin(a)), r=0.012, color="chrome")
          for a in (math.radians(90), math.radians(210), math.radians(330))],
        *[ball(0.022, (0.12 + 0.12 * math.cos(a), YD - 0.1, 0.36 + 0.12 * math.sin(a)), "red", seg=6, rings=4)
          for a in (math.radians(90), math.radians(210), math.radians(330))],
        *[cyl(0.022, 0.16, (-0.29, YD - 0.03, z), "ink", seg=6) for z in (0.34, 0.74)]]
node("door", door, pivot=(-0.3, YD, 0.54))
dial = [cyl(0.095, 0.04, (0, YD - 0.092, 0.68), "mustard", seg=12, rot=(90, 0, 0), bevel=0.01),
        cyl(0.04, 0.03, (0, YD - 0.12, 0.68), "ink", seg=8, rot=(90, 0, 0)),
        box((0.016, 0.012, 0.05), (0, YD - 0.113, 0.745), "ink", bevel=0.0)]
mend(node("dial", dial, pivot=(0, YD - 0.072, 0.68)))
result = gate("furniture", "safe", 1000, need=("door", "dial"), attach={"door": ("safe",), "dial": ("door",)})
