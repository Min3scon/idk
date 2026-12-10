# Chunky lilac flip phone, open, glowing screen, antenna with a pink bobble. Grip at the lower half.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
from lib import *

begin()
up = (0, math.sin(math.radians(15)), math.cos(math.radians(15)))  # upper half tilts back 15 deg
fr = (0, -math.cos(math.radians(15)), math.sin(math.radians(15)))
uc = (0, 0.019, 0.111)
def on_upper(u, f, x=0.0):
    return (x,) + tuple(uc[i] + up[i] * u + fr[i] * f for i in (1, 2))
parts = [
    box((0.066, 0.024, 0.105), (0, 0, 0), "lilac", bevel=0.011),
    cyl(0.011, 0.068, (0, 0.004, 0.055), "charcoal", seg=8, rot=(0, 90, 0)),
    box((0.066, 0.018, 0.11), uc, "lilac", bevel=0.01, rot=(-15, 0, 0)),
    plate(0.05, 0.058, on_upper(0.01, 0.0095), "screen", mat="glow", rot=(75, 0, 0)),
    plate(0.03, 0.006, on_upper(0.046, 0.0095), "ink", rot=(75, 0, 0)),
    cyl(0.005, 0.045, on_upper(0.07, -0.004, 0.022), "charcoal", seg=5, rot=(-15, 0, 0)),
    ball(0.011, on_upper(0.095, -0.004, 0.022), "pink", seg=6, rings=4),
    plate(0.03, 0.026, (0, 0.0122, 0.0), "yellow", rot=(-90, 0, 0)),  # sticker on the back
    cyl(0.008, 0.004, (0, -0.013, 0.036), "steel", seg=8, rot=(90, 0, 0)),  # nav button
    plate(0.014, 0.008, (-0.021, -0.0123, 0.036), "green"),
    plate(0.014, 0.008, (0.021, -0.0123, 0.036), "red"),
]
for r in range(4):
    for c in range(3):
        parts.append(plate(0.014, 0.009, ((c - 1) * 0.019, -0.0123, 0.015 - r * 0.014), "white"))
node("phone", parts)
empty("grip")
result = gate("handheld", "phone", 800, need=("grip",), view=(0.6, -1.0, 0.35))
