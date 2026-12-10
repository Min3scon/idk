# Teal toy SMG: taped banana mag, wire stock, perforated shroud. Grip at origin, barrel forward.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
from lib import *

begin()
parts = [
    box((0.06, 0.30, 0.085), (0, -0.09, 0.075), "teal", bevel=0.018),
    box((0.03, 0.22, 0.016), (0, -0.09, 0.124), "charcoal", bevel=0.005),
    prism([(-0.03, 0.04), (0.03, 0.04), (0.015, -0.08), (-0.045, -0.08)], 0.046, color="charcoal", bevel=0.01),
    box((0.04, 0.05, 0.17), (0, -0.175, -0.035), "mustard", bevel=0.01, rot=(-14, 0, 0)),
    box((0.046, 0.056, 0.03), (0, -0.172, -0.025), "tape", bevel=0.006, rot=(-14, 0, 0)),
    cyl(0.027, 0.11, (0, -0.29, 0.075), "charcoal", seg=8, rot=(90, 0, 0), bevel=0.006),
    cyl(0.013, 0.07, (0, -0.37, 0.075), "steel", seg=6, rot=(90, 0, 0)),
    cyl(0.017, 0.022, (0, -0.405, 0.075), "orange", seg=8, rot=(90, 0, 0), bevel=0.005),
    cyl(0.006, 0.21, (0.022, 0.16, 0.06), "steel", seg=5, rot=(90, 0, 0)),
    cyl(0.006, 0.21, (-0.022, 0.16, 0.06), "steel", seg=5, rot=(90, 0, 0)),
    box((0.064, 0.016, 0.085), (0, 0.27, 0.055), "charcoal", bevel=0.007),
    box((0.01, 0.012, 0.03), (0, -0.04, 0.02), "ink", bevel=0.003),
    plate(0.03, 0.03, (0.0305, -0.12, 0.075), "pink", rot=(0, 90, 0)),
    plate(0.022, 0.026, (0.0305, -0.03, 0.085), "yellow", rot=(0, 90, 8)),
]
node("smg", parts)
empty("grip")
empty("muzzle", (0, -0.42, 0.075))
result = gate("handheld", "smg", 800, need=("grip",), view=(1.0, -0.3, 0.45))
