# Silly firework launcher: striped cardboard tube with a rocket peeking out. Grip at origin.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
from lib import *

begin()
Z = 0.13
R = (90, 0, 0)
BANDS = (-0.25, 0.0, 0.25)  # yellow stripes painted into the tube: loop cuts at their edges, then paint
tube = lathe([(0, -0.37), (0.08, -0.37), (0.09, -0.35), (0.09, 0.40), (0.072, 0.40), (0.072, -0.2), (0, -0.2)],
             (0, 0, Z), "red", seg=8, rot=R)
slice(tube, 1, [-(b + d) for b in BANDS for d in (-0.03, 0.03)])
paint(tube, "yellow", lambda c, n: math.hypot(c.x, c.z - Z) > 0.08 and any(abs(-c.y - b) < 0.03 for b in BANDS))
parts = [
    tube,
    lathe([(0.05, 0.25), (0.05, 0.40), (0, 0.52)], (0, 0, Z), "pink", seg=6, rot=R),  # rocket nose
    prism([(-0.035, 0.06), (0.035, 0.06), (0.02, -0.09), (-0.045, -0.09)], 0.046, color="charcoal", bevel=0.01),
    box((0.03, 0.1, 0.04), (0, 0.0, 0.055), "charcoal", bevel=0.01),
    box((0.012, 0.07, 0.012), (0, -0.06, -0.0), "grey", bevel=0.0),
    box((0.01, 0.012, 0.03), (0, -0.05, 0.02), "ink", bevel=0.0),
    cyl(0.006, 0.08, (0, 0.33, Z + 0.1), "tape", seg=5, rot=(25, 0, 0)),  # fuse
    ball(0.016, (0, 0.35, Z + 0.14), "lamp", mat="glow", seg=5, rings=3),  # spark
    prism([(0.03 * math.cos(math.radians(90 + 36 * i)) * (1 if i % 2 == 0 else 0.45),
            0.03 * math.sin(math.radians(90 + 36 * i)) * (1 if i % 2 == 0 else 0.45)) for i in range(10)],
          0.01, (0, -0.30, Z + 0.12), "yellow", bevel=0.0),  # star sight
    box((0.008, 0.008, 0.03), (0, -0.30, Z + 0.09), "charcoal", bevel=0.0),
]
parts.append(text("!", 0.14, (0.084, -0.1, Z), "ink", rot=(90, 0, 90), depth=0.012))
node("launcher", parts)
empty("grip")
empty("muzzle", (0, -0.42, Z))
result = finish("handheld", "launcher", view=(1.0, -0.3, 0.45))
