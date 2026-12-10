# The crew's product: round glass flask of fizzy glowing green, cork, clover label, tag. Grip mid-bottle.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
from lib import *

begin()
parts = [
    lathe([(0, -0.09), (0.05, -0.09), (0.077, -0.065), (0.082, -0.025), (0.065, 0.015), (0.028, 0.04),
           (0.024, 0.09), (0.03, 0.095)], color="glass", mat="glass", seg=10),
    lathe([(0, -0.084), (0.047, -0.084), (0.07, -0.062), (0.075, -0.025), (0.06, 0.0), (0, 0.0)],
          color="neon_green", mat="glow", seg=10),
    cyl(0.025, 0.04, (0, 0, 0.105), "wood", seg=8, bevel=0.006, r2=0.029),
    plate(0.06, 0.04, (0, -0.0825, -0.035), "cream", rot=(90, 0, 0)),
    plate(0.022, 0.022, (0, -0.0835, -0.035), "green", rot=(90, 0, 45)),
    lathe([(0.022, 0.06), (0.031, 0.06), (0.031, 0.07), (0.022, 0.07)], color="red", seg=8, loop=True),
    plate(0.035, 0.025, (0.05, -0.02, 0.03), "paper", rot=(80, 0, 30)),
]
for x, y, z, r in ((0.02, -0.02, 0.01, 0.012), (-0.025, 0.01, 0.006, 0.009), (0.0, 0.03, 0.03, 0.008),
                   (0.01, 0.0, 0.06, 0.006), (-0.01, -0.03, -0.04, 0.007)):
    parts.append(ball(r, (x, y, z), "mint", mat="glow", seg=6, rings=4))
node("potion", parts, smooth_angle=60)
empty("grip")
result = gate("handheld", "potion", 800, need=("grip",), view=(0.5, -1.0, 0.35))
