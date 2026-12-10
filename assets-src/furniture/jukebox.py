# Jukebox, 0.9 x 0.6 x 1.6: wooden cabinet with an arched top ringed by a pink neon tube, a glowing record window, a row
# of green buttons, a gold speaker grille.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((0.9, 0.56, 1.1), (0, 0, 0.6), 0x7A3E1D, bevel=0.03), box((0.9, 0.56, 0.08), (0, 0, 0.04), "ink", bevel=0.0),
         cyl(0.45, 0.56, (0, 0, 1.15), 0x7A3E1D, seg=16, rot=(90, 0, 0), bevel=0.02),
         lathe([(0.37, -0.03), (0.43, -0.03), (0.43, 0.03), (0.37, 0.03)], (0, -0.29, 1.15), "neon_pink", "glow", seg=16, rot=(90, 0, 0), loop=True),
         plate(0.46, 0.28, (0, -0.282, 1.2), "screen", mat="glow"),
         plate(0.5, 0.06, (0, -0.282, 0.86), "neon_green", mat="glow"),
         plate(0.62, 0.42, (0, -0.282, 0.42), "mustard"),
         *[plate(0.56, 0.025, (0, -0.286, z), "ink", depth=0.016) for z in (0.3, 0.38, 0.46, 0.54)]]
node("jukebox", parts)
result = gate("furniture", "jukebox", 1000)
