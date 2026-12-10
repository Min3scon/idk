# Baseball bat wrapped in tape and covered in stickers. Grip at origin, points forward (-Y / glTF +Z).
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
from lib import *

begin()
R = (90, 0, 0)  # lathe Z -> forward
parts = [
    lathe([(0, -0.14), (0.04, -0.135), (0.05, -0.115), (0.03, -0.095)], color="darkwood", rot=R),
    lathe([(0.03, -0.095), (0.031, 0.16)], color="red", rot=R),  # grip tape
    lathe([(0.028, 0.16), (0.034, 0.32), (0.062, 0.52), (0.074, 0.62), (0.075, 0.78),
           (0.06, 0.83), (0, 0.845)], color="wood", rot=R),
    lathe([(0.068, 0.55), (0.079, 0.55), (0.079, 0.61), (0.068, 0.61)], color="tape", rot=R, loop=True),  # duct-tape repair band
]
# Stickers sit on octagon faces (lathe faces are centred 22.5 deg off +X).
for along, ang, w, h, c in ((0.70, 22.5, 0.05, 0.07, "yellow"), (0.66, 67.5, 0.045, 0.06, "teal"),
                             (0.72, -22.5, 0.04, 0.05, "pink"), (0.44, 22.5, 0.03, 0.06, "white")):
    a = math.radians(ang)
    r = (0.075 if along > 0.6 else 0.058) * math.cos(math.radians(22.5)) + 0.003
    parts.append(plate(w, h, (r * math.cos(a), -along, r * math.sin(a)), c, rot=(0, 90 - ang, 0)))
parts.append(plate(0.018, 0.018, (0.072 * math.cos(math.radians(22.5)) + 0.004, -0.70, 0.072 * math.sin(math.radians(22.5)) + 0.0), "red", rot=(0, 67.5, 0)))
node("bat", parts, smooth_angle=60)
empty("grip")
result = gate("handheld", "bat", 800, need=("grip",), view=(1.0, -0.2, 0.5))
