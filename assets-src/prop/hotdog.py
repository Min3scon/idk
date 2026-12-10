# Street-gag hot-dog cart (src/world/townlife-gags.ts draws its HOT DOGS sign quad at glTF (0, 0.8, 0.475), 1.6 x 0.4, so
# the steel body's front face is flat at y = -0.455 there): chrome counter, the giant hot-dog mascot on top, a red and
# yellow striped umbrella on a corner pole, two spoked wheels (kept below the sign), legs, a push bar and sauce bottles.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
can = lathe([(0.0, 2.62), (1.3, 2.3), (1.32, 2.25), (1.35, 2.31), (0.0, 2.86)], (0.72, 0.32, 0), "red", seg=8)
stripes(can, 8, "yellow")
bun = lathe([(0.0, -0.6), (0.15, -0.58), (0.22, -0.45), (0.22, 0.45), (0.15, 0.58), (0.0, 0.6)], (0, 0, 1.3), 0xE8B060, seg=8, rot=(0, 90, 0), scale=(1, 0.85, 1))
dog = lathe([(0.0, -0.78), (0.1, -0.75), (0.14, -0.6), (0.14, 0.6), (0.1, 0.75), (0.0, 0.78)], (0, 0, 1.45), 0xC0482A, seg=8, rot=(0, 90, 0))
parts = [box((1.8, 0.91, 0.8), (0, 0, 0.75), 0xD8D8E0, bevel=0.04), box((1.82, 0.93, 0.12), (0, 0, 0.42), "red", bevel=0.0),
         box((1.95, 1.05, 0.06), (0, 0, 1.18), "chrome", bevel=0.02), bun, dog,
         *[box((0.22, 0.04, 0.03), (-0.44 + 0.22 * k, 0, 1.585), "yellow", bevel=0.0, rot=(0, 0, 35 if k % 2 else -35)) for k in range(5)],
         cyl(0.035, 1.75, (0.72, 0.32, 2.07), "chrome", seg=6), can, ball(0.05, (0.72, 0.32, 2.88), "yellow", seg=6, rings=4),
         *[cyl(0.28, 0.08, (-0.45, sy * 0.49, 0.28), "ink", seg=12, rot=(90, 0, 0)) for sy in (-1, 1)],
         *[cyl(0.1, 0.1, (-0.45, sy * 0.53, 0.28), "chrome", seg=8, rot=(90, 0, 0)) for sy in (-1, 1)],
         rod((-0.45, -0.55, 0.28), (-0.45, 0.55, 0.28), r=0.03, color="chrome", seg=6),
         *[cyl(0.035, 0.36, (0.78, sy * 0.36, 0.17), "chrome", seg=6) for sy in (-1, 1)],
         *[ball(0.05, (0.78, sy * 0.36, 0.03), "ink", seg=6, rings=4) for sy in (-1, 1)],
         *[rod((-0.88, sy * 0.3, 1.0), (-1.15, sy * 0.3, 1.06), r=0.025, color="chrome", seg=6, over=0.02) for sy in (-1, 1)],
         rod((-1.15, -0.33, 1.06), (-1.15, 0.33, 1.06), r=0.03, color="chrome", seg=6),
         cyl(0.045, 0.18, (0.78, -0.3, 1.29), "red", seg=6), cyl(0.015, 0.06, (0.78, -0.3, 1.41), "red", seg=6, r2=0.0),
         cyl(0.045, 0.18, (0.78, -0.16, 1.29), "yellow", seg=6), cyl(0.015, 0.06, (0.78, -0.16, 1.41), "yellow", seg=6, r2=0.0),
         box((0.16, 0.1, 0.12), (0.8, 0.2, 1.26), "paper", bevel=0.01)]
mend(node("hotdog", parts), dissolve=1.0)
result = gate("prop", "hotdog", 1500, view=(1.1, -1.3, 0.6))
