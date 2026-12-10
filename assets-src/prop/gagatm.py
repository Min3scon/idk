# Street-gag ATM that laughs at you (townlife-gags.ts: the ATM sign quad sits on the teal header's front at glTF
# (0, 1.79, 0.364), 0.62 x 0.22; the "lol" screen quad at glTF (0, 1.27, 0.378), 0.5 x 0.28, inside a neon-green rim).
# Slate cabinet on an ink plinth, teal header with a cap and a camera dome, screen bezel under a sun visor, a keypad
# shelf with 12 keys and the green/yellow/red keys, a bank card half eaten by its slot, a cash slot with a receipt.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
SLATE, DARK, TEAL = 0x5A6070, 0x22252C, 0x0E5C57
parts = [box((0.98, 0.74, 0.08), (0, 0, 0.04), "ink", bevel=0.0),
         box((0.88, 0.62, 1.58), (0, 0, 0.86), SLATE, bevel=0.04),
         box((0.94, 0.68, 0.3), (0, -0.02, 1.79), TEAL, bevel=0.03),
         box((0.98, 0.72, 0.05), (0, -0.02, 1.955), "charcoal", bevel=0.015),
         ball(0.035, (0.34, -0.33, 1.64), "ink", seg=8, rings=4),
         box((0.66, 0.08, 0.44), (0, -0.33, 1.27), DARK, bevel=0.02),
         plate(0.56, 0.34, (0, -0.372, 1.27), "neon_green", mat="glow"),
         box((0.72, 0.17, 0.035), (0, -0.385, 1.515), DARK, bevel=0.01, rot=(-12, 0, 0)),
         box((0.62, 0.2, 0.05), (0, -0.4, 0.98), SLATE, bevel=0.01),
         *[box((0.06, 0.035, 0.02), (-0.2 + 0.075 * i, -0.345 - 0.045 * j, 1.012), "steel", bevel=0.0) for i in range(3) for j in range(4)],
         *[box((0.09, 0.035, 0.02), (0.14, -0.345 - 0.05 * j, 1.012), c, bevel=0.0) for j, c in enumerate(("green", "yellow", "red"))],
         plate(0.16, 0.03, (0.22, -0.312, 0.86), "ink", depth=0.016),
         box((0.12, 0.09, 0.008), (0.22, -0.35, 0.86), "yellow", bevel=0.0),
         plate(0.4, 0.05, (0, -0.312, 0.62), "ink", depth=0.016),
         box((0.09, 0.012, 0.2), (-0.08, -0.311, 0.53), "paper", bevel=0.0),
         *[plate(0.06, 0.008, (-0.08, -0.318, 0.56 - 0.04 * k), "ink", depth=0.004) for k in range(3)]]
mend(node("gagatm", parts), dissolve=1.0)
result = gate("prop", "gagatm", 900, view=(1.1, -1.3, 0.6))
