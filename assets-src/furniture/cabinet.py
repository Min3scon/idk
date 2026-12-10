# Chest of drawers / filing cabinet, 1.2 x 0.5 x 0.95 (kitchens, offices, baths, wards; scaled): cream body on an
# ink plinth, teal top, three drawer nodes drawer_1..3 (top first; slide out along +Z in game).
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
body = box((1.2, 0.5, 0.86), (0, 0, 0.5), "cream", bevel=0.03)
nodes = drawers(body, -0.25, 0, 1.06, 0.1, 0.9, 3, "teal", depth=0.32)
node("cabinet", [body, box((1.12, 0.44, 0.08), (0, 0, 0.045), "ink", bevel=0.01),
                 box((1.24, 0.54, 0.05), (0, 0, 0.945), "teal", bevel=0.02)])
empty("top", (0, 0, 0.95))
result = gate("furniture", "cabinet", 1000, need=("top", "drawer_1", "drawer_2", "drawer_3"),
              attach={n.name: ("cabinet",) for n in nodes})
