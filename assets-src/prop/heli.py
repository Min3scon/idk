# Police helicopter (ticket C3), a goofy toy: navy bubble body with a white belly and a yellow stripe, a big glass
# bubble nose, a stubby tail boom with a yellow fin, chunky skids, red/blue siren bulbs on the roof and a searchlight
# under the nose. About 7 m long; the game flies it 26 m up. Nodes: heli (body), rotor (main, pivot on the mast,
# spins on its vertical axis), tail_rotor (pivot on its hub, spins on X). Nose = -Y (Blender) = +Z in the game.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
N = "navy"
body = ball(1.3, (0, -0.2, 1.6), N, seg=12, rings=8, scale=(1.0, 1.35, 0.95))
paint(body, "white", lambda c, n: c.z < 1.25)
paint(body, "yellow", lambda c, n: 1.45 < c.z < 1.72)
parts = [
    body,
    ball(1.0, (0, -1.15, 1.85), "glass", "glass", seg=10, rings=6, scale=(0.95, 1.0, 0.85)),  # the bubble nose
    cyl(0.32, 3.8, (0, 2.9, 1.9), N, seg=8, rot=(90, 0, 0), r2=0.16),  # tail boom (wide end at the body)
    box((0.12, 0.8, 1.1), (0, 4.6, 2.35), "yellow", bevel=0.04),  # fin
    box((1.5, 0.45, 0.08), (0, 4.25, 1.9), N, bevel=0.02),  # stabiliser
    cyl(0.16, 0.7, (0, -0.1, 3.0), "charcoal", seg=8),  # mast
    ball(0.16, (-0.35, 0.35, 2.78), "red", "glow", seg=6, rings=4),  # siren bulbs
    ball(0.16, (0.35, 0.35, 2.78), "blue", "glow", seg=6, rings=4),
    cyl(0.12, 0.45, (0, -1.05, 0.5), "charcoal", seg=6),  # searchlight bracket
    cyl(0.26, 0.32, (0, -1.15, 0.28), "steel", seg=8, rot=(20, 0, 0)),  # searchlight can
    cyl(0.2, 0.03, (0, -1.21, 0.13), "lamp", "glow", seg=8, rot=(20, 0, 0)),  # its lens
]
for sx in (-1, 1):  # skids: a runner and two struts each side
    parts.append(rod((sx * 0.95, -1.5, 0.12), (sx * 0.95, 1.3, 0.12), r=0.08, color="steel", seg=6))
    parts.append(ball(0.08, (sx * 0.95, -1.5, 0.12), "steel", seg=6, rings=4))
    for y in (-0.8, 0.6):
        parts.append(rod((sx * 0.95, y, 0.12), (sx * 0.55, y, 0.75), r=0.06, color="charcoal", seg=6, over=0.04))
node("heli", parts)
node("rotor", [cyl(0.24, 0.22, (0, -0.1, 3.42), "charcoal", seg=8), box((9.0, 0.42, 0.06), (0, -0.1, 3.5), "charcoal", bevel=0.02),
               ball(0.18, (0, -0.1, 3.56), "yellow", seg=6, rings=4)], pivot=(0, -0.1, 3.42))
node("tail_rotor", [cyl(0.13, 0.16, (0.12, 4.65, 2.45), "charcoal", seg=8, rot=(0, 90, 0)), box((0.05, 0.2, 1.4), (0.18, 4.65, 2.45), "white", bevel=0.01)],
     pivot=(0.12, 4.65, 2.45))
result = gate("prop", "heli", 1600, need=("rotor", "tail_rotor"), attach={"rotor": ("heli",), "tail_rotor": ("heli",)},
              ok=(("heli", "rotor"), ("heli", "tail_rotor")), view=(1.3, -1.2, 0.7), zoom=0.9)
