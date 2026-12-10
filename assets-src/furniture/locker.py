# Staff lockers, 1.6 x 0.5 x 1.9 (scaled): a row of four steel-blue lockers with vents, handles and number tags.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((1.6, 0.5, 1.82), (0, 0, 0.99), 0x6A8AA8, bevel=0.02), box((1.6, 0.5, 0.08), (0, 0, 0.04), "ink", bevel=0.0)]
for k in range(4):
    x = -0.6 + k * 0.4
    parts += [plate(0.36, 1.7, (x, -0.252, 1.0), 0x86A6C2),
              *[plate(0.2, 0.02, (x, -0.256, z), "ink", depth=0.016) for z in (1.7, 1.75, 1.8)],
              box((0.04, 0.05, 0.14), (x + 0.12, -0.27, 1.0), "chrome", bevel=0.0),
              plate(0.08, 0.05, (x, -0.256, 1.55), "paper", depth=0.016)]
node("locker", parts)
result = gate("furniture", "locker", 1000)
