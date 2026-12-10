# Shipping container, 12 x 2.44 x 2.58 along X (stacked every 2.6 m by town.ts: s = stack level). Body, ribs and rails
# are "tint" shades (the game multiplies them by the container colour); ink corner castings stand 2 cm proud top and
# bottom so stacks sit on them; locking bars on the +X doors.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
L, Wd, Hh = 11.9, 2.44, 2.58
parts = [box((L, Wd, Hh - 0.02), (0, 0, Hh / 2), "white", "tint", bevel=0.03)]
parts += [box((0.34, Wd + 0.05, Hh - 0.4), (x, 0, Hh / 2), 0xCFCFCF, "tint", bevel=0.0) for x in (-4.5, -3.0, -1.5, 0.0, 1.5, 3.0, 4.5)]
parts += [box((L + 0.02, Wd + 0.06, 0.16), (0, 0, 0.1), 0x9E9E9E, "tint", bevel=0.0),
          box((L + 0.02, Wd + 0.06, 0.12), (0, 0, Hh - 0.08), 0x9E9E9E, "tint", bevel=0.0)]
parts += [box((0.2, 0.2, 0.2), (sx * (L / 2 - 0.06), sy * (Wd / 2 - 0.06), z), "ink", bevel=0.0)
          for sx in (-1, 1) for sy in (-1, 1) for z in (0.08, Hh - 0.08)]
parts += [rod((L / 2 + 0.03, y, 0.25), (L / 2 + 0.03, y, Hh - 0.25), r=0.03, color="steel", seg=4, over=0.0) for y in (-0.85, -0.35, 0.35, 0.85)]
parts += [rod((L / 2 - 0.02, y, 0.25), (L / 2 + 0.05, y, 0.25), r=0.035, color="steel", seg=4) for y in (-0.85, -0.35, 0.35, 0.85)]
parts += [box((0.05, 0.12, 0.2), (L / 2 + 0.04, y + 0.08, 1.1), "steel", bevel=0.0) for y in (-0.85, -0.35, 0.35, 0.85)]
parts += [box((0.04, 0.03, Hh - 0.3), (L / 2 + 0.005, 0, Hh / 2), "ink", bevel=0.0)]
mend(node("container", parts), dissolve=1.0)
result = gate("prop", "container", 900, view=(1.3, -1.0, 0.5))
result["lod"] = lod("prop", "container", 110)
