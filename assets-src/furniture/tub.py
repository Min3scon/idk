# Bathtub, 1.7 x 0.8 x 0.6: rounded white tub on gold claw feet, glowing water, a chrome tap and a rubber duck.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
body = box((1.7, 0.8, 0.5), (0, 0, 0.35), "white", bevel=0.12, seg=2)
cut([body], box((1.5, 0.6, 0.4), (0, 0, 0.6), "white", bevel=0.0))
parts = [body, *[ball(0.07, (sx * 0.65, sy * 0.25, 0.08), "mustard", seg=6, rings=4) for sx in (-1, 1) for sy in (-1, 1)],
         rod((0.78, 0, 0.58), (0.78, 0, 0.72), r=0.02, color="chrome"), rod((0.78, 0, 0.72), (0.64, 0, 0.72), r=0.02, color="chrome")]
node("tub", parts + [box((1.49, 0.59, 0.03), (0, 0, 0.5), "screen", "glow", bevel=0.0)])
node("duck", [ball(0.06, (-0.3, 0.05, 0.565), "yellow", seg=8, rings=5, scale=(1.2, 1, 0.8)), ball(0.04, (-0.24, 0.05, 0.625), "yellow", seg=8, rings=5),
              box((0.04, 0.03, 0.015), (-0.2, 0.05, 0.625), "orange", bevel=0.0)])
result = gate("furniture", "tub", 1000, attach={"duck": ("tub",)})
