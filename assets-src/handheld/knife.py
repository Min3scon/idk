# Cartoon kitchen knife: fat red handle with rivets, wide shiny blade. Grip at origin, blade forward.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
from lib import *

begin()
parts = [
    box((0.036, 0.14, 0.05), (0, 0.0, 0), "red", bevel=0.014, seg=2),
    box((0.042, 0.024, 0.064), (0, -0.078, 0.004), "steel", bevel=0.006),  # bolster
    prism([(0.088, -0.03), (0.24, -0.028), (0.31, -0.012), (0.36, 0.03), (0.088, 0.045)], 0.012,
          color="chrome", bevel=0.004),
    prism([(0.1, 0.045), (0.34, 0.032), (0.36, 0.03), (0.1, 0.036)], 0.0135, color="steel", bevel=0.0),
    plate(0.012, 0.12, (0.0068, -0.2, 0.012), "white", rot=(0, 90, -6)),  # shine
    plate(0.012, 0.12, (-0.0068, -0.2, 0.012), "white", rot=(0, -90, 6)),
]
for f in (0.04, 0.0, -0.04):
    parts.append(cyl(0.007, 0.042, (0, -f, 0.0), "steel", seg=6, rot=(0, 90, 0)))
node("knife", parts)
empty("grip")
result = gate("handheld", "knife", 800, need=("grip",), view=(1.0, -0.3, 0.45))
