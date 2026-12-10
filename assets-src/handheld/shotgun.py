# Pump shotgun: wood stock with a shell holder and red butt pad. Grip at the wrist, barrel forward.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
from lib import *

begin()
Z = 0.115  # barrel height
parts = [
    box((0.058, 0.2, 0.09), (0, -0.07, 0.095), "charcoal", bevel=0.014),  # receiver
    cyl(0.026, 0.52, (0, -0.42, Z), "charcoal", seg=8, rot=(90, 0, 0)),
    cyl(0.02, 0.38, (0, -0.36, Z - 0.045), "grey", seg=8, rot=(90, 0, 0)),
    box((0.06, 0.15, 0.055), (0, -0.37, Z - 0.045), "wood", bevel=0.02),  # pump
    cyl(0.029, 0.025, (0, -0.68, Z), "orange", seg=8, rot=(90, 0, 0), bevel=0.006),
    prism([(0.0, 0.13), (0.0, 0.05), (-0.03, -0.03), (-0.10, -0.05), (-0.40, -0.04), (-0.44, -0.03),
           (-0.44, 0.13), (-0.40, 0.14), (-0.10, 0.11)], 0.05, color="wood", bevel=0.012),
    box((0.054, 0.03, 0.18), (0, 0.455, 0.05), "red", bevel=0.012),
    box((0.012, 0.07, 0.012), (0, 0.0, 0.025), "grey", bevel=0.004),
    box((0.01, 0.012, 0.03), (0, 0.0, 0.04), "ink", bevel=0.003),
    box((0.006, 0.12, 0.06), (0.026, 0.26, 0.06), "darkwood", bevel=0.002),  # shell holder
]
for i in range(3):
    parts.append(cyl(0.011, 0.05, (0.034, 0.22 + 0.035 * i, 0.06), "red", seg=6, rot=(0, 0, 0)))
    parts.append(cyl(0.012, 0.014, (0.034, 0.22 + 0.035 * i, 0.03), "mustard", seg=6))
node("shotgun", parts)
empty("grip")
empty("muzzle", (0, -0.70, Z))
result = gate("handheld", "shotgun", 800, need=("grip",), view=(1.0, -0.3, 0.45))
