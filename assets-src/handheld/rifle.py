# Olive toy rifle: tan handguard, chunky scope with glowing lens, curved mag. Grip at origin.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
from lib import *

begin()
Z = 0.10
parts = [
    box((0.06, 0.32, 0.09), (0, -0.1, 0.085), "olive", bevel=0.016),  # receiver
    box((0.062, 0.24, 0.07), (0, -0.37, Z), "tan", bevel=0.022),  # handguard
    cyl(0.014, 0.16, (0, -0.56, Z), "charcoal", seg=6, rot=(90, 0, 0)),
    cyl(0.02, 0.03, (0, -0.65, Z), "orange", seg=8, rot=(90, 0, 0), bevel=0.005),
    box((0.015, 0.02, 0.05), (0, -0.47, Z + 0.045), "charcoal", bevel=0.0),  # front sight
    prism([(-0.03, 0.05), (0.03, 0.05), (0.015, -0.08), (-0.045, -0.08)], 0.046, color="charcoal", bevel=0.01),
    box((0.042, 0.05, 0.1), (0, -0.16, -0.0), "charcoal", bevel=0.01, rot=(-10, 0, 0)),
    box((0.042, 0.05, 0.09), (0, -0.175, -0.085), "charcoal", bevel=0.01, rot=(-25, 0, 0)),
    prism([(-0.05, 0.13), (-0.05, 0.05), (-0.30, 0.0), (-0.33, 0.0), (-0.33, 0.13)], 0.05, color="olive", bevel=0.012),
    box((0.054, 0.025, 0.14), (0, 0.34, 0.065), "charcoal", bevel=0.008),
    cyl(0.026, 0.18, (0, -0.1, 0.17), "charcoal", seg=8, rot=(90, 0, 0), bevel=0.006),  # scope
    cyl(0.032, 0.04, (0, -0.2, 0.17), "charcoal", seg=8, rot=(90, 0, 0), bevel=0.006),
    cyl(0.025, 0.006, (0, -0.222, 0.17), "neon_cyan", mat="glow", seg=8, rot=(90, 0, 0)),
    box((0.02, 0.12, 0.04), (0, -0.105, 0.14), "ink", bevel=0.0),  # scope mount
    box((0.01, 0.012, 0.03), (0, -0.04, 0.025), "ink", bevel=0.0),
    plate(0.04, 0.03, (0.0305, -0.05, 0.08), "yellow", rot=(0, 90, 0)),
]
node("rifle", parts)
empty("grip")
empty("muzzle", (0, -0.67, Z))
result = gate("handheld", "rifle", 800, need=("grip",), view=(1.0, -0.3, 0.45))
