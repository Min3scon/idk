# Red phone box, 1.05 m square x 2.6 m (collider 1.1 x 1.1): plinth, corner posts, kick panels, glazed sides with bars
# (glass), a glowing white TELEPHONE strip on each side of the header, a square dome with a gold crown, a door handle
# (-Y), the phone on the back wall inside.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
R, D = "red", 0xA81C2C
parts = [box((1.05, 1.05, 0.12), (0, 0, 0.06), D, bevel=0.02), *[box((0.13, 0.13, 2.0), (sx * 0.44, sy * 0.44, 1.1), R, bevel=0.01) for sx in (-1, 1) for sy in (-1, 1)],
         box((1.0, 1.0, 0.3), (0, 0, 2.17), R, bevel=0.02),
         lathe([(0.0, 2.3), (0.72, 2.3), (0.63, 2.47), (0.3, 2.56), (0.0, 2.58)], (0, 0, 0), R, seg=4, rot=(0, 0, 45)),
         ball(0.07, (0, 0, 2.62), "mustard", seg=6, rings=4)]
glass, bars = [], []
for k, (rot, (nx, ny)) in enumerate((((90, 0, 0), (0, -1)), ((90, 0, 180), (0, 1)), ((90, 0, 90), (1, 0)), ((90, 0, -90), (-1, 0)))):
    parts += [box((0.78, 0.04, 0.42) if nx == 0 else (0.04, 0.78, 0.42), (nx * 0.44, ny * 0.44, 0.33), R, bevel=0.0),
              plate(0.72, 0.12, (nx * 0.501, ny * 0.501, 2.17), "white", mat="glow", rot=rot)]
    if ny == 1:
        parts += [box((0.78, 0.04, 1.52), (0, 0.44, 1.28), R, bevel=0.0)]
        continue
    glass.append(box((0.78, 0.02, 1.5) if nx == 0 else (0.02, 0.78, 1.5), (nx * 0.44, ny * 0.44, 1.28), "glass", "glass", bevel=0.0))
    for u in (-0.13, 0.13):
        bars.append(box((0.035, 0.05, 1.5) if nx == 0 else (0.05, 0.035, 1.5), (u if nx == 0 else nx * 0.44, u if ny == 0 else ny * 0.44, 1.28), R, bevel=0.0))
    for z in (0.9, 1.28, 1.66):
        bars.append(box((0.78, 0.05, 0.035) if nx == 0 else (0.05, 0.78, 0.035), (nx * 0.44, ny * 0.44, z), R, bevel=0.0))
parts += [box((0.03, 0.05, 0.2), (0.3, -0.475, 1.2), "chrome", bevel=0.0),
          box((0.3, 0.14, 0.36), (0, 0.35, 1.45), "ink", bevel=0.02), box((0.06, 0.08, 0.22), (-0.1, 0.27, 1.47), "charcoal", bevel=0.01),
          box((0.5, 0.3, 0.04), (0, 0.27, 1.0), "darkwood", bevel=0.0), box((0.26, 0.2, 0.06), (0, 0.27, 1.05), "yellow", bevel=0.0)]
node("phonebox", parts, extra=glass + bars)
result = gate("prop", "phonebox", 1400, view=(1.2, -1.3, 0.6))
result["lod"] = lod("prop", "phonebox", 180)
