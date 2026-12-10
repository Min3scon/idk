# Pool table, 2.4 x 1.4 x 0.85: dark wood body with a green felt bed sunk into the rails, six ink pockets, chunky legs,
# a cue and three balls.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
body = box((2.4, 1.4, 0.22), (0, 0, 0.72), 0x7A3E1D, bevel=0.04)
cut([body], box((2.16, 1.16, 0.2), (0, 0, 0.88), "green", bevel=0.0))
parts = [body, *[box((0.16, 0.16, 0.62), (sx * 1.0, sy * 0.5, 0.31), "darkwood", bevel=0.02) for sx in (-1, 1) for sy in (-1, 1)],
         *[cyl(0.07, 0.04, (x, sy * 0.6, 0.81), "ink", seg=8) for x in (-1.1, 0, 1.1) for sy in (-1, 1)],
         ball(0.035, (0.5, 0.1, 0.815), "white", seg=8, rings=5), ball(0.035, (-0.4, -0.2, 0.815), "red", seg=8, rings=5),
         ball(0.035, (-0.5, 0.15, 0.815), "yellow", seg=8, rings=5),
         rod((0.6, -0.35, 0.795), (-0.7, -0.2, 0.795), r=0.014, color="wood")]
node("pool", parts)
result = gate("furniture", "pool", 1000)
