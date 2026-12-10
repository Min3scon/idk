# Junction traffic light (src/world/townlife-traffic.ts; one per light junction at its +x/+z corner, never rotated): a
# charcoal pole with a collar, street-name blades on top, a push button, and two mast arms. Arm A reaches +Y (glTF -Z)
# over the east-west road to head A (centre x 0, y 3.4, z 4.95) whose lenses face +-X; arm B reaches -X over the
# north-south road to head B (x -3.4, y 0) facing +-Y. Lenses (ink) at z 5.25 red, 4.95 amber, 4.65 green, 0.165 out
# from the head centre; the game puts the lit lamps on them (keep both files in step).
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
Y = "mustard"
parts = [lathe([(0.0, 0.0), (0.28, 0.0), (0.28, 0.08), (0.16, 0.25), (0.12, 0.55), (0.0, 0.55)], (0, 0, 0), "charcoal", seg=8),
         cyl(0.11, 6.3, (0, 0, 3.15), "charcoal", seg=8), cyl(0.14, 0.14, (0, 0, 2.6), Y, seg=8), ball(0.12, (0, 0, 6.32), "charcoal", seg=6, rings=4),
         box((0.92, 0.035, 0.2), (0, 0, 6.05), "white", bevel=0.0), box((0.86, 0.05, 0.14), (0, 0, 6.05), 0x2E7D32, bevel=0.0),
         box((0.035, 0.92, 0.2), (0, 0, 5.82), "white", bevel=0.0), box((0.05, 0.86, 0.14), (0, 0, 5.82), 0x2E7D32, bevel=0.0),
         box((0.12, 0.1, 0.18), (0, -0.14, 1.1), Y, bevel=0.02), ball(0.035, (0, -0.19, 1.12), "ink", seg=6, rings=4),
         rod((0, 0, 5.55), (0, 3.62, 5.55), r=0.075, color="charcoal", seg=6, over=0.05), rod((0, 0, 4.85), (0, 1.7, 5.52), r=0.04, color="charcoal", seg=4, over=0.03),
         rod((0, 0, 5.55), (-3.62, 0, 5.55), r=0.075, color="charcoal", seg=6, over=0.05), rod((0, 0, 4.85), (-1.7, 0, 5.52), r=0.04, color="charcoal", seg=4, over=0.03)]
lens = []
for hx, hy, ax in ((0.0, 3.4, 0), (-3.4, 0.0, 1)):
    parts += [box((0.32, 0.42, 1.05) if ax == 0 else (0.42, 0.32, 1.05), (hx, hy, 4.95), Y, bevel=0.03), rod((hx, hy, 5.45), (hx, hy, 5.56), r=0.04, color="charcoal", seg=4, over=0.02)]
    for s in (-1, 1):
        for z in (5.25, 4.95, 4.65):
            o = (s * 0.165, 0) if ax == 0 else (0, s * 0.165)
            lens += [cyl(0.105, 0.04, (hx + o[0], hy + o[1], z), "ink", seg=6, rot=(0, 90, 0) if ax == 0 else (90, 0, 0)),
                      box((0.17, 0.27, 0.025) if ax == 0 else (0.27, 0.17, 0.025), (hx + o[0] * 1.42, hy + o[1] * 1.42, z + 0.13), "ink", bevel=0.0)]
node("trafficlight", [mend(node("trafficlight", parts), dissolve=1.0)], extra=lens)
result = gate("prop", "trafficlight", 1150, view=(1.2, -1.3, 0.6))
result["lod"] = lod("prop", "trafficlight", 140)
