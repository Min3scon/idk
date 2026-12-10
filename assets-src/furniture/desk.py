# Office desk, 1.5 x 1.5 footprint (desk on the front half, chair behind), top 0.75: wooden top, drawer pedestal,
# steel legs, modesty panel, a chunky monitor glowing towards the chair, keyboard, papers, mug; swivel chair node.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
Y = -0.375
parts = [
    box((1.5, 0.75, 0.06), (0, Y, 0.72), "wood", bevel=0.025),
    box((1.4, 0.04, 0.55), (0, -0.7, 0.42), "charcoal", bevel=0.01),
    box((0.42, 0.66, 0.66), (0.5, Y, 0.36), "wood", bevel=0.02),
    *[plate(0.36, 0.17, (0.5, -0.044, z), "darkwood", rot=(-90, 0, 0)) for z in (0.58, 0.38, 0.18)],
    *[box((0.14, 0.04, 0.03), (0.5, -0.03, z + 0.04), "ink", bevel=0.0) for z in (0.58, 0.38, 0.18)],
    cyl(0.03, 0.7, (-0.68, -0.12, 0.35), "ink", seg=6),
    cyl(0.03, 0.7, (-0.68, -0.68, 0.35), "ink", seg=6),
    box((0.22, 0.14, 0.03), (0, -0.62, 0.76), "charcoal", bevel=0.0),
    cyl(0.03, 0.14, (0, -0.62, 0.82), "charcoal", seg=6),
    box((0.62, 0.06, 0.4), (0, -0.62, 1.0), "ink", bevel=0.025),
    plate(0.54, 0.32, (0, -0.588, 1.0), "screen", rot=(-90, 0, 0), mat="glow"),
    box((0.44, 0.15, 0.025), (0, -0.22, 0.755), "charcoal", bevel=0.0),
    box((0.26, 0.32, 0.02), (-0.5, -0.32, 0.755), "paper", bevel=0.0, rot=(0, 0, 12)),
    cyl(0.04, 0.1, (0.42, -0.2, 0.79), "red", seg=8),
]
mend(node("desk", parts), 2)
node("chair", at(office_chair("navy"), (0, 0.42, 0)))
empty("top", (0, 0, 0.75))
result = gate("furniture", "desk", 1000, need=("top", "chair"))
