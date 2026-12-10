# Chunky toy pistol with an orange safety tip and a star sticker. Grip at origin, barrel forward.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
from lib import *

begin()
parts = [
    box((0.052, 0.27, 0.072), (0, -0.14, 0.10), "charcoal", bevel=0.014),  # slide
    box((0.046, 0.2, 0.04), (0, -0.11, 0.05), "grey", bevel=0.01),  # frame
    prism([(-0.045, 0.07), (0.035, 0.07), (0.022, -0.09), (-0.02, -0.11), (-0.07, -0.09)], 0.05,
          color="brown", bevel=0.012),
    box((0.012, 0.075, 0.012), (0, -0.075, 0.0), "grey", bevel=0.004),  # trigger guard
    box((0.012, 0.012, 0.045), (0, -0.112, 0.018), "grey", bevel=0.004),
    box((0.01, 0.012, 0.035), (0, -0.06, 0.022), "ink", bevel=0.003, rot=(-15, 0, 0)),  # trigger
    cyl(0.017, 0.03, (0, -0.285, 0.10), "orange", seg=8, rot=(90, 0, 0), bevel=0.005),
    box((0.012, 0.015, 0.018), (0, -0.255, 0.143), "ink", bevel=0.004),
    box((0.03, 0.015, 0.016), (0, -0.03, 0.142), "ink", bevel=0.004),
    plate(0.028, 0.028, (0.0258, 0.0, -0.025), "yellow", rot=(0, 90, 0)),
    plate(0.03, 0.022, (-0.0258, 0.01, -0.03), "pink", rot=(0, -90, 0)),
]
for f in (0.03, 0.045, 0.06):
    for s in (1, -1):
        parts.append(plate(0.05, 0.006, (s * 0.0263, -f, 0.10), "ink", rot=(0, 90 * s, 0)))
node("pistol", parts)
empty("grip")
empty("muzzle", (0, -0.30, 0.10))
result = gate("handheld", "pistol", 800, need=("grip",), view=(1.0, -0.3, 0.45))
