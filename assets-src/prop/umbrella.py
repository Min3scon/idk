# Beach umbrella (instanced over the sand; collider r 0.12): a white pole in a sand collar, an 8-panel canopy tilted
# 6 degrees. Plain panels are "tint" (the game multiplies them by the umbrella's colour), the others white.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
tilt = Matrix.Rotation(math.radians(6), 4, "X")
canopy = lathe([(0.0, 2.56), (1.42, 2.13), (1.45, 2.08), (1.48, 2.14), (0.0, 2.74)], (0, 0, 0), "white", "tint", seg=8)
stripes(canopy, 8, "white")
up = [cyl(0.035, 2.72, (0, 0, 1.36), "white", seg=6), canopy, cyl(0.06, 0.14, (0, 0, 2.47), "white", seg=6),
      ball(0.06, (0, 0, 2.76), "white", seg=6, rings=4)]
for p in up:
    p.data.transform(tilt)
parts = [lathe([(0.0, -0.02), (0.14, -0.02), (0.1, 0.06), (0.045, 0.13), (0.0, 0.13)], (0, 0, 0), 0xE8D9A8, seg=6)] + up
node("umbrella", parts)
result = gate("prop", "umbrella", 320, view=(1.4, -1.2, 0.6))
result["lod"] = lod("prop", "umbrella", 60)
